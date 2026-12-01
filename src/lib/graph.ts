import { all, json } from "./db";
import { clustersFor } from "./insights";

export type GraphNode = {
  id: string;
  title: string;
  shortName: string | null;
  field: string | null;
  date: string | null;
  year: number | null;
  citations: number | null;
  citationSource: string | null;
  basis: string[];
  verdict: string | null;
  venue: string | null;
  venueStatus: string;
  topics: string[];
  read: boolean;
  /** 관심 / 관심 없음 (관심 없음은 지도에서 숨김) */
  feedback?: "like" | "dislike" | null;
  external: boolean;
  /** 미리보기 카드용 한 줄 (요약의 '문제' 또는 반려 사유) */
  blurb: string | null;
  citedByCount?: number;
  /** 방법 묶음 id (지도 해설이 있을 때) */
  cluster?: string | null;
};

export type GraphCluster = { id: string; topic: string; name: string; summary: string };

export type GraphEdge = {
  id: string;
  source: string;
  target: string;
  type: "cites" | "similar" | "neighbor";
  intents?: string[];
  label?: string | null;
  note?: string | null;
  shared?: number;
};

export type GraphOptions = {
  topic?: string | null;
  rejected?: boolean;
  similar?: boolean;
  neighbors?: boolean;
  similarMin?: number;
  neighborLimit?: number;
};

type Row = {
  id: string;
  title: string;
  short_name: string | null;
  field: string | null;
  pub_date: string | null;
  year: number | null;
  citations: number | null;
  citations_source: string | null;
  basis: string;
  verdict: string | null;
  venue: string | null;
  venue_status: string;
  read: number;
  topics: string | null;
  summary: string | null;
  verdict_reason: string | null;
};

export function buildGraph(opts: GraphOptions = {}): { nodes: GraphNode[]; edges: GraphEdge[]; topics: { id: string; name: string }[]; clusters: GraphCluster[] } {
  const similarMin = opts.similarMin ?? 3;
  const rows = all<Row>(
    `SELECT p.*, (SELECT group_concat(topic_id) FROM paper_topics pt WHERE pt.paper_id = p.id) AS topics
       FROM papers p
      WHERE (? IS NULL OR EXISTS (SELECT 1 FROM paper_topics pt WHERE pt.paper_id = p.id AND pt.topic_id = ?))
        AND (? = 1 OR p.verdict = 'approved')`,
    opts.topic ?? null,
    opts.topic ?? null,
    opts.rejected ? 1 : 0,
  );
  const nodes: GraphNode[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    shortName: r.short_name,
    field: r.field,
    date: r.pub_date,
    year: r.year,
    citations: r.citations,
    citationSource: r.citations_source,
    basis: json<string[]>(r.basis, []),
    verdict: r.verdict,
    venue: r.venue,
    venueStatus: r.venue_status,
    topics: r.topics ? r.topics.split(",") : [],
    read: r.read === 1,
    feedback: (r as unknown as { feedback?: "like" | "dislike" | null }).feedback ?? null,
    external: false,
    blurb: json<{ problem?: string } | null>(r.summary, null)?.problem ?? r.verdict_reason,
  }));
  const ids = new Set(nodes.map((n) => n.id));
  const inSet = (id: string) => ids.has(id);

  const edges: GraphEdge[] = all<{ source: string; target: string; intents: string | null; label: string | null; note: string | null }>(
    "SELECT source, target, intents, label, note FROM edges WHERE type = 'cites'",
  )
    .filter((e) => inSet(e.source) && inSet(e.target))
    .map((e) => ({
      id: `c:${e.source}>${e.target}`,
      source: e.source,
      target: e.target,
      type: "cites",
      intents: json<string[]>(e.intents, []),
      label: e.label,
      note: e.note,
    }));

  if (opts.similar) {
    const cited = new Set(edges.flatMap((e) => [`${e.source}|${e.target}`, `${e.target}|${e.source}`]));
    const pairs = all<{ a: string; b: string; shared: number }>(
      `SELECT r1.citing_id AS a, r2.citing_id AS b, COUNT(*) AS shared
         FROM refs r1 JOIN refs r2 ON r1.ref_key = r2.ref_key AND r1.citing_id < r2.citing_id
        GROUP BY a, b HAVING shared >= ?`,
      similarMin,
    );
    for (const p of pairs) {
      if (!inSet(p.a) || !inSet(p.b) || cited.has(`${p.a}|${p.b}`)) continue;
      edges.push({ id: `s:${p.a}~${p.b}`, source: p.a, target: p.b, type: "similar", shared: p.shared });
    }
  }

  if (opts.neighbors && nodes.length > 0) {
    const idList = [...ids];
    const ph = idList.map(() => "?").join(",");
    const hits = all<{ ref_key: string; ref_title: string | null; ref_year: number | null; ref_arxiv: string | null; n: number; citers: string }>(
      `SELECT ref_key, MAX(ref_title) AS ref_title, MAX(ref_year) AS ref_year, MAX(ref_arxiv) AS ref_arxiv, COUNT(*) AS n, group_concat(citing_id) AS citers
         FROM refs
        WHERE citing_id IN (${ph})
          AND ref_key NOT IN (SELECT s2_id FROM papers WHERE s2_id IS NOT NULL)
          AND (ref_arxiv IS NULL OR ref_arxiv NOT IN (SELECT arxiv_id FROM papers WHERE arxiv_id IS NOT NULL))
        GROUP BY ref_key HAVING n >= ?
        ORDER BY n DESC, ref_year DESC LIMIT ?`,
      ...idList,
      // 지도 논문의 30% 이상(최소 2편)이 함께 인용한 원조 논문만
      Math.max(2, Math.ceil(idList.length * 0.3)),
      opts.neighborLimit ?? 5,
    );
    for (const h of hits) {
      const id = `ext:${h.ref_key}`;
      nodes.push({
        id,
        title: h.ref_title ?? "(제목 없음)",
        shortName: null,
        field: null,
        date: h.ref_year ? `${h.ref_year}-06-01` : null,
        year: h.ref_year,
        citations: null,
        citationSource: null,
        basis: [],
        verdict: null,
        venue: null,
        venueStatus: "preprint",
        topics: [],
        read: false,
        external: true,
        blurb: null,
        citedByCount: h.n,
      });
      for (const c of h.citers.split(",")) {
        edges.push({ id: `n:${c}>${id}`, source: c, target: id, type: "neighbor" });
      }
    }
  }

  // 방법 묶음: 한 논문이 여러 주제에 있으면 먼저 나온 묶음 하나만
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const clusters: GraphCluster[] = [];
  for (const c of clustersFor(opts.topic ?? null)) {
    const members = c.paperIds.map((id) => byId.get(id)).filter((n): n is GraphNode => !!n && !n.cluster);
    if (members.length === 0) continue;
    for (const n of members) n.cluster = c.id;
    clusters.push({ id: c.id, topic: c.topic, name: c.name, summary: c.summary });
  }

  const topics = all<{ id: string; name: string }>("SELECT id, name FROM topics ORDER BY created_at");
  return { nodes, edges, topics, clusters };
}
