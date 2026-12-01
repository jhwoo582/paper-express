import { checkIngestToken, fail, handle, ok, readJson } from "@/lib/api";
import { applyIngest } from "@/lib/ingest";
import { IngestSchema, formatZodError } from "@/lib/ingest-schema";

/** 에이전트(CEO) → 검수·요약 결과 저장 */
export async function POST(req: Request) {
  return handle(async () => {
    const denied = checkIngestToken(req);
    if (denied) return denied;
    const parsed = IngestSchema.safeParse(await readJson(req));
    if (!parsed.success) {
      return fail("형식 오류 — errors의 path·message대로 고쳐서 다시 보내세요", 400, { errors: formatZodError(parsed.error) });
    }
    const res = applyIngest(parsed.data);
    return ok({ ok: true, ...res, message: `저장 완료: 새 논문 ${res.created.length}편, 갱신 ${res.updated.length}편. 인용 관계·인용수는 웹이 Semantic Scholar로 채웁니다.` });
  });
}
