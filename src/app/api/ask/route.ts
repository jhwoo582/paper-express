import { fail, handle, readJson } from "@/lib/api";
import { answer, kindLabel } from "@/lib/ask";
import { openRouterReady } from "@/lib/openrouter";

type Msg = { role: "user" | "assistant"; content: string };

/**
 * 인용 기반 Q&A. { messages: {role, content}[] } → text/event-stream
 *   event: sources  data: 출처 목록
 *   data: {"t": "글자"}  답변 조각
 *   event: done / event: error
 */
export async function POST(req: Request) {
  const b = ((await readJson(req).catch(() => null)) ?? {}) as { messages?: Msg[] };
  const messages = (Array.isArray(b.messages) ? b.messages : [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  if (!messages.length || messages[messages.length - 1].role !== "user") return handle(() => fail("마지막 메시지는 질문이어야 합니다"));
  if (!openRouterReady()) return handle(() => fail("OPENROUTER_API_KEY가 없어 답할 수 없습니다 (.env.local)", 409));

  const { sources, stream } = answer(messages, { signal: req.signal });
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(ctrl) {
      const send = (event: string | null, data: unknown) =>
        ctrl.enqueue(enc.encode(`${event ? `event: ${event}\n` : ""}data: ${JSON.stringify(data)}\n\n`));
      send(
        "sources",
        sources.map((s) => ({ n: s.n, id: s.id, paperId: s.paperId, topicId: s.topicId, name: s.name, kind: kindLabel(s.kind), status: s.status, text: s.text.slice(0, 600) })),
      );
      try {
        for await (const t of stream) send(null, { t });
        send("done", {});
      } catch (e) {
        if (!req.signal.aborted) send("error", { message: e instanceof Error ? e.message : String(e) });
      } finally {
        ctrl.close();
      }
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
