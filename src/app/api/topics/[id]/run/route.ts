import { connection } from "next/server";
import { fail, handle, ok } from "@/lib/api";
import { get } from "@/lib/db";
import { startTopicRun, topicIssueBody } from "@/lib/runs";

/** "지금 실행": Paperclip CEO에게 목표 티켓 생성 (실행 상한·데모 모드 확인) */
export async function POST(_req: Request, ctx: RouteContext<"/api/topics/[id]/run">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const res = await startTopicRun(id);
    return ok({ ok: true, ...res }, 201);
  });
}

/** 티켓 본문 미리보기 */
export async function GET(_req: Request, ctx: RouteContext<"/api/topics/[id]/run">) {
  await connection();
  return handle(async () => {
    const { id } = await ctx.params;
    const t = get<Parameters<typeof topicIssueBody>[0]>("SELECT * FROM topics WHERE id = ?", id);
    if (!t) return fail("주제 없음", 404);
    return ok({ body: topicIssueBody(t) });
  });
}
