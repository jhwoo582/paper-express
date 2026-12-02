"use client";

/**
 * 설정 — 처음 설정 안내, 주제, 검수 기준, 알림, 자동 실행, 실행 기록, 내보내기.
 * 예전 관리 화면(/admin)을 대신한다. 서비스 화면과 같은 안내판 체계(검은 띠, 노선 번호, 굵은 구분선).
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, lineColor, timeAgo, type Run, type Status, type Topic } from "@/lib/client";
import { bibtexHref } from "@/lib/static-demo";
import { PageShell, Section } from "./PageShell";
import { cn } from "@/lib/cn";
import { LineBullet } from "./ui/line-bullet";

type Criteria = { venues: string[]; citationMin: number; institutions: string };
type Settings = {
  criteria: Criteria;
  defaults: Criteria;
  notify: { supported: boolean; enabled: boolean };
  auto: { dailySearch: boolean; autoDispatch: boolean; lastDaily: string | null; lastWatcher: string | null };
};
type FullStatus = Status & { agents: Record<string, boolean>; openRouter: boolean; node: string; topics: number };

const KIND: Record<string, string> = { subscribe: "Search", rereview: "Re-review", audit: "Code audit", insight: "Brief", relations: "Relations" };
const STAGE: Record<string, string> = { queued: "대기", planning: "계획", collect: "수집", review: "검수", summarize: "작성", saved: "저장", done: "완료", blocked: "막힘", cancelled: "취소" };


function Check({ ok, label, hint, optional }: { ok: boolean; label: string; hint: ReactNode; optional?: boolean }) {
  return (
    <li className="grid grid-cols-[20px_minmax(0,1fr)] gap-x-3 border-t border-border py-3 first:border-t-0">
      <span aria-hidden className={cn("mt-0.5 flex size-5 items-center justify-center rounded-full text-[11px] font-bold", ok ? "bg-foreground text-background" : optional ? "border-2 border-dashed border-neutral-300" : "border-2 border-foreground")}>
        {ok ? "✓" : ""}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold">
          {label}
          {optional && <span className="ml-1.5 font-normal text-muted-foreground">선택</span>}
          <span className="sr-only">{ok ? ", 완료" : ", 할 일"}</span>
        </p>
        {!ok && <div className="mt-1 text-sm text-muted-foreground">{hint}</div>}
      </div>
    </li>
  );
}

const Code = ({ children }: { children: ReactNode }) => <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12.5px] text-foreground">{children}</code>;

function Action({ onClick, busy, children, primary }: { onClick: () => void; busy?: boolean; children: ReactNode; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={cn(
        "h-9 rounded-full px-4 text-sm font-semibold transition-colors disabled:opacity-50",
        primary ? "bg-foreground text-background hover:bg-neutral-800" : "border border-border hover:border-foreground",
      )}
    >
      {busy ? "처리 중" : children}
    </button>
  );
}

export default function SettingsApp() {
  const [status, setStatus] = useState<FullStatus | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [kb, setKb] = useState<{ dir: string; enabled: boolean; lastExport: string | null } | null>(null);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [pending, setPending] = useState(0);
  const [venues, setVenues] = useState("");
  const [cite, setCite] = useState("15");
  const [inst, setInst] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);

  const load = useCallback(() => {
    api<FullStatus>("/api/status").then(setStatus).catch(() => undefined);
    api<{ dir: string; enabled: boolean; lastExport: string | null }>("/api/kb").then(setKb).catch(() => undefined);
    api<Settings>("/api/settings")
      .then((s) => {
        setSettings(s);
        setVenues(s.criteria.venues.join(", "));
        setCite(String(s.criteria.citationMin));
        setInst(s.criteria.institutions);
      })
      .catch(() => undefined);
    api<Topic[]>("/api/topics").then(setTopics).catch(() => undefined);
    api<{ runs: Run[] }>("/api/runs").then((r) => setRuns(r.runs.slice(0, 15))).catch(() => undefined);
    api<{ pending: unknown[] }>("/api/rereviews").then((r) => setPending(r.pending.length)).catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    setMsg(null);
    try {
      setMsg({ text: await fn() });
      load();
    } catch (e) {
      setMsg({ text: String((e as Error).message ?? e), error: true });
    } finally {
      setBusy(null);
    }
  };

  const saveCriteria = () =>
    act("criteria", async () => {
      const list = venues.split(/[,\n]/).map((v) => v.trim()).filter(Boolean);
      await api("/api/settings", { method: "PUT", body: JSON.stringify({ criteria: { venues: list, citationMin: Number(cite), institutions: inst } }) });
      return "검수 기준 저장. 다음 실행부터 적용";
    });

  const ready = status ? status.paperclip.ok && Object.values(status.agents ?? {}).every(Boolean) && status.topics > 0 : false;

  return (
    <PageShell current="/settings" title="Settings" desc={ready ? "모든 연결이 준비됐습니다." : "아래 순서대로 연결하면 매일 새 논문을 찾고 억셉을 지켜봅니다."}>
        {msg && <p className={cn("rounded-md px-3 py-2 text-sm", msg.error ? "bg-danger/10 text-danger" : "bg-muted text-foreground")}>{msg.text}</p>}

        <Section id="start" title="시작하기" desc="에이전트 조직은 Paperclip에서 돌고, 이 앱은 그 결과를 저장하고 보여 줍니다. 노선도와 Updates는 Paperclip 없이도 볼 수 있습니다.">
          {status ? (
            <ul>
              <Check ok={Number(status.node.split(".")[0]) >= 22} label={`Node ${status.node}`} hint="Node 22.13 이상이 필요합니다 (내장 SQLite 사용)." />
              <Check
                ok={status.paperclip.ok}
                label="Paperclip 연결"
                hint={
                  <>
                    Paperclip을 실행하고 <Code>.env.local</Code>의 <Code>PAPERCLIP_URL</Code>, <Code>PAPERCLIP_COMPANY_ID</Code>를 채웁니다.
                  </>
                }
              />
              <Check
                ok={Object.values(status.agents ?? {}).every(Boolean)}
                label={`에이전트 세 역할 (CEO ${status.agents?.ceo ? "있음" : "없음"}, Digger ${status.agents?.digger ? "있음" : "없음"}, Summarizer ${status.agents?.summarizer ? "있음" : "없음"})`}
                hint={
                  <>
                    Paperclip 회사에 CEO, Digger, Summarizer 에이전트를 만들고 <Code>npm run agents:apply -- v2</Code>로 지시문을 넣습니다.
                  </>
                }
              />
              <Check ok={status.openRouter} label="주제 도우미 (OpenRouter 키)" optional hint={<>주제를 대화로 만들려면 <Code>OPENROUTER_API_KEY</Code>를 넣습니다. 없어도 직접 입력할 수 있습니다.</>} />
              <Check ok={status.s2Key} label="Semantic Scholar 키" optional hint={<>없어도 되지만 요청 제한이 잦습니다. <Code>S2_API_KEY</Code>.</>} />
              <Check ok={status.topics > 0} label="첫 주제" hint={<>노선도 화면 위쪽 <strong>+</strong> 로 주제를 만듭니다.</>} />
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">확인하는 중</p>
          )}
        </Section>

        <Section id="topics" title="주제" desc="주제마다 노선 하나. 매일 자동으로 찾지만 지금 바로 찾게 할 수도 있습니다.">
          {topics.length === 0 ? (
            <p className="text-sm text-muted-foreground">아직 주제가 없습니다.</p>
          ) : (
            <ul className="divide-y divide-border border-y border-border">
              {topics.map((t, i) => (
                <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                  <LineBullet n={i + 1} color={lineColor(i)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">{t.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Verified {t.approved}, candidates {t.candidates}{t.last_run_at ? `, last run ${timeAgo(t.last_run_at)}` : ""}
                      {t.running && ", running"}
                    </p>
                  </div>
                  <a href={bibtexHref({ topic: t.id })} className="text-sm font-semibold underline decoration-neutral-300 underline-offset-4 hover:decoration-foreground">
                    BibTeX
                  </a>
                  <Action busy={busy === `run:${t.id}`} onClick={() => act(`run:${t.id}`, async () => `${t.name}: ${(await api<{ issue: string }>(`/api/topics/${t.id}/run`, { method: "POST" })).issue} 시작`)}>
                    지금 찾기
                  </Action>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section id="criteria" title="검수 기준" desc="셋 중 하나만 충족하면 Verified. 확인하지 못한 기준은 충족하지 않은 것으로 봅니다. 바꾼 값은 Watcher와 다음 에이전트 실행부터 적용됩니다.">
          <div className="space-y-5">
            <label className="block">
              <span className="text-sm font-bold">A. 학회 본 트랙 억셉</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">쉼표로 구분. 워크숍·Findings는 본 트랙으로 보지 않습니다.</span>
              <textarea id="set-venues" rows={2} value={venues} onChange={(e) => setVenues(e.target.value)} className="mt-2 w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground" />
            </label>
            <label className="block">
              <span className="text-sm font-bold">B. 인용 수</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">Semantic Scholar 기준, 이 횟수 이상이면 충족</span>
              <span className="mt-2 flex items-center gap-2">
                <input id="set-cite" type="number" min={1} value={cite} onChange={(e) => setCite(e.target.value)} className="h-9 w-24 rounded-md border border-border bg-background px-3 text-sm tabular-nums outline-none focus:border-foreground" />
                <span className="text-sm text-muted-foreground">회 이상</span>
              </span>
            </label>
            <label className="block">
              <span className="text-sm font-bold">C. 공식 코드 + 주요 기관</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">주요 기관 목록. 코드가 &quot;coming soon&quot;이면 공개로 보지 않습니다.</span>
              <textarea id="set-inst" rows={3} value={inst} onChange={(e) => setInst(e.target.value)} className="mt-2 w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground" />
            </label>
            <div className="flex gap-2">
              <Action primary busy={busy === "criteria"} onClick={saveCriteria}>
                저장
              </Action>
              {settings && (
                <Action
                  onClick={() => {
                    setVenues(settings.defaults.venues.join(", "));
                    setCite(String(settings.defaults.citationMin));
                    setInst(settings.defaults.institutions);
                  }}
                >
                  기본값으로
                </Action>
              )}
            </div>
          </div>
        </Section>

        <Section id="kb" title="지식베이스" desc="노선도의 논문(Verified·Tracking)을 Markdown 위키로 내보냅니다. 논문마다 한 페이지, 주제 페이지, 색인이 [[위키 링크]]로 이어져 Obsidian이나 llm-wiki 같은 에이전트가 바로 읽을 수 있습니다. 바뀐 것이 있으면 자동으로 다시 씁니다.">
          {kb && (
            <div className="space-y-3">
              <p className="text-sm">
                폴더 <Code>{kb.dir}</Code>
              </p>
              <p className="text-sm text-muted-foreground">
                {kb.enabled ? "자동 내보내기 켜짐" : "자동 내보내기 꺼짐"}
                {kb.lastExport ? `, 마지막 ${timeAgo(kb.lastExport)}` : ""}. 경로는 .env.local의 KB_DIR로 바꿉니다. 메모는 notes/ 폴더에 두면 덮어쓰지 않습니다.
              </p>
              <div className="flex flex-wrap gap-2">
                <Action primary busy={busy === "kb"} onClick={() => act("kb", async () => {
                  const r = await api<{ written: number; papers: number }>("/api/kb", { method: "POST", body: JSON.stringify({ enabled: true }) });
                  return `지식베이스: 논문 ${r.papers}편, 파일 ${r.written}개 갱신`;
                })}>
                  지금 내보내기
                </Action>
                {kb.enabled && (
                  <Action busy={busy === "kb-off"} onClick={() => act("kb-off", async () => (await api("/api/kb", { method: "POST", body: JSON.stringify({ enabled: false }) }), "자동 내보내기를 껐습니다"))}>
                    자동 내보내기 끄기
                  </Action>
                )}
              </div>
            </div>
          )}
        </Section>

        <Section id="notify" title="알림" desc="Tracking 중인 프리프린트가 Accepted되거나, 새 Verified 논문·Brief가 생기면 바탕화면 알림을 보냅니다.">
          {settings?.notify.supported ? (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={settings.notify.enabled}
                onClick={() => act("notify", async () => {
                  await api("/api/settings", { method: "PUT", body: JSON.stringify({ notify: { enabled: !settings.notify.enabled } }) });
                  return settings.notify.enabled ? "알림 끔" : "알림 켬";
                })}
                className={cn("relative h-7 w-12 rounded-full transition-colors", settings.notify.enabled ? "bg-foreground" : "bg-neutral-300")}
              >
                <span className={cn("absolute top-1 size-5 rounded-full bg-white shadow transition-[left]", settings.notify.enabled ? "left-6" : "left-1")} />
                <span className="sr-only">바탕화면 알림</span>
              </button>
              <span className="text-sm font-semibold">{settings.notify.enabled ? "켜짐" : "꺼짐"}</span>
              <Action busy={busy === "notify-test"} onClick={() => act("notify-test", async () => (await api("/api/settings/notify-test", { method: "POST" }), "알림을 보냈습니다. 안 보이면 시스템 설정 > 알림에서 '스크립트 편집기'를 허용하세요"))}>
                알림 보내 보기
              </Action>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">바탕화면 알림은 macOS에서만 지원합니다. 새 소식은 노선도 화면의 Updates에서 볼 수 있습니다.</p>
          )}
        </Section>

        <Section id="auto" title="자동 실행" desc="worker가 켜져 있으면 하루 한 번(컴퓨터를 켠 뒤 첫 확인 때) 새 프리프린트를 찾고, 주 1회는 기간 전체에서 억셉된 논문을 넓게 찾습니다.">
          {settings && status && (
            <dl className="grid grid-cols-[150px_minmax(0,1fr)] border-b border-border text-sm">
              {(
                [
                  ["매일 새 논문 찾기", settings.auto.dailySearch ? "켜짐" : <>꺼짐 (<Code>DAILY_SEARCH=1</Code>)</>],
                  ["재검수·해설 자동 전송", settings.auto.autoDispatch ? "켜짐" : <>꺼짐 (<Code>AUTO_DISPATCH=1</Code>)</>],
                  ["마지막 하루 실행", settings.auto.lastDaily ?? "아직 없음"],
                  ["마지막 Watcher 확인", settings.auto.lastWatcher ? timeAgo(settings.auto.lastWatcher) : "아직 없음"],
                  ["이번 주 에이전트 실행", `${status.cap.used} / ${status.cap.cap}회`],
                ] as [string, ReactNode][]
              ).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="border-t border-border py-2.5 text-muted-foreground">{k}</dt>
                  <dd className="border-t border-border py-2.5">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Action busy={busy === "watcher"} onClick={() => act("watcher", async () => {
              const r = await api<{ checked: number; changes: number }>("/api/watcher", { method: "POST", body: "{}" });
              return `Watcher: ${r.checked}편 확인, 변화 ${r.changes}건`;
            })}>
              Watcher 지금 확인
            </Action>
            <Action busy={busy === "rereview"} onClick={() => act("rereview", async () => `재검수 ${(await api<{ issue: string; count: number }>("/api/rereviews", { method: "POST" })).count}건 보냄`)}>
              재검수 보내기{pending ? ` (${pending}건 대기)` : ""}
            </Action>
          </div>
        </Section>

        <Section id="runs" title="실행 기록" desc="에이전트에게 보낸 티켓. 번호를 누르면 Paperclip에서 열립니다.">
          {runs.length === 0 ? (
            <p className="text-sm text-muted-foreground">아직 실행이 없습니다.</p>
          ) : (
            <ul className="divide-y divide-border border-y border-border text-sm">
              {runs.map((r) => (
                <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 py-2.5">
                  <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">
                    {r.issueUrl ? (
                      <a href={r.issueUrl} target="_blank" rel="noreferrer" className="underline decoration-neutral-300 underline-offset-4 hover:text-foreground">
                        {r.issue_identifier}
                      </a>
                    ) : (
                      r.issue_identifier
                    )}
                  </span>
                  <span className="font-semibold">{KIND[r.kind] ?? r.kind}</span>
                  {r.topic_name && <span className="text-muted-foreground">{r.topic_name}</span>}
                  <span className={cn("ml-auto text-xs font-semibold", r.status === "blocked" ? "text-danger" : r.status === "active" ? "text-foreground" : "text-muted-foreground")}>
                    {r.status === "active" ? STAGE[r.stage] ?? r.stage : r.status === "done" ? "완료" : STAGE[r.status] ?? r.status}
                  </span>
                  <span className="w-20 text-right text-xs tabular-nums text-muted-foreground">{timeAgo(r.started_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section id="export" title="내보내기" desc="Verified 논문을 BibTeX로. Zotero나 LaTeX에 바로 가져갈 수 있습니다.">
          <div className="flex flex-wrap gap-2">
            <a href={bibtexHref()} className="inline-flex h-9 items-center rounded-full bg-foreground px-4 text-sm font-semibold text-background hover:bg-neutral-800">
              모든 주제 BibTeX
            </a>
            <a href={bibtexHref({ watching: true })} className="inline-flex h-9 items-center rounded-full border border-border px-4 text-sm font-semibold hover:border-foreground">
              Tracking 포함
            </a>
          </div>
        </Section>
    </PageShell>
  );
}
