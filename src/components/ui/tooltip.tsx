"use client";

import * as T from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";

export const TooltipProvider = ({ children }: { children: ReactNode }) => (
  <T.Provider delayDuration={300} skipDelayDuration={100}>
    {children}
  </T.Provider>
);

export function Tooltip({ content, children, side = "top", shortcut }: { content: ReactNode; children: ReactNode; side?: "top" | "bottom" | "left" | "right"; shortcut?: string }) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content side={side} sideOffset={6} className="pm-pop z-50 flex items-center gap-2 rounded-md bg-ink px-2 py-1 text-xs text-white shadow-lg">
          {content}
          {shortcut && <span className="text-faint">{shortcut}</span>}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
