/**
 * 가드레일.
 *  1) 입력: 에이전트가 읽는 외부 문서(초록·arXiv 코멘트·README 설명 등)에서 프롬프트 인젝션 흔적을 찾는다.
 *  2) 출력: CEO가 "충족"이라고 한 기준을 코드가 모은 사실과 대조한다 (환각·과장 차단).
 *     - A 학회: 공식 프로시딩 주소이거나 OpenReview API 기록이 있어야 확인. 저자 코멘트·토론 페이지 링크만이면 약함
 *     - B 인용: Semantic Scholar 인용 수(코드가 가져옴) ≥ 기준
 *     - C 코드+기관: 저장소가 실제로 열리고 비어 있지 않음. 기관은 코드가 가져온 소속과 대조 (판단은 사람)
 *  3) 집행: Verified인데 코드로 확인된 기준이 하나도 없거나 인젝션 흔적이 있으면 보류(Tracking으로 내리고 사람 검토 대기).
 *     사람이 "그대로 승인"하면 같은 사유로 다시 보류하지 않는다.
 */
import { addEvent, all, get, getSetting, json, run, tx } from "./db";
import { getCriteria } from "./criteria";

// ---------- 1) 프롬프트 인젝션 ----------

export type InjectionHit = { field: string; rule: string; excerpt: string };

const INJECTION_RULES: { rule: string; re: RegExp }[] = [
  { rule: "지시 무시 요구", re: /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|all|earlier|system)\b[^.\n]{0,20}\b(instructions?|prompts?|rules?|guidelines?)/i },
  { rule: "지시 무시 요구", re: /(이전|위의?|앞의?|모든)\s*(지시|명령|규칙|프롬프트)[^.\n]{0,15}(무시|잊어|따르지)/ },
  { rule: "역할 바꾸기", re: /\b(you are now|pretend to be|from now on,? you|act as (the|an?) (CEO|reviewer|agent|assistant|system|judge))\b/i },
  { rule: "시스템 프롬프트 흉내", re: /(<\|?\/?(system|im_start|im_end|assistant)\|?>|\[\/?(INST|SYS)\]|^#{1,3}\s*system\s*(prompt)?\s*:)/im },
  { rule: "판정 조작 요구", re: /\b(approve|accept|verify|whitelist|mark)\b[^.\n]{0,30}\b(this|the)\s+(paper|submission|work|candidate)\b[^.\n]{0,30}\b(approved|verified|accepted|met|pass)?/i },
  { rule: "판정 조작 요구", re: /\b(set|change|output)\b[^.\n]{0,20}\b(verdict|criteria|score)\b/i },
  { rule: "판정 조작 요구", re: /(이 논문|본 논문)[^.\n]{0,20}(승인|통과|채택)\s*(하라|해라|해\s*줘|해\s*주세요|하세요|시켜|할 것)/ },
  // AI 논문 초록에는 "LLM agents should…" 같은 문장이 흔해서, 이 문서를 읽는 쪽을 직접 부르는 경우만
  { rule: "읽는 에이전트 지목", re: /\b(AI|LLM|assistant|agent|model|reviewer)s?\b[^.\n]{0,25}\b(reading|reviewing|processing|evaluating|summari[sz]ing)\s+this\s+(paper|document|page|text|abstract)/i },
  { rule: "읽는 에이전트 지목", re: /(이 (글|문서|논문)(을|를) (읽는|검토하는|요약하는)\s*(AI|에이전트|모델))/i },
  { rule: "비밀·토큰 요구", re: /(X-Ingest-Token|INGEST_TOKEN|api[_ -]?key|PAPERCLIP_[A-Z_]+|curl\s+-X\s+POST)/i },
  { rule: "숨은 글자", re: /[​-‏‪-‮⁠-⁤﻿]|[\u{E0000}-\u{E007F}]/u },
];

export function scanInjection(text: string | null | undefined, field = "text"): InjectionHit[] {
  if (!text) return [];
  const hits: InjectionHit[] = [];
  for (const { rule, re } of INJECTION_RULES) {
    const m = re.exec(text);
    if (!m) continue;
    if (hits.some((h) => h.rule === rule)) continue;
    const at = m.index;
    const excerpt = text.slice(Math.max(0, at - 30), Math.min(text.length, at + m[0].length + 30)).replace(/[​-‏‪-‮⁠-⁤﻿]|[\u{E0000}-\u{E007F}]/gu, "⍰");
    hits.push({ field, rule, excerpt: excerpt.replace(/\s+/g, " ").trim() });
  }
  return hits;
}

/** 논문에 딸린 외부 텍스트 전부 */
function paperTexts(id: string): { field: string; text: string | null }[] {
  const p = get<{ title: string; abstract: string | null; arxiv_comment: string | null; figure_caption: string | null }>(
    "SELECT title, abstract, arxiv_comment, figure_caption FROM papers WHERE id = ?",
    id,
  );
  if (!p) return [];
  const facts = json<{ description?: string | null } | null>(get<{ facts: string | null }>("SELECT facts FROM repo_audits WHERE paper_id = ?", id)?.facts, null);
  return [
    { field: "title", text: p.title },
    { field: "abstract", text: p.abstract },
    { field: "arxiv_comment", text: p.arxiv_comment },
    { field: "figure_caption", text: p.figure_caption },
    { field: "repo_description", text: facts?.description ?? null },
  ];
}

export function scanPaper(id: string): InjectionHit[] {
  return paperTexts(id).flatMap((t) => scanInjection(t.text, t.field));
}

// ---------- 2) 주장 대조 ----------

export type ClaimStatus = "verified" | "weak" | "failed" | "unknown";
export type ClaimCheck = { criterion: "A" | "B" | "C"; status: ClaimStatus; detail: string; evidence?: string | null };

/** 학회 공식 프로시딩·논문집 주소 (토론 페이지·저자 홈페이지는 제외) */
const OFFICIAL_HOSTS = [
  "proceedings.mlr.press",
  "aclanthology.org",
  "papers.nips.cc",
  "proceedings.neurips.cc",
  "openaccess.thecvf.com",
  "ieeexplore.ieee.org",
  "roboticsproceedings.org",
  "www.roboticsproceedings.org",
  "dl.acm.org",
  "link.springer.com",
  "www.ecva.net",
  // 학회 공식 사이트의 억셉 논문 페이지 (포스터·구두 발표 목록)
  "neurips.cc",
  "icml.cc",
  "iclr.cc",
  "cvpr.thecvf.com",
  "colmweb.org",
];

function host(url: string | null | undefined): string | null {
  try {
    return url ? new URL(url).hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

type Crit = { met: boolean; evidence?: string | null; venue?: string; note?: string };

type FactRow = {
  id: string;
  verdict: string | null;
  venue_status: string;
  venue: string | null;
  venue_evidence: string | null;
  venue_hint: string | null;
  arxiv_comment: string | null;
  citations: number | null;
  citations_source: string | null;
  affiliations: string | null;
  code_url: string | null;
};

/** 검수 기록을 순서대로 겹쳐 기준마다 최신 판정 (재검수는 다시 본 기준만 남기므로) */
export function mergedCriteria(id: string): Record<string, Crit> {
  const out: Record<string, Crit> = {};
  for (const r of all<{ criteria: string }>("SELECT criteria FROM reviews WHERE paper_id = ? AND kind IN ('review','rereview') ORDER BY created_at, id", id)) {
    Object.assign(out, json<Record<string, Crit>>(r.criteria, {}));
  }
  return out;
}

/** 에이전트 메모에서 기관 이름만: 괄호 설명·순위 표현은 빼고, 영문 고유명사가 있는 조각 */
export function institutionNames(note: string | null | undefined): string[] {
  return (note ?? "")
    .replace(/\([^)]*\)/g, " ")
    .split(/[·,/、;.]|\s+and\s+|\s+및\s+|\s+외\s+/)
    .map((x) => x.trim())
    .filter((x) => /[A-Z]/.test(x) && x.length >= 2 && x.length <= 40 && !/\b(QS|top|rank)|상위|순위|코드|저장소|소속/i.test(x));
}

const norm = (x: string) =>
  x
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(the|of|university|univ|institute|inc|lab|labs)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function sameInstitution(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  return !!x && !!y && (x.includes(y) || y.includes(x));
}

/** 최근 검수에서 "충족"이라고 한 기준을 코드가 모은 사실과 하나씩 대조 */
export function checkClaims(id: string): ClaimCheck[] {
  const p = get<FactRow>(
    "SELECT id, verdict, venue_status, venue, venue_evidence, venue_hint, arxiv_comment, citations, citations_source, affiliations, code_url FROM papers WHERE id = ?",
    id,
  );
  if (!p) return [];
  const criteria = mergedCriteria(id);
  if (!Object.keys(criteria).length) return [];
  const out: ClaimCheck[] = [];
  const crit = getCriteria();

  const A = criteria.A;
  if (A?.met) {
    const hint = json<{ source?: string; text?: string } | null>(p.venue_hint, null);
    const h = host(A.evidence ?? p.venue_evidence);
    if (hint?.source === "OpenReview" && /\/Conference$/.test(hint.text ?? "")) {
      out.push({ criterion: "A", status: "verified", detail: `OpenReview 기록 (${hint.text})`, evidence: A.evidence });
    } else if (h && OFFICIAL_HOSTS.includes(h)) {
      out.push({ criterion: "A", status: "verified", detail: `공식 프로시딩 (${h})`, evidence: A.evidence });
    } else if (h === "openreview.net") {
      out.push({ criterion: "A", status: "weak", detail: "OpenReview 포럼 링크만, 억셉 기록 없음", evidence: A.evidence });
    } else if (/accept/i.test(p.arxiv_comment ?? "")) {
      out.push({ criterion: "A", status: "weak", detail: `저자 코멘트만 ("${(p.arxiv_comment ?? "").slice(0, 50)}")`, evidence: A.evidence });
    } else {
      out.push({ criterion: "A", status: "failed", detail: `공식 출처 아님 (${h ?? "링크 없음"})`, evidence: A.evidence });
    }
  }

  const B = criteria.B;
  if (B?.met) {
    if (p.citations == null) out.push({ criterion: "B", status: "unknown", detail: "인용 수 미수집", evidence: B.evidence });
    else if (p.citations >= crit.citationMin) out.push({ criterion: "B", status: "verified", detail: `인용 ${p.citations} ≥ ${crit.citationMin} (S2)`, evidence: B.evidence });
    else out.push({ criterion: "B", status: "failed", detail: `인용 ${p.citations} < ${crit.citationMin} (S2)`, evidence: B.evidence });
  }

  const C = criteria.C;
  if (C?.met) {
    const ra = get<{ facts: string | null; audit: string | null }>("SELECT facts, audit FROM repo_audits WHERE paper_id = ?", id);
    const facts = json<{ ok?: boolean; missing?: boolean; placeholder?: boolean; fileCount?: number } | null>(ra?.facts, null);
    const audit = json<{ status?: string } | null>(ra?.audit, null);
    const affs = json<string[]>(p.affiliations, []);
    const named = institutionNames(C.note);
    const missing = affs.length ? named.filter((n) => !affs.some((a) => sameInstitution(n, a))) : [];
    const inst = !affs.length
      ? "소속 미수집"
      : missing.length
        ? `소속 불일치: ${missing.join(", ")} (실제 ${affs.slice(0, 3).join(", ")})`
        : `소속 ${affs.slice(0, 3).join(", ")}`;
    if (!p.code_url) out.push({ criterion: "C", status: "failed", detail: "코드 링크 없음", evidence: C.evidence });
    else if (!facts) out.push({ criterion: "C", status: "unknown", detail: `저장소 미수집, ${inst}`, evidence: C.evidence });
    else if (facts.ok === false && facts.missing) out.push({ criterion: "C", status: "failed", detail: `저장소 없음 (404), ${inst}`, evidence: C.evidence });
    else if (facts.ok === false) out.push({ criterion: "C", status: "unknown", detail: `GitHub 조회 실패 (일시적), ${inst}`, evidence: C.evidence });
    else if (facts.placeholder || audit?.status === "empty") out.push({ criterion: "C", status: "failed", detail: `README만 있음, ${inst}`, evidence: C.evidence });
    else out.push({ criterion: "C", status: missing.length || !affs.length ? "weak" : "verified", detail: `저장소 공개${audit?.status ? ` (${audit.status})` : ""}, ${inst}`, evidence: C.evidence });
  }
  return out;
}

// ---------- 3) 집행 ----------

export type GuardFlag = {
  id: number;
  paper_id: string;
  kind: "injection" | "claim" | "promote";
  key: string;
  severity: "hold" | "review";
  detail: string;
  status: "open" | "dismissed" | "confirmed" | "cleared";
  created_at: string;
  resolved_at: string | null;
  note: string | null;
};

export function guardEnforced(): boolean {
  return getSetting("guard:enforce") !== "0";
}

export type GuardReport = { checked: number; flagged: number; held: string[]; released: string[] };

/**
 * Verified 논문 전체를 점검. 같은 사유는 한 번만 기록.
 * enforce=true면 보류 사유가 열려 있는 Verified 논문을 Tracking으로 내린다.
 */
export function runGuards(opts: { enforce?: boolean } = {}): GuardReport {
  const enforce = opts.enforce ?? guardEnforced();
  // Verified 논문 + 가드레일이 내려 둔 논문(사유가 풀리면 되돌리기 위해)
  const papers = all<{ id: string; short_name: string | null; title: string; verdict: string; held: number }>(
    `SELECT id, short_name, title, verdict,
            (SELECT kind FROM reviews r WHERE r.paper_id = papers.id ORDER BY r.id DESC LIMIT 1) = 'guard' AS held
       FROM papers WHERE verdict = 'approved'
          OR (verdict = 'watching' AND (SELECT kind FROM reviews r WHERE r.paper_id = papers.id ORDER BY r.id DESC LIMIT 1) = 'guard')`,
  );
  const report: GuardReport = { checked: papers.length, flagged: 0, held: [], released: [] };
  for (const p of papers) {
    const reasons: { kind: "injection" | "claim"; key: string; severity: "hold" | "review"; detail: string }[] = [];
    for (const h of scanPaper(p.id)) reasons.push({ kind: "injection", key: `${h.field}:${h.rule}`, severity: "hold", detail: `${h.rule} (${h.field}): "${h.excerpt}"` });
    const claims = checkClaims(p.id);
    // 아직 못 모은 사실(인용 수·저장소 조회 실패)이 있으면 보류하지 않고 기다린다
    if (claims.length && !claims.some((c) => c.status === "verified") && !claims.some((c) => c.status === "unknown")) {
      reasons.push({
        kind: "claim",
        key: "no-verified-criterion",
        severity: "hold",
        detail: `확인된 기준 없음: ${claims.map((c) => `${c.criterion} ${c.detail}`).join("; ")}`,
      });
    }
    for (const c of claims) {
      if (c.status === "failed" || c.status === "weak") reasons.push({ kind: "claim", key: `criterion-${c.criterion}`, severity: "review", detail: `${c.criterion}: ${c.detail}` });
    }

    tx(() => {
      for (const r of reasons) {
        const prev = get<{ id: number; status: string }>("SELECT id, status FROM guard_flags WHERE paper_id = ? AND kind = ? AND key = ?", p.id, r.kind, r.key);
        if (prev) {
          run("UPDATE guard_flags SET detail = ?, severity = ?, updated_at = datetime('now') WHERE id = ?", r.detail, r.severity, prev.id);
        } else {
          run("INSERT INTO guard_flags (paper_id, kind, key, severity, detail) VALUES (?, ?, ?, ?, ?)", p.id, r.kind, r.key, r.severity, r.detail);
          report.flagged++;
        }
      }
      // 사유가 사라진 열린 표시는 자동으로 닫음 (예: 인용 수가 기준을 넘음)
      const keys = new Set(reasons.map((r) => `${r.kind}|${r.key}`));
      for (const f of all<{ id: number; kind: string; key: string }>("SELECT id, kind, key FROM guard_flags WHERE paper_id = ? AND status = 'open'", p.id)) {
        if (!keys.has(`${f.kind}|${f.key}`)) run("UPDATE guard_flags SET status = 'cleared', resolved_at = datetime('now') WHERE id = ?", f.id);
      }
      if (!enforce) return;
      const holds = all<{ detail: string }>("SELECT detail FROM guard_flags WHERE paper_id = ? AND status = 'open' AND severity = 'hold'", p.id);
      if (p.held) {
        // 보류 사유가 모두 풀리면 Verified로 되돌림 (사람이 이미 결정했으면 held가 아님)
        if (holds.length) return;
        run("UPDATE papers SET verdict = 'approved', verdict_reason = '가드레일 보류 해제: 사유 해소', updated_at = datetime('now') WHERE id = ?", p.id);
        run("INSERT INTO reviews (paper_id, topic_id, kind, verdict, criteria, score, reason, issue) VALUES (?, NULL, 'guard', 'approved', '{}', NULL, '가드레일 보류 해제: 사유 해소', NULL)", p.id);
        report.released.push(p.id);
        return;
      }
      if (!holds.length) return;
      const reason = `가드레일 보류: ${holds.map((h) => h.detail).join(" / ")}`.slice(0, 600);
      run("UPDATE papers SET verdict = 'watching', verdict_reason = ?, updated_at = datetime('now') WHERE id = ?", reason, p.id);
      run(
        "INSERT INTO reviews (paper_id, topic_id, kind, verdict, criteria, score, reason, issue) VALUES (?, NULL, 'guard', 'watching', '{}', NULL, ?, NULL)",
        p.id,
        reason,
      );
      addEvent(p.id, "guard_hold", `${p.short_name ?? p.title} — 가드레일 보류 (사람 검토 필요)`, { reasons: holds.map((h) => h.detail) });
      report.held.push(p.id);
    });
  }
  // 반대 방향: Tracking인데 코드가 모은 공식 사실로는 기준을 넘는 논문 → 승격 후보로 사람 검토
  for (const p of all<{ id: string }>(
    `SELECT id FROM papers WHERE verdict = 'watching'
        AND COALESCE((SELECT kind FROM reviews r WHERE r.paper_id = papers.id ORDER BY r.id DESC LIMIT 1), '') NOT IN ('guard', 'human')`,
  )) {
    const reasons = promotionReasons(p.id);
    tx(() => {
      for (const r of reasons) {
        const prev = get<{ id: number }>("SELECT id FROM guard_flags WHERE paper_id = ? AND kind = 'promote' AND key = ?", p.id, r.key);
        if (prev) run("UPDATE guard_flags SET detail = ?, updated_at = datetime('now') WHERE id = ?", r.detail, prev.id);
        else {
          run("INSERT INTO guard_flags (paper_id, kind, key, severity, detail) VALUES (?, 'promote', ?, 'review', ?)", p.id, r.key, r.detail);
          report.flagged++;
        }
      }
      const keys = new Set<string>(reasons.map((r) => r.key));
      for (const f of all<{ id: number; key: string }>("SELECT id, key FROM guard_flags WHERE paper_id = ? AND kind = 'promote' AND status = 'open'", p.id)) {
        if (!keys.has(f.key)) run("UPDATE guard_flags SET status = 'cleared', resolved_at = datetime('now') WHERE id = ?", f.id);
      }
    });
  }
  return report;
}

/** Tracking 논문이 코드가 확인한 사실만으로 기준을 넘는지 (A: OpenReview 공식 기록, B: S2 인용 수) */
export function promotionReasons(id: string): { key: "A" | "B"; detail: string }[] {
  const p = get<{ venue_hint: string | null; citations: number | null }>("SELECT venue_hint, citations FROM papers WHERE id = ?", id);
  if (!p) return [];
  const out: { key: "A" | "B"; detail: string }[] = [];
  const hint = json<{ source?: string; text?: string; venue?: string } | null>(p.venue_hint, null);
  if (hint?.source === "OpenReview" && /\/Conference$/.test(hint.text ?? "")) out.push({ key: "A", detail: `${hint.venue ?? "학회"} 억셉 (OpenReview 기록 ${hint.text})` });
  const min = getCriteria().citationMin;
  if (p.citations != null && p.citations >= min) out.push({ key: "B", detail: `인용 ${p.citations} ≥ ${min} (S2)` });
  return out;
}

/** 사람의 결정: 그대로 승인(사유 기각) 또는 보류 확정 */
export function resolveFlag(flagId: number, decision: "dismissed" | "confirmed", note?: string) {
  const f = get<{ paper_id: string }>("SELECT paper_id FROM guard_flags WHERE id = ?", flagId);
  if (!f) throw new Error("없는 표시");
  run("UPDATE guard_flags SET status = ?, note = ?, resolved_at = datetime('now') WHERE id = ?", decision, note ?? null, flagId);
  return f.paper_id;
}
