import { fail, handle, ok, readJson } from "@/lib/api";
import { faithfulnessTodo, judgeFaithfulness } from "@/lib/eval";
import { openRouterReady } from "@/lib/openrouter";

/** 요약 충실성 채점: 아직 안 했거나 요약이 바뀐 것만. { limit? } (OpenRouter 사용) */
export async function POST(req: Request) {
  return handle(async () => {
    if (!openRouterReady()) return fail("OPENROUTER_API_KEY가 없어 채점할 수 없습니다 (.env.local)", 409);
    const b = ((await readJson(req)) ?? {}) as { limit?: number };
    const todo = faithfulnessTodo().slice(0, Math.min(20, Math.max(1, Number(b.limit ?? 10))));
    const results: { id: string; supported?: number; total?: number; error?: string }[] = [];
    for (const id of todo) {
      try {
        results.push({ id, ...(await judgeFaithfulness(id)) });
      } catch (e) {
        results.push({ id, error: e instanceof Error ? e.message : String(e) });
      }
    }
    return ok({ judged: results.filter((r) => !r.error).length, remaining: faithfulnessTodo().length, results });
  });
}
