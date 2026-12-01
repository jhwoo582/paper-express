import { politeFetch } from "./http";
import { classifyVenue, normalizeTitle } from "./venue";

type OrNote = {
  forum?: string;
  content?: {
    title?: { value?: string };
    venue?: { value?: string };
    venueid?: { value?: string };
  };
};

export type OpenReviewAcceptance = { conf: string; venue: string; year: number | null; evidence: string; venueid: string };

/**
 * 제목이 같은 OpenReview 노트 중 '억셉된' 것을 찾는다.
 * 억셉 논문의 venueid는 학회 그룹(예: ICML.cc/2026/Conference)으로 끝나고,
 * 심사 중·반려·철회는 .../Submission, .../Rejected_Submission, .../Withdrawn_Submission 이다.
 */
export async function openReviewAcceptance(title: string): Promise<OpenReviewAcceptance | null> {
  const res = await politeFetch(
    `https://api2.openreview.net/notes/search?term=${encodeURIComponent(title)}&limit=20`,
    { source: "openreview", minGapMs: 1500 },
  );
  if (!res.ok) throw new Error(`OpenReview ${res.status}`);
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("json")) throw new Error(`OpenReview가 JSON이 아닌 응답(${ct})을 돌려줌`);
  const body = (await res.json()) as { notes?: OrNote[] };
  return pickOpenReviewNote(title, body.notes ?? []);
}

export function pickOpenReviewNote(title: string, notes: OrNote[]): OpenReviewAcceptance | null {
  const want = normalizeTitle(title);
  for (const n of notes) {
    const t = n.content?.title?.value;
    const venue = n.content?.venue?.value ?? "";
    const venueid = n.content?.venueid?.value ?? "";
    if (!t || normalizeTitle(t) !== want || !n.forum) continue;
    if (!/\/Conference$/.test(venueid)) continue;
    if (/submitted to|withdrawn|rejected|desk/i.test(venue)) continue;
    const v = classifyVenue(`${venue} ${venueid}`);
    if (!v.conf || !v.mainTrack) continue;
    const year = v.year ?? Number(venueid.match(/\/(20\d\d)\//)?.[1]) ?? null;
    return { conf: v.conf, venue: `${v.conf}${year ? ` ${year}` : ""}`, year: year || null, evidence: `https://openreview.net/forum?id=${n.forum}`, venueid };
  }
  return null;
}
