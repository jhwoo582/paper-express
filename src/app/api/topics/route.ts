import { connection } from "next/server";
import { z } from "zod";
import { fail, handle, ok, readJson } from "@/lib/api";
import { get, run } from "@/lib/db";
import { topicsView } from "@/lib/views";
import { formatZodError } from "@/lib/ingest-schema";

export async function GET() {
  await connection();
  return handle(() => {
    return ok(topicsView());
  });
}

const lines = z.union([z.array(z.string()), z.string()]).transform((v) =>
  (Array.isArray(v) ? v : v.split("\n")).map((s) => s.trim()).filter(Boolean),
);

const TopicSchema = z.object({
  id: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{2,40}$/, "ID는 영문 소문자·숫자·하이픈 2~40자"),
  name: z.string().trim().min(2, "이름을 입력하세요"),
  definition: z.string().trim().min(10, "주제 정의를 한두 문장으로 적어 주세요"),
  include_criteria: z.string().trim().optional(),
  exclude_criteria: z.string().trim().optional(),
  seed_papers: lines.optional(),
  keywords: lines.optional(),
  fields: z.array(z.string()).optional(),
  since: z.string().trim().optional(),
});

export async function POST(req: Request) {
  return handle(async () => {
    const parsed = TopicSchema.safeParse(await readJson(req));
    if (!parsed.success) return fail("입력 확인", 400, { errors: formatZodError(parsed.error) });
    const t = parsed.data;
    if (get("SELECT 1 FROM topics WHERE id = ?", t.id)) return fail(`이미 있는 ID: ${t.id}`, 409);
    run(
      `INSERT INTO topics (id, name, definition, include_criteria, exclude_criteria, seed_papers, keywords, fields, since) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      t.id,
      t.name,
      t.definition,
      t.include_criteria || null,
      t.exclude_criteria || null,
      JSON.stringify(t.seed_papers ?? []),
      JSON.stringify(t.keywords ?? []),
      JSON.stringify(t.fields ?? []),
      t.since || null,
    );
    return ok({ ok: true, id: t.id }, 201);
  });
}
