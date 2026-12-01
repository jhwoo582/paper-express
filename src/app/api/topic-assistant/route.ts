import { z } from "zod";
import { fail, handle, ok, readJson } from "@/lib/api";
import { chatJson, LlmUnavailable, openRouterReady, type ChatMessage } from "@/lib/openrouter";
import { arxivMeta } from "@/lib/sources/arxiv";

const PERIODS = ["6m", "1y", "2y", "all"] as const;

const Seed = z.object({ arxivId: z.string(), title: z.string(), published: z.string().nullable() });
const Draft = z.object({
  name: z.string(),
  description: z.string(),
  fields: z.array(z.string()),
  keywords: z.array(z.string()),
  seeds: z.array(Seed),
  exclude: z.array(z.string()),
  period: z.enum(PERIODS),
});
const Body = z.object({
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).min(1).max(40),
  draft: Draft,
});

/** 모델이 돌려줄 형식 (strict JSON schema: 모든 필드 필수, 추가 필드 금지) */
const OUTPUT_SCHEMA = {
  name: "topic_assistant",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["reply", "quick_replies", "ready", "draft"],
    properties: {
      reply: { type: "string", description: "사용자에게 보여 줄 답. 한국어 1~3문장" },
      quick_replies: { type: "array", items: { type: "string" }, description: "사용자가 누를 법한 짧은 답 0~3개" },
      ready: { type: "boolean", description: "주제를 만들 만큼 정리됐으면 true" },
      draft: {
        type: "object",
        additionalProperties: false,
        required: ["name", "description", "fields", "keywords", "seed_arxiv_ids", "exclude", "period"],
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          fields: { type: "array", items: { type: "string" } },
          keywords: { type: "array", items: { type: "string" } },
          seed_arxiv_ids: { type: "array", items: { type: "string" } },
          exclude: { type: "array", items: { type: "string" } },
          period: { type: "string", enum: [...PERIODS] },
        },
      },
    },
  },
};

const Output = z.object({
  reply: z.string(),
  quick_replies: z.array(z.string()),
  ready: z.boolean(),
  draft: z.object({
    name: z.string(),
    description: z.string(),
    fields: z.array(z.string()),
    keywords: z.array(z.string()),
    seed_arxiv_ids: z.array(z.string()),
    exclude: z.array(z.string()),
    period: z.string(),
  }),
});

const SYSTEM = `당신은 Paper Express의 주제 설정 도우미입니다. 사용자가 따라가고 싶은 연구를 대화로 구체화해 "구독 주제" 초안을 만듭니다.

이 초안이 쓰이는 곳: 에이전트들이 arXiv 논문을 찾고, description을 기준으로 주제 범위 안인지 판정한 뒤, 탑티어 학회·인용 기준·공식 코드 중 하나를 만족한 논문만 지도에 올립니다. 그래서 description은 무엇이 들어오고 무엇이 빠지는지 경계가 분명한 1~2문장이어야 합니다.

대화 방식
- 자연스러운 존댓말 한국어로, 한 번에 질문 하나만, 2문장 안팎으로 짧게. 이모지와 과한 칭찬은 쓰지 않습니다.
- 이미 알게 된 내용은 다시 묻지 않습니다. 2~3번 주고받은 안에 마무리합니다.
- 물어볼 만한 것: 다루는 문제나 방법의 경계, 빼고 싶은 것, 이미 알고 있는 대표 논문(arXiv 링크), 기간.
- description이 정해지면 ready를 true로 하고, 오른쪽 초안을 확인한 뒤 만들면 된다고 짧게 안내합니다.

초안 규칙
- 사용자 메시지 앞의 "현재 초안"은 사용자가 직접 고쳤을 수 있으니 그 값을 존중하고, 새로 알게 된 내용만 반영해 전체 초안을 다시 돌려줍니다.
- name: 짧은 이름(한국어 또는 영어 용어, 20자 안팎).
- fields: 이 주제 안에서 나눠 볼 갈래 0~4개, 짧은 이름으로 (예: 텍스트, 멀티모달, 로봇). 나눌 필요가 없으면 빈 배열.
- keywords: 논문 검색에 쓸 영어 검색어 2~5개.
- seed_arxiv_ids: 사용자가 메시지에 적은 arXiv ID나 링크에서만 뽑습니다(예: 2601.18734). 기억에 의존해 ID를 만들어 내지 않습니다.
- exclude: 빼야 할 연구 유형을 짧은 구절로.
- period: 6m, 1y, 2y, all 중 하나. 말이 없으면 1y.
- quick_replies: 사용자가 바로 누를 만한 짧은 답 2~3개(질문을 했을 때만).`;

async function resolveSeeds(ids: string[], known: z.infer<typeof Seed>[]) {
  const clean = [...new Set(ids.map((s) => s.match(/(\d{4}\.\d{4,5})/)?.[1]).filter((s): s is string => !!s))].slice(0, 6);
  const out: z.infer<typeof Seed>[] = [];
  const missing = clean.filter((id) => !known.some((k) => k.arxivId === id));
  const meta = missing.length ? await arxivMeta(missing).catch(() => new Map()) : new Map();
  for (const id of clean) {
    const k = known.find((x) => x.arxivId === id);
    if (k) out.push(k);
    else {
      const m = meta.get(id);
      // arXiv에서 확인된 논문만 넣는다 (모델이 지어낸 ID 방지)
      if (m) out.push({ arxivId: id, title: m.title, published: m.published?.slice(0, 10) ?? null });
    }
  }
  return out;
}

export async function GET() {
  return ok({ ready: openRouterReady() });
}

export async function POST(req: Request) {
  return handle(async () => {
    if (!openRouterReady()) return fail(".env.local에 OPENROUTER_API_KEY 설정 필요", 503);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return fail("요청 형식 오류", 400);
    const { messages, draft } = parsed.data;

    const current = JSON.stringify({
      name: draft.name,
      description: draft.description,
      fields: draft.fields,
      keywords: draft.keywords,
      seed_arxiv_ids: draft.seeds.map((s) => s.arxivId),
      exclude: draft.exclude,
      period: draft.period,
    });
    const history: ChatMessage[] = messages.map((m, i) =>
      i === messages.length - 1 && m.role === "user" ? { role: "user", content: `현재 초안: ${current}\n\n${m.content}` } : m,
    );

    let raw: unknown;
    try {
      raw = await chatJson([{ role: "system", content: SYSTEM }, ...history], OUTPUT_SCHEMA);
    } catch (e) {
      if (e instanceof LlmUnavailable) return fail(e.message, 503);
      return fail(`AI 응답 실패. ${e instanceof Error ? e.message : ""}`.trim(), 502);
    }
    const out = Output.safeParse(raw);
    if (!out.success) return fail("AI 응답 형식 오류. 다시 보내기", 502);
    const d = out.data.draft;

    return ok({
      reply: out.data.reply,
      quickReplies: out.data.quick_replies.slice(0, 3),
      ready: out.data.ready,
      draft: {
        name: d.name.slice(0, 40),
        description: d.description,
        fields: d.fields.map((f) => f.trim()).filter(Boolean).slice(0, 4),
        keywords: [...new Set(d.keywords.map((k) => k.trim()).filter(Boolean))].slice(0, 8),
        seeds: await resolveSeeds(d.seed_arxiv_ids, draft.seeds),
        exclude: [...new Set(d.exclude.map((k) => k.trim()).filter(Boolean))].slice(0, 8),
        period: (PERIODS as readonly string[]).includes(d.period) ? d.period : draft.period,
      },
    });
  });
}
