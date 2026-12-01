"use client";

/**
 * 논문 상세 — 오른쪽에 붙는 인스펙터.
 * 속성은 상자 없이 줄(Project Detail View D5), 본문은 목차 레일이 있는 리포트(Research Report P1),
 * 근거는 번호 인용(Citation P4).
 */
import { ArrowDownLeft, ArrowUpRight, Check, ExternalLink, Star, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { STATIC_DEMO } from "@/lib/static-demo";
import { api, fieldColor, timeAgo, type Audit, type PaperDetail as Paper, type Relation, type RepoInfo, type Review } from "@/lib/client";
import { cn } from "@/lib/cn";
import Citation, { type CiteSource } from "./Citation";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";
import { Tooltip } from "./ui/tooltip";

const CARD: Record<string, string> = {
  teacherInput: "Teacher input",
  studentInput: "Student input",
  sampling: "Sampling",
  loss: "Objective",
  domain: "Domain",
};
const CRITERIA: Record<"A" | "B" | "C", string> = { A: "Top-tier venue", B: "Citation threshold", C: "Code + major lab" };
const STATUS: Record<string, string> = { watching: "Tracking", rejected: "Rejected", ranked_out: "Ranked out", out_of_scope: "Out of scope" };
const REL: Record<string, string> = { extends: "extends", baseline: "baseline", critique: "critique", uses: "uses", mention: "mentions" };
const INTENT: Record<string, string> = { background: "background", methodology: "method", result: "result" };
const AUDIT: Record<Audit["status"], { label: string; cls: string }> = {
  complete: { label: "Full release", cls: "bg-success/10 text-success" },
  partial: { label: "Partial", cls: "bg-amber/15 text-amber-ink" },
  inference_only: { label: "Inference only", cls: "bg-muted text-secondary-foreground" },
  empty: { label: "Empty", cls: "bg-danger/10 text-danger" },
};

function kDate(s: string | null) {
  if (!s) return "–";
  const d = new Date(s.length === 10 ? `${s}T00:00:00` : s);
  return Number.isNaN(d.getTime()) ? s : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}

function siteOf(href?: string | null) {
  try {
    return href ? new URL(href).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}

function evidenceFor(reviews: Review[], k: "A" | "B" | "C") {
  for (let i = reviews.length - 1; i >= 0; i--) {
    const c = reviews[i].criteria[k];
    if (c?.met) return c;
  }
  return null;
}

/** 속성 줄: 아이콘 없이 이름과 값, 줄마다 가는 구분선 */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="border-t border-border py-2.5 text-sm text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center border-t border-border py-2.5 text-sm">{children}</dd>
    </>
  );
}

/** 상태 표시: 안내판식 알약 */
function Pill({ children, tone = "outline" }: { children: ReactNode; tone?: "solid" | "outline" | "dashed" }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-semibold",
        tone === "solid" ? "bg-foreground text-background" : tone === "dashed" ? "border border-dashed border-neutral-400 text-secondary-foreground" : "border border-neutral-300 text-secondary-foreground",
      )}
    >
      {children}
    </span>
  );
}

export default function PaperDetail({
  id,
  version,
  topicName,
  onClose,
  onSelect,
  onChanged,
}: {
  id: string;
  version: number;
  topicName: string;
  onClose: () => void;
  onSelect: (id: string) => void;
  onChanged: () => void;
}) {
  const [p, setP] = useState<Paper | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [figOk, setFigOk] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    api<Paper>(`/api/papers/${encodeURIComponent(id)}`)
      .then((d) => {
        if (!alive) return;
        setP(d);
        setErr(null);
        setFigOk(true);
        scroller.current?.scrollTo({ top: 0 });
      })
      .catch((e) => alive && setErr(String(e.message ?? e)));
    return () => {
      alive = false;
    };
  }, [id, version]);

  const top = (
    <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border pl-6 pr-3">
      <p className="truncate text-sm text-muted-foreground">
        {topicName}
        <span className="mx-1.5 text-faint">/</span>
        <span className="font-semibold text-foreground">{p?.short_name ?? "논문"}</span>
      </p>
      <div className="flex items-center gap-0.5">
        {p && (
          <Tooltip content="arXiv에서 열기">
            <a href={`https://arxiv.org/abs/${p.id}`} target="_blank" rel="noreferrer" aria-label="arXiv에서 열기" className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <ExternalLink className="size-4" />
            </a>
          </Tooltip>
        )}
        <Tooltip content="닫기" shortcut="Esc">
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="닫기">
            <X />
          </Button>
        </Tooltip>
      </div>
    </div>
  );

  if (err)
    return (
      <div className="flex h-full flex-col">
        {top}
        <p className="p-5 text-sm text-danger">논문 정보를 불러오지 못함. {err}</p>
      </div>
    );
  if (!p)
    return (
      <div className="flex h-full flex-col">
        {top}
        <div className="space-y-3 p-5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-6 w-[90%]" />
          <Skeleton className="h-6 w-[60%]" />
          <Skeleton className="mt-6 h-4 w-[70%]" />
          <Skeleton className="h-4 w-[55%]" />
          <Skeleton className="h-4 w-[65%]" />
        </div>
      </div>
    );

  const approved = p.verdict === "approved";
  const toggleRead = async () => {
    await api(`/api/papers/${encodeURIComponent(p.id)}`, { method: "PATCH", body: JSON.stringify({ read: !p.read }) });
    setP({ ...p, read: !p.read });
    onChanged();
  };
  const setFeedback = async (v: "like" | "dislike") => {
    const next = p.feedback === v ? null : v;
    await api(`/api/papers/${encodeURIComponent(p.id)}`, { method: "PATCH", body: JSON.stringify({ feedback: next }) });
    setP({ ...p, feedback: next });
    onChanged();
  };

  let n = 0;
  const criteria = (["A", "B", "C"] as const)
    .filter((k) => p.basis.includes(k))
    .map((k) => {
      const ev = evidenceFor(p.reviews, k);
      const source: CiteSource =
        k === "A"
          ? { site: siteOf(ev?.evidence ?? p.venue_evidence), title: `${p.venue ?? ev?.venue} main track`, passage: `공식 proceedings에 실린 ${p.venue ?? ev?.venue ?? ""} 논문`, highlight: p.venue ?? ev?.venue ?? null, href: ev?.evidence ?? p.venue_evidence }
          : k === "B"
            ? { site: "semanticscholar.org", title: `${p.citations ?? "?"} citations`, passage: `Semantic Scholar 기준, ${p.citations_checked_at?.slice(0, 10) ?? ""} 확인`, highlight: null, href: `https://www.semanticscholar.org/arxiv/${p.id}` }
            : { site: siteOf(ev?.evidence ?? p.code_url), title: "Official code", passage: `저자 소속 ${ev?.note ?? p.affiliations.join(", ")}`, highlight: ev?.note ?? null, href: ev?.evidence ?? p.code_url };
      return { k, n: ++n, source };
    });

  const rels: (Relation & { dir: "out" | "in"; n: number })[] = [
    ...p.cites.map((r) => ({ ...r, dir: "out" as const, n: 0 })),
    ...p.citedBy.map((r) => ({ ...r, dir: "in" as const, n: 0 })),
  ];
  rels.forEach((r) => (r.n = r.contexts.length ? ++n : 0));

  const lastReview = p.reviews[p.reviews.length - 1];
  const h3 = "border-t-2 border-foreground pt-3 text-[15px] font-extrabold tracking-[-0.015em]";

  return (
    <div className="flex h-full flex-col">
      {top}

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        <header className="px-6 pb-6 pt-6">
          <div className="flex flex-wrap items-center gap-1.5">
            {p.venue_status === "accepted" ? <Pill tone="solid">{p.venue} Accepted</Pill> : <Pill>Preprint</Pill>}
            {!approved && <Pill tone="dashed">{STATUS[p.verdict ?? ""] ?? "Rejected"}</Pill>}
            {p.read && (
              <span className="ml-1 inline-flex items-center gap-1 text-xs font-semibold text-secondary-foreground">
                <Check className="size-3.5" strokeWidth={3} />
                Read
              </span>
            )}
          </div>
          <h2 className="mt-3 text-[22px] font-extrabold leading-[1.3] tracking-[-0.022em]">{p.title}</h2>
          {p.authors.length > 0 && (
            <p className="mt-1.5 line-clamp-2 text-sm text-muted-foreground">
              {p.authors.slice(0, 5).join(", ")}
              {p.authors.length > 5 && ` 외 ${p.authors.length - 5}명`}
            </p>
          )}

          <dl className="mt-6 grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 border-b border-border">
            <Row label="Field">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="size-2 rounded-full" style={{ background: fieldColor(p.field) }} />
                {p.field}
              </span>
            </Row>
            <Row label="Published">
              {kDate(p.pub_date)}
              {p.arxiv_version && <span className="ml-1.5 text-muted-foreground">v{p.arxiv_version}</span>}
            </Row>
            <Row label="Citations">
              <span className="tabular-nums">{p.citations?.toLocaleString() ?? "–"}</span>
            </Row>
            <Row label="Code">
              {p.code_url ? (
                <a href={p.code_url} target="_blank" rel="noreferrer" className="truncate underline decoration-neutral-300 underline-offset-4 transition-colors hover:decoration-foreground">
                  {p.code_url.replace(/^https?:\/\/(www\.)?github\.com\//, "")}
                </a>
              ) : (
                <span className="text-muted-foreground">Not released</span>
              )}
            </Row>
            {p.cluster && (
              <Row label="Cluster">
                <Tooltip content={p.cluster.summary}>
                  <span className="truncate">
                    {p.cluster.name}
                    {p.cluster.others.length > 0 && <span className="ml-1.5 text-muted-foreground">+{p.cluster.others.length}</span>}
                  </span>
                </Tooltip>
              </Row>
            )}
            <Row label={approved ? "Criteria" : p.verdict === "watching" ? "Pending" : "Reason"}>
              {approved ? (
                <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1">
                  {criteria.map((c) => (
                    <span key={c.k} className="inline-flex items-center whitespace-nowrap">
                      {CRITERIA[c.k]}
                      <Citation n={c.n} source={c.source} />
                    </span>
                  ))}
                </span>
              ) : (
                <span className="py-1 text-secondary-foreground">
                  {p.verdict_reason ?? lastReview?.reason}
                  {p.verdict === "watching" && <span className="mt-0.5 block text-muted-foreground">Accepted 또는 citation threshold 도달 시 re-review</span>}
                </span>
              )}
            </Row>
          </dl>
        </header>

        <div className="px-6 pb-12 pt-2">
          <article className="min-w-0 space-y-10">
            <section id="sec-sum" className="scroll-mt-6">
              <h3 className={h3}>Summary</h3>
              {p.summary ? (
                <dl className="mt-3 space-y-3">
                  {(
                    [
                      ["Problem", p.summary.problem],
                      ["Method", p.summary.method],
                      ["Result", p.summary.result],
                    ] as const
                  ).map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-sm font-medium text-muted-foreground">{k}</dt>
                      <dd className="mt-0.5 text-base leading-[1.75] text-secondary-foreground">{v}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <ul className="mt-3 space-y-1.5 text-base text-secondary-foreground">
                  {(["A", "B", "C"] as const).map((k) => {
                    const c = lastReview?.criteria[k];
                    return c ? (
                      <li key={k} className="flex gap-2">
                        <span className="w-28 shrink-0 text-muted-foreground">{CRITERIA[k]}</span>
                        <span>{c.met ? "Met" : (c.note ?? "No evidence")}</span>
                      </li>
                    ) : null;
                  })}
                </ul>
              )}
            </section>

            {p.figure_url && (
              <section id="sec-fig" className="scroll-mt-6">
                <h3 className={h3}>Figure</h3>
                <figure className="mt-3">
                  {figOk ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.figure_url} alt={p.figure_caption ?? "대표 figure"} onError={() => setFigOk(false)} className="w-full rounded-md border border-border bg-background" />
                  ) : (
                    <a href={p.figure_url} target="_blank" rel="noreferrer" className="flex h-32 items-center justify-center rounded-md border border-dashed border-border text-sm text-muted-foreground hover:bg-subtle">
                      이미지 로드 실패. 원본 보기
                    </a>
                  )}
                  {p.figure_caption && <figcaption className="mt-2 text-sm text-muted-foreground">{p.figure_caption.replace(/\s*—\s*/, ". ")}</figcaption>}
                </figure>
              </section>
            )}

            {p.methodCard && (
              <section id="sec-method" className="scroll-mt-6">
                <h3 className={h3}>Method card</h3>
                <dl className="mt-3 grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">
                  {Object.entries(p.methodCard)
                    .filter(([k]) => k !== "_source")
                    .map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="text-muted-foreground">{CARD[k] ?? k}</dt>
                        <dd className="text-secondary-foreground">{v}</dd>
                      </div>
                    ))}
                </dl>
              </section>
            )}

            {p.code_url && (
              <section id="sec-code" className="scroll-mt-6">
                <h3 className={h3}>Code</h3>
                <CodeSection key={`${p.id}:${p.repo?.auditedAt ?? ""}:${p.repo?.pending ?? false}`} paperId={p.id} codeUrl={p.code_url} approved={approved} repo={p.repo} />
              </section>
            )}

            {rels.length > 0 && (
              <section id="sec-rel" className="scroll-mt-6">
                <h3 className={h3}>Citations</h3>
                <ul className="mt-2 divide-y divide-border">
                  {rels.map((r) => (
                    <li key={`${r.dir}:${r.id}`} className="flex items-start gap-3 py-2.5">
                      <span className="mt-0.5 text-faint">{r.dir === "out" ? <ArrowUpRight className="size-4" /> : <ArrowDownLeft className="size-4" />}</span>
                      <div className="min-w-0 flex-1 text-sm">
                        <button onClick={() => onSelect(r.id)} className="text-left font-medium underline decoration-transparent underline-offset-4 transition-colors hover:decoration-foreground">
                          {r.name}
                        </button>
                        {r.n > 0 && (
                          <Citation
                            n={r.n}
                            source={{
                              site: "semanticscholar.org",
                              title: r.dir === "out" ? `${r.name} 인용 문장` : `${r.name}의 인용 문장`,
                              passage: r.contexts[0],
                              href: `https://arxiv.org/abs/${r.dir === "out" ? p.id : r.id}`,
                              action: { label: "Open", onClick: () => onSelect(r.id) },
                            }}
                          />
                        )}
                        <p className="text-muted-foreground">
                          {r.dir === "out" ? "Reference" : "Cited by"}
                          {r.label ? `, ${REL[r.label] ?? r.label}` : r.intents.length ? `, ${r.intents.map((i) => INTENT[i] ?? i).join(", ")}` : ""}
                          {r.note ? `: ${r.note}` : ""}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {p.abstract && (
              <section id="sec-abs" className="scroll-mt-6">
                <h3 className={h3}>Abstract</h3>
                <p className="mt-3 text-sm leading-[1.75] text-muted-foreground">{p.abstract}</p>
              </section>
            )}
          </article>
        </div>
      </div>

      <div className="shrink-0 border-t border-border p-3">
        {/* 관심 표시는 다음 검색 방향에 들어가고, 관심 없음은 지도에서 숨긴다 */}
        {!STATIC_DEMO && (
        <div className="mb-2 flex items-center gap-1.5" role="group" aria-label="Feedback">
          {(
            [
              ["like", "More like this", "다음 검색에서 비슷한 논문을 우선"],
              ["dislike", "Hide", "노선도에서 숨기고 다음 검색에서 덜 찾음"],
            ] as const
          ).map(([v, label, hint]) => (
            <Tooltip key={v} content={hint}>
              <button
                type="button"
                aria-pressed={p.feedback === v}
                onClick={() => setFeedback(v)}
                className={cn(
                  "h-8 rounded-full border px-3.5 text-sm font-semibold transition-colors",
                  p.feedback === v ? "border-foreground bg-foreground text-background" : "border-border text-secondary-foreground hover:border-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            </Tooltip>
          ))}
          {p.feedback === "dislike" && <span className="ml-1 text-xs text-muted-foreground">Hidden from map</span>}
        </div>
        )}
        <div className="flex gap-2">
          {!STATIC_DEMO && (
            <Button variant={p.read ? "secondary" : "primary"} size="lg" className="flex-1" onClick={toggleRead}>
              {p.read ? "Mark unread" : "Mark as read"}
            </Button>
          )}
          <a href={`https://arxiv.org/abs/${p.id}`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border px-4 text-base font-medium transition-colors hover:bg-subtle">
            arXiv
            <ExternalLink className="size-3.5 text-muted-foreground" />
          </a>
        </div>
      </div>
    </div>
  );
}

/** ④ 코드 저장소: 사실(GitHub API)과 Digger의 감사(파일·줄 매핑) */
function CodeSection({ paperId, codeUrl, approved, repo }: { paperId: string; codeUrl: string; approved: boolean; repo: RepoInfo | null }) {
  const [pending, setPending] = useState(repo?.pending ?? false);
  const [err, setErr] = useState<string | null>(null);
  const f = repo?.facts?.ok ? repo.facts : null;
  const a = repo?.audit ?? null;
  const github = /github\.com\//.test(codeUrl);

  const request = async () => {
    setErr(null);
    try {
      await api("/api/audits", { method: "POST", body: JSON.stringify({ ids: [paperId] }) });
      setPending(true);
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    }
  };

  return (
    <div className="mt-3 space-y-4">
      {f ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-secondary-foreground">
          <span className="inline-flex items-center gap-1">
            <Star className="size-3.5 text-faint" />
            <span className="tabular-nums">{f.stars.toLocaleString()}</span>
          </span>
          {f.lastCommitAt && <span>Last commit {timeAgo(f.lastCommitAt)}</span>}
          <span>{f.license ?? "No license"}</span>
          {f.archived && <span className="text-amber-ink">Archived</span>}
        </p>
      ) : github ? (
        <p className="text-sm text-muted-foreground">Fetching repository…</p>
      ) : null}

      {a ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("rounded-sm px-2 py-0.5 text-sm font-medium", AUDIT[a.status].cls)}>{AUDIT[a.status].label}</span>
            <span className="text-sm text-muted-foreground">{a.training ? "Training code" : "No training code"}</span>
          </div>
          <p className="text-sm text-secondary-foreground">{a.note}</p>
          {a.mappings.length > 0 && (
            <ul className="divide-y divide-border border-y border-border">
              {a.mappings.map((m) => (
                <li key={`${m.path}:${m.startLine}`} className="py-2.5">
                  <p className="text-sm font-medium">{m.component}</p>
                  <a href={m.url} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex max-w-full items-center gap-1 font-mono text-xs text-blue underline decoration-transparent underline-offset-4 hover:decoration-current">
                    <span className="truncate">{m.path}</span>
                    <span className="shrink-0">
                      L{m.startLine}
                      {m.endLine !== m.startLine && `–${m.endLine}`}
                    </span>
                  </a>
                  <p className="mt-0.5 text-sm text-muted-foreground">{m.note}</p>
                </li>
              ))}
            </ul>
          )}
          {a.checkpoints.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="text-muted-foreground">Weights</span>
              {a.checkpoints.map((c) => (
                <a key={c.url} href={c.url} target="_blank" rel="noreferrer" className="underline decoration-neutral-300 underline-offset-4 hover:decoration-foreground">
                  {c.label}
                </a>
              ))}
            </p>
          )}
          <p className="text-xs text-muted-foreground">Pinned to commit {a.sha.slice(0, 7)}, line ranges verified</p>
        </div>
      ) : pending ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="pm-live size-1.5 rounded-full bg-foreground" />
          Auditing repository
        </p>
      ) : approved && github && !STATIC_DEMO ? (
        <div className="rounded-md border border-dashed border-border px-4 py-3">
          {f?.placeholder && <p className="mb-1 text-sm text-amber-ink">README says &quot;coming soon&quot;</p>}
          <p className="text-sm text-muted-foreground">방법의 핵심 부분을 파일·줄 단위로 찾고, 학습 코드와 weights 공개 여부를 확인합니다.</p>
          <Button size="sm" className="mt-2.5" onClick={request}>
            Request code audit
          </Button>
          {err && <p className="mt-2 text-sm text-danger">{err}</p>}
        </div>
      ) : null}
    </div>
  );
}
