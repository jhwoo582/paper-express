import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS papers (
  id TEXT PRIMARY KEY,                 -- arXiv ID (버전 없음)
  arxiv_id TEXT UNIQUE,
  s2_id TEXT,
  doi TEXT,
  title TEXT NOT NULL,
  short_name TEXT,
  authors TEXT,                        -- JSON string[]
  affiliations TEXT,                   -- JSON string[]
  abstract TEXT,
  pub_date TEXT,
  year INTEGER,
  field TEXT,
  venue TEXT,
  venue_status TEXT NOT NULL DEFAULT 'preprint',  -- preprint | candidate | accepted
  venue_evidence TEXT,
  venue_hint TEXT,                     -- 코드가 감지한 억셉 단서 (JSON)
  s2_venue TEXT,
  citations INTEGER,
  citations_source TEXT,
  citations_checked_at TEXT,
  arxiv_version INTEGER,
  arxiv_comment TEXT,
  code_url TEXT,
  summary TEXT,                        -- JSON {problem, method, result}
  figure_url TEXT,
  figure_caption TEXT,
  basis TEXT NOT NULL DEFAULT '[]',    -- JSON ("A"|"B"|"C")[]
  verdict TEXT,
  verdict_reason TEXT,
  score INTEGER,
  issue TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  feedback TEXT,                       -- like | dislike (관심 표시)
  enriched_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  definition TEXT NOT NULL,
  include_criteria TEXT,
  exclude_criteria TEXT,
  seed_papers TEXT,                    -- JSON string[]
  keywords TEXT,                       -- JSON string[]
  fields TEXT,                         -- JSON string[]
  since TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_run_at TEXT
);

CREATE TABLE IF NOT EXISTS paper_topics (
  paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  PRIMARY KEY (paper_id, topic_id)
);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  topic_id TEXT,
  kind TEXT NOT NULL,                  -- review | rereview
  verdict TEXT NOT NULL,
  criteria TEXT NOT NULL,              -- JSON
  score INTEGER,
  reason TEXT,
  issue TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Semantic Scholar 참고문헌 원본. 인용 엣지·유사 관계·이웃 논문의 재료
CREATE TABLE IF NOT EXISTS refs (
  citing_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  ref_key TEXT NOT NULL,               -- S2 paperId
  ref_arxiv TEXT,
  ref_title TEXT,
  ref_year INTEGER,
  contexts TEXT,                       -- JSON string[]
  intents TEXT,                        -- JSON string[]
  influential INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (citing_id, ref_key)
);

CREATE TABLE IF NOT EXISTS edges (
  source TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  target TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'cites',
  contexts TEXT,
  intents TEXT,
  influential INTEGER NOT NULL DEFAULT 0,
  label TEXT,                          -- ② 관계 해석: extends | baseline | critique | uses | mention
  note TEXT,
  labeled_issue TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (source, target, type)
);

CREATE TABLE IF NOT EXISTS method_cards (
  paper_id TEXT PRIMARY KEY REFERENCES papers(id) ON DELETE CASCADE,
  data TEXT NOT NULL,                  -- JSON
  source TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id TEXT,
  kind TEXT NOT NULL,                  -- subscribe | rereview | relations | audit | insight
  issue_id TEXT,
  issue_identifier TEXT,
  stage TEXT NOT NULL DEFAULT 'queued',
  status TEXT NOT NULL DEFAULT 'active', -- active | done | blocked | cancelled
  error TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS run_stage_log (
  run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  at TEXT NOT NULL
);

-- Watcher가 판정이 바뀔 수 있는 변화를 발견하면 여기 쌓고, 묶어서 재검수 티켓 1개로 보낸다
CREATE TABLE IF NOT EXISTS rereview_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  criterion TEXT NOT NULL,             -- A | B
  reason TEXT NOT NULL,
  detail TEXT,                         -- JSON
  run_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  paper_id TEXT REFERENCES papers(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT,                         -- JSON
  seen INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- ⑤ 지도 해설: 주제마다 Summarizer가 쓴 방법 묶음·해설·연구 갭 후보 (최신 것을 씀)
CREATE TABLE IF NOT EXISTS insights (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  issue TEXT,
  data TEXT NOT NULL,                  -- JSON {commentary, clusters, gaps}
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ④ 코드 저장소 감사: facts는 코드가 GitHub API로, audit은 Digger가 저장소를 읽고
CREATE TABLE IF NOT EXISTS repo_audits (
  paper_id TEXT PRIMARY KEY REFERENCES papers(id) ON DELETE CASCADE,
  repo TEXT,                           -- owner/name (GitHub가 아니면 NULL)
  facts TEXT,                          -- JSON
  facts_at TEXT,
  audit TEXT,                          -- JSON
  audit_issue TEXT,
  audited_at TEXT
);

-- 가드레일 표시: 인젝션 흔적·근거 불일치. 사람이 기각(dismissed)·확정(confirmed)하거나 사유가 사라지면 cleared
CREATE TABLE IF NOT EXISTS guard_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                  -- injection | claim
  key TEXT NOT NULL,
  severity TEXT NOT NULL,              -- hold | review
  detail TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT,
  UNIQUE (paper_id, kind, key)
);

-- 평가: Q&A 채점 (정해 둔 질문 세트, RAGAS 방식)
CREATE TABLE IF NOT EXISTS eval_ask (
  question TEXT PRIMARY KEY,
  answer TEXT NOT NULL,
  sources TEXT NOT NULL,               -- JSON 출처 id[]
  supported INTEGER NOT NULL,
  total INTEGER NOT NULL,
  relevant INTEGER NOT NULL,           -- 질문에 맞게 답했나 (0/1)
  refused INTEGER NOT NULL,            -- "자료로는 답할 수 없다" 또는 거절 (0/1)
  expect_refusal INTEGER NOT NULL,
  model TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Ask 답변에 대한 사람 피드백 (도움 됨 / 틀림)
CREATE TABLE IF NOT EXISTS ask_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  sources TEXT NOT NULL DEFAULT '[]',  -- JSON 출처 id[]
  rating TEXT NOT NULL,                -- up | down
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 평가: 사람이 직접 매긴 정답 (CEO 판정을 보지 않고)
CREATE TABLE IF NOT EXISTS eval_labels (
  paper_id TEXT PRIMARY KEY REFERENCES papers(id) ON DELETE CASCADE,
  label TEXT NOT NULL,                 -- meets | not_meets | out_of_scope
  criteria TEXT NOT NULL DEFAULT '[]', -- JSON ("A"|"B"|"C")[] 사람이 보기에 충족한 기준
  note TEXT,
  labeled_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 평가: 요약 충실성 (LLM 채점, RAGAS faithfulness 방식)
CREATE TABLE IF NOT EXISTS eval_faithfulness (
  paper_id TEXT PRIMARY KEY REFERENCES papers(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  claims TEXT NOT NULL,                -- JSON {claim, verdict, quote}[]
  supported INTEGER NOT NULL,
  total INTEGER NOT NULL,
  summary_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_refs_key ON refs(ref_key);
CREATE INDEX IF NOT EXISTS idx_refs_arxiv ON refs(ref_arxiv);
CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at);
CREATE INDEX IF NOT EXISTS idx_reviews_paper ON reviews(paper_id);
`;

export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "1";
}

export function dbPath(): string {
  if (process.env.DB_PATH) return path.resolve(process.env.DB_PATH);
  if (isDemoMode()) return path.resolve(process.cwd(), "data", "demo.db");
  // 예전 이름(paper-map.db)으로 쓰던 데이터가 있으면 그대로 이어서 쓴다
  const legacy = path.resolve(process.cwd(), "data", "paper-map.db");
  return fs.existsSync(legacy) ? legacy : path.resolve(process.cwd(), "data", "paper-express.db");
}

const g = globalThis as unknown as { __paperMapDb?: DatabaseSync; __paperMapDbPath?: string };

/** 한 번만 도는 데이터 이전 */
function migrate(d: DatabaseSync) {
  const done = (k: string) => !!d.prepare("SELECT 1 FROM settings WHERE key = ?").get(k);
  // 2026-12-01: 범위 안인데 기준 미달로 '반려'됐던 논문은 '관찰 중'으로 (Watcher가 억셉·인용을 계속 확인)
  // 2026-12-01: 관심 / 관심 없음 표시
  const cols = d.prepare("PRAGMA table_info(papers)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "feedback")) d.exec("ALTER TABLE papers ADD COLUMN feedback TEXT");
  if (!done("migration:watching")) {
    d.exec("UPDATE papers SET verdict = 'watching' WHERE verdict = 'rejected'");
    d.prepare("INSERT INTO settings (key, value) VALUES ('migration:watching', datetime('now'))").run();
  }
}

export function db(): DatabaseSync {
  const p = dbPath();
  if (!g.__paperMapDb || g.__paperMapDbPath !== p) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const d = new DatabaseSync(p);
    d.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    d.exec(SCHEMA);
    migrate(d);
    g.__paperMapDb = d;
    g.__paperMapDbPath = p;
  }
  return g.__paperMapDb;
}

/** 테스트용: 메모리 DB로 교체 */
export function useMemoryDb(): DatabaseSync {
  const d = new DatabaseSync(":memory:");
  d.exec("PRAGMA foreign_keys = ON;");
  d.exec(SCHEMA);
  g.__paperMapDb = d;
  g.__paperMapDbPath = dbPath();
  return d;
}

type Params = SQLInputValue[];

export function all<T>(sql: string, ...params: Params): T[] {
  return db().prepare(sql).all(...params) as T[];
}

export function get<T>(sql: string, ...params: Params): T | undefined {
  return db().prepare(sql).get(...params) as T | undefined;
}

export function run(sql: string, ...params: Params) {
  return db().prepare(sql).run(...params);
}

export function tx<T>(fn: () => T): T {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    d.exec("COMMIT");
    return out;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

export function json<T>(v: unknown, fallback: T): T {
  if (typeof v !== "string" || v === "") return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function getSetting(key: string): string | undefined {
  return get<{ value: string }>("SELECT value FROM settings WHERE key = ?", key)?.value;
}

export function setSetting(key: string, value: string) {
  run(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key,
    value,
  );
}

export function addEvent(
  paperId: string | null,
  type: string,
  title: string,
  detail?: unknown,
) {
  run(
    "INSERT INTO events (paper_id, type, title, detail) VALUES (?, ?, ?, ?)",
    paperId,
    type,
    title,
    detail === undefined ? null : JSON.stringify(detail),
  );
}
