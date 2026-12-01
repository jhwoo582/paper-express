import { applyAudits } from "@/lib/audits";
import { checkIngestToken, fail, handle, ok, readJson } from "@/lib/api";
import { AuditsSchema, formatZodError } from "@/lib/ingest-schema";

/** 에이전트(Digger) → ④ 코드 저장소 감사 저장. 파일·줄은 커밋 고정 raw 파일로 확인 */
export async function POST(req: Request) {
  return handle(async () => {
    const denied = checkIngestToken(req);
    if (denied) return denied;
    const parsed = AuditsSchema.safeParse(await readJson(req));
    if (!parsed.success) {
      return fail("형식 오류 — errors의 path·message대로 고쳐서 다시 보내세요", 400, { errors: formatZodError(parsed.error) });
    }
    return ok({ ok: true, ...(await applyAudits(parsed.data)) });
  });
}
