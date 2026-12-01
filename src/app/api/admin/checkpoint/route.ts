import { handle, ok } from "@/lib/api";
import { db } from "@/lib/db";

/** 관리용: WAL 내용을 본 DB 파일로 옮긴다 (외부 도구가 WAL 파일을 건드렸을 때 복구용) */
export async function POST() {
  return handle(() => {
    const r = db().prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
    return ok({ ok: true, result: r });
  });
}
