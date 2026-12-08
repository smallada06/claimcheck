import type { ComponentProps } from "react";
import type { Verdict } from "@/lib/domain/schemas";
import { VERDICT_STYLE } from "@/components/verdict";
import { cn } from "@/lib/cn";

const ORDER: Verdict[] = ["PASS", "CLARIFY", "ESCALATE"];

/**
 * Verdict counts as quiet figures, always PASS, CLARIFY, ESCALATE: the number in the display cut (verdict color only when
 * it is not zero), the word in the label cut. Never a box or a stamp: the stamps on the claims stay the heaviest marks.
 * Each count reads as text "N pass", "N clarify", "N escalate". `muted` draws every number neutral (results of an
 * earlier check).
 */
export function VerdictCounts({
  counts,
  size = "md",
  muted = false,
  className,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  counts: Record<Verdict, number>;
  size?: "sm" | "md";
  muted?: boolean;
}) {
  return (
    <div className={cn("flex flex-wrap items-baseline", size === "md" ? "gap-x-5" : "gap-x-3.5", className)} {...props}>
      {ORDER.map((v) => (
        <span key={v} className="inline-flex items-baseline gap-1.5">
          <span
            className={cn(
              "font-display leading-none tabular-nums",
              size === "md" ? "text-[1.375rem]" : "text-base",
              counts[v] && !muted ? VERDICT_STYLE[v].text : "text-muted",
            )}
          >
            {counts[v]}
          </span>{" "}
          <span className="font-label text-xs text-ink-soft">{v.toLowerCase()}</span>
        </span>
      ))}
    </div>
  );
}
