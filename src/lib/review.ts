/**
 * 사람 검토 대기열 (HITL). 가드레일이 걸러 낸 논문을 사람이 보고 결정한다.
 *  - approve: 사유를 기각하고 Verified로 (보류됐던 논문은 되돌림)
 *  - keep:    사유를 확정하고 Tracking 유지
 * 결정은 reviews(kind = human)와 소식에 남는다.
 */
import { addEvent, all, get, json, run, tx } from "./db";
import { checkClaims, type ClaimCheck } from "./guard";

export type ReviewItem = {
  paperId: string;
  name: string;
  title: string;
  verdict: string;
  held: boolean;
  /** Tracking인데 공식 사실로는 기준을 넘음 */
  promote: boolean;
  venue: string | null;
  codeUrl: string | null;
  flags: { id: number; kind: string; severity: string; detail: string; createdAt: string }[];
  claims: ClaimCheck[];
};

export function reviewQueue(): ReviewItem[] {
  const flags = all<{ id: number; paper_id: string; kind: string; severity: string; detail: string; created_at: string }>(
    "SELECT id, paper_id, kind, severity, detail, created_at FROM guard_flags WHERE status = 'open' ORDER BY severity = 'hold' DESC, created_at",
  );
  const byPaper = new Map<string, typeof flags>();
  for (const f of flags) byPaper.set(f.paper_id, [...(byPaper.get(f.paper_id) ?? []), f]);
  const items: ReviewItem[] = [];
  for (const [id, fs] of byPaper) {
    const p = get<{ title: string; short_name: string | null; verdict: string; venue: string | null; code_url: string | null }>(
      "SELECT title, short_name, verdict, venue, code_url FROM papers WHERE id = ?",
      id,
    );
    if (!p) continue;
    const held = p.verdict === "watching" && !!get("SELECT 1 FROM reviews WHERE paper_id = ? AND kind = 'guard' AND id = (SELECT MAX(id) FROM reviews WHERE paper_id = ?)", id, id);
    items.push({
      paperId: id,
      name: p.short_name ?? p.title,
      title: p.title,
      verdict: p.verdict,
      held,
      promote: fs.some((f) => f.kind === "promote"),
      venue: p.venue,
      codeUrl: p.code_url,
      flags: fs.map((f) => ({ id: f.id, kind: f.kind, severity: f.severity, detail: f.detail, createdAt: f.created_at })),
      claims: checkClaims(id),
    });
  }
  // 보류 → 승격 후보 → 근거 불충분 순
  const rank = (i: ReviewItem) => (i.held ? 0 : i.promote ? 1 : 2);
  return items.sort((a, b) => rank(a) - rank(b));
}

export function reviewCount(): number {
  return get<{ n: number }>("SELECT COUNT(DISTINCT paper_id) AS n FROM guard_flags WHERE status = 'open'")?.n ?? 0;
}

export function decide(paperId: string, decision: "approve" | "keep", note?: string) {
  const p = get<{ title: string; short_name: string | null; verdict: string }>("SELECT title, short_name, verdict FROM papers WHERE id = ?", paperId);
  if (!p) throw new Error("논문 없음");
  const name = p.short_name ?? p.title;
  const text = (note ?? "").trim() || null;
  tx(() => {
    // 승인하면 보류 사유는 기각·승격 사유는 확정, 보류 유지면 반대
    run(
      "UPDATE guard_flags SET status = CASE WHEN kind = 'promote' THEN ? ELSE ? END, note = ?, resolved_at = datetime('now') WHERE paper_id = ? AND status = 'open'",
      decision === "approve" ? "confirmed" : "dismissed",
      decision === "approve" ? "dismissed" : "confirmed",
      text,
      paperId,
    );
    const verdict = decision === "approve" ? "approved" : "watching";
    // 승격: 코드가 모은 OpenReview 공식 기록을 학회 근거로 저장
    if (decision === "approve") {
      const hint = json<{ source?: string; text?: string; venue?: string; evidence?: string } | null>(
        get<{ venue_hint: string | null }>("SELECT venue_hint FROM papers WHERE id = ?", paperId)?.venue_hint,
        null,
      );
      if (hint?.source === "OpenReview" && /\/Conference$/.test(hint.text ?? "")) {
        run(
          "UPDATE papers SET venue = ?, venue_status = 'accepted', venue_evidence = ?, basis = CASE WHEN basis LIKE '%\"A\"%' THEN basis ELSE json_insert(basis, '$[#]', 'A') END WHERE id = ?",
          hint.venue ?? null,
          hint.evidence ?? null,
          paperId,
        );
      }
    }
    const reason = decision === "approve" ? `사람 검토: 근거 확인 후 승인${text ? ` — ${text}` : ""}` : `사람 검토: 보류 유지${text ? ` — ${text}` : ""}`;
    run("UPDATE papers SET verdict = ?, verdict_reason = ?, updated_at = datetime('now') WHERE id = ?", verdict, reason, paperId);
    run("INSERT INTO reviews (paper_id, topic_id, kind, verdict, criteria, score, reason, issue) VALUES (?, NULL, 'human', ?, '{}', NULL, ?, NULL)", paperId, verdict, reason);
    if (p.verdict !== verdict) {
      addEvent(paperId, "human_review", `${name} — 사람 검토: ${decision === "approve" ? "Verified" : "Tracking 유지"}`, { decision, note: text, from: p.verdict, to: verdict });
    }
  });
  return { paperId, verdict: decision === "approve" ? "approved" : "watching" };
}

/** 검토 기록 (평가 리포트용) */
export function reviewHistory() {
  return all<{ paper_id: string; name: string; verdict: string; reason: string; created_at: string }>(
    `SELECT r.paper_id, COALESCE(p.short_name, p.title) AS name, r.verdict, r.reason, r.created_at
       FROM reviews r JOIN papers p ON p.id = r.paper_id WHERE r.kind IN ('guard', 'human') ORDER BY r.created_at DESC, r.id DESC LIMIT 100`,
  );
}
