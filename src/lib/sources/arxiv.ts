import { politeFetch } from "./http";

export type ArxivMeta = {
  arxivId: string;
  version: number;
  title: string;
  published: string | null;
  comment: string | null;
  journalRef: string | null;
};

const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

function tag(entry: string, name: string): string | null {
  const m = entry.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : null;
}

export function parseArxivFeed(xml: string): ArxivMeta[] {
  const entries = xml.split("<entry>").slice(1).map((e) => e.split("</entry>")[0]);
  const out: ArxivMeta[] = [];
  for (const e of entries) {
    const id = tag(e, "id");
    const m = id?.match(/abs\/(\d{4}\.\d{4,5})v(\d+)/);
    if (!m) continue;
    out.push({
      arxivId: m[1],
      version: Number(m[2]),
      title: tag(e, "title") ?? "",
      published: tag(e, "published"),
      comment: tag(e, "arxiv:comment"),
      journalRef: tag(e, "arxiv:journal_ref"),
    });
  }
  return out;
}

/** arXiv API는 요청 간 3초 간격을 권장 */
export async function arxivMeta(ids: string[]): Promise<Map<string, ArxivMeta>> {
  const map = new Map<string, ArxivMeta>();
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const res = await politeFetch(
      `https://export.arxiv.org/api/query?id_list=${chunk.join(",")}&max_results=${chunk.length}`,
      { source: "arxiv", minGapMs: 3100 },
    );
    if (!res.ok) throw new Error(`arXiv API ${res.status}`);
    for (const m of parseArxivFeed(await res.text())) map.set(m.arxivId, m);
  }
  return map;
}
