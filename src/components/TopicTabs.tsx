"use client";

import { LineBullet } from "./ui/line-bullet";

export type TabItem = { id: string; label: string; running?: boolean; color?: string; n?: number };

/**
 * 주제 전환 — 역 안내판의 노선 표시처럼. 주제마다 노선 번호 동그라미, 고른 주제는 노선 색 밑줄.
 * 새 논문을 찾는 중이면 이름 옆 점이 깜빡인다.
 */
export default function TopicTabs({ items, value, onChange }: { items: TabItem[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="tablist" aria-label="구독 주제" className="flex h-full min-w-0 items-stretch gap-1 overflow-x-auto">
      {items.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={on}
            onClick={() => onChange(t.id)}
            className={`relative flex shrink-0 items-center gap-2 px-2.5 text-[13.5px] font-semibold tracking-[-0.01em] transition-colors duration-150 ${on ? "text-white" : "text-neutral-400 hover:text-neutral-100"}`}
          >
            {t.color && t.n !== undefined && <LineBullet n={t.n} color={t.color} size="sm" className={on ? "" : "opacity-80"} />}
            <span className="whitespace-nowrap">{t.label}</span>
            {t.running && <span className="pm-live size-1.5 rounded-full bg-white" aria-label="논문 찾는 중" />}
            <span aria-hidden className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-sm transition-opacity duration-150" style={{ background: t.color ?? "#ffffff", opacity: on ? 1 : 0 }} />
          </button>
        );
      })}
    </div>
  );
}
