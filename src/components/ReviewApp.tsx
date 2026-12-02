"use client";

/** 사람 검토: 근거가 확인되지 않은 논문을 사람이 보고 결정 */
import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, CLAIM_STATUS, CRITERION_KO, timeAgo, type ClaimCheck, type ReviewDecision, type ReviewItem } from "@/lib/client";
import { STATIC_DEMO } from "@/lib/static-demo";
import { cn } from "@/lib/cn";
import { PageShell, Section } from "./PageShell";

/** 한 줄 요약: 왜 여기 왔는지 */
function headline(item: ReviewItem): string {
  if (item.flags.some((f) => f.kind === "injection")) return "논문 텍스트에 AI를 조작하려는 문구가 있음";
  if (item.promote) return "공식 자료로는 통과 기준을 넘는데 에이전트가 Tracking으로 둠";
  const bad = item.claims.filter((c) => c.status !== "verified");
  if (item.held && bad.length) return `${bad.map((c) => CRITERION_KO[c.criterion]).join(", ")} 근거를 확인하지 못함`;
  if (bad.length) return `${bad.map((c) => CRITERION_KO[c.criterion]).join(", ")} 근거가 불충분 (다른 기준은 확인됨)`;
  return "검토 필요";
}

function ClaimRow({ c }: { c: ClaimCheck }) {
  return (
    <li className="grid grid-cols-[84px_minmax(0,1fr)] items-start gap-x-3 border-t border-border py-2.5 first:border-t-0">
      <span
        className={cn(
          "h-6 rounded-full text-center text-xs font-bold leading-6",
          c.status === "verified" && "bg-foreground text-background",
          c.status === "weak" && "border border-foreground",
          c.status === "failed" && "bg-[#c62828] text-white",
          c.status === "unknown" && "border border-dashed border-neutral-400 text-muted-foreground",
        )}
      >
        {CLAIM_STATUS[c.status]}
      </span>
      <div className="min-w-0 text-sm">
        <span className="font-semibold">{CRITERION_KO[c.criterion]}</span>
        <span className="text-secondary-foreground"> {c.detail}</span>
        {c.evidence && (
          <a href={c.evidence} target="_blank" rel="noreferrer" className="ml-1.5 inline-flex items-center gap-0.5 text-[13px] text-muted-foreground underline decoration-neutral-300 underline-offset-4 hover:text-foreground">
            링크
            <ExternalLink className="size-3" />
          </a>
        )}
      </div>
    </li>
  );
}

function Card({ item, onDone }: { item: ReviewItem; onDone: (msg: string) => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"approve" | "keep" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const decide = async (decision: "approve" | "keep") => {
    setBusy(decision);
    setErr(null);
    try {
      await api("/api/review", { method: "POST", body: JSON.stringify({ paperId: item.paperId, decision, note }) });
      onDone(`${item.name}: ${decision === "approve" ? (item.promote ? "Verified로 승격" : "승인함") : "Tracking 유지"}`);
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <article className="rounded-lg border border-border p-5">
      <div className="flex items-center gap-2">
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", item.held ? "bg-[#c62828] text-white" : item.promote ? "bg-foreground text-background" : "border border-foreground")}>
          {item.held ? "보류됨" : item.promote ? "승격 후보" : "확인 필요"}
        </span>
        {item.venue && <span className="text-xs text-muted-foreground">{item.venue}</span>}
      </div>
      <h3 className="mt-2 text-lg font-extrabold leading-snug tracking-[-0.02em]">
        <a href={`https://arxiv.org/abs/${item.paperId}`} target="_blank" rel="noreferrer" className="hover:underline">
          {item.name}
        </a>
      </h3>
      <p className="mt-1 text-[15px] font-semibold">{headline(item)}</p>

      {item.promote ? (
        <ul className="mt-3">
          {item.flags
            .filter((f) => f.kind === "promote")
            .map((f) => (
              <ClaimRow key={f.id} c={{ criterion: f.detail.startsWith("인용") ? "B" : "A", status: "verified", detail: f.detail }} />
            ))}
        </ul>
      ) : (
        item.claims.length > 0 && <ul className="mt-3">{item.claims.map((c) => <ClaimRow key={c.criterion} c={c} />)}</ul>
      )}
      {item.flags
        .filter((f) => f.kind === "injection")
        .map((f) => (
          <p key={f.id} className="mt-2 rounded-md bg-muted px-3 py-2 text-sm">
            {f.detail}
          </p>
        ))}

      {!STATIC_DEMO && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <button
            type="button"
            disabled={!!busy}
            onClick={() => decide("approve")}
            className="h-10 rounded-md bg-foreground px-5 text-sm font-semibold text-background transition-colors hover:bg-neutral-800 disabled:opacity-50"
          >
            {busy === "approve" ? "저장 중" : item.promote ? "Verified로 승격" : "승인"}
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => decide("keep")}
            className="h-10 rounded-md border border-border px-5 text-sm font-semibold transition-colors hover:border-foreground disabled:opacity-50"
          >
            {busy === "keep" ? "저장 중" : item.promote ? "Tracking 유지" : "보류 유지"}
          </button>
          <input
            aria-label="메모"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="메모 (선택)"
            className="h-10 min-w-[200px] flex-1 rounded-md border border-border bg-background px-3 text-base outline-none focus:border-foreground"
          />
          {err && <p className="w-full text-sm text-[#c62828]">{err}</p>}
        </div>
      )}
    </article>
  );
}

export default function ReviewApp() {
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [history, setHistory] = useState<ReviewDecision[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    api<{ items: ReviewItem[]; history: ReviewDecision[] }>("/api/review")
      .then((r) => {
        setItems(r.items);
        setHistory(r.history);
      })
      .catch(() => setItems([]));
  }, []);
  useEffect(load, [load]);

  return (
    <PageShell current="/review" title="Review" desc="에이전트 판정과 공식 자료가 엇갈린 논문입니다. 통과시켰는데 근거가 없거나, 근거가 있는데 통과시키지 않은 경우. 링크를 열어 보고 정해 주세요.">
      {msg && (
        <p role="status" className="rounded-md bg-muted px-4 py-3 text-sm">
          {msg}
        </p>
      )}
      <Section id="queue" title={items ? `검토 대기 ${items.length}편` : "검토 대기"}>
        {items === null ? (
          <p className="text-sm text-muted-foreground">불러오는 중</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">검토할 논문이 없습니다.</p>
        ) : (
          <div className="space-y-4">
            {items.map((it) => (
              <Card
                key={it.paperId}
                item={it}
                onDone={(m) => {
                  setMsg(m);
                  load();
                }}
              />
            ))}
          </div>
        )}
      </Section>

      <Section id="history" title="기록">
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">아직 없습니다.</p>
        ) : (
          <ul>
            {history.map((h, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-t border-border py-2.5 text-sm first:border-t-0">
                <p className="min-w-0 truncate">
                  <span className="font-semibold">{h.name}</span>
                  <span className="text-muted-foreground"> {h.reason.startsWith("가드레일") ? "자동 보류" : h.verdict === "approved" ? "승인" : "보류 유지"}</span>
                </p>
                <span className="whitespace-nowrap text-muted-foreground">{timeAgo(h.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </PageShell>
  );
}
