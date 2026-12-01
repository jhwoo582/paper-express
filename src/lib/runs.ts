import { addEvent, all, get, isDemoMode, json, run } from "./db";
import { applyIngest } from "./ingest";
import { IngestSchema } from "./ingest-schema";
import { criteriaSection } from "./criteria";
import { agentId, createIssue, getIssue, listComments, listIssues, type PcIssue } from "./paperclip";
import { activeRuns, capStatus, createRun, updateRunStage, type RunRow, type Stage } from "./runs-store";

export function webBaseUrl() {
  return (process.env.PUBLIC_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

export function saveInstructions(path: string, kind: string) {
  const token = process.env.INGEST_TOKEN ?? "";
  return [
    "### 저장 방법",
    "결과 JSON을 파일로 쓴 뒤 아래 명령으로 보낸다. 응답이 `\"ok\": true`일 때만 done 처리한다.",
    "검증 오류(400)가 오면 `errors`에 적힌 path·message대로 고쳐서 다시 보낸다.",
    "```bash",
    `curl -s -X POST ${webBaseUrl()}${path} \\`,
    `  -H 'Content-Type: application/json' -H 'X-Ingest-Token: ${token}' \\`,
    "  --data @result.json",
    "```",
    `연결이 거부되면(웹 서버 꺼짐) 최종 댓글에 같은 JSON을 \`\`\`json 코드 블록으로 붙이고 이사회에 알린다. 웹이 나중에 그 블록을 읽어 저장한다. (${kind})`,
  ].join("\n");
}

class GuardError extends Error {}

export function guard() {
  if (isDemoMode()) throw new GuardError("데모 모드에서는 에이전트를 실행하지 않습니다");
  const cap = capStatus();
  if (cap.remaining <= 0) throw new GuardError(`이번 주 실행 상한(${cap.cap}회)에 도달했습니다`);
}

export { GuardError };

type TopicRow = {
  id: string;
  name: string;
  definition: string;
  include_criteria: string | null;
  exclude_criteria: string | null;
  seed_papers: string | null;
  keywords: string | null;
  fields: string | null;
  since: string | null;
};

/**
 * 실행 종류
 *  - manual: 버튼으로 시작. 주제 기간 전체
 *  - daily: 매일 자동. 지난 실행 이후 arXiv에 새로 올라온 프리프린트만 (대부분 관찰 중으로 저장 → Watcher가 억셉을 기다림)
 *  - sweep: 주 1회 자동. 주제 기간 전체에서 지도에 없는데 이미 억셉됐거나 많이 인용된 논문 + 새 프리프린트
 * 어느 경우든 이미 지도에 있는 논문은 다시 올리지 않는다.
 */
export type RunMode = "manual" | "daily" | "sweep";
export const NO_NEW_PAPERS = "새 논문 없음";

export function topicIssueBody(t: TopicRow & { last_run_at?: string | null }, opts: { mode?: RunMode } = {}): string {
  const mode = opts.mode ?? "manual";
  const list = (v: string | null) => json<string[]>(v, []).map((s) => `- ${s}`).join("\n") || "- (없음)";
  const known = all<{ id: string; name: string }>(
    "SELECT p.id, COALESCE(p.short_name, p.title) AS name FROM paper_topics pt JOIN papers p ON p.id = pt.paper_id WHERE pt.topic_id = ? ORDER BY p.id",
    t.id,
  );
  const last = t.last_run_at ? t.last_run_at.slice(0, 10) : null;
  const sinceDaily = mode === "daily" && last ? last : null;
  return [
    `## 주제 구독 실행: ${t.name}`,
    `이 티켓 본문이 이번 실행의 **주제 정의**다. 지시문의 절차와 검수 규칙(A/B/C)은 그대로 따르고, 1단계 범위 확인은 아래 정의로 판정한다.`,
    "",
    "### 주제 정의",
    t.definition,
    "",
    "### 범위 포함",
    t.include_criteria || "(정의와 같음)",
    "",
    "### 범위 제외",
    t.exclude_criteria || "(없음)",
    "",
    "### 출발 논문",
    list(t.seed_papers),
    "",
    "### 검색 키워드",
    list(t.keywords),
    "",
    "### 분야 / 기간",
    `- 갈래(분야): ${json<string[]>(t.fields, []).join(", ") || "제한 없음 (논문마다 field에 짧은 분야 이름을 적는다)"}`,
    `- 기간: ${sinceDaily ? `${sinceDaily} 이후 arXiv에 새로 올라온 논문만 (매일 자동 실행)` : `${t.since ?? "제한 없음"} 이후`}`,
    "",
    "### 이미 지도에 있는 논문 (후보로 다시 올리지 않음)",
    known.length ? known.map((k) => `- ${k.id} ${k.name}`).join("\n") : "- (없음)",
    "",
    ...interestSection(t.id),
    ...(mode === "daily"
      ? [
          "### 매일 자동 실행",
          "- 새 프리프린트는 아직 억셉·인용이 없는 게 정상이다. 범위 안이면 기준 미달이어도 `watching`(관찰 중)으로 저장한다. 웹이 매일 억셉·인용을 확인한다.",
          `- 기간 안에 새 후보가 없으면 Digger는 후보표 대신 "${NO_NEW_PAPERS}" 한 줄로 넘기고, CEO는 웹 저장 없이 최종 댓글 "${NO_NEW_PAPERS}"을 남기고 done 처리한다.`,
          "",
        ]
      : []),
    ...(mode === "sweep"
      ? [
          "### 주간 넓은 검색",
          `- 기간 전체(${t.since ?? "제한 없음"} 이후)에서 두 가지를 찾는다. 합쳐서 최대 8편.`,
          "  1. **지도에 없는데 이미 학회 본 트랙에 억셉됐거나 많이 인용된 논문**: 최근 발표된 학회 accepted papers 목록, OpenReview, 학회 proceedings를 검색 출처로 써도 된다. 억셉 여부 확인과 판정은 CEO가 한다.",
          `  2. ${last ? `${last} 이후` : "최근"} arXiv에 새로 올라온 프리프린트`,
          "- 범위 안이면 기준 미달이어도 `watching`(관찰 중)으로 저장한다.",
          `- 새 후보가 없으면 "${NO_NEW_PAPERS}"으로 끝낸다(매일 자동 실행과 같은 방식).`,
          "",
        ]
      : []),
    ...criteriaSection(),
    "### 저장 값",
    `- \`topic\`: \`${t.id}\``,
    "- `paperclipIssue`: 이 티켓 번호",
    "- `kind`: `review`",
    "- 모든 후보(승인·반려·순위 외·범위 외)를 판정이 끝나는 즉시 보낸다. 요약은 넣지 않는다. 형식은 지시문 \"웹 저장\" 절 참고.",
    "",
    saveInstructions("/api/ingest", "review"),
    "",
    "### 요약 저장 방법 (Summarizer 티켓 본문에 그대로 옮길 것)",
    "Summarizer는 요약을 아래 형식의 JSON으로 웹에 직접 저장하고, 응답이 `\"ok\": true`면 done 처리한다. CEO 검토로 넘기지 않는다.",
    "```json",
    '{ "paperclipIssue": "<요약 티켓 번호>", "papers": [{ "arxivId": "2601.18734", "summary": { "problem": "...", "method": "...", "result": "..." }, "figure": { "url": "https://arxiv.org/html/<ID>/x1.png", "caption": "Figure 1. ..." }, "methodCard": { "항목": "한 줄" } }] }',
    "```",
    saveInstructions("/api/ingest/summaries", "summaries"),
  ].join("\n");
}

/** 사용자가 지도에서 남긴 관심 / 관심 없음 → 다음 검색 방향 */
function interestSection(topicId: string): string[] {
  const rows = all<{ name: string; feedback: string }>(
    "SELECT COALESCE(p.short_name, p.title) AS name, p.feedback FROM paper_topics pt JOIN papers p ON p.id = pt.paper_id WHERE pt.topic_id = ? AND p.feedback IS NOT NULL",
    topicId,
  );
  const like = rows.filter((r) => r.feedback === "like").map((r) => r.name);
  const dislike = rows.filter((r) => r.feedback === "dislike").map((r) => r.name);
  if (!like.length && !dislike.length) return [];
  return [
    "### 사용자 관심 (검색 방향에 반영)",
    ...(like.length ? [`- 관심: ${like.join(", ")}. 이 논문들과 방법·문제가 가까운 후보를 우선 찾는다.`] : []),
    ...(dislike.length ? [`- 관심 없음: ${dislike.join(", ")}. 이런 방향의 후보는 덜 올린다(범위 안이면 판정은 기준대로).`] : []),
    "",
  ];
}

export async function startTopicRun(topicId: string, opts: { mode?: RunMode } = {}) {
  guard();
  const t = get<TopicRow & { last_run_at: string | null }>("SELECT * FROM topics WHERE id = ?", topicId);
  if (!t) throw new GuardError("주제를 찾을 수 없습니다");
  if (get("SELECT 1 FROM runs WHERE topic_id = ? AND kind = 'subscribe' AND status = 'active'", topicId)) {
    throw new GuardError("이 주제는 이미 찾는 중입니다");
  }
  const issue = await createIssue({
    title:
      opts.mode === "daily"
        ? `[매일] ${t.name}: 새 논문 찾기`
        : opts.mode === "sweep"
          ? `[주간] ${t.name}: 억셉된 논문 넓게 찾기`
          : `[구독] ${t.name}: 논문 수집·검수·요약·저장`,
    description: topicIssueBody(t, opts),
    assigneeAgentId: await agentId("ceo"),
  });
  run("UPDATE topics SET last_run_at = datetime('now') WHERE id = ?", t.id);
  const id = createRun({ topicId: t.id, kind: "subscribe", issueId: issue.id, issueIdentifier: issue.identifier });
  return { runId: id, issue: issue.identifier };
}

type QueueRow = {
  id: number;
  paper_id: string;
  criterion: "A" | "B";
  reason: string;
  detail: string | null;
  title: string;
  short_name: string | null;
  verdict: string | null;
  basis: string;
  citations: number | null;
};

export function pendingRereviews(): QueueRow[] {
  return all<QueueRow>(
    `SELECT q.*, p.title, p.short_name, p.verdict, p.basis, p.citations
       FROM rereview_queue q JOIN papers p ON p.id = q.paper_id
      WHERE q.run_id IS NULL ORDER BY q.id`,
  );
}

export function rereviewIssueBody(rows: QueueRow[]): string {
  const official: string[] = [];
  const lines = rows.map((r) => {
    const d = json<Record<string, unknown>>(r.detail, {});
    const ev = typeof d.evidence === "string" ? ` · 단서: ${d.evidence}` : "";
    if (r.criterion === "A" && d.source === "OpenReview" && typeof d.text === "string" && /\/Conference$/.test(d.text)) {
      official.push(
        `- ${r.short_name ?? r.title} (${r.paper_id}): 코드가 ${String(d.checkedAt ?? "감지 시점").slice(0, 16).replace("T", " ")}에 OpenReview API에서 직접 읽은 기록 \`venueid = ${d.text}\`, forum ${d.evidence}`,
      );
    }
    return `| ${r.short_name ?? r.title} | ${r.paper_id} | ${r.criterion} | ${r.reason}${ev} | ${r.verdict ?? "-"} (${json<string[]>(r.basis, []).join(",") || "근거 없음"}) |`;
  });
  return [
    "## 재검수 요청 (Watcher 자동 생성)",
    "코드가 아래 변화를 감지했다. **표에 적힌 기준만** 공식 근거를 직접 열어 다시 판정한다. 단서는 코드가 찾은 것이라 그대로 믿지 않는다 (미확인 = 미충족).",
    "",
    "| 논문 | arXiv | 다시 볼 기준 | 감지 내용 | 현재 판정 |",
    "|---|---|---|---|---|",
    ...lines,
    "",
    ...(official.length
      ? [
          "### OpenReview 공식 기록 (코드가 API로 확인)",
          "OpenReview는 COLM·ICLR·NeurIPS 등의 공식 심사 시스템이고, `venueid`가 학회 그룹(`.../Conference`)으로 끝나는 것은 억셉 처리된 논문에만 붙는다. 웹 페이지가 봇 확인(challenge)으로 막혀도 아래 기록을 기준 A의 공식 근거로 쓴다(evidence에는 forum 링크).",
          ...official,
          "",
        ]
      : []),
    ...criteriaSection(),
    "- 기준 A: 학회 공식 페이지·OpenReview·PMLR/ACL Anthology/CVF 논문집에서 본 트랙 억셉을 확인한다. 워크숍·Findings는 제외.",
    "  - ACL·EMNLP·NAACL은 ACL Anthology(`https://aclanthology.org/search/?q=<제목>`)에서 `*-main` 논문으로 확인한다. Semantic Scholar의 venue 표기만으로는 억셉으로 보지 않는다.",
    `- 기준 B: Semantic Scholar 인용수(위 기준 횟수). \`curl -s '${webBaseUrl()}/api/lookup?arxiv=<ID>'\`로 조회한 값과 링크를 근거로 쓴다.`,
    "- 판정은 기존 근거와 새 판정을 합쳐 다시 매긴다(승인 / 관찰 중). 순위 규칙은 이번 재검수에서 적용하지 않는다.",
    "",
    "### 저장 값",
    "- `kind`: `rereview`, `paperclipIssue`: 이 티켓 번호",
    `- \`topic\`: 각 논문이 속한 주제 (${[...new Set(rows.map((r) => topicOf(r.paper_id)))].join(", ")})`,
    "- `criteria`에는 다시 판정한 기준만 넣는다. 요약·figure는 다시 보내지 않아도 된다.",
    "",
    saveInstructions("/api/ingest", "rereview"),
  ].join("\n");
}

function topicOf(paperId: string) {
  return get<{ topic_id: string }>("SELECT topic_id FROM paper_topics WHERE paper_id = ? LIMIT 1", paperId)?.topic_id ?? "?";
}

/** 쌓인 재검수 요청을 티켓 하나로 묶어 CEO에게 */
export async function dispatchRereviews() {
  const rows = pendingRereviews();
  if (rows.length === 0) return null;
  try {
    guard();
  } catch (e) {
    if (e instanceof GuardError) {
      addEvent(null, "cap_reached", `재검수 ${rows.length}건 대기 중 — ${e.message}`);
      return null;
    }
    throw e;
  }
  const issue = await createIssue({
    title: `[재검수] ${rows.length}건 — ${rows.map((r) => r.short_name ?? r.paper_id).join(", ")}`.slice(0, 230),
    description: rereviewIssueBody(rows),
    assigneeAgentId: await agentId("ceo"),
  });
  const runId = createRun({ topicId: null, kind: "rereview", issueId: issue.id, issueIdentifier: issue.identifier });
  run(`UPDATE rereview_queue SET run_id = ? WHERE id IN (${rows.map(() => "?").join(",")})`, runId, ...rows.map((r) => r.id));
  return { runId, issue: issue.identifier, count: rows.length };
}

/** 순수 함수: 티켓과 하위 티켓 상태로 진행 단계를 추론 */
export function inferStage(
  kind: RunRow["kind"],
  parent: Pick<PcIssue, "status" | "activeRun"> & { blockerAttention?: PcIssue["blockerAttention"] },
  children: (Pick<PcIssue, "status" | "assigneeAgentId" | "identifier"> & { blockerAttention?: PcIssue["blockerAttention"] })[],
  ids: { digger: string; summarizer: string },
  saved = false,
): { stage: Stage; error?: string } {
  const summarizing = children.some((c) => c.assigneeAgentId === ids.summarizer && !["done", "cancelled"].includes(c.status));
  if (parent.status === "done") return { stage: summarizing && kind === "subscribe" ? "summarize" : "done" };
  if (parent.status === "cancelled") return { stage: "cancelled" };
  // 하위 티켓을 기다리며 걸어 둔 blocked(covered)나 상태가 바뀌는 중인 blocked는 정상. Paperclip이 사람 확인 필요(needs_attention)라고 할 때만 막힘
  const stuck = (i: { status: string; blockerAttention?: PcIssue["blockerAttention"] }) =>
    i.status === "blocked" && (i.blockerAttention?.state === "needs_attention" || !i.blockerAttention?.state);
  const blockedChild = children.find(stuck);
  // 판정이 이미 웹에 저장됐다면 CEO 실행이 done 처리 직전에 끊겨 목표 티켓만 blocked로 남은 경우 → 결과 기준으로 완료
  if (saved && stuck(parent) && !blockedChild) return { stage: summarizing ? "summarize" : "done" };
  if (stuck(parent) || blockedChild) {
    return { stage: "blocked", error: blockedChild ? `${blockedChild.identifier} 막힘 — Paperclip에서 확인 필요` : "티켓 막힘 — Paperclip에서 확인 필요" };
  }
  const open = (c: { status: string }) => !["done", "cancelled"].includes(c.status);
  const started = parent.status === "in_progress" || parent.status === "in_review" || !!parent.activeRun;
  if (kind === "rereview") return { stage: started ? "review" : "queued" };
  if (kind === "relations" || kind === "audit" || kind === "insight") return { stage: started ? "summarize" : "queued" };

  const dig = children.filter((c) => c.assigneeAgentId === ids.digger);
  const sum = children.filter((c) => c.assigneeAgentId === ids.summarizer);
  if (sum.some(open)) return { stage: "summarize" };
  if (sum.length > 0) return { stage: "review" };
  if (dig.some(open)) return { stage: "collect" };
  if (dig.length > 0) return { stage: "review" };
  return { stage: started ? "planning" : "queued" };
}

/** 진행 중인 실행의 단계를 Paperclip에서 읽어 갱신 */
export async function pollRuns() {
  const runs = activeRuns();
  if (runs.length === 0) return { polled: 0 };
  const issues = await listIssues();
  const ids = { digger: await agentId("digger"), summarizer: await agentId("summarizer") };
  for (const r of runs) {
    const parent = issues.find((i) => i.id === r.issue_id) ?? (await getIssue(r.issue_id!));
    const children = issues.filter((i) => i.parentId === r.issue_id);
    const saved = r.stage === "saved" || hasSavedResult(r);
    const { stage, error } = inferStage(r.kind, parent, children, ids, saved);
    if (stage === "done" && !saved) {
      // 매일 실행에서 새 논문이 없으면 저장할 것도 없다 — 정상 완료
      if (r.kind === "subscribe" && (await saidNoNewPapers(r))) {
        updateRunStage(r.id, "done", { error: null });
        continue;
      }
      const recovered = await recoverFromComments(r);
      if (!recovered) {
        updateRunStage(r.id, "done", { error: "완료됐지만 웹에 저장된 결과가 없습니다 — 티켓 최종 리포트를 확인하세요" });
        addEvent(null, "run_unsaved", `${r.issue_identifier} 완료, 저장된 결과 없음`, { issue: r.issue_identifier });
        continue;
      }
    }
    updateRunStage(r.id, stage, { error: error ?? null });
  }
  return { polled: runs.length };
}

/** 이 실행의 판정이 웹에 저장됐는지 (stage가 이미 blocked로 바뀐 뒤에도 DB 사실로 판단) */
function hasSavedResult(r: RunRow) {
  if (!r.issue_identifier) return false;
  if (r.kind === "audit") return !!get("SELECT 1 FROM repo_audits WHERE audit_issue = ? AND audit IS NOT NULL", r.issue_identifier);
  if (r.kind === "insight") return !!get("SELECT 1 FROM insights WHERE issue = ?", r.issue_identifier);
  return !!get("SELECT 1 FROM reviews WHERE issue = ?", r.issue_identifier);
}

async function saidNoNewPapers(r: RunRow) {
  const comments = await listComments(r.issue_id!).catch(() => []);
  return comments.some((c) => c.body.includes(NO_NEW_PAPERS));
}

/** 대체 경로: 에이전트가 웹에 못 보냈으면 댓글의 ```json 블록을 찾아 저장 */
export async function recoverFromComments(r: RunRow): Promise<boolean> {
  const comments = await listComments(r.issue_id!);
  comments.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const c of comments) {
    for (const m of c.body.matchAll(/```json\s*([\s\S]*?)```/g)) {
      let data: unknown;
      try {
        data = JSON.parse(m[1]);
      } catch {
        continue;
      }
      const parsed = IngestSchema.safeParse(data);
      if (parsed.success) {
        applyIngest(parsed.data);
        addEvent(null, "fallback_ingest", `${r.issue_identifier} 댓글의 JSON으로 검수 결과 저장`);
        return true;
      }
    }
  }
  return false;
}
