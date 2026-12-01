/**
 * 데모 스냅샷: data/paper-express.db → data/demo.db (DEMO_MODE=1에서 사용)
 *   npm run snapshot:demo
 *   npm run snapshot:demo -- --as-preprint 2601.20802
 *     지정한 논문을 '프리프린트 + 기준 A 미충족'으로 되돌린 스냅샷을 만든다.
 *     데모에서 Watcher를 돌리면 실제 OpenReview/S2 데이터로 억셉을 감지하는 장면을 보여 줄 수 있다.
 */
import "./env";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const src = fs.existsSync(path.resolve("data/paper-map.db")) ? path.resolve("data/paper-map.db") : path.resolve("data/paper-express.db");
const dst = path.resolve("data/demo.db");
for (const f of [dst, `${dst}-wal`, `${dst}-shm`]) fs.rmSync(f, { force: true });

const db = new DatabaseSync(src);
db.exec(`VACUUM INTO '${dst.replace(/'/g, "''")}'`);
db.close();

const i = process.argv.indexOf("--as-preprint");
if (i > 0) {
  const ids = process.argv.slice(i + 1).filter((a) => !a.startsWith("--"));
  const demo = new DatabaseSync(dst);
  for (const id of ids) {
    const row = demo.prepare("SELECT basis FROM papers WHERE id = ?").get(id) as { basis: string } | undefined;
    if (!row) {
      console.warn(`없음: ${id}`);
      continue;
    }
    const basis = (JSON.parse(row.basis) as string[]).filter((b) => b !== "A");
    demo
      .prepare("UPDATE papers SET venue_status = 'preprint', venue = NULL, venue_evidence = NULL, venue_hint = NULL, basis = ? WHERE id = ?")
      .run(JSON.stringify(basis), id);
    demo.prepare("DELETE FROM events WHERE paper_id = ? AND type IN ('accept_candidate','accept_confirmed')").run(id);
    console.log(`프리프린트로 되돌림: ${id} (근거 ${basis.join(",") || "없음"})`);
  }
  demo.close();
}
console.log(`스냅샷 완료: ${dst}`);
