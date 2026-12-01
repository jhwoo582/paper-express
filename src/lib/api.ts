import { GuardError } from "./runs";
import { IngestError } from "./ingest";

export function ok(data: unknown, status = 200) {
  return Response.json(data, { status });
}

export function fail(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return Response.json({ ok: false, error: message, ...extra }, { status });
}

/** 라우트 공통 오류 처리: 예상된 오류는 400/409, 나머지는 500 */
export async function handle(fn: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof IngestError) return fail(e.message, 400, { errors: e.errors });
    if (e instanceof GuardError) return fail(e.message, 409);
    console.error(e);
    return fail(e instanceof Error ? e.message : String(e), 500);
  }
}

export function checkIngestToken(req: Request): Response | null {
  const want = process.env.INGEST_TOKEN;
  if (!want) return null;
  if (req.headers.get("x-ingest-token") !== want) {
    return fail("X-Ingest-Token 헤더가 없거나 틀립니다 (티켓 본문의 저장 명령을 그대로 쓰세요)", 401);
  }
  return null;
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new IngestErrorLike();
  }
}

class IngestErrorLike extends IngestError {
  constructor() {
    super("JSON 파싱 실패", [{ path: "(body)", message: "요청 본문이 올바른 JSON이 아닙니다" }]);
  }
}
