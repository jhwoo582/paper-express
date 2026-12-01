import { fail, handle, ok } from "@/lib/api";
import { macNotify, notifySupported } from "@/lib/notify";

/** 알림이 실제로 뜨는지 확인 */
export async function POST() {
  return handle(async () => {
    if (!notifySupported()) return fail("바탕화면 알림은 macOS에서만 지원합니다");
    await macNotify("Paper Express", "알림이 이렇게 뜹니다. 억셉이 확인되면 바로 알려 드립니다", "알림 시험");
    return ok({ ok: true });
  });
}
