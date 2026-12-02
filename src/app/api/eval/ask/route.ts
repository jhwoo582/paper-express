import { fail, handle, ok } from "@/lib/api";
import { runAskEval } from "@/lib/eval";
import { openRouterReady } from "@/lib/openrouter";

/** Q&A 채점: 정해 둔 질문에 답하게 하고 출처 대비 채점 (OpenRouter 사용) */
export async function POST() {
  return handle(async () => {
    if (!openRouterReady()) return fail("OPENROUTER_API_KEY가 없어 채점할 수 없습니다 (.env.local)", 409);
    return ok(await runAskEval());
  });
}
