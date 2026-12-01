import { handle, ok } from "@/lib/api";
import { isDemoMode } from "@/lib/db";
import { runWatcher } from "@/lib/watcher-job";

/** Watcher 지금 실행 (코드만 — 사용량 0). dispatch: true면 재검수 티켓까지 */
export async function POST(req: Request) {
  return handle(async () => {
    const body = (await req.json().catch(() => ({}))) as { dispatch?: boolean };
    const r = await runWatcher({ dispatch: body.dispatch === true && !isDemoMode() });
    return ok({ ok: true, ...r });
  });
}
