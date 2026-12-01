/** Paperclip 로컬 API 클라이언트 (localhost:3100, local_trusted 모드) */

export type PcIssue = {
  id: string;
  identifier: string;
  title: string;
  status: string;
  parentId: string | null;
  assigneeAgentId: string | null;
  activeRun: unknown;
  /** blocked일 때 이유. state가 "needs_attention"이면 사람이 풀어야 하고, "covered"는 하위 티켓을 기다리는 정상 대기 */
  blockerAttention?: { state?: string | null; reason?: string | null } | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

export type PcAgent = { id: string; name: string; role: string; status: string };
export type PcComment = { id: string; body: string; createdAt: string; authorAgentId: string | null };

export function paperclipUrl() {
  return (process.env.PAPERCLIP_URL ?? "http://localhost:3100").replace(/\/$/, "");
}

function companyId() {
  const id = process.env.PAPERCLIP_COMPANY_ID;
  if (!id) throw new Error("PAPERCLIP_COMPANY_ID가 설정되지 않았습니다 (.env.local)");
  return id;
}

async function pc<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${paperclipUrl()}/api${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Paperclip ${init?.method ?? "GET"} ${path} → ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

const unwrap = <T>(v: unknown, key: string): T[] =>
  (Array.isArray(v) ? v : ((v as Record<string, unknown>)?.[key] ?? [])) as T[];

export async function paperclipHealth(): Promise<{ ok: boolean; version?: string; error?: string }> {
  try {
    const h = await pc<{ status: string; version: string }>("/health");
    return { ok: h.status === "ok", version: h.version };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

let agentCache: PcAgent[] | null = null;
export async function listAgents(): Promise<PcAgent[]> {
  if (!agentCache) agentCache = unwrap<PcAgent>(await pc(`/companies/${companyId()}/agents`), "agents");
  return agentCache;
}

/** 역할로 에이전트를 찾는다. env로 덮어쓸 수 있음 */
export async function agentId(who: "ceo" | "digger" | "summarizer"): Promise<string> {
  const env = { ceo: process.env.PAPERCLIP_CEO_AGENT_ID, digger: process.env.PAPERCLIP_DIGGER_AGENT_ID, summarizer: process.env.PAPERCLIP_SUMMARIZER_AGENT_ID }[who];
  if (env) return env;
  const agents = await listAgents();
  const match = {
    ceo: (a: PcAgent) => a.role === "ceo",
    digger: (a: PcAgent) => /digger/i.test(a.name) || a.role === "researcher",
    summarizer: (a: PcAgent) => /summarizer/i.test(a.name),
  }[who];
  const a = agents.find(match);
  if (!a) throw new Error(`Paperclip에서 ${who} 에이전트를 찾지 못했습니다`);
  return a.id;
}

export async function createIssue(input: { title: string; description: string; assigneeAgentId: string; priority?: string }): Promise<PcIssue> {
  return pc<PcIssue>(`/companies/${companyId()}/issues`, {
    method: "POST",
    body: JSON.stringify({ status: "todo", priority: input.priority ?? "medium", ...input }),
  });
}

export async function getIssue(id: string): Promise<PcIssue> {
  return pc<PcIssue>(`/issues/${id}`);
}

export async function listIssues(): Promise<PcIssue[]> {
  return unwrap<PcIssue>(await pc(`/companies/${companyId()}/issues`), "issues");
}

export async function listComments(issueId: string): Promise<PcComment[]> {
  return unwrap<PcComment>(await pc(`/issues/${issueId}/comments`), "comments");
}

export function issueWebUrl(identifier: string | null) {
  if (!identifier) return null;
  return `${paperclipUrl()}/${identifier.split("-")[0]}/issues/${identifier}`;
}
