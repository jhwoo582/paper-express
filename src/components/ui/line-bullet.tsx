import { DARK_TEXT } from "@/lib/client";
import { cn } from "@/lib/cn";

/** 노선 번호 동그라미 (지하철 노선 표기). 주제·노선을 가리킬 때 공통으로 쓴다 */
export function LineBullet({ n, color, size = "md", className }: { n: number | string; color: string; size?: "sm" | "md" | "lg"; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-bold tabular-nums leading-none",
        size === "sm" ? "size-[18px] text-[10.5px]" : size === "lg" ? "size-8 text-[15px]" : "size-[22px] text-xs",
        className,
      )}
      style={{ background: color, color: DARK_TEXT.has(color) ? "#171717" : "#ffffff" }}
    >
      {n}
    </span>
  );
}
