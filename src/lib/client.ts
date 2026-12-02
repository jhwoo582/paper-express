/** 브라우저에서 쓰는 타입·호출 도우미 (서버 모듈 import 금지) */
import type { GraphCluster, GraphEdge, GraphNode } from "./graph";
import { BASE_PATH, STATIC_DEMO, staticFile } from "./static-demo";

export type { GraphCluster, GraphEdge, GraphNode };

export type Graph = { nodes: GraphNode[]; edges: GraphEdge[]; topics: { id: string; name: string }[]; clusters: GraphCluster[] };

export type Criterion = { met: boolean; evidence?: string | null; venue?: string; note?: string };

export type Review = {
  id: number;
  kind: "review" | "rereview";
  verdict: string;
  criteria: Partial<Record<"A" | "B" | "C", Criterion>>;
  score: number | null;
  reason: string | null;
  issue: string | null;
  issueUrl: string | null;
  created_at: string;
};

export type FeedEvent = {
  id: number;
  paper_id: string | null;
  type: string;
  title: string;
  detail: Record<string, unknown> | null;
  seen: boolean;
  created_at: string;
  paperRead: boolean;
  paper_name: string | null;
};

export type Relation = { id: string; name: string; label: string | null; note: string | null; intents: string[]; contexts: string[] };

export type PaperDetail = {
  id: string;
  title: string;
  short_name: string | null;
  field: string | null;
  pub_date: string | null;
  authors: string[];
  affiliations: string[];
  abstract: string | null;
  venue: string | null;
  venue_status: "preprint" | "candidate" | "accepted";
  venue_evidence: string | null;
  venueHint: { venue: string; source: string; evidence: string | null } | null;
  citations: number | null;
  citations_source: string | null;
  citations_checked_at: string | null;
  arxiv_version: number | null;
  code_url: string | null;
  summary: { problem: string; method: string; result: string } | null;
  figure_url: string | null;
  figure_caption: string | null;
  basis: string[];
  verdict: string | null;
  verdict_reason: string | null;
  score: number | null;
  issue: string | null;
  issueUrl: string | null;
  read: boolean;
  feedback: "like" | "dislike" | null;
  reviews: Review[];
  events: FeedEvent[];
  methodCard: (Record<string, string> & { _source: string }) | null;
  cites: Relation[];
  citedBy: Relation[];
  topics: { id: string; name: string }[];
  pendingRereviews: { criterion: string; reason: string; run_id: number | null }[];
  cluster: { topic: string; name: string; summary: string; others: { id: string; name: string }[] } | null;
  repo: RepoInfo | null;
};

export type RepoFacts = {
  repo: string;
  url: string;
  ok: boolean;
  description: string | null;
  stars: number;
  license: string | null;
  archived: boolean;
  sha: string;
  lastCommitAt: string | null;
  fileCount: number;
  trainFiles: string[];
  placeholder: boolean;
  checkpointLinks: string[];
};

export type Audit = {
  status: "complete" | "partial" | "inference_only" | "empty";
  training: boolean;
  checkpoints: { label: string; url: string }[];
  mappings: { component: string; path: string; startLine: number; endLine: number; note: string; url: string }[];
  note: string;
  sha: string;
};

export type RepoInfo = { facts: RepoFacts | null; audit: Audit | null; auditedAt: string | null; pending: boolean };

export type Insight = {
  id: number;
  topicId: string;
  issue: string | null;
  createdAt: string;
  commentary: string;
  clusters: { name: string; summary: string; paperIds: string[] }[];
  gaps: {
    title: string;
    status?: "open" | "covered";
    combine: { paperId: string; element: string }[];
    why: string;
    queries: string[];
    closest: { arxivId?: string; title: string; url: string; differs: string }[];
  }[];
};

export type Run = {
  id: number;
  topic_id: string | null;
  topic_name: string | null;
  kind: "subscribe" | "rereview" | "relations" | "audit" | "insight";
  issue_identifier: string | null;
  issueUrl: string | null;
  stage: string;
  status: string;
  error: string | null;
  started_at: string;
  finished_at: string | null;
  log: { stage: string; at: string }[];
};

export type Topic = {
  id: string;
  name: string;
  definition: string;
  include_criteria: string | null;
  exclude_criteria: string | null;
  seed_papers: string[];
  keywords: string[];
  fields: string[];
  since: string | null;
  last_run_at: string | null;
  approved: number;
  candidates: number;
  running: boolean;
};

export type Status = {
  demo: boolean;
  paperclip: { ok: boolean; version?: string; error?: string; demo?: boolean };
  s2Key: boolean;
  autoDispatch: boolean;
  watcherLastRun: string | null;
  cap: { used: number; cap: number; remaining: number };
  counts: { papers: number; approved: number; edges: number; queued: number };
};

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public errors?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  if (STATIC_DEMO) {
    // 읽기 전용 데모: GET은 미리 떠 둔 JSON, 그 밖의 요청은 막음
    if ((init?.method ?? "GET").toUpperCase() !== "GET") throw new ApiError("읽기 전용 데모에서는 바꿀 수 없습니다", 403);
    const res = await fetch(`${BASE_PATH}/${staticFile(path)}`);
    if (!res.ok) throw new ApiError("데모 데이터에 없는 항목입니다", res.status);
    return (await res.json()) as T;
  }
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body.error ?? `요청 실패 (${res.status})`, res.status, body.errors);
  return body as T;
}

/** 분야 색 — globals.css의 --field-* 와 같은 값 (SVG·인라인 스타일용) */
/** 노선 색은 서울 지하철 노선 팔레트에서: 1호선 남색, 3호선 주황, 2호선 초록, 5호선 보라, 4호선 하늘 */
export const FIELD_COLOR: Record<string, string> = {
  LLM: "#0052a4",
  "Vision·MLLM": "#ef7c1c",
  VLA: "#00a84d",
};
export const FIELDS = ["LLM", "Vision·MLLM", "VLA"] as const;
const EXTRA_FIELD_COLORS = ["#996cac", "#00a5de", "#cd7c2f", "#747f00", "#e6186c"];
/** 분야 색: 흔한 세 분야는 고정, 그 밖은 이름으로 정해지는 색 */
export function fieldColor(name: string | null | undefined): string {
  if (!name) return "#a3a3a3";
  if (FIELD_COLOR[name]) return FIELD_COLOR[name];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return EXTRA_FIELD_COLORS[h % EXTRA_FIELD_COLORS.length];
}

/** 노선 색: 주제·방법 묶음 순서대로 (서울 지하철 팔레트). 밝은 회색 위 글자만 검정 */
export const LINE_COLORS = ["#0052a4", "#ef7c1c", "#00a84d", "#996cac", "#00a5de"];
export const DARK_TEXT = new Set(["#a3a3a3"]);
export const lineColor = (i: number) => LINE_COLORS[((i % LINE_COLORS.length) + LINE_COLORS.length) % LINE_COLORS.length];

export const VERDICT_KO: Record<string, string> = {
  approved: "승인",
  watching: "Tracking",
  rejected: "반려",
  ranked_out: "통과·순위 외",
  out_of_scope: "범위 외",
};

export const BASIS_KO: Record<string, string> = {
  A: "탑티어 학회 본 트랙",
  B: "인용 기준 도달",
  C: "공식 코드 + 주요 기관",
};

export const RELATION_KO: Record<string, string> = {
  extends: "확장",
  baseline: "비교 기준",
  critique: "한계 지적",
  uses: "구성요소 사용",
  mention: "언급",
};

export const INTENT_KO: Record<string, string> = {
  background: "배경",
  methodology: "방법",
  result: "결과 비교",
};

export function fmtDate(s: string | null | undefined, withTime = false) {
  if (!s) return "-";
  const d = new Date(s.length === 10 ? `${s}T00:00:00` : s.includes("T") || s.endsWith("Z") ? s : `${s.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return s;
  const date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
  return withTime ? `${date} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : date;
}

export function timeAgo(s: string) {
  const d = new Date(s.includes("T") || s.endsWith("Z") ? s : `${s.replace(" ", "T")}Z`).getTime();
  const m = Math.round((Date.now() - d) / 60000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}시간 전`;
  const days = Math.round(h / 24);
  return days < 30 ? `${days}일 전` : fmtDate(s);
}

/** 가드레일 대조 결과 (src/lib/guard.ts와 같은 모양) */
export type ClaimCheck = { criterion: "A" | "B" | "C"; status: "verified" | "weak" | "failed" | "unknown"; detail: string; evidence?: string | null };
export const CLAIM_STATUS: Record<ClaimCheck["status"], string> = { verified: "확인됨", weak: "불충분", failed: "확인 실패", unknown: "정보 없음" };
/** 검수 기준을 처음 보는 사람도 알 수 있는 이름으로 */
export const CRITERION_KO: Record<string, string> = { A: "학회 억셉", B: "인용 수", C: "공식 코드" };

/** 사람 검토 대기열 항목 (src/lib/review.ts) */
export type ReviewItem = {
  paperId: string;
  name: string;
  title: string;
  verdict: string;
  held: boolean;
  promote: boolean;
  venue: string | null;
  codeUrl: string | null;
  flags: { id: number; kind: string; severity: string; detail: string; createdAt: string }[];
  claims: ClaimCheck[];
};
export type ReviewDecision = { paper_id: string; name: string; verdict: string; reason: string; created_at: string };
