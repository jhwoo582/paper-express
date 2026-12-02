/**
 * 지식베이스 내보내기: 노선도에 오른 논문(Verified + Tracking)을 Markdown 위키로.
 * llm-wiki·Obsidian 방식 — 논문마다 한 페이지, 주제 페이지, 색인(index.md), 변경 기록(log.md), 규칙(SCHEMA.md).
 * 문서끼리는 [[위키 링크]]로 이어지고, 맨 위 YAML에 기계가 읽을 사실을 둔다.
 *
 * 위키는 코드가 DB에서 다시 만든다(사람·에이전트가 고친 내용은 덮어씀). 메모는 notes/ 폴더에 두면 건드리지 않는다.
 * 경로: KB_DIR (기본 data/kb). worker가 바뀐 것이 있을 때만 다시 쓴다.
 */
import fs from "node:fs";
import path from "node:path";
import { all, get, getSetting, json, setSetting } from "./db";
import { latestInsight } from "./insights";
import { repoInfo } from "./audits";

const GENERATOR = "paper-express";
const VERDICT_EN: Record<string, string> = { approved: "Verified", watching: "Tracking" };
const CRITERIA_EN: Record<string, string> = { A: "Top-tier venue", B: "Citation threshold", C: "Code + major lab" };

export function kbDir(): string {
  return path.resolve(process.env.KB_DIR || path.join(process.cwd(), "data", "kb"));
}

type PaperRow = {
  id: string;
  title: string;
  short_name: string | null;
  authors: string | null;
  affiliations: string | null;
  abstract: string | null;
  pub_date: string | null;
  field: string | null;
  venue: string | null;
  venue_status: string;
  venue_evidence: string | null;
  citations: number | null;
  code_url: string | null;
  summary: string | null;
  basis: string;
  verdict: string;
  verdict_reason: string | null;
  updated_at: string;
};

type Criterion = { met: boolean; evidence?: string | null; venue?: string; note?: string };

const oneLine = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const yamlStr = (s: string | null | undefined) => JSON.stringify(oneLine(s));

/** 파일 이름으로 쓸 수 있는 이름 (위키 링크와 같음) */
function pageName(p: { short_name: string | null; title: string }): string {
  const base = oneLine(p.short_name) || oneLine(p.title).slice(0, 60);
  return base.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim() || "untitled";
}

/** 지식베이스를 다시 만들 필요가 있는지 판단할 서명 */
export function kbSignature(): string {
  const r = get<{ p: string | null; n: number; e: number; i: number; a: string | null }>(
    `SELECT (SELECT MAX(updated_at) FROM papers) AS p, (SELECT COUNT(*) FROM papers) AS n,
            (SELECT COALESCE(MAX(id), 0) FROM events) AS e, (SELECT COALESCE(MAX(id), 0) FROM insights) AS i,
            (SELECT MAX(audited_at) FROM repo_audits) AS a`,
  );
  return JSON.stringify(r);
}

export type KbResult = { dir: string; papers: number; topics: number; written: number; removed: number };

/** 지식베이스 파일을 만든다. 내용이 같은 파일은 다시 쓰지 않음 (Obsidian 등에서 변경 알림이 튀지 않게) */
export function exportKb(dir = kbDir()): KbResult {
  const papers = all<PaperRow>(
    `SELECT id, title, short_name, authors, affiliations, abstract, pub_date, field, venue, venue_status, venue_evidence,
            citations, code_url, summary, basis, verdict, verdict_reason, updated_at
       FROM papers WHERE verdict IN ('approved', 'watching') AND COALESCE(feedback, '') != 'dislike'
      ORDER BY pub_date DESC, id`,
  );
  const topics = all<{ id: string; name: string; definition: string }>("SELECT id, name, definition FROM topics ORDER BY created_at");
  const topicOf = new Map<string, { id: string; name: string }[]>();
  for (const r of all<{ paper_id: string; id: string; name: string }>(
    "SELECT pt.paper_id, t.id, t.name FROM paper_topics pt JOIN topics t ON t.id = pt.topic_id",
  )) {
    topicOf.set(r.paper_id, [...(topicOf.get(r.paper_id) ?? []), { id: r.id, name: r.name }]);
  }

  // 위키 링크 이름: 겹치면 arXiv ID를 붙인다
  const names = new Map<string, string>();
  const used = new Map<string, number>();
  for (const p of papers) used.set(pageName(p).toLowerCase(), (used.get(pageName(p).toLowerCase()) ?? 0) + 1);
  for (const p of papers) {
    const n = pageName(p);
    names.set(p.id, (used.get(n.toLowerCase()) ?? 0) > 1 ? `${n} (${p.id})` : n);
  }
  const link = (id: string, fallback?: string) => (names.has(id) ? `[[${names.get(id)}]]` : (fallback ?? id));
  const topicPage = (t: { name: string }) => pageName({ short_name: t.name, title: t.name });

  const files = new Map<string, string>();
  const insights = new Map(topics.map((t) => [t.id, latestInsight(t.id)]));

  for (const p of papers) {
    const review = get<{ criteria: string; reason: string | null; created_at: string; issue: string | null }>(
      "SELECT criteria, reason, created_at, issue FROM reviews WHERE paper_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
      p.id,
    );
    const criteria = json<Record<string, Criterion>>(review?.criteria, {});
    const summary = json<{ problem?: string; method?: string; result?: string } | null>(p.summary, null);
    const card = json<Record<string, string> | null>(get<{ data: string }>("SELECT data FROM method_cards WHERE paper_id = ?", p.id)?.data, null);
    const audit = repoInfo(p.id)?.audit ?? null;
    const cites = all<{ id: string; name: string }>(
      "SELECT e.target AS id, COALESCE(p.short_name, p.title) AS name FROM edges e JOIN papers p ON p.id = e.target WHERE e.source = ? AND e.type = 'cites'",
      p.id,
    );
    const citedBy = all<{ id: string; name: string }>(
      "SELECT e.source AS id, COALESCE(p.short_name, p.title) AS name FROM edges e JOIN papers p ON p.id = e.source WHERE e.target = ? AND e.type = 'cites'",
      p.id,
    );
    const ts = topicOf.get(p.id) ?? [];
    const cluster = ts.map((t) => insights.get(t.id)?.clusters.find((c) => c.paperIds.includes(p.id))).find(Boolean);
    const authors = json<string[]>(p.authors, []);
    const affs = json<string[]>(p.affiliations, []);
    const status = VERDICT_EN[p.verdict] ?? p.verdict;

    const lines = [
      "---",
      `generator: ${GENERATOR}`,
      `arxiv: ${yamlStr(p.id)}`,
      `title: ${yamlStr(p.title)}`,
      `status: ${status}`,
      `venue: ${p.venue_status === "accepted" ? yamlStr(p.venue) : "preprint"}`,
      `published: ${yamlStr(p.pub_date)}`,
      `field: ${yamlStr(p.field)}`,
      `citations: ${p.citations ?? "null"}`,
      `criteria: [${json<string[]>(p.basis, []).join(", ")}]`,
      `code: ${yamlStr(p.code_url)}`,
      `topics: [${ts.map((t) => yamlStr(t.name)).join(", ")}]`,
      `url: "https://arxiv.org/abs/${p.id}"`,
      `updated: ${yamlStr(p.updated_at)}`,
      "---",
      "",
      `# ${oneLine(p.title)}`,
      "",
      `${status}${p.venue_status === "accepted" && p.venue ? `, ${p.venue}` : ", preprint"}. ${authors.slice(0, 6).join(", ")}${authors.length > 6 ? ` 외 ${authors.length - 6}명` : ""}${affs.length ? ` (${affs.slice(0, 3).join(", ")})` : ""}`,
      "",
      `주제: ${ts.map((t) => `[[${topicPage(t)}]]`).join(", ") || "-"}${cluster ? ` / 묶음: ${cluster.name}` : ""}`,
      "",
    ];
    if (summary) {
      lines.push("## Summary", "", `- **Problem**: ${oneLine(summary.problem)}`, `- **Method**: ${oneLine(summary.method)}`, `- **Result**: ${oneLine(summary.result)}`, "");
    }
    lines.push("## Criteria", "");
    for (const k of ["A", "B", "C"] as const) {
      const c = criteria[k];
      if (!c) continue;
      const ev = c.evidence ? ` [근거](${c.evidence})` : "";
      lines.push(`- ${c.met ? "✓" : "✗"} **${k}. ${CRITERIA_EN[k]}**${c.venue ? ` (${c.venue})` : ""}${c.note ? `: ${oneLine(c.note)}` : ""}${ev}`);
    }
    if (review?.reason) lines.push("", `판정 이유: ${oneLine(review.reason)}`);
    lines.push("");
    if (card && Object.keys(card).length) {
      lines.push("## Method card", "");
      for (const [k, v] of Object.entries(card)) if (v) lines.push(`- **${k}**: ${oneLine(v)}`);
      lines.push("");
    }
    if (p.code_url || audit) {
      lines.push("## Code", "");
      if (p.code_url) lines.push(`- 저장소: ${p.code_url}`);
      if (audit) {
        lines.push(`- 공개 수준: ${audit.status}${audit.training ? ", 학습 코드 있음" : ""}`);
        for (const m of audit.mappings) lines.push(`- ${m.component} → [${m.path}#L${m.startLine}-L${m.endLine}](${m.url})${m.note ? ` ${oneLine(m.note)}` : ""}`);
      }
      lines.push("");
    }
    if (cites.length || citedBy.length) {
      lines.push("## Citations", "");
      if (cites.length) lines.push(`- 인용: ${cites.map((c) => link(c.id, c.name)).join(", ")}`);
      if (citedBy.length) lines.push(`- 인용됨: ${citedBy.map((c) => link(c.id, c.name)).join(", ")}`);
      lines.push("");
    }
    if (p.abstract) lines.push("## Abstract", "", oneLine(p.abstract), "");
    files.set(`papers/${names.get(p.id)}.md`, lines.join("\n"));
  }

  for (const t of topics) {
    const ids = new Set(all<{ paper_id: string }>("SELECT paper_id FROM paper_topics WHERE topic_id = ?", t.id).map((r) => r.paper_id));
    const mine = papers.filter((p) => ids.has(p.id));
    const ins = insights.get(t.id);
    const lines = [
      "---",
      `generator: ${GENERATOR}`,
      `topic: ${yamlStr(t.id)}`,
      `verified: ${mine.filter((p) => p.verdict === "approved").length}`,
      `tracking: ${mine.filter((p) => p.verdict === "watching").length}`,
      "---",
      "",
      `# ${oneLine(t.name)}`,
      "",
      oneLine(t.definition),
      "",
    ];
    if (ins) {
      lines.push(`## Brief (${ins.createdAt.slice(0, 10)})`, "", oneLine(ins.commentary), "");
      if (ins.clusters.length) {
        lines.push("### Clusters", "");
        for (const c of ins.clusters) lines.push(`- **${c.name}**: ${oneLine(c.summary)} — ${c.paperIds.map((id) => link(id)).join(", ")}`);
        lines.push("");
      }
      const open = ins.gaps.filter((g) => g.status !== "covered");
      if (open.length) {
        lines.push("### Open gaps", "");
        for (const g of open) lines.push(`- **${g.title}**: ${oneLine(g.why)} (${g.combine.map((c) => `${link(c.paperId)} ${c.element}`).join(" + ")})`);
        lines.push("");
      }
    }
    for (const [v, label] of [["approved", "Verified"], ["watching", "Tracking"]] as const) {
      const list = mine.filter((p) => p.verdict === v);
      if (!list.length) continue;
      lines.push(`## ${label}`, "");
      for (const p of list) lines.push(`- ${link(p.id)}${p.venue_status === "accepted" && p.venue ? `, ${p.venue}` : ""}${p.pub_date ? ` (${p.pub_date.slice(0, 7)})` : ""}`);
      lines.push("");
    }
    files.set(`topics/${topicPage(t)}.md`, lines.join("\n"));
  }

  const verified = papers.filter((p) => p.verdict === "approved").length;
  files.set(
    "index.md",
    [
      "---",
      `generator: ${GENERATOR}`,
      "---",
      "",
      "# Paper Express knowledge base",
      "",
      `Verified ${verified}, Tracking ${papers.length - verified}. 마지막 변경 ${papers.reduce((m, p) => (p.updated_at > m ? p.updated_at : m), "").slice(0, 16)} UTC.`,
      "",
      "## Topics",
      "",
      ...topics.map((t) => `- [[${topicPage(t)}]]: ${oneLine(t.definition).slice(0, 140)}`),
      "",
      "## Recently verified",
      "",
      ...papers
        .filter((p) => p.verdict === "approved")
        .slice(0, 15)
        .map((p) => `- ${link(p.id)}${p.venue_status === "accepted" && p.venue ? `, ${p.venue}` : ""}`),
      "",
    ].join("\n"),
  );

  const events = all<{ type: string; title: string; created_at: string }>(
    `SELECT type, title, created_at FROM events
      WHERE type IN ('new_paper','accept_confirmed','rereview_result','insight') ORDER BY created_at DESC, id DESC LIMIT 200`,
  );
  files.set(
    "log.md",
    ["---", `generator: ${GENERATOR}`, "---", "", "# Log", "", ...events.map((e) => `- ${e.created_at.slice(0, 16)} ${oneLine(e.title)}`), ""].join("\n"),
  );

  files.set(
    "SCHEMA.md",
    [
      "---",
      `generator: ${GENERATOR}`,
      "---",
      "",
      "# 이 위키의 규칙",
      "",
      "Paper Express가 DB에서 자동으로 만드는 연구 논문 지식베이스입니다. LLM 에이전트(llm-wiki, Hermes 등)와 사람이 함께 읽습니다.",
      "",
      "- `papers/`: 논문 한 편에 한 페이지. 맨 위 YAML에 상태(Verified/Tracking), 학회, 인용 수, 충족한 기준(A 학회 / B 인용 / C 코드+기관)이 있습니다.",
      "- `topics/`: 주제마다 정의, Brief(방법 묶음·연구 갭), 논문 목록.",
      "- `index.md`: 시작점. `log.md`: 승인·억셉 기록(최신순).",
      "- 모든 판정에는 근거 링크가 붙어 있습니다. 근거 없는 주장은 이 위키에 쓰지 않습니다.",
      "- `papers/`, `topics/`, `index.md`, `log.md`, `SCHEMA.md`는 다시 만들 때 덮어씁니다. 메모나 정리는 `notes/`에 쓰세요.",
      "",
    ].join("\n"),
  );

  // 쓰기: 같은 내용은 건너뛰고, 예전에 만든 문서 중 이제 없는 것은 지움 (notes/는 건드리지 않음)
  let written = 0;
  let removed = 0;
  for (const [rel, body] of files) {
    const dst = path.join(dir, rel);
    if (fs.existsSync(dst) && fs.readFileSync(dst, "utf8") === body) continue;
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, body);
    written++;
  }
  for (const sub of ["papers", "topics"]) {
    const d = path.join(dir, sub);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      const rel = `${sub}/${f}`;
      if (!f.endsWith(".md") || files.has(rel)) continue;
      const full = path.join(d, f);
      if (fs.readFileSync(full, "utf8").startsWith(`---\ngenerator: ${GENERATOR}`)) {
        fs.rmSync(full);
        removed++;
      }
    }
  }
  return { dir, papers: papers.length, topics: topics.length, written, removed };
}

/** worker용: 켜져 있고 바뀐 게 있을 때만 */
export function syncKb(): KbResult | null {
  if (getSetting("kb:enabled") === "0") return null;
  const sig = kbSignature();
  if (getSetting("kb:signature") === sig && fs.existsSync(path.join(kbDir(), "index.md"))) return null;
  const r = exportKb();
  setSetting("kb:signature", sig);
  setSetting("kb:last_export", new Date().toISOString());
  return r;
}
