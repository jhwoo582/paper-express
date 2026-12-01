import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** 상태 표시용 작은 라벨. tone별 색은 여기서만 정한다 */
export function Badge({ tone = "neutral", dot, children, className }: { tone?: "neutral" | "accepted" | "blue" | "outline"; dot?: string; children: ReactNode; className?: string }) {
  const tones = {
    neutral: "bg-muted text-secondary-foreground",
    accepted: "bg-amber/15 text-amber-ink",
    blue: "bg-blue/10 text-blue",
    outline: "border border-border text-secondary-foreground",
  };
  return (
    <span className={cn("inline-flex h-5 items-center gap-1 rounded-sm px-1.5 text-xs font-medium", tones[tone], className)}>
      {dot && <span aria-hidden className="size-1.5 rounded-full" style={{ background: dot }} />}
      {children}
    </span>
  );
}
