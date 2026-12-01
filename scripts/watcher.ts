/** Watcher 수동 실행: npm run watcher (-- --dispatch 를 붙이면 재검수 티켓까지 만듦) */
import "./env";
import { runWatcher } from "../src/lib/watcher-job";

runWatcher({ dispatch: process.argv.includes("--dispatch") })
  .then((r) => {
    console.log(`확인 ${r.checked}편, 변화 ${r.changes}건, 새 엣지 ${r.newEdges}개`);
    for (const d of r.details) console.log(`  - ${d.id}: ${d.change.type}`, JSON.stringify(d.change));
    for (const e of r.errors) console.warn(`  ! ${e}`);
    console.log(r.dispatched ? `재검수 티켓 ${r.dispatched.issue} (${r.dispatched.count}건)` : "재검수 티켓 없음");
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
