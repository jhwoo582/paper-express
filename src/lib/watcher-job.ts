import { addEvent, setSetting } from "./db";
import { dispatchRereviews } from "./runs";
import { refreshPapers } from "./watch";

/** 전체 Watcher 1회: 사실 확인 → 변화 기록 → (dispatch: true면) 재검수 묶음 티켓 (상한 안에서) */
export async function runWatcher(opts: { dispatch?: boolean } = {}) {
  const rep = await refreshPapers();
  setSetting("watcher:last_run", new Date().toISOString());
  let dispatched: Awaited<ReturnType<typeof dispatchRereviews>> = null;
  if (opts.dispatch === true) {
    try {
      dispatched = await dispatchRereviews();
    } catch (e) {
      addEvent(null, "dispatch_failed", `재검수 티켓 생성 실패 — ${String(e).slice(0, 120)}`);
    }
  }
  return {
    checked: rep.checked,
    changes: rep.changes.length,
    details: rep.changes,
    newEdges: rep.newEdges.length,
    errors: rep.errors,
    dispatched,
  };
}
