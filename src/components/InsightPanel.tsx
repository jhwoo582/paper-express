"use client";

/**
 * 지도 해설 — 주제 하나의 방법 묶음, 흐름, 연구 갭 후보.
 * 갭 후보는 "지도 안 두 논문의 요소 조합"과 Summarizer가 직접 찾아본 가장 가까운 선행연구를 같이 보여 준다.
 */
import { ArrowUpRight, Map as MapIcon, Search, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, fmtDate, type GraphNode, type Insight } from "@/lib/client";
import { STATIC_DEMO } from "@/lib/static-demo";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";
import { Tooltip } from "./ui/tooltip";

type Res = { insight: Insight | null; running: boolean; approved: number };

export default function InsightPanel({
  topicId,
  topicName,
  papers,
  onClose,
  onSelectPaper,
  notify,
}: {
  topicId: string;
  topicName: string;
  papers: GraphNode[];
  onClose: () => void;
  onSelectPaper: (id: string) => void;
  notify: (text: string) => void;
}) {
  const [res, setRes] = useState<Res | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const load = useCallback(() => {
    api<Res>(`/api/insights?topic=${encodeURIComponent(topicId)}`)
      .then((r) => {
        setRes(r);
        setErr(null);
      })
      .catch((e) => setErr(String(e.message ?? e)));
  }, [topicId]);

  useEffect(() => {
    load();
  }, [load]);

  // 작성 중이면 20초마다 다시 확인
  useEffect(() => {
    if (!res?.running) return;
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, [res?.running, load]);

  const name = (id: string) => {
    const n = papers.find((p) => p.id === id);
    return n?.shortName ?? n?.title ?? id;
  };

  const request = async () => {
    setSending(true);
    try {
      await api("/api/insights", { method: "POST", body: JSON.stringify({ topic: topicId }) });
      notify(`${topicName}: brief 생성 시작`);
      load();
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    } finally {
      setSending(false);
    }
  };

  const ins = res?.insight;
  const openGaps = ins?.gaps.filter((g) => g.status !== "covered") ?? [];
  const coveredGaps = ins?.gaps.filter((g) => g.status === "covered") ?? [];
  const covered = new Set(ins?.clusters.flatMap((c) => c.paperIds) ?? []);
  const newer = papers.filter((p) => (p.verdict === "approved" || p.verdict === "watching") && p.topics.includes(topicId) && !covered.has(p.id)).length;
  const h3 = "border-t-2 border-foreground pt-3 text-[15px] font-extrabold tracking-[-0.015em]";

  const chip = (id: string) => (
    <button key={id} onClick={() => onSelectPaper(id)} className="h-6 rounded-sm bg-muted px-2 text-sm text-secondary-foreground transition-colors hover:bg-neutral-200 hover:text-foreground">
      {name(id)}
    </button>
  );

  const action = STATIC_DEMO ? null : res?.running ? (
    <span className="flex items-center gap-2 text-sm text-muted-foreground">
      <span className="pm-live size-1.5 rounded-full bg-foreground" />
      Summarizer 작성 중
    </span>
  ) : (
    <Button variant={ins ? "secondary" : "primary"} size="sm" onClick={request} disabled={sending || (res?.approved ?? 0) < 3}>
      {ins ? "Regenerate" : "Generate brief"}
    </Button>
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border pl-6 pr-3">
        <p className="truncate text-sm text-muted-foreground">
          {topicName}
          <span className="mx-1.5 text-faint">/</span>
          <span className="font-semibold text-foreground">Brief</span>
        </p>
        <Tooltip content="닫기" shortcut="Esc">
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="닫기">
            <X />
          </Button>
        </Tooltip>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {err && <p className="mx-5 mt-4 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}

        {!res && !err && (
          <div className="space-y-3 p-6">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-[90%]" />
            <Skeleton className="h-4 w-[80%]" />
          </div>
        )}

        {res && !ins && (
          <div className="flex flex-col items-center px-8 py-16 text-center">
            <span aria-hidden className="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <MapIcon className="size-5" />
            </span>
            <p className="mt-3 text-base font-medium">No brief yet</p>
            <p className="mt-1 max-w-[280px] text-sm text-muted-foreground">
              Method clusters, 흐름 요약, 아직 시도되지 않은 조합(open gaps)을 정리합니다.
            </p>
            <div className="mt-4">{action}</div>
            {res.approved < 3 && <p className="mt-2 text-xs text-muted-foreground">Verified + Tracking 3편 이상 필요</p>}
          </div>
        )}

        {ins && (
          <article className="space-y-9 px-6 pb-12 pt-5">
            <p className="text-xs text-muted-foreground">
              Generated {fmtDate(ins.createdAt)}, {covered.size} papers
              {newer > 0 && <span className="text-amber-ink">, +{newer} since</span>}
            </p>

            <section>
              <h3 className={h3}>Overview</h3>
              <p className="mt-3 text-base leading-[1.75] text-secondary-foreground">{ins.commentary}</p>
            </section>

            <section>
              <h3 className={h3}>Clusters</h3>
              <ul className="mt-3 space-y-4">
                {ins.clusters.map((c) => (
                  <li key={c.name}>
                    <p className="text-base font-medium">{c.name}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{c.summary}</p>
                    <div className="mt-2 flex flex-wrap gap-1">{c.paperIds.map(chip)}</div>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h3 className={h3}>Open gaps</h3>
              {openGaps.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">검토한 조합은 모두 covered.</p>
              ) : (
                <ol className="mt-3 space-y-6">
                  {openGaps.map((g, i) => (
                    <li key={g.title} className="border-l-2 border-border pl-4">
                      <p className="text-base font-semibold">
                        <span className="mr-1.5 text-faint">{i + 1}</span>
                        {g.title}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
                        {g.combine.map((c, j) => (
                          <span key={`${c.paperId}${j}`} className="inline-flex items-center gap-1.5">
                            {j > 0 && <span className="text-faint">×</span>}
                            <button onClick={() => onSelectPaper(c.paperId)} className="rounded-sm bg-muted px-2 py-0.5 text-left text-secondary-foreground transition-colors hover:bg-neutral-200 hover:text-foreground">
                              <span className="font-medium text-foreground">{name(c.paperId)}</span> {c.element}
                            </button>
                          </span>
                        ))}
                      </div>
                      <p className="mt-2 text-sm leading-[1.7] text-secondary-foreground">{g.why}</p>

                      <p className="mt-3 text-xs font-medium text-muted-foreground">Closest prior work</p>
                      {g.closest.length === 0 ? (
                        <p className="mt-1 text-sm text-muted-foreground">None found</p>
                      ) : (
                        <ul className="mt-1 space-y-1.5">
                          {g.closest.map((c) => (
                            <li key={c.url} className="text-sm">
                              <a href={c.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline decoration-neutral-300 underline-offset-4 hover:decoration-foreground">
                                {c.title}
                                <ArrowUpRight className="size-3.5 text-muted-foreground" />
                              </a>
                              <p className="text-muted-foreground">{c.differs}</p>
                            </li>
                          ))}
                        </ul>
                      )}
                      <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
                        <Search className="mt-px size-3 shrink-0" />
                        Searched: {g.queries.map((q) => `"${q}"`).join(", ")}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {coveredGaps.length > 0 && (
              <section>
                <h3 className={h3}>Covered</h3>
                <ul className="mt-3 divide-y divide-border">
                  {coveredGaps.map((g) => (
                    <li key={g.title} className="py-3">
                      <p className="text-sm font-medium">{g.title}</p>
                      <p className="mt-0.5 text-sm text-muted-foreground">{g.combine.map((c) => `${name(c.paperId)} ${c.element}`).join(" × ")}</p>
                      {g.closest.map((c) => (
                        <a key={c.url} href={c.url} target="_blank" rel="noreferrer" className="mt-1 flex items-center gap-1 text-sm underline decoration-neutral-300 underline-offset-4 hover:decoration-foreground">
                          {c.title}
                          <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
                        </a>
                      ))}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </article>
        )}
      </div>

      {ins && <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border p-3">{action}</div>}
    </div>
  );
}
