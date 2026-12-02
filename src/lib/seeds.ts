/**
 * 출발 논문 확인: arXiv ID → 제목·날짜.
 * 이미 DB에 있는 논문은 DB에서 바로 쓰고, 없는 것만 arXiv에 묻는다.
 * (arXiv API가 막혀도 아는 논문은 시드로 넣을 수 있게. 모르는 ID는 지어낸 것일 수 있어 넣지 않는다)
 */
import { all } from "./db";
import { arxivMeta } from "./sources/arxiv";

export type SeedMeta = { arxivId: string; title: string; published: string | null };

export async function lookupSeeds(ids: string[]): Promise<{ found: Map<string, SeedMeta>; error: string | null }> {
  const found = new Map<string, SeedMeta>();
  if (!ids.length) return { found, error: null };
  const rows = all<{ id: string; title: string; pub_date: string | null }>(
    `SELECT COALESCE(arxiv_id, id) AS id, title, pub_date FROM papers WHERE COALESCE(arxiv_id, id) IN (${ids.map(() => "?").join(",")})`,
    ...ids,
  );
  for (const r of rows) found.set(r.id, { arxivId: r.id, title: r.title, published: r.pub_date?.slice(0, 10) ?? null });
  const missing = ids.filter((id) => !found.has(id));
  if (!missing.length) return { found, error: null };
  try {
    const meta = await arxivMeta(missing);
    for (const [id, m] of meta) found.set(id, { arxivId: id, title: m.title, published: m.published?.slice(0, 10) ?? null });
    return { found, error: null };
  } catch (e) {
    return { found, error: e instanceof Error ? e.message : String(e) };
  }
}
