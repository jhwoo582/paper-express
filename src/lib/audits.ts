/**
 * ④ 코드 저장소 감사.
 * 사실(별, 최근 커밋, 라이선스, 학습 스크립트 후보, README 신호)은 코드가 GitHub API로 모으고,
 * 판단(방법의 어느 부분이 어느 파일·줄에 구현됐는지, 재현 가능 수준)은 Digger가 저장소를 읽고 한다.
 * 저장할 때 Digger가 적은 파일·줄 번호를 커밋 고정 raw 파일로 다시 확인한다.
 */
import { addEvent, all, get, getSetting, json, nowIso, run, setSetting, tx } from "./db";
import { IngestError } from "./ingest";
import type { AuditsPayload } from "./ingest-schema";
import { agentId, createIssue } from "./paperclip";
import { GuardError, guard, saveInstructions } from "./runs";
import { createRun, setRunStage } from "./runs-store";
import { blobUrl, checkLines, parseRepo, repoFacts, type RepoFacts } from "./sources/github";

export type AuditMapping = { component: string; path: string; startLine: number; endLine: number; note: string; url: string };
export type Audit = {
  status: "complete" | "partial" | "inference_only" | "empty";
  training: boolean;
  checkpoints: { label: string; url: string }[];
  mappings: AuditMapping[];
  note: string;
  sha: string;
};

type Row = { paper_id: string; repo: string | null; facts: string | null; facts_at: string | null; audit: string | null; audit_issue: string | null; audited_at: string | null };

const FACTS_TTL_MS = 7 * 86400_000;

function saveFacts(paperId: string, f: RepoFacts) {
  run(
    `INSERT INTO repo_audits (paper_id, repo, facts, facts_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(paper_id) DO UPDATE SET repo = excluded.repo, facts = excluded.facts, facts_at = excluded.facts_at`,
    paperId,
    f.repo,
    JSON.stringify(f),
    nowIso(),
  );
}

/** 승인 논문 중 GitHub 코드가 있고 사실이 없거나 오래된 것을 n개까지 갱신 (worker가 1분마다) */
export async function refreshRepoFacts(limit = 2) {
  // 승인 논문과 가드레일 보류 논문. 조회가 일시적으로 실패한 것(요청 한도 등)은 1시간 뒤 다시
  const rows = all<{ id: string; code_url: string; facts_at: string | null; failed: number | null; missing: number | null }>(
    `SELECT p.id, p.code_url, r.facts_at, json_extract(r.facts, '$.ok') = 0 AS failed, json_extract(r.facts, '$.missing') AS missing
       FROM papers p LEFT JOIN repo_audits r ON r.paper_id = p.id
      WHERE (p.verdict = 'approved' OR EXISTS (SELECT 1 FROM guard_flags g WHERE g.paper_id = p.id AND g.status = 'open'))
        AND p.code_url LIKE '%github.com/%'
      ORDER BY r.facts_at IS NOT NULL, r.facts_at`,
  ).filter((r) => {
    if (!r.facts_at) return true;
    const age = Date.now() - new Date(r.facts_at).getTime();
    return age > (r.failed && !r.missing ? 3600_000 : FACTS_TTL_MS);
  });
  let n = 0;
  for (const r of rows.slice(0, limit)) {
    const repo = parseRepo(r.code_url);
    if (!repo) continue;
    const f = await repoFacts(repo);
    if (f.ok || f.missing || !r.facts_at) saveFacts(r.id, f);
    n++;
  }
  return { refreshed: n };
}

async function ensureFacts(paperId: string, codeUrl: string | null): Promise<RepoFacts | null> {
  const row = get<Row>("SELECT * FROM repo_audits WHERE paper_id = ?", paperId);
  const have = json<RepoFacts | null>(row?.facts, null);
  if (have?.ok) return have;
  const repo = parseRepo(codeUrl);
  if (!repo) return null;
  const f = await repoFacts(repo);
  saveFacts(paperId, f);
  return f.ok ? f : null;
}

/** 화면용: 사실 + 감사 결과 + 감사 진행 여부 */
export function repoInfo(paperId: string) {
  const row = get<Row & { running: number }>(
    `SELECT r.*, EXISTS (SELECT 1 FROM runs x WHERE x.issue_identifier = r.audit_issue AND x.status = 'active') AS running
       FROM repo_audits r WHERE r.paper_id = ?`,
    paperId,
  );
  if (!row) return null;
  return {
    facts: json<RepoFacts | null>(row.facts, null),
    audit: json<Audit | null>(row.audit, null),
    auditedAt: row.audited_at,
    pending: !row.audit && row.running === 1,
  };
}

type AuditTarget = { id: string; title: string; short_name: string | null; code_url: string; summary: string | null; card: string | null };

export function auditTargets(ids?: string[]): AuditTarget[] {
  const rows = all<AuditTarget & { audit: string | null; running: number }>(
    `SELECT p.id, p.title, p.short_name, p.code_url, p.summary, m.data AS card, r.audit,
            EXISTS (SELECT 1 FROM runs x WHERE x.issue_identifier = r.audit_issue AND x.status = 'active') AS running
       FROM papers p LEFT JOIN method_cards m ON m.paper_id = p.id LEFT JOIN repo_audits r ON r.paper_id = p.id
      WHERE p.verdict = 'approved' AND p.code_url LIKE '%github.com/%'`,
  );
  return rows.filter((r) => r.running !== 1 && (ids?.length ? ids.includes(r.id) : !r.audit) && parseRepo(r.code_url));
}

export function auditIssueBody(items: { t: AuditTarget; f: RepoFacts }[]): string {
  const payload = items.map(({ t, f }) => ({
    arxivId: t.id,
    title: t.title,
    repo: f.repo,
    commit: f.sha,
    browse: `https://github.com/${f.repo}/tree/${f.sha}`,
    methodCard: json(t.card, null),
    approach: json<{ method?: string } | null>(t.summary, null)?.method ?? null,
    trainFileHints: f.trainFiles,
    readmePlaceholder: f.placeholder,
    readmeCheckpointLinks: f.checkpointLinks,
  }));
  return [
    "## 코드 저장소 감사 요청",
    "논문 지도의 승인 논문 공식 저장소를 읽고, 방법의 핵심 요소가 **어느 파일 몇 번째 줄**에 구현됐는지와 재현 가능한 수준인지 정리한다.",
    "별 수·최근 커밋·라이선스·학습 스크립트 후보는 웹이 이미 GitHub API로 모았다(아래 JSON). 그 사실은 다시 조사하지 않는다.",
    "",
    "### 할 일 (논문마다)",
    "1. `browse` 링크(커밋 고정)에서 저장소 구조를 보고, `methodCard`·`approach`의 핵심 요소 3~6개를 실제로 구현한 파일과 줄 범위를 찾는다.",
    "   - 파일은 `https://raw.githubusercontent.com/<repo>/<commit>/<path>`로 열면 줄 번호를 세기 쉽다.",
    "   - `component`: 방법 요소 이름(40자 이내, 예: \"teacher 입력 구성\", \"손실 계산\", \"어휘 교체 후보 선택\")",
    "   - `note`: 그 코드가 하는 일 한 줄(120자 이내)",
    "   - **줄 번호는 반드시 위 커밋 기준.** 웹이 저장할 때 실제 파일 줄 수로 확인하고, 없는 파일이나 범위를 벗어난 줄이면 400을 돌려준다.",
    "2. `training`: 학습 루프나 손실 계산 코드가 저장소에 있으면 true.",
    "3. `status` 하나 고르기:",
    "   - `complete`: 데이터 준비 → 학습 → 평가까지 코드와 설정이 있음",
    "   - `partial`: 핵심 구현은 있으나 데이터 준비·설정·평가 중 일부가 빠짐",
    "   - `inference_only`: 추론·평가 코드만 있음",
    "   - `empty`: README뿐이거나 \"coming soon\" 상태 (이때 mappings는 빈 배열)",
    "4. `checkpoints`: 공개된 모델 가중치 링크(Hugging Face 등). 없으면 빈 배열.",
    "5. `note`: 재현할 때 가장 걸리는 점 한 줄(예: \"학습 데이터 생성 스크립트 없음\").",
    "",
    "```json",
    JSON.stringify(payload, null, 2),
    "```",
    "",
    "### 보낼 JSON 형식",
    "```json",
    '{ "paperclipIssue": "<이 티켓 번호>", "audits": [{ "arxivId": "2601.18734", "status": "partial", "training": true, "checkpoints": [{ "label": "Qwen3-8B OPSD", "url": "https://huggingface.co/..." }], "mappings": [{ "component": "손실 계산", "path": "src/trainer.py", "startLine": 120, "endLine": 168, "note": "teacher와 student 토큰 분포의 KL을 계산" }], "note": "학습 데이터 생성 스크립트 없음" }] }',
    "```",
    "",
    saveInstructions("/api/ingest/audits", "audits"),
  ].join("\n");
}

export async function dispatchAudits(ids?: string[]) {
  guard();
  const targets = auditTargets(ids);
  if (targets.length === 0) throw new GuardError("분석할 코드 저장소가 없습니다");
  const items: { t: AuditTarget; f: RepoFacts }[] = [];
  for (const t of targets.slice(0, 6)) {
    const f = await ensureFacts(t.id, t.code_url);
    if (f) items.push({ t, f });
  }
  if (items.length === 0) throw new GuardError("GitHub 저장소 정보를 가져오지 못했습니다");
  const issue = await createIssue({
    title: `[코드 감사] ${items.length}편 — ${items.map((i) => i.t.short_name ?? i.t.id).join(", ")}`.slice(0, 230),
    description: auditIssueBody(items),
    assigneeAgentId: await agentId("digger"),
    priority: "low",
  });
  const runId = createRun({ topicId: null, kind: "audit", issueId: issue.id, issueIdentifier: issue.identifier });
  for (const { t } of items) run("UPDATE repo_audits SET audit_issue = ? WHERE paper_id = ? AND audit IS NULL", issue.identifier, t.id);
  return { runId, issue: issue.identifier, papers: items.map((i) => i.t.id) };
}

/** 저장 전에 파일·줄이 실제로 있는지 확인. 틀리면 Digger가 고쳐 보내도록 400 */
export async function applyAudits(p: AuditsPayload) {
  const errors: { path: string; message: string }[] = [];
  const ready: { paperId: string; repo: string | null; audit: Audit }[] = [];
  for (const [i, a] of p.audits.entries()) {
    const paper = get<{ id: string; code_url: string | null }>("SELECT id, code_url FROM papers WHERE id = ?", a.arxivId);
    if (!paper) {
      errors.push({ path: `audits.${i}.arxivId`, message: `지도에 없는 논문: ${a.arxivId}` });
      continue;
    }
    const f = await ensureFacts(paper.id, paper.code_url);
    if (!f && a.mappings.length > 0) {
      errors.push({ path: `audits.${i}.mappings`, message: "GitHub 저장소가 아니면 mappings는 빈 배열로" });
      continue;
    }
    const checks = await Promise.all(
      a.mappings.map((m) => (f ? checkLines(f.repo, f.sha, m.path, m.startLine, m.endLine).catch(() => null) : Promise.resolve(null))),
    );
    checks.forEach((err, j) => {
      if (err) errors.push({ path: `audits.${i}.mappings.${j}`, message: `${err} — 티켓의 commit 기준 경로·줄 번호로 고칠 것` });
    });
    ready.push({
      paperId: paper.id,
      repo: f?.repo ?? null,
      audit: {
        status: a.status,
        training: a.training,
        checkpoints: a.checkpoints,
        note: a.note,
        sha: f?.sha ?? "",
        mappings: a.mappings.map((m) => ({ ...m, path: m.path.replace(/^\/+/, ""), url: f ? blobUrl(f.repo, f.sha, m.path, m.startLine, m.endLine) : "" })),
      },
    });
  }
  // 평가용 집계: 에이전트가 낸 매핑 중 코드가 줄을 다시 열어 보고 거절한 수
  const total = p.audits.reduce((n, a) => n + a.mappings.length, 0);
  const bad = errors.filter((e) => /\.mappings\.\d+$/.test(e.path)).length;
  const prev = JSON.parse(getSetting("eval:audit_lines") ?? '{"submitted":0,"rejected":0}') as { submitted: number; rejected: number };
  setSetting("eval:audit_lines", JSON.stringify({ submitted: prev.submitted + total, rejected: prev.rejected + bad }));
  if (errors.length) throw new IngestError("파일·줄 확인 실패", errors);
  return tx(() => {
    for (const r of ready) {
      run(
        `INSERT INTO repo_audits (paper_id, repo, audit, audit_issue, audited_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(paper_id) DO UPDATE SET audit = excluded.audit, audit_issue = excluded.audit_issue, audited_at = excluded.audited_at`,
        r.paperId,
        r.repo,
        JSON.stringify(r.audit),
        p.paperclipIssue,
        nowIso(),
      );
      addEvent(r.paperId, "audit_saved", `코드 감사 저장 (${r.audit.status})`, { issue: p.paperclipIssue });
    }
    setRunStage(p.paperclipIssue, "saved");
    return { saved: ready.map((r) => r.paperId) };
  });
}
