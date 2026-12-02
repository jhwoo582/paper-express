/**
 * 화면이 읽는 조회 결과. API 라우트와 GitHub Pages 데모 빌드(scripts/build-pages.ts)가 함께 쓴다.
 */
import { all, get, json } from "./db";
import { repoInfo } from "./audits";
import { insightRunning, latestInsight } from "./insights";
import { issueWebUrl } from "./paperclip";

type PaperRow = Record<string, unknown> & { id: string; issue: string | null };

/** 논문 상세 (GET /api/papers/:id) */
export function paperView(id: string) {
  const p = get<PaperRow>("SELECT * FROM papers WHERE id = ?", id);
  if (!p) return null;
  const reviews = all<Record<string, unknown> & { criteria: string; issue: string | null }>(
    "SELECT * FROM reviews WHERE paper_id = ? ORDER BY created_at, id",
    id,
  ).map((r) => ({ ...r, criteria: json(r.criteria, {}), issueUrl: issueWebUrl(r.issue) }));
  const events = all("SELECT * FROM events WHERE paper_id = ? ORDER BY created_at DESC, id DESC LIMIT 30", id);
  const card = get<{ data: string; source: string }>("SELECT data, source FROM method_cards WHERE paper_id = ?", id);
  const cites = all<{ id: string; name: string; label: string | null; note: string | null; intents: string | null; contexts: string | null }>(
    `SELECT e.target AS id, COALESCE(p.short_name, p.title) AS name, e.label, e.note, e.intents, e.contexts FROM edges e JOIN papers p ON p.id = e.target WHERE e.source = ? AND e.type = 'cites'`,
    id,
  );
  const citedBy = all<{ id: string; name: string; label: string | null; note: string | null; intents: string | null; contexts: string | null }>(
    `SELECT e.source AS id, COALESCE(p.short_name, p.title) AS name, e.label, e.note, e.intents, e.contexts FROM edges e JOIN papers p ON p.id = e.source WHERE e.target = ? AND e.type = 'cites'`,
    id,
  );
  const topics = all<{ id: string; name: string }>(
    "SELECT t.id, t.name FROM paper_topics pt JOIN topics t ON t.id = pt.topic_id WHERE pt.paper_id = ?",
    id,
  );
  const pending = all("SELECT criterion, reason, run_id FROM rereview_queue WHERE paper_id = ?", id);
  let cluster = null;
  for (const t of topics) {
    const c = latestInsight(t.id)?.clusters.find((x) => x.paperIds.includes(id));
    if (!c) continue;
    const others = c.paperIds.filter((x) => x !== id);
    const names = others.length
      ? all<{ id: string; name: string }>(`SELECT id, COALESCE(short_name, title) AS name FROM papers WHERE id IN (${others.map(() => "?").join(",")})`, ...others)
      : [];
    cluster = { topic: t.id, name: c.name, summary: c.summary, others: names };
    break;
  }
  return {
    ...p,
    authors: json(p.authors, []),
    affiliations: json(p.affiliations, []),
    summary: json(p.summary, null),
    basis: json(p.basis, []),
    venueHint: json(p.venue_hint, null),
    read: p.read === 1,
    issueUrl: issueWebUrl(p.issue),
    reviews,
    events,
    methodCard: card ? { ...json<Record<string, string>>(card.data, {}), _source: card.source } : null,
    cites: cites.map((c) => ({ ...c, intents: json(c.intents, []), contexts: json(c.contexts, []) })),
    citedBy: citedBy.map((c) => ({ ...c, intents: json(c.intents, []), contexts: json(c.contexts, []) })),
    topics,
    pendingRereviews: pending,
    cluster,
    repo: repoInfo(id),
  };
}

/** 소식 피드 (GET /api/events). 읽음 표시한 논문의 소식을 위로 */
export function eventsView(opts: { pub: boolean; limit: number }) {
  const limit = Math.min(200, opts.limit);
  // 서비스 화면에는 사람이 알고 싶은 소식만: 억셉 확인, 새 논문, 지도 해설, 재검수로 승인
  const pub = opts.pub;
  const where = pub
    ? `WHERE (e.type IN ('accept_confirmed','new_paper','insight','guard_hold','human_review') OR (e.type = 'rereview_result' AND json_extract(e.detail, '$.to') = 'approved'))`
    : "";
  const rows = all<{ id: number; paper_id: string | null; type: string; title: string; detail: string | null; seen: number; created_at: string; paper_read: number | null; paper_name: string | null }>(
    `SELECT e.*, p.read AS paper_read, COALESCE(p.short_name, p.title) AS paper_name
       FROM events e LEFT JOIN papers p ON p.id = e.paper_id
      ${where}
      ORDER BY (p.read = 1 AND e.seen = 0 AND e.type IN ('accept_candidate','accept_confirmed','rereview_result','citation_threshold')) DESC,
               e.created_at DESC, e.id DESC
      LIMIT ?`,
    limit,
  );
  const unseen =
    get<{ n: number }>(`SELECT COUNT(*) AS n FROM events e ${where ? `${where} AND` : "WHERE"} e.seen = 0`)?.n ?? 0;
  return {
    unseen,
    events: rows.map((r) => ({ ...r, detail: json(r.detail, null), seen: r.seen === 1, paperRead: r.paper_read === 1 })),
  };
}

/** 주제 목록 (GET /api/topics) */
export function topicsView() {
  const topics = all<Record<string, unknown> & { seed_papers: string; keywords: string; fields: string; running: number }>(
    `SELECT t.*,
            (SELECT COUNT(*) FROM paper_topics pt JOIN papers p ON p.id = pt.paper_id WHERE pt.topic_id = t.id AND p.verdict = 'approved') AS approved,
            (SELECT COUNT(*) FROM paper_topics pt WHERE pt.topic_id = t.id) AS candidates,
            EXISTS (SELECT 1 FROM runs r WHERE r.topic_id = t.id AND r.status = 'active') AS running
       FROM topics t ORDER BY t.created_at`,
  );
  return topics.map((t) => ({ ...t, running: t.running === 1, seed_papers: json(t.seed_papers, []), keywords: json(t.keywords, []), fields: json(t.fields, []) }));
}

/** 주제의 최신 지도 해설 (GET /api/insights) */
export function insightView(topic: string) {
  const approved =
    get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM paper_topics pt JOIN papers p ON p.id = pt.paper_id WHERE pt.topic_id = ? AND p.verdict IN ('approved', 'watching')",
      topic,
    )?.n ?? 0;
  return { insight: latestInsight(topic), running: insightRunning(topic), approved };
}
