import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

export function RecordPanel({ className, ...props }: ComponentProps<"li">) {
  return <li className={cn("min-w-0 overflow-hidden rounded-xl border border-line-strong bg-paper", className)} {...props} />;
}

export function RecordHeader({ title, id, marks, children, className }: { title: ReactNode; id?: ReactNode; marks?: ReactNode; children?: ReactNode; className?: string }) {
  return <div className={cn("border-b border-line-strong bg-canvas px-5 py-4", className)}>
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1">{marks && <div className="mb-2 flex flex-wrap items-center gap-2">{marks}</div>}<h3 className="font-heading text-base leading-6 text-ink">{title}</h3></div>
      {id && <span className="max-w-full break-all font-mono text-xs text-muted">{id}</span>}
    </div>{children}
  </div>;
}

export function RecordBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("space-y-4 px-5 py-4", className)} {...props} />;
}

export function RecordFacts({ items, className }: { items: { label: ReactNode; value: ReactNode }[]; className?: string }) {
  return <dl className={cn("grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm", className)}>{items.map((item, index) => <div className="contents" key={index}><dt className="font-label text-[0.8125rem] leading-5 text-ink-soft">{item.label}</dt><dd className="min-w-0 text-ink-soft">{item.value}</dd></div>)}</dl>;
}

export function RecordActions({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4", className)} {...props} />;
}
