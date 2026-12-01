import { checkIngestToken, fail, handle, ok, readJson } from "@/lib/api";
import { applySummaries } from "@/lib/ingest";
import { formatZodError, SummariesSchema } from "@/lib/ingest-schema";

/** 에이전트(Summarizer) → 승인 논문 요약 저장 */
export async function POST(req: Request) {
  return handle(async () => {
    const denied = checkIngestToken(req);
    if (denied) return denied;
    const parsed = SummariesSchema.safeParse(await readJson(req));
    if (!parsed.success) return fail("형식 오류 — errors의 path·message대로 고쳐서 다시 보내세요", 400, { errors: formatZodError(parsed.error) });
    const res = applySummaries(parsed.data);
    if (res.saved.length === 0) return fail("판정이 저장되지 않은 논문입니다. arXiv ID를 확인하세요", 404, { missing: res.missing });
    return ok({ ok: true, ...res });
  });
}
