/**
 * 시드: OPSD 주제 + 2차 실행(DIG-4) 결과를 ingest 경로 그대로 넣고, Semantic Scholar로 보강한다.
 *   npm run seed            # 보강까지
 *   npm run seed -- --no-enrich
 */
import "./env";
import fs from "node:fs";
import path from "node:path";
import { dbPath, get, run } from "../src/lib/db";
import { applyIngest } from "../src/lib/ingest";
import { IngestSchema } from "../src/lib/ingest-schema";
import { getIssue, listIssues, agentId } from "../src/lib/paperclip";
import { createRun, updateRunStage } from "../src/lib/runs-store";
import { refreshPapers } from "../src/lib/watch";

const seed = JSON.parse(fs.readFileSync(path.join(process.cwd(), "seed", "opsd.json"), "utf8"));

async function main() {
  console.log(`DB: ${dbPath()}`);
  const t = seed.topic;
  run(
    `INSERT INTO topics (id, name, definition, include_criteria, exclude_criteria, seed_papers, keywords, fields, since)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, definition = excluded.definition, include_criteria = excluded.include_criteria,
       exclude_criteria = excluded.exclude_criteria, seed_papers = excluded.seed_papers, keywords = excluded.keywords, fields = excluded.fields, since = excluded.since`,
    t.id,
    t.name,
    t.definition,
    t.include_criteria,
    t.exclude_criteria,
    JSON.stringify(t.seed_papers),
    JSON.stringify(t.keywords),
    JSON.stringify(t.fields),
    t.since,
  );

  await importHistoricalRun(seed.history.issueIdentifier);

  if (get("SELECT 1 FROM reviews WHERE issue = ? LIMIT 1", seed.ingest.paperclipIssue)) {
    console.log("검수 결과는 이미 들어가 있음 — ingest 생략");
  } else {
    const payload = IngestSchema.parse(seed.ingest);
    const res = applyIngest(payload);
    console.log(`ingest: 새 논문 ${res.created.length}편, 갱신 ${res.updated.length}편`);
    // 검수 기록·소식 날짜를 실제 검수일(검수표 정정 댓글 시각)로 맞춘다
    run("UPDATE reviews SET created_at = ? WHERE issue = ?", seed.history.reviewedAt, payload.paperclipIssue);
    run("UPDATE events SET created_at = ? WHERE type = 'new_paper'", seed.history.reviewedAt);
  }

  if (!process.argv.includes("--no-enrich")) {
    console.log("Semantic Scholar·arXiv·DBLP 보강 중... (키가 없으면 수 분 걸릴 수 있음)");
    const rep = await refreshPapers({ onlyNew: true });
    console.log(`확인 ${rep.checked}편, 변화 ${rep.changes.length}건, 새 엣지 ${rep.newEdges.length}개`);
    for (const c of rep.changes) console.log(`  - ${c.id}: ${c.change.type}`);
    for (const e of rep.errors) console.warn(`  ! ${e}`);
  }
}

/** 데모의 '진행 재생'용으로 실제 실행의 단계 시각을 Paperclip 티켓 타임스탬프에서 복원 */
async function importHistoricalRun(identifier: string) {
  if (get("SELECT 1 FROM runs WHERE issue_identifier = ?", identifier)) return;
  try {
    const issues = await listIssues();
    const parent = issues.find((i) => i.identifier === identifier);
    if (!parent) throw new Error(`${identifier} 없음`);
    const full = await getIssue(parent.id);
    const children = issues.filter((i) => i.parentId === parent.id && i.status !== "cancelled");
    const digger = await agentId("digger");
    const summarizer = await agentId("summarizer");
    const dig = children.filter((c) => c.assigneeAgentId === digger);
    const sum = children.filter((c) => c.assigneeAgentId === summarizer);
    const min = (xs: (string | null)[]) => xs.filter(Boolean).sort()[0] as string | undefined;
    const max = (xs: (string | null)[]) => xs.filter(Boolean).sort().at(-1) as string | undefined;

    const runId = createRun({ topicId: "opsd", kind: "subscribe", issueId: parent.id, issueIdentifier: identifier, startedAt: full.createdAt });
    const steps: [Parameters<typeof updateRunStage>[1], string | undefined][] = [
      ["planning", full.startedAt && full.startedAt < (min(dig.map((d) => d.createdAt)) ?? "9") ? full.startedAt : full.createdAt],
      ["collect", min(dig.map((d) => d.createdAt))],
      ["review", max(dig.map((d) => d.completedAt ?? d.updatedAt))],
      ["summarize", min(sum.map((s) => s.createdAt))],
      ["saved", max(sum.map((s) => s.completedAt ?? s.updatedAt))],
      ["done", full.completedAt ?? undefined],
    ];
    for (const [stage, at] of steps) if (at) updateRunStage(runId, stage, { at });
    console.log(`실행 기록 ${identifier} 복원 (단계 ${steps.filter((s) => s[1]).length}개)`);
  } catch (e) {
    console.warn(`실행 기록 복원 건너뜀: ${String(e)}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
