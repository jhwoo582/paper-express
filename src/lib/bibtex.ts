/** 지도에 오른 논문을 BibTeX로 (Zotero·LaTeX에 바로 가져가기) */
import { all, json } from "./db";

type Row = { id: string; title: string; authors: string | null; year: number | null; pub_date: string | null; venue: string | null; venue_status: string; code_url: string | null };

const esc = (s: string) => s.replace(/([&%$#_])/g, "\\$1").replace(/[{}]/g, "");

export function toBibtex(opts: { topic?: string | null; watching?: boolean } = {}) {
  const verdicts = opts.watching ? "('approved','watching')" : "('approved')";
  const rows = all<Row>(
    `SELECT DISTINCT p.id, p.title, p.authors, p.year, p.pub_date, p.venue, p.venue_status, p.code_url
       FROM papers p LEFT JOIN paper_topics pt ON pt.paper_id = p.id
      WHERE p.verdict IN ${verdicts} AND (? IS NULL OR pt.topic_id = ?)
      ORDER BY p.pub_date`,
    opts.topic ?? null,
    opts.topic ?? null,
  );
  const used = new Set<string>();
  return rows
    .map((r) => {
      const authors = json<string[]>(r.authors, []);
      const year = r.year ?? (r.pub_date ? Number(r.pub_date.slice(0, 4)) : null);
      const last = (authors[0] ?? "anon").split(/\s+/).pop()!.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "") || "anon";
      const word = r.title.toLowerCase().split(/[^a-z0-9]+/).find((w) => w.length > 3) ?? "paper";
      let key = `${last}${year ?? ""}${word}`;
      while (used.has(key)) key += "x";
      used.add(key);
      const accepted = r.venue_status === "accepted" && r.venue;
      const fields = [
        `  title = {${esc(r.title)}}`,
        authors.length ? `  author = {${authors.map(esc).join(" and ")}}` : null,
        year ? `  year = {${year}}` : null,
        accepted ? `  booktitle = {${esc(r.venue!)}}` : `  note = {arXiv preprint}`,
        `  eprint = {${r.id}}`,
        "  archivePrefix = {arXiv}",
        `  url = {https://arxiv.org/abs/${r.id}}`,
      ].filter(Boolean);
      return `@${accepted ? "inproceedings" : "misc"}{${key},\n${fields.join(",\n")}\n}`;
    })
    .join("\n\n");
}
