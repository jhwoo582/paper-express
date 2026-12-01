import { all, get, nowIso, run } from "./db";

export const STAGES = ["queued", "planning", "collect", "review", "summarize", "saved", "done"] as const;
export type Stage = (typeof STAGES)[number] | "blocked" | "cancelled";

export const STAGE_KO: Record<string, string> = {
  queued: "대기",
  planning: "계획",
  collect: "수집",
  review: "검수",
  summarize: "요약",
  saved: "저장",
  done: "완료",
  blocked: "막힘",
  cancelled: "취소",
};

export type RunRow = {
  id: number;
  topic_id: string | null;
  kind: "subscribe" | "rereview" | "relations" | "audit" | "insight";
  issue_id: string | null;
  issue_identifier: string | null;
  stage: Stage;
  status: "active" | "done" | "blocked" | "cancelled";
  error: string | null;
  started_at: string;
  finished_at: string | null;
  updated_at: string;
};

export function createRun(r: {
  topicId: string | null;
  kind: RunRow["kind"];
  issueId: string | null;
  issueIdentifier: string | null;
  stage?: Stage;
  startedAt?: string;
}): number {
  const at = r.startedAt ?? nowIso();
  const res = run(
    `INSERT INTO runs (topic_id, kind, issue_id, issue_identifier, stage, started_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    r.topicId,
    r.kind,
    r.issueId,
    r.issueIdentifier,
    r.stage ?? "queued",
    at,
    at,
  );
  const id = Number(res.lastInsertRowid);
  run(`INSERT INTO run_stage_log (run_id, stage, at) VALUES (?, ?, ?)`, id, r.stage ?? "queued", at);
  return id;
}

/** 단계는 앞으로만 진행한다 (폴링 순서가 엇갈려도 뒤로 가지 않게). blocked/cancelled/done은 예외 */
export function updateRunStage(
  runId: number,
  stage: Stage,
  opts: { status?: RunRow["status"]; error?: string | null; at?: string } = {},
) {
  const cur = get<RunRow>("SELECT * FROM runs WHERE id = ?", runId);
  if (!cur) return;
  const at = opts.at ?? nowIso();
  const order = (s: string) => STAGES.indexOf(s as (typeof STAGES)[number]);
  const forward =
    stage === "blocked" || stage === "cancelled" || stage === "done" || cur.stage === "blocked" || order(stage) > order(cur.stage);
  const status = opts.status ?? (stage === "done" ? "done" : stage === "cancelled" ? "cancelled" : stage === "blocked" ? "blocked" : "active");
  if (forward && stage !== cur.stage) {
    run(`INSERT INTO run_stage_log (run_id, stage, at) VALUES (?, ?, ?)`, runId, stage, at);
    run(
      `UPDATE runs SET stage = ?, status = ?, error = ?, updated_at = ?, finished_at = CASE WHEN ? IN ('done','cancelled') THEN ? ELSE finished_at END WHERE id = ?`,
      stage,
      status,
      opts.error ?? null,
      at,
      status,
      at,
      runId,
    );
  } else if (opts.error !== undefined && opts.error !== cur.error) {
    run(`UPDATE runs SET error = ?, updated_at = ? WHERE id = ?`, opts.error, at, runId);
  }
}

/** ingest가 들어오면 해당 티켓의 실행을 '저장' 단계로 */
export function setRunStage(issueIdentifier: string, stage: Stage) {
  const r = get<{ id: number }>(
    "SELECT id FROM runs WHERE issue_identifier = ? ORDER BY id DESC LIMIT 1",
    issueIdentifier,
  );
  if (r) updateRunStage(r.id, stage);
}

export function activeRuns(): RunRow[] {
  return all<RunRow>("SELECT * FROM runs WHERE status IN ('active','blocked') AND issue_id IS NOT NULL");
}

export function recentRuns(limit = 20) {
  const runs = all<RunRow & { topic_name: string | null }>(
    `SELECT runs.*, topics.name AS topic_name FROM runs LEFT JOIN topics ON topics.id = runs.topic_id ORDER BY runs.id DESC LIMIT ?`,
    limit,
  );
  return runs.map((r) => ({
    ...r,
    log: all<{ stage: string; at: string }>("SELECT stage, at FROM run_stage_log WHERE run_id = ? ORDER BY at", r.id),
  }));
}

/** 최근 7일 에이전트 실행 수 (구독·재검수·관계 해석 모두) */
export function weeklyRunCount(): number {
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();
  return get<{ n: number }>("SELECT COUNT(*) AS n FROM runs WHERE started_at >= ? AND issue_id IS NOT NULL", since)?.n ?? 0;
}

export function weeklyRunCap(): number {
  const n = Number(process.env.WEEKLY_RUN_CAP ?? 5);
  return Number.isFinite(n) && n > 0 ? n : 5;
}

export function capStatus() {
  const used = weeklyRunCount();
  const cap = weeklyRunCap();
  return { used, cap, remaining: Math.max(0, cap - used) };
}
