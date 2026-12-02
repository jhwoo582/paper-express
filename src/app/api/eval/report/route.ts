import { connection } from "next/server";
import { handle } from "@/lib/api";
import { evalReportMarkdown } from "@/lib/eval";

/** 평가 리포트 Markdown 받기 */
export async function GET() {
  await connection();
  return handle(
    () =>
      new Response(evalReportMarkdown(), {
        headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": 'attachment; filename="paper-express-eval.md"' },
      }),
  );
}
