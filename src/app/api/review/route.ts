import { connection } from "next/server";
import { fail, handle, ok, readJson } from "@/lib/api";
import { decide, reviewHistory, reviewQueue } from "@/lib/review";

/** 사람 검토 대기열: 가드레일이 걸러 낸 논문 */
export async function GET() {
  await connection();
  return handle(() => ok({ items: reviewQueue(), history: reviewHistory() }));
}

/** 결정: { paperId, decision: "approve" | "keep", note? } */
export async function POST(req: Request) {
  return handle(async () => {
    const b = ((await readJson(req)) ?? {}) as { paperId?: string; decision?: string; note?: string };
    if (!b.paperId) return fail("paperId 필요");
    if (b.decision !== "approve" && b.decision !== "keep") return fail("decision: approve | keep");
    return ok(decide(b.paperId, b.decision, typeof b.note === "string" ? b.note.slice(0, 500) : undefined));
  });
}
