import { connection } from "next/server";
import { fail, handle, ok } from "@/lib/api";
import { dispatchRereviews, pendingRereviews } from "@/lib/runs";

export async function GET() {
  await connection();
  return handle(() => ok({ pending: pendingRereviews() }));
}

/** 쌓인 재검수를 티켓 1개로 CEO에게 */
export async function POST() {
  return handle(async () => {
    const r = await dispatchRereviews();
    if (!r) return fail("보낼 재검수가 없거나 실행 상한에 걸렸습니다 (소식 피드 확인)", 409);
    return ok({ ok: true, ...r }, 201);
  });
}
