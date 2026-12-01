import { connection } from "next/server";
import { auditTargets, dispatchAudits } from "@/lib/audits";
import { handle, ok, readJson } from "@/lib/api";

export async function GET() {
  await connection();
  return handle(() => ok({ pending: auditTargets().map((t) => t.id) }));
}

/** ④ 코드 저장소 감사 티켓을 Digger에게. { ids?: string[] } 없으면 아직 감사 안 한 승인 논문 전부 */
export async function POST(req: Request) {
  return handle(async () => {
    const body = ((await readJson(req).catch(() => ({}))) ?? {}) as { ids?: string[] };
    return ok({ ok: true, ...(await dispatchAudits(body.ids)) }, 201);
  });
}
