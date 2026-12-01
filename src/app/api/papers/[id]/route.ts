import { connection } from "next/server";
import { fail, handle, ok, readJson } from "@/lib/api";
import { get, run } from "@/lib/db";
import { paperView } from "@/lib/views";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  await connection();
  return handle(async () => {
    const { id } = await ctx.params;
    const view = paperView(id);
    return view ? ok(view) : fail("논문 없음", 404);
  });
}

/** 읽음 표시, 관심 / 관심 없음 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    const body = (await readJson(req)) as { read?: boolean; feedback?: "like" | "dislike" | null };
    if (body.read === undefined && body.feedback === undefined) return fail("read 또는 feedback 필요");
    if (body.read !== undefined && typeof body.read !== "boolean") return fail("read: boolean 필요");
    if (body.feedback !== undefined && body.feedback !== null && body.feedback !== "like" && body.feedback !== "dislike") return fail("feedback: like / dislike / null");
    if (!get("SELECT 1 FROM papers WHERE id = ?", id)) return fail("논문 없음", 404);
    if (body.read !== undefined) run("UPDATE papers SET read = ? WHERE id = ?", body.read ? 1 : 0, id);
    if (body.feedback !== undefined) run("UPDATE papers SET feedback = ? WHERE id = ?", body.feedback, id);
    return ok({ ok: true, ...body });
  });
}
