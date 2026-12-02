import { fail, handle, ok, readJson } from "@/lib/api";
import { run } from "@/lib/db";

/** 답변 피드백: { question, answer, sources: string[], rating: "up" | "down", note? } */
export async function POST(req: Request) {
  return handle(async () => {
    const b = ((await readJson(req)) ?? {}) as { question?: string; answer?: string; sources?: unknown; rating?: string; note?: string };
    if (!b.question || !b.answer) return fail("question, answer 필요");
    if (b.rating !== "up" && b.rating !== "down") return fail("rating: up | down");
    run(
      "INSERT INTO ask_feedback (question, answer, sources, rating, note) VALUES (?, ?, ?, ?, ?)",
      b.question.slice(0, 2000),
      b.answer.slice(0, 8000),
      JSON.stringify(Array.isArray(b.sources) ? b.sources.map(String).slice(0, 20) : []),
      b.rating,
      typeof b.note === "string" ? b.note.slice(0, 500) : null,
    );
    return ok({ ok: true });
  });
}
