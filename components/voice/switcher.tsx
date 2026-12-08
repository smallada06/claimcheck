"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A segmented control (a native radio group, so arrow keys and Tab work) that shows one of several panels rendered
 * on the server. The panels are all in the page; the ones not selected are hidden.
 */
export function Switcher({
  legend,
  options,
  panels,
  header,
  className,
}: {
  legend: string;
  options: Array<{ id: string; label: string }>;
  panels: ReactNode[];
  /** Shown beside the control (wraps above it on narrow screens). */
  header?: ReactNode;
  className?: string;
}) {
  const name = useId();
  const [selected, setSelected] = useState(0);
  return (
    <div className={className}>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 border-b border-line-strong pb-4">
        {header && <div className="min-w-[min(100%,20rem)] flex-1">{header}</div>}
        <fieldset className="min-w-0">
          <legend className="mb-1.5 font-label text-[0.8125rem] text-ink-soft">{legend}</legend>
          <div className="inline-flex max-w-full flex-wrap gap-0.5 rounded-md border border-control bg-paper p-0.5">
            {options.map((o, i) => {
              const checked = i === selected;
              return (
                <label
                  key={o.id}
                  className={cn(
                    "relative inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-sm px-3.5 py-1.5 text-sm font-medium transition-colors select-none",
                    "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent",
                    checked ? "bg-accent text-paper" : "text-ink-soft hover:bg-canvas hover:text-ink",
                  )}
                >
                  <input type="radio" name={name} value={o.id} checked={checked} onChange={() => setSelected(i)} className="sr-only" />
                  <span aria-hidden className={cn("text-xs", checked ? "opacity-100" : "opacity-0")}>
                    ✓
                  </span>
                  {o.label}
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>
      {panels.map((panel, i) => (
        <div key={options[i]?.id ?? i} hidden={i !== selected} data-panel={options[i]?.id}>
          {panel}
        </div>
      ))}
    </div>
  );
}
