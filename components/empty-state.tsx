import type { ReactNode } from "react";

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong bg-canvas px-6 py-14 text-center">
      <p className="font-heading text-lg text-ink">{title}</p>
      {children && <div className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-muted">{children}</div>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
