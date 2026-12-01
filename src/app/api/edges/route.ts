import { connection } from "next/server";
import { fail, handle, ok } from "@/lib/api";
import { get, json } from "@/lib/db";

export async function GET(req: Request) {
  await connection();
  return handle(() => {
    const q = new URL(req.url).searchParams;
    const e = get<{ contexts: string | null; intents: string | null; label: string | null; note: string | null; labeled_issue: string | null }>(
      "SELECT contexts, intents, label, note, labeled_issue FROM edges WHERE source = ? AND target = ? AND type = 'cites'",
      q.get("source") ?? "",
      q.get("target") ?? "",
    );
    if (!e) return fail("엣지 없음", 404);
    return ok({ ...e, contexts: json(e.contexts, []), intents: json(e.intents, []) });
  });
}
