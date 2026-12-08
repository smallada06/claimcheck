import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * One treatment for the pages outside the normal flow (sign-in, not found, error): the title block sits in the page
 * band like every other page's PageHeader, the same title size and face; the form or buttons follow below it on paper.
 * Put one primary button in `children`.
 */
export function StatusPage({
  kicker,
  kickerTone = "accent",
  title,
  description,
  children,
  role,
}: {
  kicker?: string;
  kickerTone?: "accent" | "escalate";
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  role?: string;
}) {
  return (
    <div role={role}>
      <div className="page-band">
        {kicker && <p className={cn("mb-2 font-label text-sm", kickerTone === "escalate" ? "text-escalate" : "text-accent")}>{kicker}</p>}
        <h1 className="max-w-4xl font-display text-[1.875rem] leading-[1.1] text-balance text-ink sm:text-[2.5rem]">{title}</h1>
        {description && <div className="mt-4 max-w-[68ch] text-base leading-7 text-ink-soft">{description}</div>}
      </div>
      {children && <div className="mt-10 max-w-xl">{children}</div>}
    </div>
  );
}
