import { connection } from "next/server";
import { fail, handle, ok } from "@/lib/api";
import { openReviewAcceptance } from "@/lib/sources/openreview";
import { s2Batch, s2PaperUrl, s2VenueText } from "@/lib/sources/s2";
import { getCriteria } from "@/lib/criteria";
import { classifyVenue, setActiveVenues } from "@/lib/sources/venue";

/**
 * 에이전트(CEO)용 사실 조회. 후보 전체를 한 번에:
 *   /api/lookup?arxiv=2601.18734,2601.20802
 * 인용수(기준 B 근거)와 학회 Accept 단서(기준 A 출발점)를 돌려준다.
 * Accept 단서는 출발점일 뿐이고, 판정은 공식 링크를 열어 확인한다.
 */
export async function GET(req: Request) {
  await connection();
  return handle(async () => {
    const raw = new URL(req.url).searchParams.get("arxiv") ?? "";
    const ids = [...new Set(raw.split(/[,\s]+/).map((s) => s.match(/(\d{4}\.\d{4,5})/)?.[1]).filter((s): s is string => !!s))].slice(0, 20);
    if (ids.length === 0) return fail("arxiv=2601.18734,2601.20802 형식으로 주세요");
    const criteria = getCriteria();
    setActiveVenues(criteria.venues);
    const meta = await s2Batch(ids).catch(() => ids.map(() => null));
    const today = new Date().toISOString().slice(0, 10);
    const papers = [];
    for (let i = 0; i < ids.length; i++) {
      const m = meta[i];
      let venueHint: { venue: string; evidence: string | null; source: string } | null = null;
      const v = m ? classifyVenue(s2VenueText(m)) : null;
      if (v?.conf && v.mainTrack) venueHint = { venue: `${v.conf}${m?.year ? ` ${m.year}` : ""}`, evidence: `https://www.semanticscholar.org/paper/${m!.paperId}`, source: "Semantic Scholar" };
      if (!venueHint && m?.title) {
        const o = await openReviewAcceptance(m.title).catch(() => null);
        if (o) venueHint = { venue: o.venue, evidence: o.evidence, source: "OpenReview" };
      }
      papers.push({
        arxivId: ids[i],
        found: !!m,
        title: m?.title ?? null,
        citationCount: m?.citationCount ?? null,
        meetsB: (m?.citationCount ?? 0) >= criteria.citationMin,
        citationMin: criteria.citationMin,
        citationEvidence: s2PaperUrl(ids[i]),
        checkedAt: today,
        venueHint,
      });
    }
    // 예전 호출(arxiv 1개)과 호환: 하나면 그 객체 필드도 위에 펼쳐 준다
    return ok(ids.length === 1 ? { ...papers[0], papers } : { papers });
  });
}
