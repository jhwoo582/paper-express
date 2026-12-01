import { getCriteria } from "./criteria";
import { addEvent, all, get, json, nowIso, run, tx } from "./db";
import { arxivMeta, type ArxivMeta } from "./sources/arxiv";
import { openReviewAcceptance, type OpenReviewAcceptance } from "./sources/openreview";
import { s2Batch, s2References, s2VenueText, type S2Paper } from "./sources/s2";
import { acceptanceFromArxivText, classifyVenue, setActiveVenues } from "./sources/venue";

export const CITATION_THRESHOLD = 15;

type PaperState = {
  id: string;
  title: string;
  short_name: string | null;
  verdict: string | null;
  basis: string;
  venue_status: string;
  citations: number | null;
  arxiv_version: number | null;
  enriched_at: string | null;
  venue_hint?: string | null;
};

/** 재검수에서 공식 확인이 안 된 억셉 단서는 같은 출처·학회면 이 기간 동안 다시 올리지 않는다 */
const UNCONFIRMED_QUIET_DAYS = 14;

export type Fresh = {
  s2: S2Paper | null;
  arxiv: ArxivMeta | null;
  openreview: OpenReviewAcceptance | null;
};

export type Change =
  | { type: "accept_candidate"; conf: string; venue: string; source: string; evidence: string | null; text: string }
  | { type: "citation_threshold"; from: number | null; to: number }
  | { type: "new_version"; from: number; to: number };

/** 순수 함수: 저장된 상태와 새로 가져온 사실을 비교해 의미 있는 변화만 고른다 */
export function detectChanges(prev: PaperState, fresh: Fresh, threshold = CITATION_THRESHOLD): Change[] {
  const changes: Change[] = [];
  const baseline = !prev.enriched_at;

  if (prev.venue_status === "preprint" && prev.verdict !== "out_of_scope") {
    const acc = findAcceptance(fresh);
    const last = json<{ venue?: string; source?: string; unconfirmedAt?: string } | null>(prev.venue_hint, null);
    const quiet =
      !!acc &&
      !!last?.unconfirmedAt &&
      last.venue === acc.venue &&
      last.source === acc.source &&
      Date.now() - new Date(last.unconfirmedAt).getTime() < UNCONFIRMED_QUIET_DAYS * 86400_000;
    if (acc && !quiet) changes.push({ type: "accept_candidate", ...acc });
  }

  const cites = fresh.s2?.citationCount;
  const basis = json<string[]>(prev.basis, []);
  if (
    typeof cites === "number" &&
    cites >= threshold &&
    !basis.includes("B") &&
    prev.verdict !== "out_of_scope" &&
    (baseline || prev.citations === null || prev.citations < threshold)
  ) {
    changes.push({ type: "citation_threshold", from: prev.citations, to: cites });
  }

  const v = fresh.arxiv?.version;
  if (!baseline && v && prev.arxiv_version && v > prev.arxiv_version) {
    changes.push({ type: "new_version", from: prev.arxiv_version, to: v });
  }
  return changes;
}

function findAcceptance(f: Fresh) {
  if (f.openreview) {
    const o = f.openreview;
    // 코드가 OpenReview API에서 직접 읽은 기록. 웹 페이지가 봇 확인으로 막혀도 이 기록이 공식 근거
    return { conf: o.conf, venue: o.venue, source: "OpenReview", evidence: o.evidence, text: o.venueid, checkedAt: new Date().toISOString() };
  }
  if (f.s2) {
    const text = s2VenueText(f.s2);
    const v = classifyVenue(text);
    if (v.conf && v.mainTrack) {
      return { conf: v.conf, venue: `${v.conf}${f.s2.year ? ` ${f.s2.year}` : ""}`, source: "Semantic Scholar", evidence: `https://www.semanticscholar.org/paper/${f.s2.paperId}`, text };
    }
  }
  for (const t of [f.arxiv?.journalRef, f.arxiv?.comment]) {
    const a = acceptanceFromArxivText(t);
    if (a.conf && a.mainTrack && a.matched) {
      return { conf: a.conf, venue: `${a.conf}${a.year ? ` ${a.year}` : ""}`, source: "arXiv comment", evidence: f.arxiv ? `https://arxiv.org/abs/${f.arxiv.arxivId}` : null, text: a.matched };
    }
  }
  return null;
}

export type RefreshReport = {
  checked: number;
  changes: { id: string; change: Change }[];
  newEdges: { source: string; target: string }[];
  errors: string[];
};

/**
 * 사실 보강 + Watcher (Semantic Scholar · arXiv · OpenReview). 새 논문(enriched_at 없음)은 기준선만 잡고, 기존 논문은 변화를 감지한다.
 * ids를 주지 않으면 외부 논문이 아닌 전체를 확인한다.
 */
export async function refreshPapers(opts: { ids?: string[]; onlyNew?: boolean; skipOpenReview?: boolean } = {}): Promise<RefreshReport> {
  const criteria = getCriteria();
  setActiveVenues(criteria.venues);
  let papers = all<PaperState & { arxiv_id: string }>(
    `SELECT id, arxiv_id, title, short_name, verdict, basis, venue_status, citations, arxiv_version, enriched_at, venue_hint FROM papers WHERE arxiv_id IS NOT NULL ${opts.onlyNew ? "AND enriched_at IS NULL" : ""}`,
  );
  if (opts.ids) papers = papers.filter((p) => opts.ids!.includes(p.id));
  const report: RefreshReport = { checked: papers.length, changes: [], newEdges: [], errors: [] };
  if (papers.length === 0) return report;

  const ids = papers.map((p) => p.arxiv_id);
  let s2: (S2Paper | null)[] = ids.map(() => null);
  let ax = new Map<string, ArxivMeta>();
  try {
    s2 = await s2Batch(ids);
  } catch (e) {
    report.errors.push(String(e));
  }
  try {
    ax = await arxivMeta(ids);
  } catch (e) {
    report.errors.push(String(e));
  }

  for (let i = 0; i < papers.length; i++) {
    const p = papers[i];
    const fresh: Fresh = { s2: s2[i], arxiv: ax.get(p.arxiv_id) ?? null, openreview: null };

    if (!opts.skipOpenReview && p.venue_status === "preprint" && p.verdict !== "out_of_scope") {
      try {
        fresh.openreview = await openReviewAcceptance(fresh.s2?.title ?? fresh.arxiv?.title ?? p.title);
      } catch (e) {
        report.errors.push(`${p.id} OpenReview: ${String(e)}`);
      }
    }

    let refs: Awaited<ReturnType<typeof s2References>> | null = null;
    if (fresh.s2) {
      try {
        refs = await s2References(p.arxiv_id);
      } catch (e) {
        report.errors.push(`${p.id} references: ${String(e)}`);
      }
    }

    const changes = detectChanges(p, fresh, criteria.citationMin);
    tx(() => {
      saveFacts(p, fresh);
      if (refs) saveRefs(p.id, refs);
      for (const c of changes) {
        report.changes.push({ id: p.id, change: c });
        recordChange(p, c);
      }
    });
  }

  report.newEdges = tx(() => rebuildCiteEdges());
  // 이번에 처음 보강한 논문끼리 생긴 연결은 소식으로 올리지 않는다 (시드·첫 수집 때 노이즈)
  const baseline = new Set(papers.filter((p) => !p.enriched_at).map((p) => p.id));
  for (const e of report.newEdges) {
    if (baseline.has(e.source) && baseline.has(e.target)) continue;
    const s = get<{ name: string }>("SELECT COALESCE(short_name, title) AS name FROM papers WHERE id = ?", e.source);
    const t = get<{ name: string }>("SELECT COALESCE(short_name, title) AS name FROM papers WHERE id = ?", e.target);
    addEvent(e.source, "new_edge", `새 인용 연결 — ${s?.name} → ${t?.name}`, e);
  }
  return report;
}

function saveFacts(p: PaperState, f: Fresh) {
  const s = f.s2;
  const a = f.arxiv;
  run(
    `UPDATE papers SET
       s2_id = COALESCE(?, s2_id),
       doi = COALESCE(?, doi),
       title = COALESCE(?, title),
       short_name = CASE WHEN short_name IS NULL AND ? IS NOT NULL AND ? != title AND length(title) < 40 THEN title ELSE short_name END,
       abstract = COALESCE(?, abstract),
       authors = COALESCE(?, authors),
       pub_date = COALESCE(?, ?, pub_date),
       year = COALESCE(?, year),
       s2_venue = COALESCE(?, s2_venue),
       citations = COALESCE(?, citations),
       citations_source = CASE WHEN ? IS NOT NULL THEN 'Semantic Scholar' ELSE citations_source END,
       citations_checked_at = CASE WHEN ? IS NOT NULL THEN ? ELSE citations_checked_at END,
       arxiv_version = COALESCE(?, arxiv_version),
       arxiv_comment = COALESCE(?, arxiv_comment),
       enriched_at = ?,
       updated_at = datetime('now')
     WHERE id = ?`,
    s?.paperId ?? null,
    s?.externalIds?.DOI ?? null,
    s?.title ?? a?.title ?? null,
    s?.title ?? a?.title ?? null,
    s?.title ?? a?.title ?? null,
    s?.abstract ?? null,
    s?.authors ? JSON.stringify(s.authors.map((x) => x.name)) : null,
    // 프리프린트를 먼저 읽는 분야라 지도 시간축은 arXiv 첫 공개일 기준
    a?.published?.slice(0, 10) ?? null,
    s?.publicationDate ?? null,
    s?.year ?? (a?.published ? Number(a.published.slice(0, 4)) : null),
    s ? s2VenueText(s) || null : null,
    s?.citationCount ?? null,
    s?.citationCount ?? null,
    s?.citationCount ?? null,
    nowIso(),
    a?.version ?? null,
    a ? [a.comment, a.journalRef].filter(Boolean).join(" / ") || null : null,
    s || a ? nowIso() : null,
    p.id,
  );
}

function saveRefs(citingId: string, refs: Awaited<ReturnType<typeof s2References>>) {
  run("DELETE FROM refs WHERE citing_id = ?", citingId);
  for (const r of refs) {
    const cp = r.citedPaper;
    if (!cp?.paperId) continue;
    run(
      `INSERT OR REPLACE INTO refs (citing_id, ref_key, ref_arxiv, ref_title, ref_year, contexts, intents, influential) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      citingId,
      cp.paperId,
      cp.externalIds?.ArXiv ?? null,
      cp.title ?? null,
      cp.year ?? null,
      JSON.stringify(r.contexts ?? []),
      JSON.stringify(r.intents ?? []),
      r.isInfluential ? 1 : 0,
    );
  }
}

/** refs에서 DB 안 논문끼리의 인용을 엣지로. 라벨(②)은 보존한다. 새로 생긴 엣지를 돌려준다 */
export function rebuildCiteEdges(): { source: string; target: string }[] {
  const rows = all<{ source: string; target: string; contexts: string; intents: string; influential: number }>(
    `SELECT r.citing_id AS source, p.id AS target, r.contexts, r.intents, r.influential
       FROM refs r JOIN papers p ON (p.s2_id = r.ref_key OR p.arxiv_id = r.ref_arxiv)
      WHERE p.id != r.citing_id`,
  );
  const added: { source: string; target: string }[] = [];
  for (const r of rows) {
    const exists = get("SELECT 1 FROM edges WHERE source = ? AND target = ? AND type = 'cites'", r.source, r.target);
    run(
      `INSERT INTO edges (source, target, type, contexts, intents, influential) VALUES (?, ?, 'cites', ?, ?, ?)
       ON CONFLICT(source, target, type) DO UPDATE SET contexts = excluded.contexts, intents = excluded.intents, influential = excluded.influential`,
      r.source,
      r.target,
      r.contexts,
      r.intents,
      r.influential,
    );
    if (!exists) added.push({ source: r.source, target: r.target });
  }
  return added;
}

function recordChange(p: PaperState, c: Change) {
  const name = p.short_name ?? p.title;
  if (c.type === "accept_candidate") {
    run(
      `UPDATE papers SET venue_status = 'candidate', venue_hint = ? WHERE id = ?`,
      JSON.stringify(c),
      p.id,
    );
    addEvent(p.id, "accept_candidate", `${name} — ${c.venue} 억셉 후보 (${c.source})`, c);
    queueRereview(p.id, "A", `${c.source}에서 ${c.venue} 억셉 단서 발견`, c);
  } else if (c.type === "citation_threshold") {
    const min = getCriteria().citationMin;
    addEvent(p.id, "citation_threshold", `${name} — 인용 ${c.to}회, 기준 B(${min}회) 도달`, c);
    queueRereview(p.id, "B", `Semantic Scholar 인용 ${c.to}회 (기준 ${min}회)`, c);
  } else if (c.type === "new_version") {
    addEvent(p.id, "new_version", `${name} — arXiv v${c.to} 업데이트`, c);
  }
}

function queueRereview(paperId: string, criterion: "A" | "B", reason: string, detail: unknown) {
  const dup = get(
    "SELECT 1 FROM rereview_queue WHERE paper_id = ? AND criterion = ? AND run_id IS NULL",
    paperId,
    criterion,
  );
  if (dup) return;
  run(
    "INSERT INTO rereview_queue (paper_id, criterion, reason, detail) VALUES (?, ?, ?, ?)",
    paperId,
    criterion,
    reason,
    JSON.stringify(detail),
  );
}
