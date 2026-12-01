import { addEvent, all, get, json, run, tx } from "./db";
import type { Candidate, IngestPayload, SummariesPayload } from "./ingest-schema";
import { setRunStage } from "./runs-store";

type PaperRow = {
  id: string;
  title: string;
  short_name: string | null;
  verdict: string | null;
  basis: string;
  venue_status: string;
};

const SCORE: Record<string, number> = { A: 3, B: 2, C: 1 };

export class IngestError extends Error {
  constructor(
    message: string,
    public errors: { path: string; message: string }[],
  ) {
    super(message);
  }
}

export type IngestResult = {
  created: string[];
  updated: string[];
  verdictChanges: { id: string; from: string | null; to: string }[];
};

export function applyIngest(p: IngestPayload): IngestResult {
  const topic = get<{ id: string }>("SELECT id FROM topics WHERE id = ?", p.topic);
  if (!topic) {
    const known = all<{ id: string }>("SELECT id FROM topics").map((t) => t.id);
    throw new IngestError("알 수 없는 topic", [
      { path: "topic", message: `등록된 topic이 아님. 가능한 값: ${known.join(", ") || "(없음)"}` },
    ]);
  }

  return tx(() => {
    const result: IngestResult = { created: [], updated: [], verdictChanges: [] };
    for (const c of p.candidates) {
      const prev = get<PaperRow>(
        "SELECT id, title, short_name, verdict, basis, venue_status FROM papers WHERE id = ?",
        c.arxivId,
      );
      const basis = mergeBasis(p.kind === "rereview" ? json<string[]>(prev?.basis, []) : [], c);
      const score = c.score ?? basis.reduce((s, k) => s + (SCORE[k] ?? 0), 0);

      if (!prev) {
        run(
          `INSERT INTO papers (id, arxiv_id, title, short_name, field) VALUES (?, ?, ?, ?, ?)`,
          c.arxivId,
          c.arxivId,
          c.title,
          c.shortName ?? null,
          c.field,
        );
        result.created.push(c.arxivId);
      } else {
        result.updated.push(c.arxivId);
      }

      upsertPaperFields(c, basis, score, p.paperclipIssue);

      const A = c.criteria.A;
      if (A?.met && A.evidence) {
        run(
          `UPDATE papers SET venue = ?, venue_status = 'accepted', venue_evidence = ? WHERE id = ?`,
          A.venue ?? null,
          A.evidence,
          c.arxivId,
        );
        if (p.kind === "rereview" && prev?.venue_status !== "accepted") {
          addEvent(c.arxivId, "accept_confirmed", `${label(c)} — ${A.venue} 억셉 확인`, {
            venue: A.venue,
            evidence: A.evidence,
            issue: p.paperclipIssue,
          });
        }
      } else if (A && !A.met && p.kind === "rereview" && prev?.venue_status === "candidate") {
        // 같은 단서로 매일 다시 재검수하지 않도록 확인 실패 시각을 남긴다 (Watcher가 14일 동안 같은 출처·학회 단서는 건너뜀)
        run(
          `UPDATE papers SET venue_status = 'preprint', venue_hint = json_set(COALESCE(venue_hint, '{}'), '$.unconfirmedAt', ?) WHERE id = ?`,
          new Date().toISOString(),
          c.arxivId,
        );
        addEvent(c.arxivId, "accept_rejected", `${label(c)} — 억셉 후보였으나 공식 근거 미확인`, {
          note: A.note,
          issue: p.paperclipIssue,
        });
      }

      run(`INSERT OR IGNORE INTO paper_topics (paper_id, topic_id) VALUES (?, ?)`, c.arxivId, p.topic);
      run(
        `INSERT INTO reviews (paper_id, topic_id, kind, verdict, criteria, score, reason, issue) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        c.arxivId,
        p.topic,
        p.kind,
        c.verdict,
        JSON.stringify(c.criteria),
        score,
        c.reason,
        p.paperclipIssue,
      );

      if (c.methodCard) upsertMethodCard(c.arxivId, c.methodCard, `CEO ingest ${p.paperclipIssue}`);

      if (prev?.verdict !== c.verdict) {
        result.verdictChanges.push({ id: c.arxivId, from: prev?.verdict ?? null, to: c.verdict });
        if (prev && p.kind === "rereview") {
          addEvent(c.arxivId, "rereview_result", `${label(c)} — 재검수: ${VERDICT_KO[prev.verdict ?? ""] ?? "?"} → ${VERDICT_KO[c.verdict]}`, {
            from: prev.verdict,
            to: c.verdict,
            reason: c.reason,
            issue: p.paperclipIssue,
          });
        } else if (!prev && c.verdict === "approved") {
          addEvent(c.arxivId, "new_paper", `새 논문 승인 — ${label(c)}`, { topic: p.topic, issue: p.paperclipIssue });
        }
      }
    }

    if (p.kind === "rereview") {
      run(
        `DELETE FROM rereview_queue WHERE paper_id IN (${p.candidates.map(() => "?").join(",")}) AND run_id IS NOT NULL`,
        ...p.candidates.map((c) => c.arxivId),
      );
    }
    setRunStage(p.paperclipIssue, "saved");
    return result;
  });
}

function upsertPaperFields(c: Candidate, basis: string[], score: number, issue: string) {
  run(
    `UPDATE papers SET
       title = CASE WHEN length(?) > length(title) THEN ? ELSE title END,
       short_name = COALESCE(?, short_name),
       field = ?,
       code_url = COALESCE(?, code_url),
       affiliations = COALESCE(?, affiliations),
       summary = COALESCE(?, summary),
       figure_url = COALESCE(?, figure_url),
       figure_caption = COALESCE(?, figure_caption),
       basis = ?, verdict = ?, verdict_reason = ?, score = ?, issue = ?,
       updated_at = datetime('now')
     WHERE id = ?`,
    c.title,
    c.title,
    c.shortName ?? null,
    c.field,
    c.codeUrl ?? null,
    c.affiliations ? JSON.stringify(c.affiliations) : null,
    c.summary ? JSON.stringify(c.summary) : null,
    c.figure?.url ?? null,
    c.figure?.caption ?? null,
    JSON.stringify(basis),
    c.verdict,
    c.reason,
    score,
    issue,
    c.arxivId,
  );
}

/** 첫 검수는 보낸 기준만으로, 재검수는 기존 근거에 바뀐 기준만 덮어쓴다 */
export function mergeBasis(prev: string[], c: Pick<Candidate, "criteria">): string[] {
  const set = new Set(prev);
  for (const k of ["A", "B", "C"] as const) {
    const cr = c.criteria[k];
    if (!cr) continue;
    if (cr.met) set.add(k);
    else set.delete(k);
  }
  return ["A", "B", "C"].filter((k) => set.has(k));
}

export function upsertMethodCard(paperId: string, card: Record<string, string>, source: string) {
  run(
    `INSERT INTO method_cards (paper_id, data, source) VALUES (?, ?, ?)
     ON CONFLICT(paper_id) DO UPDATE SET data = excluded.data, source = excluded.source, updated_at = datetime('now')`,
    paperId,
    JSON.stringify(card),
    source,
  );
}

/** 요약 저장: 이미 판정이 저장된 논문에만 */
export function applySummaries(p: SummariesPayload) {
  return tx(() => {
    const saved: string[] = [];
    const missing: string[] = [];
    for (const s of p.papers) {
      const prev = get<{ id: string }>("SELECT id FROM papers WHERE id = ?", s.arxivId);
      if (!prev) {
        missing.push(s.arxivId);
        continue;
      }
      run(
        `UPDATE papers SET summary = ?, figure_url = COALESCE(?, figure_url), figure_caption = COALESCE(?, figure_caption), updated_at = datetime('now') WHERE id = ?`,
        JSON.stringify(s.summary),
        s.figure?.url ?? null,
        s.figure?.caption ?? null,
        s.arxivId,
      );
      if (s.methodCard) upsertMethodCard(s.arxivId, s.methodCard, `Summarizer ${p.paperclipIssue}`);
      saved.push(s.arxivId);
    }
    return { saved, missing };
  });
}

export const VERDICT_KO: Record<string, string> = {
  approved: "승인",
  watching: "관찰 중",
  rejected: "반려",
  ranked_out: "통과·순위 외",
  out_of_scope: "범위 외",
};

function label(c: Pick<Candidate, "shortName" | "title">) {
  return c.shortName ?? c.title;
}
