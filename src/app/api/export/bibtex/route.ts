import { connection } from "next/server";
import { handle } from "@/lib/api";
import { toBibtex } from "@/lib/bibtex";

/** BibTeX 내보내기: ?topic=<id>&watching=1 */
export async function GET(req: Request) {
  await connection();
  return handle(() => {
    const q = new URL(req.url).searchParams;
    const topic = q.get("topic") || null;
    const body = toBibtex({ topic, watching: q.get("watching") === "1" });
    return new Response(body + "\n", {
      headers: {
        "Content-Type": "application/x-bibtex; charset=utf-8",
        "Content-Disposition": `attachment; filename="paper-express${topic ? `-${topic}` : ""}.bib"`,
      },
    });
  });
}
