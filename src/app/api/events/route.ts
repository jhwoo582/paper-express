import { connection } from "next/server";
import { handle, ok, readJson } from "@/lib/api";
import { run } from "@/lib/db";
import { eventsView } from "@/lib/views";

/** 소식 피드. 읽음 표시한 논문의 소식을 위로 */
export async function GET(req: Request) {
  await connection();
  return handle(() => {
    const q = new URL(req.url).searchParams;
    return ok(eventsView({ pub: q.get("scope") === "public", limit: Number(q.get("limit") ?? 60) }));
  });
}

/** 확인 처리: { ids?: number[] } 없으면 전부 */
export async function POST(req: Request) {
  return handle(async () => {
    const body = ((await readJson(req)) ?? {}) as { ids?: number[] };
    if (body.ids?.length) {
      run(`UPDATE events SET seen = 1 WHERE id IN (${body.ids.map(() => "?").join(",")})`, ...body.ids);
    } else {
      run("UPDATE events SET seen = 1");
    }
    return ok({ ok: true });
  });
}
