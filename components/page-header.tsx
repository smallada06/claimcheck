import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * The page title block, set in the page band (the tinted, patterned strip under the masthead; see `page-band` in
 * globals.css). The title takes the full width; actions sit to the right of the description from lg up and wrap under
 * it below that. The band always closes with its own edge, so `rule` no longer draws anything; it is kept so existing
 * callers need no change.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  rule?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("page-band mb-10", className)}>
      {eyebrow && <p className="mb-2 font-label text-sm text-accent">{eyebrow}</p>}
      <h1 className="max-w-4xl font-display text-[1.875rem] leading-[1.1] text-balance text-ink sm:text-[2.5rem]">{title}</h1>
      {(description || actions) && (
        <div className="mt-4 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
          {description && <div className="max-w-[68ch] min-w-0 text-base leading-7 text-ink-soft">{description}</div>}
          {actions && <div className="flex flex-wrap gap-2 lg:ml-auto lg:shrink-0 lg:justify-end">{actions}</div>}
        </div>
      )}
    </div>
  );
}
