"use client";

/** 읽기 전용 데모의 운영 기록 재생: 단계 설명과 이동 버튼 (지도 쪽 변화는 MapApp이 맡음) */
import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { REPLAY } from "@/lib/replay";

const AUTO_MS = 7000;

export default function ReplayPanel({ step, onStep, onClose }: { step: number; onStep: (i: number) => void; onClose: () => void }) {
  const [auto, setAuto] = useState(false);
  const cur = REPLAY[step];
  const last = step === REPLAY.length - 1;
  const listRef = useRef<HTMLOListElement>(null);

  // 마지막 단계에 닿으면 자동 재생은 저절로 멈춘 것으로 본다
  const playing = auto && !last;
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => onStep(step + 1), AUTO_MS);
    return () => clearTimeout(t);
  }, [playing, step, onStep]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-current="step"]')?.scrollIntoView({ block: "nearest" });
  }, [step]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.key === "ArrowRight" && !last) onStep(step + 1);
      if (e.key === "ArrowLeft" && step > 0) onStep(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, last, onStep]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-5">
        <h2 className="text-[15px] font-extrabold tracking-[-0.02em]">운영 기록 재생</h2>
        <button type="button" onClick={onClose} aria-label="재생 닫기" className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
          <X className="size-4" />
        </button>
      </div>

      <div className="shrink-0 border-b border-border px-5 pb-5 pt-4">
        {/* 진행: 단계마다 한 칸 */}
        <div className="flex gap-1" aria-hidden>
          {REPLAY.map((_, i) => (
            <span key={i} className={cn("h-1 flex-1 rounded-full transition-colors", i <= step ? "bg-foreground" : "bg-border")} />
          ))}
        </div>
        <p className="mt-4 text-xs font-semibold tabular-nums text-muted-foreground">
          {step + 1} / {REPLAY.length} · {cur.at}
        </p>
        <h3 className="mt-1 text-[20px] font-extrabold leading-snug tracking-[-0.02em]">{cur.title}</h3>
        {cur.change && <p className="mt-2 inline-block rounded-full bg-foreground px-2.5 py-0.5 text-xs font-semibold text-background">{cur.change}</p>}
        <p className="mt-3 text-[14.5px] leading-relaxed text-secondary-foreground">{cur.body}</p>

        <div className="mt-5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onStep(step - 1)}
            disabled={step === 0}
            className="flex h-9 items-center gap-1 rounded-full border border-border px-3 text-sm font-semibold transition-colors hover:border-foreground disabled:opacity-40"
          >
            <ChevronLeft className="size-4" />
            이전
          </button>
          {last ? (
            <button type="button" onClick={() => onStep(0)} className="flex h-9 items-center gap-1 rounded-full bg-foreground px-4 text-sm font-semibold text-background">
              처음부터
            </button>
          ) : (
            <button type="button" onClick={() => onStep(step + 1)} className="flex h-9 items-center gap-1 rounded-full bg-foreground px-4 text-sm font-semibold text-background">
              다음
              <ChevronRight className="size-4" />
            </button>
          )}
          <button
            type="button"
            aria-pressed={playing}
            onClick={() => setAuto(!playing)}
            disabled={last}
            className="ml-auto flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
          >
            {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            {playing ? "멈춤" : "자동 재생"}
          </button>
        </div>
      </div>

      <ol ref={listRef} className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
        {REPLAY.map((s, i) => (
          <li key={i}>
            <button
              type="button"
              aria-current={i === step ? "step" : undefined}
              onClick={() => onStep(i)}
              className={cn("grid w-full grid-cols-[22px_minmax(0,1fr)] gap-x-3 px-5 py-3 text-left transition-colors hover:bg-subtle", i === step && "bg-subtle")}
            >
              <span
                className={cn(
                  "mt-0.5 flex size-[22px] items-center justify-center rounded-full border-2 text-[11px] font-bold tabular-nums",
                  i < step ? "border-foreground bg-foreground text-background" : i === step ? "border-foreground text-foreground" : "border-border text-muted-foreground",
                )}
              >
                {i + 1}
              </span>
              <span className="min-w-0">
                <span className={cn("block text-sm font-bold", i > step && "text-muted-foreground")}>{s.title}</span>
                <span className="block text-xs text-muted-foreground">{s.at}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
