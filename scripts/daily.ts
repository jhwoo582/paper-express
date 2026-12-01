/** 오늘치 실행을 지금 바로: Watcher + 주제마다 새 논문 찾기 (오늘 이미 했어도 다시) */
import "./env";
import { runDaily } from "../src/lib/daily";

runDaily({ force: true, search: true, dispatch: process.env.AUTO_DISPATCH === "1" })
  .then((r) => console.log(r))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
