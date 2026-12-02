"use client";

/**
 * 주제 추가 — 왼쪽은 AI 도우미와 대화, 오른쪽은 대화하면서 채워지는 초안.
 * 초안은 직접 고칠 수 있고, AI는 고친 값을 존중해 이어서 정리한다.
 */
import { ArrowUp, Loader2, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { api, ApiError } from "@/lib/client";
import { STATIC_DEMO } from "@/lib/static-demo";
import { cn } from "@/lib/cn";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { Segmented } from "./ui/segmented";

type Seed = { arxivId: string; title: string; published: string | null };
type Period = "6m" | "1y" | "2y" | "all";
type Draft = { name: string; description: string; fields: string[]; keywords: string[]; seeds: Seed[]; exclude: string[]; period: Period };
type Msg = { role: "user" | "assistant"; content: string };
/** 읽기 전용 데모: 주제 도우미와 실제로 나눈 대화 한 번 (seed/topic-chat.json) */
type Recorded = { user: string; reply: string; quickReplies: string[]; ready: boolean; draft: Draft };

const EMPTY: Draft = { name: "", description: "", fields: [], keywords: [], seeds: [], exclude: [], period: "1y" };
const GREETING = "어떤 연구를 따라가고 싶으세요?";
const STARTERS = ["로봇 정책(VLA)의 on-policy 자기증류", "멀티모달 모델의 추론을 RL로 개선하는 연구", "LLM이 스스로 데이터를 만들어 성능을 높이는 연구"];
const PERIODS: { value: Period; label: string }[] = [
  { value: "6m", label: "6개월" },
  { value: "1y", label: "1년" },
  { value: "2y", label: "2년" },
  { value: "all", label: "전체" },
];

function sinceOf(p: Period) {
  if (p === "all") return "";
  const d = new Date();
  d.setMonth(d.getMonth() - (p === "6m" ? 6 : p === "1y" ? 12 : 24));
  return d.toISOString().slice(0, 10);
}

function slug(name: string) {
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
  return s.length >= 2 ? `${s}-${Date.now().toString(36).slice(-4)}` : `topic-${Date.now().toString(36)}`;
}

const inputCls =
  "w-full rounded-md border border-border bg-background px-2.5 text-sm outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-faint focus:border-neutral-400 focus:shadow-[0_0_0_3px_rgb(0_0_0/0.04)] focus-visible:outline-none";

function Field({ label, htmlFor, children, flash }: { label: string; htmlFor?: string; children: ReactNode; flash?: boolean }) {
  return (
    <div className={cn("-mx-2 rounded-md px-2 py-1.5 transition-colors duration-700", flash && "bg-blue/8")}>
      <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

function ChipInput({ id, values, onChange, placeholder }: { id: string; values: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [text, setText] = useState("");
  const add = () => {
    const v = text.trim().replace(/,$/, "");
    if (v && !values.includes(v)) onChange([...values, v]);
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add();
    } else if (e.key === "Backspace" && !text && values.length) onChange(values.slice(0, -1));
  };
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-1 rounded-md border border-border bg-background px-1 py-1 transition-[border-color,box-shadow] duration-150 focus-within:border-neutral-400">
      {values.map((k, i) => (
        <span key={k} className="inline-flex h-6 max-w-full items-center gap-0.5 rounded-sm bg-muted pl-1.5 pr-0.5 text-xs">
          <span className="truncate">{k}</span>
          <button type="button" onClick={() => onChange(values.filter((_, j) => j !== i))} aria-label={`${k} 빼기`} className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-neutral-200 hover:text-foreground">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        onBlur={add}
        placeholder={values.length ? "" : placeholder}
        className="h-6 min-w-[100px] flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-faint focus-visible:outline-none"
      />
    </div>
  );
}

export default function TopicWizard({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (r: { id: string; name: string; started: boolean; message?: string }) => void;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [quick, setQuick] = useState<string[]>(STARTERS);
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);
  const [chatErr, setChatErr] = useState<string | null>(null);
  const [aiOn, setAiOn] = useState<boolean | null>(null);
  const [d, setD] = useState<Draft>(EMPTY);
  const [flash, setFlash] = useState<string[]>([]);
  const [readyHint, setReadyHint] = useState(false);
  const [seedText, setSeedText] = useState("");
  const [seedBusy, setSeedBusy] = useState(false);
  const [seedErr, setSeedErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<"make" | "run" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [recorded, setRecorded] = useState<Recorded[]>([]);

  // 데모: 기록된 대화를 불러와 첫 질문을 빠른 답으로
  useEffect(() => {
    if (!open || !STATIC_DEMO) return;
    let alive = true;
    api<{ turns: Recorded[] }>("/api/topic-assistant/demo")
      .then((r) => {
        if (!alive) return;
        setRecorded(r.turns);
        setAiOn(true);
        setQuick(r.turns[0] ? [r.turns[0].user] : []);
      })
      .catch(() => alive && setAiOn(false));
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || STATIC_DEMO) return;
    let alive = true;
    api<{ ready: boolean }>("/api/topic-assistant")
      .then((r) => alive && setAiOn(r.ready))
      .catch(() => alive && setAiOn(false));
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [msgs, thinking]);

  const reset = () => {
    setMsgs([]);
    setQuick(STATIC_DEMO ? (recorded[0] ? [recorded[0].user] : []) : STARTERS);
    setText("");
    setChatErr(null);
    setD(EMPTY);
    setFlash([]);
    setReadyHint(false);
    setSeedText("");
    setSeedErr(null);
    setErr(null);
  };
  const close = () => {
    reset();
    onClose();
  };
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const name = d.name.trim() || d.description.trim().slice(0, 20);
  const canCreate = d.description.trim().length >= 8;

  const send = async (content: string, history = msgs) => {
    const t = content.trim();
    if (!t || thinking) return;
    const next = [...history, { role: "user" as const, content: t }];
    setMsgs(next);
    setText("");
    setQuick([]);
    setChatErr(null);
    setThinking(true);
    if (STATIC_DEMO) {
      // 기록된 대화: 같은 순서의 실제 답을 잠깐 뒤에 보여 줌
      const k = next.filter((m) => m.role === "user").length - 1;
      const r = recorded[k];
      await new Promise((ok) => setTimeout(ok, 900));
      if (r) {
        setMsgs([...next, { role: "assistant", content: r.reply }]);
        setQuick(recorded[k + 1] ? [recorded[k + 1].user] : []);
        setReadyHint(r.ready);
        const changed = (Object.keys(r.draft) as (keyof Draft)[]).filter((key) => JSON.stringify(r.draft[key]) !== JSON.stringify(d[key]));
        setD(r.draft);
        setFlash(changed);
        setTimeout(() => setFlash([]), 1400);
      }
      setThinking(false);
      return;
    }
    try {
      const r = await api<{ reply: string; quickReplies: string[]; ready: boolean; draft: Draft }>("/api/topic-assistant", {
        method: "POST",
        body: JSON.stringify({ messages: next, draft: d }),
      });
      setMsgs([...next, { role: "assistant", content: r.reply }]);
      setQuick(r.quickReplies);
      setReadyHint(r.ready);
      const changed = (Object.keys(r.draft) as (keyof Draft)[]).filter((k) => JSON.stringify(r.draft[k]) !== JSON.stringify(d[k]));
      setD(r.draft);
      setFlash(changed);
      setTimeout(() => setFlash([]), 1400);
    } catch (e) {
      if (e instanceof ApiError && e.status === 503) setAiOn(false);
      setChatErr(e instanceof Error ? e.message : String(e));
    } finally {
      setThinking(false);
      input.current?.focus();
    }
  };

  const retry = () => {
    const last = msgs[msgs.length - 1];
    if (last?.role === "user") void send(last.content, msgs.slice(0, -1));
  };

  const addSeed = async () => {
    if (!seedText.trim()) return;
    setSeedBusy(true);
    setSeedErr(null);
    try {
      const r = await api<Seed>(`/api/arxiv?q=${encodeURIComponent(seedText.trim())}`);
      if (!d.seeds.some((s) => s.arxivId === r.arxivId)) set({ seeds: [...d.seeds, r] });
      setSeedText("");
    } catch (e) {
      setSeedErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSeedBusy(false);
    }
  };

  const create = async (run: boolean) => {
    setBusy(run ? "run" : "make");
    setErr(null);
    const id = slug(name);
    try {
      await api("/api/topics", {
        method: "POST",
        body: JSON.stringify({
          id,
          name,
          definition: d.description.trim(),
          include_criteria: d.fields.length ? `갈래: ${d.fields.join(", ")}` : undefined,
          exclude_criteria: d.exclude.join("\n"),
          seed_papers: d.seeds.map((s) => `${s.title} (arXiv ${s.arxivId})`),
          keywords: d.keywords,
          fields: d.fields,
          since: sinceOf(d.period),
        }),
      });
    } catch (e) {
      setErr(e instanceof ApiError && e.errors ? e.errors.map((x) => x.message).join(", ") : e instanceof Error ? e.message : String(e));
      setBusy(null);
      return;
    }
    let started = false;
    let message: string | undefined;
    if (run) {
      try {
        await api(`/api/topics/${id}/run`, { method: "POST" });
        started = true;
      } catch (e) {
        message = e instanceof Error ? e.message : String(e);
      }
    }
    setBusy(null);
    reset();
    onDone({ id, name, started, message });
  };

  const shown = useMemo(() => [{ role: "assistant" as const, content: GREETING }, ...msgs], [msgs]);
  const fl = (k: keyof Draft) => flash.includes(k);

  return (
    <Dialog open={open} onOpenChange={(v) => !v && close()} title="주제 추가" className="h-[min(720px,calc(100dvh-32px))] max-w-[960px]">
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_340px] md:grid-rows-1">
        {/* 대화 */}
        <section className="flex min-h-0 flex-col">
          <header className="flex h-13 shrink-0 items-center gap-2 border-b border-border px-5">
            <span className="flex size-6 items-center justify-center rounded-md bg-ink text-white">
              <Sparkles className="size-3.5" />
            </span>
            <h2 className="text-base font-semibold">주제 추가</h2>
            <span className="text-sm text-muted-foreground">AI 도우미와 정리하기</span>
          </header>

          <div ref={scroller} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5">
            {shown.map((m, i) =>
              m.role === "assistant" ? (
                <div key={i} className="flex max-w-[88%] gap-2.5">
                  <span aria-hidden className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-secondary-foreground">
                    <Sparkles className="size-3.5" />
                  </span>
                  <p className="whitespace-pre-wrap pt-0.5 text-base leading-relaxed">{m.content}</p>
                </div>
              ) : (
                <div key={i} className="flex justify-end">
                  <p className="max-w-[80%] whitespace-pre-wrap rounded-lg rounded-br-sm bg-ink px-3.5 py-2 text-base leading-relaxed text-white">{m.content}</p>
                </div>
              ),
            )}
            {thinking && (
              <div className="flex gap-2.5" aria-live="polite">
                <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-secondary-foreground">
                  <Sparkles className="size-3.5" />
                </span>
                <span className="flex items-center gap-1 pt-1.5" aria-label="답을 쓰는 중">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="pm-live size-1.5 rounded-full bg-faint" style={{ animationDelay: `${i * 0.2}s` }} />
                  ))}
                </span>
              </div>
            )}
            {chatErr && (
              <div className="ml-8 rounded-md bg-danger/8 px-3 py-2 text-sm text-danger">
                {chatErr}
                {aiOn !== false && msgs[msgs.length - 1]?.role === "user" && (
                  <button onClick={retry} className="ml-2 font-medium underline underline-offset-2">
                    다시 시도
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-border px-4 pb-4 pt-3">
            {aiOn === false ? (
              <p className="rounded-md bg-subtle px-3 py-2.5 text-sm text-muted-foreground">
                AI 도우미 꺼짐. <code className="rounded-sm bg-muted px-1 text-xs">.env.local</code>에 <code className="rounded-sm bg-muted px-1 text-xs">OPENROUTER_API_KEY</code> 설정 필요. 오른쪽 초안은 직접 입력 가능.
              </p>
            ) : (
              <>
                {quick.length > 0 && !thinking && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {quick.map((q) => (
                      <button key={q} onClick={() => send(q)} className="min-h-7 rounded-2xl border border-border px-3 py-1 text-left text-sm leading-snug text-secondary-foreground transition-colors hover:border-neutral-300 hover:bg-subtle hover:text-foreground">
                        {q}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex items-end gap-2 rounded-lg border border-border bg-background p-1.5 pl-3 transition-[border-color,box-shadow] duration-150 focus-within:border-neutral-400 focus-within:shadow-[0_0_0_3px_rgb(0_0_0/0.04)]">
                  <textarea
                    ref={input}
                    autoFocus
                    rows={1}
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      e.target.style.height = "auto";
                      e.target.style.height = `${Math.min(120, e.target.scrollHeight)}px`;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void send(text);
                      }
                    }}
                    disabled={STATIC_DEMO}
                    placeholder={STATIC_DEMO ? "데모에서는 위의 기록된 답을 눌러 이어 갑니다" : msgs.length ? "답하기" : "관심 연구를 자유롭게 입력"}
                    aria-label="메시지"
                    className="max-h-[120px] min-h-7 flex-1 resize-none bg-transparent py-1 text-base outline-none placeholder:text-faint focus-visible:outline-none"
                  />
                  <Button variant="primary" size="icon" aria-label="보내기" disabled={!text.trim() || thinking} onClick={() => send(text)}>
                    {thinking ? <Loader2 className="animate-spin" /> : <ArrowUp />}
                  </Button>
                </div>
              </>
            )}
          </div>
        </section>

        {/* 초안 */}
        <aside className="flex min-h-0 flex-col border-t border-border bg-subtle md:border-l md:border-t-0">
          <header className="flex h-13 shrink-0 items-center justify-between border-b border-border px-5 pr-12">
            <h3 className="text-sm font-semibold">초안</h3>
          </header>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-5 py-3">
            <Field label="이름" htmlFor="tw-name" flash={fl("name")}>
              <input id="tw-name" value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder={name || "대화 내용으로 자동 입력"} className={cn(inputCls, "h-8")} />
            </Field>
            <Field label="주제 범위" htmlFor="tw-desc" flash={fl("description")}>
              <textarea
                id="tw-desc"
                rows={5}
                value={d.description}
                onChange={(e) => set({ description: e.target.value })}
                placeholder="어떤 논문을 넣고 뺄지 기준이 되는 설명"
                className={cn(inputCls, "resize-none py-1.5 leading-relaxed")}
              />
            </Field>
            <Field label="갈래 (선택)" htmlFor="tw-fields" flash={fl("fields")}>
              <ChipInput id="tw-fields" values={d.fields} onChange={(v) => set({ fields: v })} placeholder="예: 텍스트, 멀티모달, 로봇. Enter로 추가" />
            </Field>
            <Field label="검색 키워드" htmlFor="tw-kw" flash={fl("keywords")}>
              <ChipInput id="tw-kw" values={d.keywords} onChange={(v) => set({ keywords: v })} placeholder="Enter로 추가" />
            </Field>
            <Field label="출발 논문" htmlFor="tw-seed" flash={fl("seeds")}>
              {d.seeds.length > 0 && (
                <ul className="mb-1.5 space-y-1">
                  {d.seeds.map((s) => (
                    <li key={s.arxivId} className="flex items-start gap-2 rounded-md border border-border bg-background px-2.5 py-1.5">
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 text-sm font-medium leading-snug">{s.title}</span>
                        <span className="text-xs text-muted-foreground">arXiv {s.arxivId}</span>
                      </span>
                      <button type="button" aria-label="빼기" onClick={() => set({ seeds: d.seeds.filter((x) => x.arxivId !== s.arxivId) })} className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground">
                        <X className="size-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex gap-1.5">
                <input
                  id="tw-seed"
                  value={seedText}
                  onChange={(e) => setSeedText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void addSeed();
                    }
                  }}
                  placeholder="arXiv 링크 또는 ID"
                  className={cn(inputCls, "h-8 flex-1")}
                />
                <Button size="md" onClick={addSeed} disabled={STATIC_DEMO || seedBusy || !seedText.trim()}>
                  {seedBusy ? <Loader2 className="animate-spin" /> : "추가"}
                </Button>
              </div>
              {seedErr && <p className="mt-1 text-xs text-danger">{seedErr}</p>}
            </Field>
            <Field label="제외" htmlFor="tw-ex" flash={fl("exclude")}>
              <ChipInput id="tw-ex" values={d.exclude} onChange={(v) => set({ exclude: v })} placeholder="예: Survey 논문" />
            </Field>
            <Field label="기간" flash={fl("period")}>
              <Segmented size="sm" label="기간" value={d.period} onChange={(v) => set({ period: v })} items={PERIODS} />
            </Field>
          </div>
          <div className="shrink-0 space-y-2 border-t border-border px-5 py-3">
            {err && <p className="text-sm text-danger">{err}</p>}
            <div className="flex gap-2">
              <Button className="flex-1" onClick={() => create(false)} disabled={STATIC_DEMO || !canCreate || !!busy}>
                {busy === "make" ? <Loader2 className="animate-spin" /> : "만들기만"}
              </Button>
              <Button variant="primary" className={cn("flex-[1.4]", readyHint && canCreate && "ring-2 ring-blue/30 ring-offset-1")} onClick={() => create(true)} disabled={STATIC_DEMO || !canCreate || !!busy}>
                {busy === "run" ? <Loader2 className="animate-spin" /> : "만들고 찾기 시작"}
              </Button>
            </div>
            {STATIC_DEMO ? (
              <p className="text-xs text-muted-foreground">읽기 전용 데모라 만들 수 없습니다. 실제로는 여기서 만들면 바로 첫 검색 티켓이 CEO에게 갑니다.</p>
            ) : (
              !canCreate && <p className="text-xs text-muted-foreground">주제 범위와 분야 입력 필요</p>
            )}
          </div>
        </aside>
      </div>
    </Dialog>
  );
}
