/**
 * 읽기 전용 데모(GitHub Pages). `npm run pages:build`가 NEXT_PUBLIC_STATIC_DEMO=1로 정적 사이트를 만들고,
 * 화면이 부르는 GET API 응답은 미리 JSON 파일로 떠 둔다. 이 파일은 화면과 빌드 스크립트가 함께 쓴다.
 */
export const STATIC_DEMO = process.env.NEXT_PUBLIC_STATIC_DEMO === "1";
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
export const REPO_URL = process.env.NEXT_PUBLIC_REPO_URL ?? "";
export const DATA_DIR = "demo-data";

const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, "_");

/** "/api/graph?topic=x&rejected=1" → "demo-data/graph/topic-x__rejected-1.json" (질의 순서와 무관) */
export function staticFile(apiPath: string): string {
  const url = new URL(apiPath, "http://local");
  const route = url.pathname.replace(/^\/api\//, "").split("/").map((p) => safe(decodeURIComponent(p))).join("/");
  const query = [...url.searchParams.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${safe(k)}-${safe(v)}`)
    .join("__");
  return `${DATA_DIR}/${route}${query ? `/${query}` : ""}.json`;
}

/** BibTeX 받기 주소: 서버에서는 API, 데모에서는 미리 만든 파일 */
export function bibtexHref(opts: { topic?: string | null; watching?: boolean } = {}): string {
  if (STATIC_DEMO) return `${BASE_PATH}/${DATA_DIR}/bibtex/${safe(opts.topic || "all")}${opts.watching ? "-watching" : ""}.bib`;
  const q = new URLSearchParams();
  if (opts.topic) q.set("topic", opts.topic);
  if (opts.watching) q.set("watching", "1");
  const s = q.toString();
  return `/api/export/bibtex${s ? `?${s}` : ""}`;
}
