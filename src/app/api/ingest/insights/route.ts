import { checkIngestToken, fail, handle, ok, readJson } from "@/lib/api";
import { formatZodError, InsightSchema } from "@/lib/ingest-schema";
import { applyInsight } from "@/lib/insights";

/** 에이전트(Summarizer) → ⑤ 지도 해설·방법 묶음·연구 갭 저장 */
export async function POST(req: Request) {
  return handle(async () => {
    const denied = checkIngestToken(req);
    if (denied) return denied;
    const parsed = InsightSchema.safeParse(await readJson(req));
    if (!parsed.success) {
      return fail("형식 오류 — errors의 path·message대로 고쳐서 다시 보내세요", 400, { errors: formatZodError(parsed.error) });
    }
    return ok({ ok: true, ...(await applyInsight(parsed.data)) });
  });
}
