"use client";

/** 소식 — Activity Feed(F2) 모양. 날짜별로 묶고, 같은 날 같은 주제에 들어온 논문은 한 줄로 */
import { useMemo, useState } from "react";
import { api, timeAgo, type FeedEvent } from "@/lib/client";
import { STATIC_DEMO } from "@/lib/static-demo";
import { cn } from "@/lib/cn";
import { LineBullet } from "./ui/line-bullet";

type Item =
  | { kind: "accepted"; key: string; at: string; unseen: boolean; ids: number[]; paperId: string; name: string; venue: string; read: boolean; added: boolean }
  | { kind: "added"; key: string; at: string; unseen: boolean; ids: number[]; topic: string; papers: { id: string; name: string }[] }
  | { kind: "selected"; key: string; at: string; unseen: boolean; ids: number[]; paperId: string; name: string; read: boolean; label: string }
  | { kind: "insight"; key: string; at: string; unseen: boolean; ids: number[]; topic: string; clusters: number; gaps: number };

const toDate = (s: string) => new Date(s.includes("T") || s.endsWith("Z") ? s : `${s.replace(" ", "T")}Z`);

function dayBucket(s: string) {
  const d = toDate(s);
  const now = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86400000);
  if (diff <= 0) return "오늘";
  if (diff === 1) return "어제";
  if (diff < 7) return "이번 주";
  return "이전";
}

function build(events: FeedEvent[]): Item[] {
  const items: Item[] = [];
  const added = new Map<string, Extract<Item, { kind: "added" }>>();
  // 관찰 중이던 논문이 억셉되면 "억셉 확인"과 "재검수로 승인"이 함께 온다 → 한 줄로
  const acceptedIds = new Set(events.filter((e) => e.type === "accept_confirmed").map((e) => e.paper_id));
  const approvedAgain = new Map(
    events.filter((e) => e.type === "rereview_result" && (e.detail as { to?: string } | null)?.to === "approved").map((e) => [e.paper_id, e.id]),
  );
  for (const e of events) {
    const d = (e.detail ?? {}) as Record<string, string>;
    const name = e.paper_name ?? "논문";
    if (e.type === "accept_confirmed" && e.paper_id) {
      const also = approvedAgain.get(e.paper_id);
      items.push({ kind: "accepted", key: `a${e.id}`, at: e.created_at, unseen: !e.seen, ids: also ? [e.id, also] : [e.id], paperId: e.paper_id, name, venue: d.venue ?? "", read: e.paperRead, added: !!also });
    } else if (e.type === "rereview_result" && e.paper_id) {
      if (acceptedIds.has(e.paper_id)) continue;
      items.push({ kind: "selected", key: `s${e.id}`, at: e.created_at, unseen: !e.seen, ids: [e.id], paperId: e.paper_id, name, read: e.paperRead, label: "Re-review → Verified" });
    } else if ((e.type === "guard_hold" || e.type === "human_review") && e.paper_id) {
      const label = e.type === "guard_hold" ? "Held: needs review" : d.decision === "approve" ? "Reviewed → Verified" : "Reviewed → Tracking";
      items.push({ kind: "selected", key: `g${e.id}`, at: e.created_at, unseen: !e.seen, ids: [e.id], paperId: e.paper_id, name, read: e.paperRead, label });
    } else if (e.type === "insight") {
      const x = (e.detail ?? {}) as { topic?: string; clusters?: number; gaps?: number };
      items.push({ kind: "insight", key: `i${e.id}`, at: e.created_at, unseen: !e.seen, ids: [e.id], topic: x.topic ?? "", clusters: x.clusters ?? 0, gaps: x.gaps ?? 0 });
    } else if (e.type === "new_paper" && e.paper_id) {
      const k = `${d.topic}|${e.created_at.slice(0, 10)}`;
      const g = added.get(k);
      if (g) {
        g.papers.push({ id: e.paper_id, name });
        g.ids.push(e.id);
        g.unseen ||= !e.seen;
      } else {
        const item = { kind: "added" as const, key: `n${e.id}`, at: e.created_at, unseen: !e.seen, ids: [e.id], topic: d.topic ?? "", papers: [{ id: e.paper_id, name }] };
        added.set(k, item);
        items.push(item);
      }
    }
  }
  return items.sort((a, b) => toDate(b.at).getTime() - toDate(a.at).getTime());
}

export default function NewsFeed({
  events,
  topicNames,
  lineOf,
  topicOfPaper,
  onSelectPaper,
  onOpenInsight,
  onChanged,
}: {
  events: FeedEvent[];
  topicNames: Record<string, string>;
  /** 주제의 노선 번호·색 */
  lineOf: (topicId: string) => { n: number; color: string } | null;
  topicOfPaper: Record<string, string>;
  onSelectPaper: (id: string) => void;
  onOpenInsight: (topic: string) => void;
  onChanged: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "read">("all");
  const items = useMemo(() => build(events), [events]);
  const shown = filter === "read" ? items.filter((i) => (i.kind === "accepted" || i.kind === "selected") && i.read) : items;
  const unseen = items.filter((i) => i.unseen).length;
  const groups = useMemo(() => {
    const out: { label: string; items: Item[] }[] = [];
    for (const it of shown) {
      const label = dayBucket(it.at);
      const g = out.find((x) => x.label === label);
      if (g) g.items.push(it);
      else out.push({ label, items: [it] });
    }
    return out;
  }, [shown]);

  const markSeen = async (ids: number[]) => {
    if (ids.length === 0) return;
    await api("/api/events", { method: "POST", body: JSON.stringify({ ids }) });
    onChanged();
  };

  const tab = (v: "all" | "read", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={filter === v}
      onClick={() => setFilter(v)}
      className={cn("relative h-full text-sm font-semibold transition-colors", filter === v ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
    >
      {label}
      <span aria-hidden className={cn("absolute inset-x-0 bottom-0 h-[2px] bg-foreground transition-opacity", filter === v ? "opacity-100" : "opacity-0")} />
    </button>
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-stretch justify-between gap-3 border-b border-border px-5">
        <div className="flex items-stretch gap-5" role="tablist" aria-label="Updates filter">
          <h2 className="mr-1 flex items-center gap-2 text-[15px] font-extrabold tracking-[-0.02em]">
            Updates
            {unseen > 0 && <span className="rounded-full bg-foreground px-1.5 text-[11px] font-bold leading-[18px] text-background tabular-nums">{unseen}</span>}
          </h2>
          {tab("all", "All")}
          {tab("read", "Read")}
        </div>
        {unseen > 0 && !STATIC_DEMO && (
          <button onClick={() => markSeen(items.flatMap((i) => (i.unseen ? i.ids : [])))} className="text-sm text-muted-foreground transition-colors hover:text-foreground">
            Mark all read
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {shown.length === 0 ? (
          <div className="px-6 py-16">
            <p className="text-base font-semibold">{filter === "read" ? "No updates on read papers" : "No updates"}</p>
            <p className="mt-1 max-w-[280px] text-sm text-muted-foreground">Tracking 중인 프리프린트가 Accepted되면 여기에 먼저 표시됩니다.</p>
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.label}>
              <h3 className="sticky top-0 z-[1] border-b border-border bg-background px-5 pb-2 pt-5 text-xs font-bold text-foreground">{g.label}</h3>
              <ul className="divide-y divide-border">
                {g.items.map((it) => {
                  const open = (id: string) => {
                    if (it.unseen) void markSeen(it.ids);
                    onSelectPaper(id);
                  };
                  const topicId = it.kind === "added" || it.kind === "insight" ? it.topic : topicOfPaper[it.paperId];
                  const line = topicId ? lineOf(topicId) : null;
                  return (
                    <li key={it.key} className="group relative grid grid-cols-[22px_minmax(0,1fr)_auto] gap-x-3 px-5 py-3.5 transition-colors hover:bg-subtle">
                      <span className="pt-px">{line ? <LineBullet n={line.n} color={line.color} /> : <span className="block size-[22px] rounded-full border-2 border-foreground" />}</span>
                      <div className="min-w-0">
                        {it.kind === "accepted" && (
                          <button onClick={() => open(it.paperId)} className="block text-left after:absolute after:inset-0">
                            <span className="block text-[14.5px] font-bold tracking-[-0.01em]">{it.name}</span>
                            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-secondary-foreground">
                              <span className="rounded-full bg-foreground px-2 py-px text-xs font-semibold text-background">{it.venue} Accepted</span>
                              {it.added && "Verified"}
                              {it.read && <span className="text-muted-foreground">Read</span>}
                            </span>
                          </button>
                        )}
                        {it.kind === "selected" && (
                          <button onClick={() => open(it.paperId)} className="block text-left after:absolute after:inset-0">
                            <span className="block text-[14.5px] font-bold tracking-[-0.01em]">{it.name}</span>
                            <span className="mt-0.5 block text-sm text-secondary-foreground">{it.label}{it.read ? ", read" : ""}</span>
                          </button>
                        )}
                        {it.kind === "insight" && (
                          <button
                            onClick={() => {
                              if (it.unseen) void markSeen(it.ids);
                              onOpenInsight(it.topic);
                            }}
                            className="block text-left after:absolute after:inset-0"
                          >
                            <span className="block text-[14.5px] font-bold tracking-[-0.01em]">{topicNames[it.topic] ?? it.topic} brief</span>
                            <span className="mt-0.5 block text-sm text-secondary-foreground">
                              {it.clusters} cluster{it.clusters === 1 ? "" : "s"}{it.gaps > 0 ? `, ${it.gaps} open gap${it.gaps === 1 ? "" : "s"}` : ""}
                            </span>
                          </button>
                        )}
                        {it.kind === "added" && (
                          <>
                            <p className="text-[14.5px] font-bold tracking-[-0.01em]">
                              {topicNames[it.topic] ?? it.topic} +{it.papers.length} verified
                            </p>
                            <p className="relative z-[1] mt-0.5 text-sm leading-relaxed text-secondary-foreground">
                              {it.papers.map((p, i) => (
                                <span key={p.id}>
                                  {i > 0 && ", "}
                                  <button onClick={() => open(p.id)} className="underline decoration-neutral-300 underline-offset-[3px] transition-colors hover:text-foreground hover:decoration-foreground">
                                    {p.name}
                                  </button>
                                </span>
                              ))}
                            </p>
                          </>
                        )}
                      </div>
                      <span className="flex items-start gap-1.5 pt-0.5 text-xs tabular-nums text-muted-foreground">
                        {it.unseen && <span aria-label="unread" className="mt-[5px] size-1.5 rounded-full bg-foreground" />}
                        {timeAgo(it.at)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
