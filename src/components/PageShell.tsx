"use client";

/** 노선도 밖 화면(Review · Eval)의 공통 틀: 검은 머리띠 + 좁은 본문 */
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/", label: "Map" },
  { href: "/ask", label: "Ask" },
  { href: "/review", label: "Review" },
  { href: "/eval", label: "Eval" },
  { href: "/settings", label: "Settings" },
];

export function PageShell({ current, title, desc, wide, children }: { current: string; title: string; desc?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-10 flex h-14 items-center gap-1 bg-[#141414] px-5 text-white">
        <Link href="/" className="mr-4 text-[15px] font-extrabold tracking-[-0.02em]">
          Paper Express
        </Link>
        <nav aria-label="화면" className="flex items-center gap-1">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={n.href === current ? "page" : undefined}
              className={cn(
                "rounded-full px-3 py-1.5 text-sm font-semibold transition-colors",
                n.href === current ? "bg-white text-[#141414]" : "text-neutral-300 hover:bg-white/10 hover:text-white",
              )}
            >
              {n.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className={cn("mx-auto space-y-12 px-5 pb-24 pt-10", wide ? "max-w-[1040px]" : "max-w-[760px]")}>
        <div>
          <h1 className="text-[30px] font-extrabold leading-tight tracking-[-0.03em]">{title}</h1>
          {desc && <p className="mt-2 max-w-[64ch] text-[15px] text-muted-foreground">{desc}</p>}
        </div>
        {children}
      </main>
    </div>
  );
}

export function Section({ id, title, desc, aside, children }: { id: string; title: string; desc?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 border-t-2 border-foreground pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-[17px] font-extrabold tracking-[-0.02em]">{title}</h2>
        {aside}
      </div>
      {desc && <p className="mt-1 max-w-[64ch] text-sm text-muted-foreground">{desc}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}
