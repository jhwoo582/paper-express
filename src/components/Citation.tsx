"use client";

/** 번호 인용 — 21st.dev Citation(aadixc0de) 모양: 숫자를 누르면 근거 구절이 강조된 카드 */
import { ExternalLink } from "lucide-react";
import { Popover, PopoverClose } from "./ui/popover";

export type CiteSource = {
  site: string;
  title: string;
  passage?: string | null;
  highlight?: string | null;
  href?: string | null;
  action?: { label: string; onClick: () => void };
};

function siteOf(href?: string | null) {
  try {
    return href ? new URL(href).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}

export default function Citation({ n, source }: { n: number; source: CiteSource }) {
  const site = source.site || siteOf(source.href);
  const passage = source.passage ?? "";
  const hi = source.highlight && passage.includes(source.highlight) ? source.highlight : null;
  const at = hi ? passage.indexOf(hi) : -1;

  return (
    <Popover
      className="w-[300px]"
      trigger={
        <button
          type="button"
          aria-label={`출처 ${n}: ${source.title}`}
          className="mx-0.5 inline-flex h-4 min-w-4 -translate-y-px items-center justify-center rounded-sm bg-muted px-1 align-middle text-xs font-semibold leading-none tabular-nums text-secondary-foreground transition-colors hover:bg-neutral-200 data-[state=open]:bg-ink data-[state=open]:text-white"
        >
          {n}
        </button>
      }
    >
      <div className="p-3">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5">
            <span aria-hidden className="flex size-4 shrink-0 items-center justify-center rounded-sm bg-muted text-xs font-bold uppercase leading-none">
              {(site || "?").slice(0, 1)}
            </span>
            <span className="truncate">{site}</span>
          </span>
          <span className="tabular-nums">{n}</span>
        </div>
        <p className="mt-1.5 text-base font-semibold leading-snug">{source.title}</p>
        {passage && (
          <p className="mt-1 text-sm text-muted-foreground">
            {hi ? (
              <>
                {passage.slice(0, at)}
                <mark className="rounded-sm bg-neutral-200 px-0.5 text-foreground">{hi}</mark>
                {passage.slice(at + hi.length)}
              </>
            ) : (
              <mark className="rounded-sm bg-muted px-0.5 text-secondary-foreground">{passage}</mark>
            )}
          </p>
        )}
      </div>
      {(source.href || source.action) && (
        <div className="flex items-center justify-between border-t border-border px-3 py-2 text-sm font-medium">
          {source.href ? (
            <a href={source.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:underline">
              <ExternalLink className="size-3.5" />
              출처 열기
            </a>
          ) : (
            <span />
          )}
          {source.action && (
            <PopoverClose asChild>
              <button type="button" onClick={source.action.onClick} className="hover:underline">
                {source.action.label}
              </button>
            </PopoverClose>
          )}
        </div>
      )}
    </Popover>
  );
}
