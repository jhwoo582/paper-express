import { politeFetch } from "./http";

const BASE = "https://api.semanticscholar.org/graph/v1";

export type S2Paper = {
  paperId: string;
  externalIds?: { ArXiv?: string; DOI?: string; DBLP?: string } | null;
  title: string;
  abstract?: string | null;
  year?: number | null;
  publicationDate?: string | null;
  venue?: string | null;
  publicationVenue?: { name?: string; alternate_names?: string[]; type?: string } | null;
  journal?: { name?: string } | null;
  citationCount?: number | null;
  authors?: { name: string }[];
};

export type S2Ref = {
  contexts: string[];
  intents: string[];
  isInfluential: boolean;
  citedPaper: {
    paperId: string | null;
    externalIds?: { ArXiv?: string } | null;
    title?: string | null;
    year?: number | null;
  } | null;
};

function opts(init?: RequestInit) {
  const key = process.env.S2_API_KEY;
  return {
    source: "s2",
    minGapMs: key ? 1100 : 3000,
    retries: key ? 5 : 7,
    init: { ...init, headers: { ...(key ? { "x-api-key": key } : {}), ...(init?.headers ?? {}) } },
  };
}

const PAPER_FIELDS =
  "paperId,externalIds,title,abstract,year,publicationDate,venue,publicationVenue,journal,citationCount,authors.name";

/** arXiv ID 여러 개를 한 번에 조회 (최대 500). 못 찾은 항목은 null */
export async function s2Batch(arxivIds: string[]): Promise<(S2Paper | null)[]> {
  const out: (S2Paper | null)[] = [];
  for (let i = 0; i < arxivIds.length; i += 400) {
    const chunk = arxivIds.slice(i, i + 400);
    const res = await politeFetch(
      `${BASE}/paper/batch?fields=${PAPER_FIELDS}`,
      opts({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: chunk.map((a) => `ARXIV:${a}`) }),
      }),
    );
    if (!res.ok) throw new Error(`Semantic Scholar batch ${res.status}: ${(await res.text()).slice(0, 200)}`);
    out.push(...((await res.json()) as (S2Paper | null)[]));
  }
  return out;
}

export async function s2References(arxivId: string): Promise<S2Ref[]> {
  const res = await politeFetch(
    `${BASE}/paper/ARXIV:${arxivId}/references?fields=contexts,intents,isInfluential,paperId,externalIds,title,year&limit=1000`,
    opts(),
  );
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Semantic Scholar references ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { data?: S2Ref[] };
  return body.data ?? [];
}

export async function s2Citations(arxivId: string): Promise<{ citationCount: number | null; paperId: string | null }> {
  // 에이전트가 기다리는 호출이라 재시도를 짧게 (최대 약 15초)
  const res = await politeFetch(`${BASE}/paper/ARXIV:${arxivId}?fields=paperId,citationCount`, { ...opts(), source: "s2-lookup", retries: 3 });
  if (res.status === 429) throw new Error("Semantic Scholar 요청 한도 초과(429) — 잠시 뒤 다시 시도하거나 S2_API_KEY를 설정하세요");
  if (res.status === 404) return { citationCount: null, paperId: null };
  if (!res.ok) throw new Error(`Semantic Scholar ${res.status}`);
  const b = (await res.json()) as { paperId: string; citationCount: number };
  return { citationCount: b.citationCount ?? null, paperId: b.paperId };
}

export function s2PaperUrl(arxivId: string) {
  return `https://www.semanticscholar.org/arxiv/${arxivId}`;
}

/** S2가 주는 venue 관련 문자열을 한데 모은다 (억셉 판별 입력) */
export function s2VenueText(p: S2Paper): string {
  return [p.venue, p.publicationVenue?.name, p.journal?.name]
    .filter((s): s is string => !!s && !/arxiv/i.test(s))
    .join(" | ");
}
