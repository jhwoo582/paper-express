import { connection } from "next/server";
import { fail, handle, ok, readJson } from "@/lib/api";
import { get } from "@/lib/db";
import { getCriteria } from "@/lib/criteria";
import { LABELS, labelTasks, saveLabel, type Label } from "@/lib/eval";

/** 라벨링할 논문 (CEO 판정은 숨김) */
export async function GET() {
  await connection();
  return handle(() => ok({ tasks: labelTasks(), criteria: getCriteria() }));
}

/** { paperId, label: meets | not_meets | out_of_scope | null, criteria?: ("A"|"B"|"C")[], note? } */
export async function POST(req: Request) {
  return handle(async () => {
    const b = ((await readJson(req)) ?? {}) as { paperId?: string; label?: string | null; criteria?: unknown; note?: unknown };
    if (!b.paperId || !get("SELECT 1 FROM papers WHERE id = ?", b.paperId)) return fail("논문 없음", 404);
    if (b.label !== null && !LABELS.includes(b.label as Label)) return fail("label: meets | not_meets | out_of_scope | null");
    if (b.label === "meets" && !(Array.isArray(b.criteria) && b.criteria.length)) return fail("통과로 매기려면 충족한 기준(A·B·C)을 하나 이상 골라 주세요");
    saveLabel(b.paperId, (b.label as Label) ?? null, Array.isArray(b.criteria) ? b.criteria.map(String) : [], typeof b.note === "string" ? b.note.slice(0, 500) : null);
    return ok({ ok: true });
  });
}
