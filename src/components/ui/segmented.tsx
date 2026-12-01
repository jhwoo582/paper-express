"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** macOS식 세그먼트 컨트롤 (21st.dev vamsiy78 모양) */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  size = "md",
  label,
}: {
  items: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  size?: "sm" | "md";
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex items-center rounded-md bg-muted p-0.5">
      {items.map((it, i) => {
        const on = it.value === value;
        const nextOn = items[i + 1]?.value === value;
        return (
          <span key={it.value} className="flex items-center">
            <button
              role="tab"
              type="button"
              aria-selected={on}
              onClick={() => onChange(it.value)}
              className={cn(
                "flex items-center gap-1.5 whitespace-nowrap rounded-[5px] font-medium transition-colors duration-150",
                size === "sm" ? "h-6 px-2 text-xs" : "h-7 px-3 text-sm",
                on ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {it.label}
            </button>
            {i < items.length - 1 && <span aria-hidden className={cn("mx-px h-3.5 w-px", on || nextOn ? "bg-transparent" : "bg-neutral-300")} />}
          </span>
        );
      })}
    </div>
  );
}
