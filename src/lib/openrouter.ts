/** OpenRouter 채팅 호출 (OpenAI 호환 REST). 키·모델은 .env.local */

export class LlmUnavailable extends Error {}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export function openRouterReady() {
  return !!process.env.OPENROUTER_API_KEY;
}

export function openRouterModel() {
  return process.env.OPENROUTER_MODEL || "anthropic/claude-sonnet-5.5";
}

/** JSON schema로 형식을 고정한 응답을 받아 파싱까지 */
export async function chatJson(messages: ChatMessage[], schema: { name: string; schema: Record<string, unknown> }, opts: { maxTokens?: number; model?: string } = {}): Promise<unknown> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new LlmUnavailable("OPENROUTER_API_KEY 미설정 (.env.local)");
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "X-Title": "Paper Express",
    },
    body: JSON.stringify({
      model: opts.model ?? openRouterModel(),
      messages,
      max_tokens: opts.maxTokens ?? 1500,
      response_format: { type: "json_schema", json_schema: { name: schema.name, strict: true, schema: schema.schema } },
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const body = (await res.json().catch(() => ({}))) as {
    choices?: { message?: { content?: string | null }; finish_reason?: string }[];
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${body.error?.message ?? "요청 실패"}`);
  const content = body.choices?.[0]?.message?.content;
  if (!content) throw new Error("OpenRouter 빈 응답");
  // 일부 모델은 ```json 블록으로 감싸서 돌려준다
  const text = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  return JSON.parse(text);
}

/** 스트리밍 채팅: 글자가 오는 대로 내보낸다 (OpenRouter SSE) */
export async function* chatStream(messages: ChatMessage[], opts: { maxTokens?: number; model?: string; signal?: AbortSignal } = {}): AsyncGenerator<string> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new LlmUnavailable("OPENROUTER_API_KEY 미설정 (.env.local)");
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "Paper Express" },
    body: JSON.stringify({ model: opts.model ?? openRouterModel(), messages, max_tokens: opts.maxTokens ?? 1200, stream: true }),
    signal: opts.signal,
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(`OpenRouter ${res.status}: ${body.error?.message ?? "요청 실패"}`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:")) continue; // ": OPENROUTER PROCESSING" 같은 주석은 건너뜀
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const j = JSON.parse(data) as { choices?: { delta?: { content?: string | null } }[]; error?: { message?: string } };
        if (j.error) throw new Error(`OpenRouter: ${j.error.message ?? "스트림 오류"}`);
        const t = j.choices?.[0]?.delta?.content;
        if (t) yield t;
      } catch (e) {
        if (e instanceof Error && e.message.startsWith("OpenRouter")) throw e;
      }
    }
  }
}
