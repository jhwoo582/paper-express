import { z } from "zod";

/** 흔한 분야 표기만 정해진 이름으로 맞추고, 그 밖은 그대로 둔다 */
export const FIELDS = ["LLM", "Vision·MLLM", "VLA"] as const;
export type Field = (typeof FIELDS)[number];

export function normalizeField(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const s = v.trim();
  if (/vla|vision[-\s]?language[-\s]?action|robot|driving|자율주행|로봇/i.test(s)) return "VLA";
  if (/vision|mllm|multimodal|멀티모달|비전/i.test(s)) return "Vision·MLLM";
  if (/llm|language|언어/i.test(s)) return "LLM";
  return s;
}

/** watching = 범위 안인데 아직 A/B/C를 못 넘은 논문 (대개 갓 나온 프리프린트). Watcher가 계속 보다가 억셉·인용이 잡히면 재검수 */
export const VERDICTS = ["approved", "watching", "rejected", "ranked_out", "out_of_scope"] as const;
export type Verdict = (typeof VERDICTS)[number];

const url = z.url({ message: "http(s) URL이어야 합니다" });

const Criterion = z.object({
  met: z.boolean({ message: "met은 true/false" }),
  evidence: url.nullable().optional(),
  venue: z.string().optional(),
  note: z.string().optional(),
});

const Summary = z.object({
  problem: z.string().min(1),
  method: z.string().min(1),
  result: z.string().min(1),
});

/** 방법론 카드: 주제마다 항목이 다르다 (증류 계열은 teacherInput 등, 그 밖은 자유) */
const MethodCard = z
  .record(z.string().min(1), z.string().min(1))
  .refine((v) => Object.keys(v).length >= 1 && Object.keys(v).length <= 8, "방법론 카드는 항목 1~8개");

export const CandidateSchema = z.object({
  arxivId: z
    .string()
    .trim()
    .transform((s) => s.replace(/^arxiv:/i, "").replace(/v\d+$/, ""))
    .pipe(z.string().regex(/^\d{4}\.\d{4,5}$/, "arXiv ID는 2601.18734 형식")),
  title: z.string().min(1),
  shortName: z.string().optional(),
  // 분야(갈래)는 자유 입력. 흔한 표기(LLM / Vision·MLLM / VLA)만 하나로 맞춘다
  field: z.preprocess(normalizeField, z.string({ message: "field는 분야 이름(문자열)" }).trim().min(1).max(40)),
  verdict: z.enum(VERDICTS, { message: `판정은 ${VERDICTS.join(" / ")} 중 하나` }),
  criteria: z.object({ A: Criterion, B: Criterion, C: Criterion }).partial(),
  score: z.number().int().optional(),
  reason: z.string().min(1, "사유(reason)는 필수"),
  codeUrl: url.nullable().optional(),
  affiliations: z.array(z.string()).optional(),
  summary: Summary.optional(),
  figure: z.object({ url, caption: z.string().min(1) }).optional(),
  methodCard: MethodCard.optional(),
});

export const IngestSchema = z
  .object({
    topic: z.string().min(1),
    paperclipIssue: z.string().regex(/^[A-Z]+-\d+$/, "티켓 번호는 DIG-12 형식"),
    kind: z.enum(["review", "rereview"]).default("review"),
    candidates: z.array(CandidateSchema).min(1).max(20),
  })
  .superRefine((v, ctx) => {
    v.candidates.forEach((c, i) => {
      const p = ["candidates", i];
      if (v.kind === "review") {
        for (const k of ["A", "B", "C"] as const) {
          if (!c.criteria[k]) {
            ctx.addIssue({ code: "custom", path: [...p, "criteria", k], message: `첫 검수에는 기준 ${k} 판정이 필요` });
          }
        }
      } else if (Object.keys(c.criteria).length === 0) {
        ctx.addIssue({ code: "custom", path: [...p, "criteria"], message: "재검수는 다시 판정한 기준을 하나 이상 포함" });
      }
      for (const k of ["A", "B", "C"] as const) {
        const cr = c.criteria[k];
        if (cr?.met && !cr.evidence) {
          ctx.addIssue({ code: "custom", path: [...p, "criteria", k, "evidence"], message: "충족(met=true)이면 근거 링크 필수 (미확인 = 미충족)" });
        }
      }
      if (c.criteria.A?.met && !c.criteria.A.venue) {
        ctx.addIssue({ code: "custom", path: [...p, "criteria", "A", "venue"], message: "A 충족이면 학회명(예: ICML 2026) 필수" });
      }
    });
  });

export type IngestPayload = z.infer<typeof IngestSchema>;

/** Summarizer → 승인 논문 요약 저장 (판정과 따로, 판정 뒤에 도착) */
export const SummariesSchema = z.object({
  paperclipIssue: z.string().regex(/^[A-Z]+-\d+$/, "티켓 번호는 DIG-12 형식"),
  papers: z
    .array(
      z.object({
        arxivId: z
          .string()
          .trim()
          .transform((s) => s.replace(/^arxiv:/i, "").replace(/v\d+$/, ""))
          .pipe(z.string().regex(/^\d{4}\.\d{4,5}$/, "arXiv ID는 2601.18734 형식")),
        summary: Summary,
        figure: z.object({ url, caption: z.string().min(1) }).optional(),
        methodCard: MethodCard.optional(),
      }),
    )
    .min(1)
    .max(10),
});
export type SummariesPayload = z.infer<typeof SummariesSchema>;
export type Candidate = z.infer<typeof CandidateSchema>;



const issueNo = z.string().regex(/^[A-Z]+-\d+$/, "티켓 번호는 DIG-12 형식");
const arxivIdField = z
  .string()
  .trim()
  .transform((s) => s.replace(/^arxiv:/i, "").replace(/v\d+$/, ""))
  .pipe(z.string().regex(/^\d{4}\.\d{4,5}$/, "arXiv ID는 2601.18734 형식"));

/** ④ Digger → 코드 저장소 감사 */
export const AUDIT_STATUS = ["complete", "partial", "inference_only", "empty"] as const;
export const AuditsSchema = z.object({
  paperclipIssue: issueNo,
  audits: z
    .array(
      z.object({
        arxivId: arxivIdField,
        status: z.enum(AUDIT_STATUS, { message: `status는 ${AUDIT_STATUS.join(" / ")} 중 하나` }),
        training: z.boolean({ message: "training은 학습 코드가 있으면 true" }),
        checkpoints: z.array(z.object({ label: z.string().min(1).max(60), url })).max(6).default([]),
        mappings: z
          .array(
            z
              .object({
                component: z.string().min(1).max(40),
                path: z.string().min(1).max(200),
                startLine: z.number().int().min(1),
                endLine: z.number().int().min(1),
                note: z.string().min(1).max(120),
              })
              .refine((m) => m.endLine >= m.startLine, "endLine은 startLine 이상"),
          )
          .max(8),
        note: z.string().min(1).max(200),
      }),
    )
    .min(1)
    .max(10),
});
export type AuditsPayload = z.infer<typeof AuditsSchema>;

/** ⑤ Summarizer → 지도 해설 (방법 묶음 + 해설 + 연구 갭 후보) */
export const InsightSchema = z.object({
  paperclipIssue: issueNo,
  topic: z.string().min(1),
  commentary: z.string().min(20).max(700),
  clusters: z
    .array(
      z.object({
        name: z.string().min(1).max(24, "묶음 이름은 24자 이내"),
        summary: z.string().min(1).max(140),
        paperIds: z.array(arxivIdField).min(1),
      }),
    )
    .min(1)
    .max(6),
  gaps: z
    .array(
      z
        .object({
        title: z.string().min(1).max(70),
        status: z.enum(["open", "covered"], { message: "status는 open(아직 없음) / covered(이미 있음)" }),
        combine: z.array(z.object({ paperId: arxivIdField, element: z.string().min(1).max(80) })).min(2, "갭은 지도 안 논문 2편 이상의 요소를 조합"),
        why: z.string().min(1).max(220),
        queries: z.array(z.string().min(2)).min(2, "선행연구 확인 검색어 2개 이상"),
        closest: z
          .array(z.object({ arxivId: arxivIdField.optional(), title: z.string().min(1), url, differs: z.string().min(1).max(160) }))
          .max(3),
      })
        .refine((g) => g.status === "open" || g.closest.length > 0, "covered면 이미 그 조합을 한 연구를 closest에 1편 이상"),
    )
    .min(1, "검토한 조합을 1개 이상 (이미 있으면 covered로)")
    .max(5),
});
export type InsightPayload = z.infer<typeof InsightSchema>;

export function formatZodError(err: z.ZodError) {
  return err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}
