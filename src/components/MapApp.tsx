"use client";

import { CheckCircle2, Play, Plus, Settings } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, lineColor, type FeedEvent, type Graph, type GraphNode, type Topic } from "@/lib/client";
import { bibtexHref, REPO_URL, STATIC_DEMO } from "@/lib/static-demo";
import { cn } from "@/lib/cn";
import { applyPatch, REPLAY } from "@/lib/replay";
import InsightPanel from "./InsightPanel";
import NewsFeed from "./NewsFeed";
import MetroMap from "./MetroMap";
import PaperDetail from "./PaperDetail";
import ReplayPanel from "./ReplayPanel";
import SearchBox from "./SearchBox";
import TopicTabs from "./TopicTabs";
import TopicWizard from "./TopicWizard";
import { LineBullet } from "./ui/line-bullet";
import { Tooltip, TooltipProvider } from "./ui/tooltip";

const ALL = "__all";
const PANEL_KEY = "paper-map:panel-width";
const PANEL_MIN = 360;
const PANEL_MAX = 760;
const PANEL_DEFAULT = 440;

/** 노선 두 개가 환승역에서 갈라지는 표지 */
function Logo() {
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden>
      <path d="M3 17h7l7-9h6" fill="none" stroke="#3354e8" strokeWidth="3.4" strokeLinejoin="round" />
      <path d="M10 17h13" fill="none" stroke="#e8a317" strokeWidth="3.4" />
      <rect x="6.5" y="13" width="7" height="8" rx="3.5" fill="#fff" stroke="#141414" strokeWidth="2" />
    </svg>
  );
}

export default function MapApp() {
  const [topic, setTopic] = useState<string>(ALL);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [allPapers, setAllPapers] = useState<GraphNode[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [reviewN, setReviewN] = useState(0);
  const [events, setEvents] = useState<FeedEvent[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [insightTopic, setInsightTopic] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [panelW, setPanelW] = useState(PANEL_DEFAULT);
  const [resizing, setResizing] = useState(false);
  /** 데모의 운영 기록 재생: 지금 단계 (null이면 재생 안 함) */
  const [replay, setReplay] = useState<number | null>(null);
  const step = replay !== null ? REPLAY[replay] : null;
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const notify = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    try {
      const v = Number(localStorage.getItem(PANEL_KEY));
      // 저장된 사이드바 폭을 처음 한 번 반영
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (v >= PANEL_MIN && v <= PANEL_MAX) setPanelW(v);
    } catch {
      // 저장소를 못 쓰면 기본 폭
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector('[role="dialog"]')) {
        setSelected((s) => {
          if (!s) setInsightTopic(null);
          return null;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let alive = true;
    // 지도에는 승인 + 관찰 중 (범위 밖·제외는 BranchMap이 뺀다). 원조 논문은 쓰지 않음
    const q = new URLSearchParams({ topic: topic === ALL ? "" : topic, rejected: "1", similar: "1" });
    api<Graph>(`/api/graph?${q}`)
      .then((g) => {
        if (!alive) return;
        setGraph(g);
        setErr(null);
      })
      .catch((e) => alive && setErr(String(e.message ?? e)));
    return () => {
      alive = false;
    };
  }, [topic, version]);

  useEffect(() => {
    let alive = true;
    api<Graph>("/api/graph?rejected=1")
      .then((g) => alive && setAllPapers(g.nodes.filter((n) => !n.external)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [version]);

  useEffect(() => {
    let alive = true;
    const load = () => {
      api<{ events: FeedEvent[] }>("/api/events?scope=public&limit=60")
        .then((r) => alive && setEvents(r.events))
        .catch(() => undefined);
      api<Topic[]>("/api/topics")
        .then((t) => alive && setTopics(t))
        .catch(() => undefined);
      api<{ items: unknown[] }>("/api/review")
        .then((r) => alive && setReviewN(r.items.length))
        .catch(() => undefined);
    };
    load();
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [version]);

  const topicNames = useMemo(() => Object.fromEntries(topics.map((t) => [t.id, t.name.replace(/\s*\(.*\)$/, "")])), [topics]);
  const topicIndex = useMemo(() => Object.fromEntries(topics.map((t, i) => [t.id, i])), [topics]);
  const topicOfPaper = useMemo(() => Object.fromEntries(allPapers.map((p) => [p.id, p.topics[0] ?? ""])), [allPapers]);
  const tabs = [{ id: ALL, label: "All lines" }, ...topics.map((t, i) => ({ id: t.id, label: topicNames[t.id], running: t.running, color: lineColor(i), n: i + 1 }))];

  const all = useMemo(
    () => (step ? applyPatch(graph?.nodes ?? [], step.patch) : graph?.nodes ?? []).filter((n) => !n.external && (n.verdict === "approved" || n.verdict === "watching")),
    [graph, step],
  );
  const nodes = all;
  const edges = useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id));
    return (graph?.edges ?? []).filter((e) => ids.has(e.source) && ids.has(e.target));
  }, [graph, nodes]);
  const approved = all.filter((n) => n.verdict === "approved").length;
  const watching = all.filter((n) => n.verdict === "watching").length;

  const openPaper = (id: string) => {
    const p = allPapers.find((n) => n.id === id);
    if (p && topic !== ALL && !p.topics.includes(topic)) setTopic(ALL);
    setSelected(id);
  };

  const savePanel = (w: number) => {
    try {
      localStorage.setItem(PANEL_KEY, String(w));
    } catch {
      // 무시
    }
  };

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = panelW;
    let last = startW;
    setResizing(true);
    const move = (ev: PointerEvent) => {
      last = Math.max(PANEL_MIN, Math.min(PANEL_MAX, startW + startX - ev.clientX));
      setPanelW(last);
    };
    const up = () => {
      setResizing(false);
      savePanel(last);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const title = topic === ALL ? "All topics" : topicNames[topic];
  const clusters = graph?.clusters ?? [];

  const changeTopic = (id: string) => {
    setTopic(id);
    setSelected(null);
    setInsightTopic((cur) => (cur && id !== ALL ? id : null));
  };

  // 재생 단계로 이동: 그 단계의 노선을 보이고, 바뀌는 순간 알림
  const goStep = useCallback(
    (i: number) => {
      const s = REPLAY[Math.max(0, Math.min(REPLAY.length - 1, i))];
      setReplay(REPLAY.indexOf(s));
      setTopic(s.topic ?? ALL);
      setSelected(null);
      setInsightTopic(null);
      if (s.toast) notify(s.toast);
    },
    [notify],
  );

  return (
    <TooltipProvider>
      <div className={cn("flex h-dvh flex-col bg-background", resizing && "cursor-col-resize select-none")}>
        {/* 역 안내판처럼: 검은 띠, 흰 글자, 노선 색은 표시에만 */}
        <header className="flex h-14 shrink-0 items-stretch gap-3 bg-[#141414] pl-4 pr-3 text-white">
          <div className="flex shrink-0 items-center gap-2.5 pr-3">
            <Logo />
            <span className="text-[15px] font-extrabold tracking-[-0.02em]">Paper Express</span>
            {STATIC_DEMO && <span className="rounded-full border border-white/25 px-2 py-0.5 text-[11px] font-semibold text-neutral-300">Read-only demo</span>}
          </div>
          <span aria-hidden className="my-4 w-px shrink-0 bg-white/15" />
          <TopicTabs items={tabs} value={topic} onChange={changeTopic} />
          <Tooltip content={STATIC_DEMO ? "주제 추가 (기록된 대화 재생)" : "주제 추가"}>
            <button
              type="button"
              aria-label="주제 추가"
              onClick={() => setAdding(true)}
              className="my-auto flex size-8 shrink-0 items-center justify-center rounded-full text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Plus className="size-4" />
            </button>
          </Tooltip>
          <div className="my-auto ml-auto w-full max-w-[320px] shrink">
            <SearchBox
              tone="dark"
              papers={allPapers}
              topics={topics.map((t) => ({ id: t.id, name: topicNames[t.id] }))}
              onPickPaper={openPaper}
              onPickTopic={changeTopic}
            />
          </div>
          <nav aria-label="화면" className="my-auto hidden shrink-0 items-center gap-0.5 md:flex">
            <Link href="/ask" className="rounded-full px-3 py-1.5 text-sm font-semibold text-neutral-300 transition-colors hover:bg-white/10 hover:text-white">
              Ask
            </Link>
            <Link href="/review" className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-neutral-300 transition-colors hover:bg-white/10 hover:text-white">
              Review
              {(step?.review ?? reviewN) > 0 && <span className="rounded-full bg-[#e53935] px-1.5 text-[11px] font-bold leading-[18px] text-white tabular-nums">{step?.review ?? reviewN}</span>}
            </Link>
            <Link href="/eval" className="rounded-full px-3 py-1.5 text-sm font-semibold text-neutral-300 transition-colors hover:bg-white/10 hover:text-white">
              Eval
            </Link>
          </nav>
          {STATIC_DEMO ? (
            REPO_URL && (
              <a href={REPO_URL} className="my-auto shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold text-neutral-300 transition-colors hover:bg-white/10 hover:text-white">
                Install
              </a>
            )
          ) : (
          <Tooltip content="설정">
            <Link href="/settings" aria-label="설정" className="my-auto flex size-9 shrink-0 items-center justify-center rounded-full text-neutral-400 transition-colors hover:bg-white/10 hover:text-white">
              <Settings className="size-[18px]" />
            </Link>
          </Tooltip>
          )}
        </header>

        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <main className="flex min-h-[480px] min-w-0 flex-1 flex-col lg:min-h-0">
            {/* 지도 제목: 주제 이름을 크게, 숫자는 한 줄 */}
            <div className="flex shrink-0 items-end justify-between gap-4 px-6 pb-1 pt-5 sm:px-10">
              <div className="min-w-0">
                <h1 className="flex items-center gap-3 text-[26px] font-extrabold leading-tight tracking-[-0.025em]">
                  {topic !== ALL && <LineBullet n={(topicIndex[topic] ?? 0) + 1} color={lineColor(topicIndex[topic] ?? 0)} size="lg" />}
                  <span className="truncate">{title}</span>
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Verified <span className="font-semibold tabular-nums text-foreground">{approved}</span>
                  {watching > 0 && (
                    <>
                      <span className="ml-4">Tracking</span> <span className="font-semibold tabular-nums text-foreground">{watching}</span>
                    </>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
              {STATIC_DEMO && replay === null && (
                <button
                  type="button"
                  onClick={() => goStep(0)}
                  className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-foreground px-4 text-sm font-semibold text-background transition-opacity hover:opacity-85"
                >
                  <Play className="size-3.5 fill-current" />
                  운영 기록 재생
                </button>
              )}
              <a
                href={bibtexHref({ topic: topic !== ALL ? topic : null })}
                className="h-9 rounded-full px-3 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground"
              >
                BibTeX
              </a>
              {topic !== ALL && (
                <button
                  type="button"
                  aria-pressed={insightTopic === topic && !selected}
                  onClick={() => {
                    setSelected(null);
                    setInsightTopic((cur) => (cur === topic && !selected ? null : topic));
                  }}
                  className={cn(
                    "h-9 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors",
                    insightTopic === topic && !selected ? "border-foreground bg-foreground text-background" : "border-border text-foreground hover:border-foreground",
                  )}
                >
                  Brief
                </button>
              )}
              </div>
            </div>
            <div className="relative min-h-0 flex-1">
            {graph && nodes.length > 0 && (
              <MetroMap
                nodes={nodes}
                edges={edges}
                clusters={clusters}
                topics={topics.map((t) => ({ id: t.id, name: topicNames[t.id] }))}
                byTopic={topic === ALL}
                selectedId={step ? step.focus : selected}
                onSelect={(id) => {
                  // 재생 중에 역을 누르면 재생을 끝내고 그 논문을 연다 (상세는 현재 상태 기준)
                  if (step) setReplay(null);
                  setSelected(id);
                }}
              />
            )}

            {!graph && !err && (
              <div className="pm-grid absolute inset-0 flex items-center justify-center">
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span className="pm-live size-1.5 rounded-full bg-foreground" />
                  지도 불러오는 중
                </span>
              </div>
            )}
            {graph && nodes.length === 0 && topics.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center p-6">
                <div className="w-full max-w-[460px]">
                  <h2 className="text-[22px] font-extrabold tracking-[-0.02em]">첫 노선 만들기</h2>
                  <p className="mt-1 text-sm text-muted-foreground">따라가고 싶은 연구 주제를 하나 정하면, 에이전트가 근거를 확인한 논문만 골라 노선도로 그립니다.</p>
                  <ol className="mt-5 divide-y divide-border border-y border-border text-sm">
                    {[
                      ["Paperclip과 에이전트 연결", <Link key="s" href="/settings" className="font-semibold underline underline-offset-4">설정에서 확인</Link>],
                      ["주제 만들기", <button key="t" type="button" onClick={() => setAdding(true)} className="font-semibold underline underline-offset-4">주제 추가</button>],
                      ["첫 수집 기다리기", <span key="w" className="text-muted-foreground">10분쯤</span>],
                    ].map(([label, action], i) => (
                      <li key={i} className="flex items-center gap-3 py-3">
                        <LineBullet n={i + 1} color="#141414" size="sm" />
                        <span className="flex-1 font-semibold">{label}</span>
                        {action}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            )}
            {graph && nodes.length === 0 && topics.length > 0 && (
              <div className="pm-grid absolute inset-0 flex items-center justify-center p-6 text-center">
                <div className="max-w-[300px]">
                  <p className="text-md font-semibold">{all.length === 0 ? "아직 논문 없음" : "표시할 논문 없음"}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{all.length === 0 ? "첫 수집에 10분쯤 걸립니다" : "표시할 논문이 없습니다"}</p>
                </div>
              </div>
            )}
            {err && <p className="absolute left-4 top-20 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">지도를 불러오지 못함. {err}</p>}

            </div>
          </main>

          <aside
            className="relative flex min-h-[560px] w-full shrink-0 flex-col border-t border-border bg-background lg:min-h-0 lg:w-[var(--panel-w)] lg:border-l lg:border-t-0"
            style={{ "--panel-w": `${panelW}px` } as React.CSSProperties}
          >
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="사이드바 폭"
              aria-valuenow={panelW}
              aria-valuemin={PANEL_MIN}
              aria-valuemax={PANEL_MAX}
              tabIndex={0}
              data-active={resizing}
              onPointerDown={startResize}
              onDoubleClick={() => {
                setPanelW(PANEL_DEFAULT);
                savePanel(PANEL_DEFAULT);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") setPanelW((w) => Math.min(PANEL_MAX, w + 24));
                if (e.key === "ArrowRight") setPanelW((w) => Math.max(PANEL_MIN, w - 24));
              }}
              title="끌어서 폭 조절, 두 번 눌러 기본 폭"
              className="pm-resize absolute -left-[5px] top-0 z-20 hidden h-full w-[10px] cursor-col-resize outline-none lg:block"
            />
            {step ? (
              <ReplayPanel step={replay!} onStep={goStep} onClose={() => setReplay(null)} />
            ) : selected ? (
              <PaperDetail id={selected} version={version} topicName={title} onClose={() => setSelected(null)} onSelect={openPaper} onChanged={bump} />
            ) : insightTopic ? (
              <InsightPanel
                key={insightTopic}
                topicId={insightTopic}
                topicName={topicNames[insightTopic] ?? insightTopic}
                papers={allPapers}
                onClose={() => setInsightTopic(null)}
                onSelectPaper={openPaper}
                notify={notify}
              />
            ) : (
              <NewsFeed
                events={events}
                topicNames={topicNames}
                lineOf={(t) => (t in topicIndex ? { n: topicIndex[t] + 1, color: lineColor(topicIndex[t]) } : null)}
                topicOfPaper={topicOfPaper}
                onSelectPaper={openPaper}
                onOpenInsight={(t) => {
                  if (topic !== ALL && topic !== t) setTopic(t);
                  setInsightTopic(t);
                }}
                onChanged={bump}
              />
            )}
          </aside>
        </div>

        <TopicWizard
          open={adding}
          onClose={() => setAdding(false)}
          onDone={(r) => {
            setAdding(false);
            bump();
            changeTopic(r.id);
            notify(r.started ? `${r.name}: 논문 찾기 시작` : r.message ? `${r.name}: 주제 생성 완료, 찾기는 시작하지 못함` : `${r.name}: 주제 생성 완료`);
          }}
        />

        {toast && (
          <div role="status" className="pm-toast fixed bottom-6 left-1/2 z-50 flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-sm text-white shadow-lg">
            <CheckCircle2 className="size-4 text-success" />
            {toast}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
