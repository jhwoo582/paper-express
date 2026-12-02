/**
 * 공개 저장소용 데모 데이터.
 *   npm run demo:export   지금 DB → seed/demo.json (논문·판정·인용·해설·코드 감사만, 실행 기록·설정은 빼고)
 *   npm run demo:build    seed/demo.json → data/demo.db  (npm run demo가 먼저 실행)
 * 저장소를 받은 사람은 에이전트 없이 `npm run demo`로 바로 노선도를 볼 수 있다.
 */
import "./env";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const JSON_PATH = path.resolve("seed/demo.json");
const TABLES = ["topics", "papers", "paper_topics", "reviews", "refs", "edges", "method_cards", "insights", "repo_audits", "events", "guard_flags", "eval_labels", "eval_faithfulness", "eval_ask"] as const;
const mode = process.argv[2];

async function main() {
if (mode === "export") {
  const src = ["data/paper-map.db", "data/paper-express.db"].map((p) => path.resolve(p)).find((p) => fs.existsSync(p));
  if (!src) throw new Error("내보낼 DB가 없습니다 (data/paper-express.db)");
  const db = new DatabaseSync(src, { readOnly: true });
  const out: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    let rows = db.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[];
    // 소식은 사람이 보는 것만, 관심 표시·읽음은 개인 기록이라 지움
    if (t === "events") rows = rows.filter((r) => ["accept_confirmed", "new_paper", "insight", "rereview_result", "guard_hold", "human_review"].includes(String(r.type))).map((r) => ({ ...r, seen: 0 }));
    if (t === "papers") rows = rows.map((r) => ({ ...r, read: 0, feedback: null }));
    out[t] = rows;
  }
  db.close();
  fs.writeFileSync(JSON_PATH, JSON.stringify({ exportedAt: new Date().toISOString(), tables: out }));
  console.log(`내보냄: ${JSON_PATH} (${TABLES.map((t) => `${t} ${out[t].length}`).join(", ")})`);
} else if (mode === "build") {
  if (!fs.existsSync(JSON_PATH)) throw new Error("seed/demo.json이 없습니다");
  const dst = path.resolve("data/demo.db");
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  for (const f of [dst, `${dst}-wal`, `${dst}-shm`]) fs.rmSync(f, { force: true });
  // 앱과 같은 스키마로 새 DB를 만든 뒤 채운다
  process.env.DB_PATH = dst;
  const { db } = await import("../src/lib/db");
  const d = db();
  const data = JSON.parse(fs.readFileSync(JSON_PATH, "utf8")) as { tables: Record<string, Record<string, unknown>[]> };
  d.exec("BEGIN");
  for (const t of TABLES) {
    const cols = new Set((d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
    for (const row of data.tables[t] ?? []) {
      const keys = Object.keys(row).filter((k) => cols.has(k));
      d.prepare(`INSERT OR REPLACE INTO ${t} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...(keys.map((k) => row[k]) as never[]));
    }
  }
  d.exec("COMMIT");
  console.log(`데모 DB 만듦: ${dst}`);
} else {
  console.error("사용법: tsx scripts/demo-data.ts export|build");
  process.exit(1);
}
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
