"use client";

/** Ask: 노선도 논문으로 답하는 채팅. 답변이 글자 단위로 흐르고, 문장마다 출처 번호가 붙는다 */
import { ArrowUp, ExternalLink, RotateCcw, Square, ThumbsDown, ThumbsUp } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/client";
import { STATIC_DEMO } from "@/lib/static-demo";
import { cn } from "@/lib/cn";
import { PageShell } from "./PageShell";

type Src = { n: number; id: string; paperId: string | null; topicId: string | null; name: string; kind: string; status: string | null; text: string };
type Turn = { role: "user" | "assistant"; content: string; sources?: Src[]; error?: string; rating?: "up" | "down"; done?: boolean };
/** 읽기 전용 데모: 평가 때 기록한 실제 질문·답변·출처 */
type Sample = { question: string; answer: string; sources: Src[] };

const STORE = "paper-express:ask";
const SUGGEST = ["OPSD 논문들은 teacher에게 어떤 정보를 주나요?", "코드가 공개된 Verified 논문은 뭐가 있어?", "토크나이저 확장 쪽에서 아직 열린 연구 갭은?", "도구 호출 RL에서 크레딧 할당은 어떻게 하나요?"];

/** 답변 안의 [1], [2][3]을 출처 버튼으로 */
function withCitations(text: string, sources: Src[] | undefined, onCite: (n: number) => void): ReactNode[] {
  const parts = text.split(/(\[\d+\])/g);
  return parts.map((p, i) => {
    const m = /^\[(\d+)\]$/.exec(p);
    if (!m) return <Fragment key={i}>{p}</Fragment>;
    const n = Number(m[1]);
    const src = sources?.find((s) => s.n === n);
    if (!src) return <Fragment key={i}>{p}</Fragment>;
    return (
      <button
        key={i}
        type="button"
        title={`${src.name} · ${src.kind}`}
        onClick={() => onCite(n)}
        className="mx-0.5 inline-flex h-[18px] min-w-[18px] -translate-y-0.5 items-center justify-center rounded-full bg-muted px-1 align-middle text-[11px] font-bold tabular-nums text-foreground hover:bg-foreground hover:text-background"
      >
        {n}
      </button>
    );
  });
}

function Answer({ turn, question, onRate }: { turn: Turn; question: string; onRate: (r: "up" | "down", note?: string) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState("");
  const cited = new Set([...turn.content.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
  const shown = (turn.sources ?? []).filter((s) => cited.has(s.n));
  return (
    <div className="min-w-0">
      <div className="whitespace-pre-wrap text-[15.5px] leading-[1.75]">
        {withCitations(turn.content, turn.sources, (n) => setOpen((o) => (o === n ? null : n)))}
        {!turn.done && !turn.error && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-foreground align-middle" />}
      </div>
      {turn.error && <p className="mt-2 text-sm text-[#c62828]">{turn.error}</p>}

      {turn.done && shown.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {shown.map((s) => (
            <li key={s.n} className={cn("rounded-md border px-3 py-2 text-sm transition-colors", open === s.n ? "border-foreground" : "border-border")}>
              <button type="button" onClick={() => setOpen((o) => (o === s.n ? null : s.n))} className="flex w-full items-center gap-2 text-left">
                <span className="flex size-[18px] shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-bold tabular-nums">{s.n}</span>
                <span className="truncate font-semibold">{s.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {s.kind}
                  {s.status ? `, ${s.status}` : ""}
                </span>
                {s.paperId && (
                  <a href={`https://arxiv.org/abs/${s.paperId}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} aria-label="arXiv" className="ml-auto shrink-0 text-muted-foreground hover:text-foreground">
                    <ExternalLink className="size-3.5" />
                  </a>
                )}
              </button>
              {open === s.n && <p className="mt-2 leading-relaxed text-secondary-foreground">{s.text}</p>}
            </li>
          ))}
        </ul>
      )}

      {turn.done && !turn.error && !STATIC_DEMO && (
        <div className="mt-2 flex flex-wrap items-center gap-1 text-muted-foreground">
          {turn.rating ? (
            <span className="text-xs">{turn.rating === "up" ? "도움 됨으로 기록" : "틀림으로 기록"}</span>
          ) : (
            <>
              <button type="button" aria-label="도움 됨" onClick={() => onRate("up")} className="flex size-7 items-center justify-center rounded-md hover:bg-muted hover:text-foreground">
                <ThumbsUp className="size-3.5" />
              </button>
              <button type="button" aria-label="틀림" onClick={() => setNoting(true)} className="flex size-7 items-center justify-center rounded-md hover:bg-muted hover:text-foreground">
                <ThumbsDown className="size-3.5" />
              </button>
              {noting && (
                <form
                  className="flex flex-1 gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    onRate("down", note);
                  }}
                >
                  <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="무엇이 틀렸나요? (선택)" aria-label={`${question} 피드백`} className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 text-sm outline-none focus:border-foreground" />
                  <button type="submit" className="h-8 rounded-md bg-foreground px-3 text-sm font-semibold text-background">
                    보내기
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function AskApp() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const playing = useRef<ReturnType<typeof setInterval> | null>(null);

  // 데모: 기록해 둔 답변 불러오기
  useEffect(() => {
    if (!STATIC_DEMO) return;
    api<{ samples: Sample[] }>("/api/ask/samples")
      .then((r) => setSamples(r.samples))
      .catch(() => undefined);
    return () => {
      if (playing.current) clearInterval(playing.current);
    };
  }, []);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "[]") as Turn[];
      // 지난 대화 이어 보기 (진행 중이던 답은 끝난 것으로)
      if (Array.isArray(saved)) setTurns(saved.map((t) => ({ ...t, done: true })));
    } catch {
      // 저장소를 못 쓰면 새 대화
    }
  }, []);
  useEffect(() => {
    try {
      if (!busy) localStorage.setItem(STORE, JSON.stringify(turns.slice(-30)));
    } catch {
      // 무시
    }
  }, [turns, busy]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns.length, busy]);

  const patchLast = (fn: (t: Turn) => Turn) => setTurns((ts) => ts.map((t, i) => (i === ts.length - 1 ? fn(t) : t)));

  /** 데모: 기록된 답변을 실제 답변처럼 글자 단위로 흘려 보여 줌 */
  const play = useCallback(
    (q: string) => {
      const s = samples.find((x) => x.question === q);
      if (!s || busy) return;
      setTurns((ts) => [...ts, { role: "user", content: s.question, done: true }, { role: "assistant", content: "", sources: s.sources }]);
      setBusy(true);
      let at = 0;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const step = reduced ? s.answer.length : 4;
      playing.current = setInterval(() => {
        at = Math.min(s.answer.length, at + step);
        const done = at >= s.answer.length;
        setTurns((ts) => ts.map((t, i) => (i === ts.length - 1 ? { ...t, content: s.answer.slice(0, at), done } : t)));
        if (done) {
          if (playing.current) clearInterval(playing.current);
          playing.current = null;
          setBusy(false);
        }
      }, 16);
    },
    [samples, busy],
  );

  const send = useCallback(
    async (q: string) => {
      const question = q.trim();
      if (!question || busy || STATIC_DEMO) return;
      const history = [...turns.filter((t) => !t.error).map((t) => ({ role: t.role, content: t.content })), { role: "user" as const, content: question }];
      setTurns((ts) => [...ts, { role: "user", content: question, done: true }, { role: "assistant", content: "" }]);
      setInput("");
      setBusy(true);
      const ctrl = new AbortController();
      abort.current = ctrl;
      try {
        const res = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: history }), signal: ctrl.signal });
        if (!res.ok || !res.body) {
          const b = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(b.error ?? `요청 실패 (${res.status})`);
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let cut: number;
          while ((cut = buf.indexOf("\n\n")) >= 0) {
            const block = buf.slice(0, cut);
            buf = buf.slice(cut + 2);
            const event = /^event: (.+)$/m.exec(block)?.[1] ?? "message";
            const data = JSON.parse(/^data: (.*)$/m.exec(block)?.[1] ?? "null");
            if (event === "sources") patchLast((t) => ({ ...t, sources: data as Src[] }));
            else if (event === "error") patchLast((t) => ({ ...t, error: (data as { message: string }).message, done: true }));
            else if (event === "done") patchLast((t) => ({ ...t, done: true }));
            else if (data?.t) patchLast((t) => ({ ...t, content: t.content + data.t }));
          }
        }
        patchLast((t) => ({ ...t, done: true }));
      } catch (e) {
        const stopped = (e as Error).name === "AbortError";
        patchLast((t) => ({ ...t, done: true, error: stopped ? undefined : String((e as Error).message ?? e), content: t.content || (stopped ? "(중단함)" : "") }));
      } finally {
        setBusy(false);
        abort.current = null;
        box.current?.focus();
      }
    },
    [busy, turns],
  );

  const rate = async (i: number, rating: "up" | "down", note?: string) => {
    const t = turns[i];
    const q = turns[i - 1]?.content ?? "";
    setTurns((ts) => ts.map((x, k) => (k === i ? { ...x, rating } : x)));
    await api("/api/ask/feedback", { method: "POST", body: JSON.stringify({ question: q, answer: t.content, sources: (t.sources ?? []).map((s) => s.id), rating, note }) }).catch(() => undefined);
  };

  return (
    <PageShell current="/ask" title="Ask" desc="지도에 있는 논문(요약, 방법 카드, 판정 근거, 코드, Brief)만으로 답합니다. 숫자를 누르면 출처가 열립니다.">
      <div className="space-y-8">
        {turns.length === 0 && (
          <div>
            <p className="text-sm font-semibold">{STATIC_DEMO ? "기록된 질문 고르기" : "이렇게 물어보세요"}</p>
            {STATIC_DEMO && <p className="mt-1 text-sm text-muted-foreground">평가 때 실제로 받은 답변과 출처를 그대로 다시 보여 줍니다. 지도에 없는 질문과 주제 밖 요청을 거절하는 예도 들어 있습니다.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {(STATIC_DEMO ? samples.map((x) => x.question) : SUGGEST).map((s) => (
                <button key={s} type="button" onClick={() => (STATIC_DEMO ? play(s) : send(s))} className="rounded-full border border-border px-3.5 py-2 text-left text-sm transition-colors hover:border-foreground disabled:opacity-50">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t, i) =>
          t.role === "user" ? (
            <div key={i} className="flex justify-end">
              <p className="max-w-[80%] whitespace-pre-wrap rounded-2xl bg-muted px-4 py-2.5 text-[15px]">{t.content}</p>
            </div>
          ) : (
            <Answer key={i} turn={t} question={turns[i - 1]?.content ?? ""} onRate={(r, n) => rate(i, r, n)} />
          ),
        )}
        <div ref={end} />
      </div>

      <div className="sticky bottom-0 -mx-5 bg-background px-5 pb-6 pt-3" style={{ paddingBottom: "max(24px, env(safe-area-inset-bottom))" }}>
        {STATIC_DEMO ? (
          <div className="space-y-2">
            {turns.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {samples
                  .filter((x) => !turns.some((t) => t.role === "user" && t.content === x.question))
                  .map((x) => (
                    <button key={x.question} type="button" disabled={busy} onClick={() => play(x.question)} className="shrink-0 rounded-full border border-border bg-background px-3 py-1.5 text-sm transition-colors hover:border-foreground disabled:opacity-50">
                      {x.question}
                    </button>
                  ))}
                {!busy && (
                  <button type="button" onClick={() => setTurns([])} className="flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">
                    <RotateCcw className="size-3.5" />
                    처음으로
                  </button>
                )}
              </div>
            )}
            <p className="rounded-md bg-muted px-4 py-3 text-sm">읽기 전용 데모라 직접 질문은 막혀 있습니다. 로컬에 설치하고 OpenRouter 키를 넣으면 지도 논문으로 바로 답합니다.</p>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="flex items-end gap-2 rounded-2xl border border-border bg-background p-2 focus-within:border-foreground"
          >
            <textarea
              ref={box}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
              rows={1}
              placeholder="논문에 대해 물어보세요"
              aria-label="질문"
              className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-base outline-none"
            />
            {turns.length > 0 && !busy && (
              <button type="button" aria-label="새 대화" title="새 대화" onClick={() => setTurns([])} className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground">
                <RotateCcw className="size-4" />
              </button>
            )}
            {busy ? (
              <button type="button" aria-label="중단" onClick={() => abort.current?.abort()} className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
                <Square className="size-3.5 fill-current" />
              </button>
            ) : (
              <button type="submit" aria-label="보내기" disabled={!input.trim()} className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-foreground text-background disabled:opacity-30">
                <ArrowUp className="size-4" />
              </button>
            )}
          </form>
        )}
      </div>
    </PageShell>
  );
}
