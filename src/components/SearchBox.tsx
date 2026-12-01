"use client";

/** 검색 — 21st.dev 인라인 ⌘K Command Palette(emiralbayrak038) 모양: 일치 글자 강조, 묶음 결과, 키보드 이동 */
import { Map as MapIcon, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Kbd } from "./ui/kbd";
import { fieldColor, type GraphNode } from "@/lib/client";

type Item = { kind: "paper" | "topic"; id: string; label: string; sub: string; color?: string; hollow?: boolean; hits: number[] };

/** 글자가 순서대로 다 들어 있으면 일치. 붙어 있을수록, 앞일수록 점수가 높다 */
function fuzzy(q: string, text: string): { score: number; hits: number[] } | null {
  const t = text.toLowerCase();
  const query = q.toLowerCase().replace(/\s+/g, "");
  if (!query) return { score: 0, hits: [] };
  const direct = t.indexOf(query);
  if (direct >= 0) return { score: 1000 - direct, hits: [...Array(query.length)].map((_, i) => direct + i) };
  const hits: number[] = [];
  let j = 0;
  for (let i = 0; i < t.length && j < query.length; i++) {
    if (t[i] === query[j]) {
      hits.push(i);
      j++;
    }
  }
  if (j < query.length) return null;
  const spread = hits[hits.length - 1] - hits[0];
  return { score: 500 - spread - hits[0], hits };
}

function Highlight({ text, hits }: { text: string; hits: number[] }) {
  if (hits.length === 0) return <>{text}</>;
  const set = new Set(hits);
  return (
    <>
      {[...text].map((ch, i) =>
        set.has(i) ? (
          <span key={i} className="font-semibold text-foreground">
            {ch}
          </span>
        ) : (
          <span key={i}>{ch}</span>
        ),
      )}
    </>
  );
}

export default function SearchBox({
  papers,
  topics,
  onPickPaper,
  onPickTopic,
  tone = "light",
}: {
  tone?: "light" | "dark";
  papers: GraphNode[];
  topics: { id: string; name: string }[];
  onPickPaper: (id: string) => void;
  onPickTopic: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    const outside = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", key);
    document.addEventListener("mousedown", outside);
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("mousedown", outside);
    };
  }, []);

  const groups = useMemo(() => {
    const paperItems: (Item & { score: number })[] = [];
    for (const p of papers) {
      const label = p.shortName && p.shortName !== p.title ? `${p.shortName}: ${p.title}` : p.title;
      const m = fuzzy(q, label) ?? (fuzzy(q, p.id) ? { score: 900, hits: [] } : null);
      if (!m) continue;
      paperItems.push({
        kind: "paper",
        id: p.id,
        label,
        sub: `${p.field ?? ""}${p.verdict && p.verdict !== "approved" ? ", 제외됨" : ""}  arXiv ${p.id}`,
        color: fieldColor(p.field),
        hollow: p.verdict !== "approved",
        hits: m.hits,
        score: m.score + (p.verdict === "approved" ? 50 : 0),
      });
    }
    paperItems.sort((a, b) => b.score - a.score);
    const topicItems: Item[] = [];
    for (const t of topics) {
      const m = fuzzy(q, t.name);
      if (m) topicItems.push({ kind: "topic", id: t.id, label: t.name, sub: "주제 지도", hits: m.hits });
    }
    return [
      { title: "논문", items: paperItems.slice(0, 6) as Item[] },
      { title: "주제", items: topicItems.slice(0, 3) },
    ].filter((g) => g.items.length > 0);
  }, [q, papers, topics]);

  const flat = groups.flatMap((g) => g.items);
  const choose = (it: Item | undefined) => {
    if (!it) return;
    if (it.kind === "paper") onPickPaper(it.id);
    else onPickTopic(it.id);
    setOpen(false);
    setQ("");
    (document.activeElement as HTMLElement | null)?.blur();
  };

  return (
    <div ref={wrap} className="relative w-full">
      <label
        className={
          tone === "dark"
            ? `flex h-9 items-center gap-2 rounded-full px-3.5 transition-colors duration-150 ${open ? "bg-white text-foreground" : "bg-white/10 text-white hover:bg-white/15"}`
            : `flex h-8 items-center gap-2 rounded-md border bg-subtle px-2.5 transition-[border-color,background-color] duration-150 ${open ? "border-neutral-300 bg-background" : "border-border hover:bg-muted"}`
        }
      >
        <Search className={`size-4 ${tone === "dark" && !open ? "text-neutral-400" : "text-muted-foreground"}`} aria-hidden />
        <span className="sr-only">논문 검색</span>
        <input
          ref={input}
          value={q}
          placeholder="논문 검색"
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(flat.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(flat[active]);
            } else if (e.key === "Escape") {
              setOpen(false);
              input.current?.blur();
            }
          }}
          role="combobox"
          aria-expanded={open}
          aria-controls="pm-search-list"
          className={`h-full min-w-0 flex-1 bg-transparent text-sm outline-none focus-visible:outline-none ${tone === "dark" && !open ? "text-white placeholder:text-neutral-400" : "text-foreground placeholder:text-muted-foreground"}`}
        />
        {tone === "dark" && !open ? (
          <span className="shrink-0 text-xs font-medium text-neutral-500" aria-hidden>
            ⌘K
          </span>
        ) : (
          <span className="flex gap-0.5" aria-hidden>
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </span>
        )}
      </label>

      {open && (
        <div className="pm-pop absolute right-0 top-[calc(100%+6px)] z-40 w-[min(440px,calc(100vw-32px))] overflow-hidden rounded-lg border border-border bg-background shadow-lg">
          <div id="pm-search-list" role="listbox" className="max-h-[360px] overflow-y-auto p-1.5">
            {flat.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">검색 결과 없음</p>
            ) : (
              groups.map((g) => (
                <div key={g.title} className="pb-1">
                  <p className="px-2.5 pb-1 pt-2 text-xs font-medium text-muted-foreground">{g.title}</p>
                  {g.items.map((it) => {
                    const idx = flat.indexOf(it);
                    const on = idx === active;
                    return (
                      <button
                        key={`${it.kind}:${it.id}`}
                        role="option"
                        aria-selected={on}
                        onMouseEnter={() => setActive(idx)}
                        onClick={() => choose(it)}
                        className={`flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left ${on ? "bg-muted" : ""}`}
                      >
                        <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-background">
                          {it.kind === "paper" ? (
                            <span
                              className="size-2.5 rounded-full"
                              style={it.hollow ? { border: `1.5px dashed ${it.color}` } : { background: it.color }}
                            />
                          ) : (
                            <MapIcon className="size-4 text-muted-foreground" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-secondary-foreground">
                            <Highlight text={it.label} hits={it.hits} />
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">{it.sub}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
          <div className="flex items-center gap-4 border-t border-border bg-subtle px-3 py-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              이동
            </span>
            <span className="flex items-center gap-1">
              <Kbd>↵</Kbd>
              열기
            </span>
            <span className="ml-auto flex items-center gap-1">
              <Kbd>esc</Kbd>
              닫기
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
