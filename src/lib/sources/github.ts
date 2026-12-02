/**
 * GitHub 저장소 사실 수집 (④ 코드 저장소 감사의 "사실" 쪽).
 * 키 없이 시간당 60회. GITHUB_TOKEN이 있으면 5000회.
 */
import { politeFetch } from "./http";

export type RepoFacts = {
  repo: string;
  url: string;
  ok: boolean;
  error?: string;
  /** 404: 저장소가 없거나 비공개. 그 밖의 오류(요청 한도 403·네트워크)는 일시적이라 false */
  missing?: boolean;
  description: string | null;
  stars: number;
  license: string | null;
  archived: boolean;
  defaultBranch: string;
  /** 감사 기준 커밋 (라인 링크를 이 커밋에 고정) */
  sha: string;
  lastCommitAt: string | null;
  fileCount: number;
  /** 학습 스크립트로 보이는 파일 (최대 20개) */
  trainFiles: string[];
  /** README에 "coming soon", "under construction" 같은 문구 */
  placeholder: boolean;
  /** README에 보이는 체크포인트 링크 (Hugging Face 등) */
  checkpointLinks: string[];
};

const API = "https://api.github.com";

export function parseRepo(codeUrl: string | null | undefined): string | null {
  if (!codeUrl) return null;
  const m = codeUrl.match(/^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?].*)?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

function headers(accept = "application/vnd.github+json"): HeadersInit {
  const h: Record<string, string> = { Accept: accept, "X-GitHub-Api-Version": "2022-11-28" };
  if (process.env.GITHUB_TOKEN) h.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return h;
}

async function gh<T>(path: string, accept?: string): Promise<T> {
  const res = await politeFetch(`${API}${path}`, { source: "github", minGapMs: 400, retries: 2, init: { headers: headers(accept) } });
  if (!res.ok) throw new Error(`GitHub ${res.status} ${path}`);
  return (accept?.includes("raw") ? await res.text() : await res.json()) as T;
}

export const TRAIN_FILE = /(^|\/)(train|training|finetune|fine_tune|sft|distill|pretrain|run_train)[\w-]*\.(py|sh|yaml|yml)$/i;
const PLACEHOLDER = /coming soon|under construction|code will be (released|available)|to be released|stay tuned|\bTBD\b|\bTODO\b.*release/i;

export function readmeSignals(readme: string): { placeholder: boolean; checkpointLinks: string[] } {
  const links = [...readme.matchAll(/https?:\/\/(?:huggingface\.co|hf\.co|drive\.google\.com|zenodo\.org)\/[^\s)"'<>\]]+/gi)]
    .map((m) => m[0].replace(/[.,]+$/, ""))
    // 문서·논문·데이터셋·데모 페이지는 가중치가 아님
    .filter((u) => !/(huggingface\.co|hf\.co)\/(docs|papers|blog|datasets|spaces|learn|join|login)(\/|$)/i.test(u));
  return { placeholder: PLACEHOLDER.test(readme), checkpointLinks: [...new Set(links)].slice(0, 8) };
}

export async function repoFacts(repo: string): Promise<RepoFacts> {
  const base: RepoFacts = {
    repo,
    url: `https://github.com/${repo}`,
    ok: false,
    description: null,
    stars: 0,
    license: null,
    archived: false,
    defaultBranch: "main",
    sha: "",
    lastCommitAt: null,
    fileCount: 0,
    trainFiles: [],
    placeholder: false,
    checkpointLinks: [],
  };
  try {
    const r = await gh<{ description: string | null; stargazers_count: number; license: { spdx_id: string } | null; archived: boolean; default_branch: string }>(`/repos/${repo}`);
    const c = await gh<{ sha: string; commit: { committer: { date: string } } }>(`/repos/${repo}/commits/${encodeURIComponent(r.default_branch)}`);
    const tree = await gh<{ tree: { path: string; type: string }[] }>(`/repos/${repo}/git/trees/${c.sha}?recursive=1`);
    const files = tree.tree.filter((t) => t.type === "blob").map((t) => t.path);
    let readme = "";
    try {
      readme = await gh<string>(`/repos/${repo}/readme`, "application/vnd.github.raw+json");
    } catch {
      // README 없음
    }
    return {
      ...base,
      ok: true,
      description: r.description,
      stars: r.stargazers_count,
      license: r.license?.spdx_id && r.license.spdx_id !== "NOASSERTION" ? r.license.spdx_id : null,
      archived: r.archived,
      defaultBranch: r.default_branch,
      sha: c.sha,
      lastCommitAt: c.commit.committer.date,
      fileCount: files.length,
      trainFiles: files.filter((f) => TRAIN_FILE.test(f)).slice(0, 20),
      ...readmeSignals(readme),
    };
  } catch (e) {
    const error = String(e instanceof Error ? e.message : e);
    return { ...base, error, missing: /^GitHub 404 \/repos\/[^/]+\/[^/]+$/.test(error) };
  }
}

/** 감사 결과의 파일·라인이 실제로 있는지 (커밋 고정 raw 파일의 줄 수로 확인) */
export async function checkLines(repo: string, sha: string, path: string, start: number, end: number): Promise<string | null> {
  const clean = path.replace(/^\/+/, "");
  const res = await politeFetch(`https://raw.githubusercontent.com/${repo}/${sha}/${clean.split("/").map(encodeURIComponent).join("/")}`, {
    source: "github-raw",
    minGapMs: 150,
    retries: 1,
  });
  if (res.status === 404) return `파일 없음: ${clean} (커밋 ${sha.slice(0, 7)})`;
  if (!res.ok) return null; // 확인 불가는 막지 않는다
  const lines = (await res.text()).split("\n").length;
  if (start > lines || end > lines) return `${clean}은 ${lines}줄인데 L${start}-L${end}을 가리킴`;
  return null;
}

export function blobUrl(repo: string, sha: string, path: string, start: number, end?: number) {
  const clean = path.replace(/^\/+/, "");
  return `https://github.com/${repo}/blob/${sha}/${clean}#L${start}${end && end !== start ? `-L${end}` : ""}`;
}
