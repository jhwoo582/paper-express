import { connection } from "next/server";
import { fail, handle, ok } from "@/lib/api";
import { lookupSeeds } from "@/lib/seeds";

/** 주제 추가 화면: arXiv 링크나 ID로 제목 미리 불러오기 */
export async function GET(req: Request) {
  await connection();
  return handle(async () => {
    const raw = new URL(req.url).searchParams.get("q") ?? "";
    const id = raw.match(/(\d{4}\.\d{4,5})/)?.[1];
    if (!id) return fail("arXiv 링크 또는 ID 입력 (예: 2601.18734)");
    const { found, error } = await lookupSeeds([id]);
    const meta = found.get(id);
    if (!meta) return fail(error ? `arXiv 응답 없음 (${error}). 잠시 뒤 다시 시도` : "arXiv에서 찾을 수 없음", error ? 502 : 404);
    return ok(meta);
  });
}
