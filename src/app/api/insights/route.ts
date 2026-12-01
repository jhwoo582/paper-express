import { connection } from "next/server";
import { fail, handle, ok, readJson } from "@/lib/api";
import { dispatchInsight } from "@/lib/insights";
import { insightView } from "@/lib/views";

/** 주제의 최신 지도 해설 */
export async function GET(req: Request) {
  await connection();
  return handle(() => {
    const topic = new URL(req.url).searchParams.get("topic");
    if (!topic) return fail("topic 필요");
    return ok(insightView(topic));
  });
}

/** ⑤ 지도 해설 티켓을 Summarizer에게 */
export async function POST(req: Request) {
  return handle(async () => {
    const body = ((await readJson(req)) ?? {}) as { topic?: string };
    if (!body.topic) return fail("topic 필요");
    return ok({ ok: true, ...(await dispatchInsight(body.topic)) }, 201);
  });
}
