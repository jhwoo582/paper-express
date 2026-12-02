import { connection } from "next/server";
import { handle, ok } from "@/lib/api";
import { evalMetrics } from "@/lib/eval";

/** 평가 지표 전체 */
export async function GET() {
  await connection();
  return handle(() => ok(evalMetrics()));
}
