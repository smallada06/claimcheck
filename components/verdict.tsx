import type { Verdict } from "@/lib/domain/schemas";
import { VERDICT_LABEL } from "@/lib/domain/labels";
import { cn } from "@/lib/cn";

export const VERDICT_STYLE: Record<Verdict, { chip: string; mark: string; dot: string; ring: string; text: string }> = {
  PASS: {
    chip: "bg-pass-soft/60 text-pass ring-pass",
    mark: "decoration-pass/60 decoration-dotted hover:bg-pass-soft",
    dot: "bg-pass",
    ring: "ring-pass",
    text: "text-pass",
  },
  CLARIFY: {
    chip: "bg-clarify-soft/60 text-clarify ring-clarify",
    mark: "bg-clarify-soft decoration-clarify hover:bg-clarify-line/40",
    dot: "bg-clarify",
    ring: "ring-clarify",
    text: "text-clarify",
  },
  ESCALATE: {
    chip: "bg-escalate-soft/60 text-escalate ring-escalate",
    mark: "bg-escalate-soft decoration-escalate hover:bg-escalate-line/40",
    dot: "bg-escalate",
    ring: "ring-escalate",
    text: "text-escalate",
  },
};

const ICON: Record<Verdict, string> = { PASS: "✓", CLARIFY: "?", ESCALATE: "!" };

export function VerdictChip({ verdict, size = "md", className }: { verdict: Verdict; size?: "sm" | "md" | "lg"; className?: string }) {
  return (
    <span
      className={cn(
        // An inked stamp: rectangular, a 1.5px rule in the verdict color, the narrow cut in bold capitals.
        "inline-flex items-center rounded-[3px] font-stamp leading-none whitespace-nowrap ring-[1.5px] ring-inset",
        size === "sm" && "gap-1 px-1.5 py-[3px] text-[10.5px]",
        size === "md" && "gap-1 px-2 py-1 text-[11.5px]",
        // The large stamp has the double rule of a rubber stamp: an outer line, a gap of paper, an inner hairline.
        size === "lg" && "gap-1.5 px-3 py-2 text-sm tracking-[0.09em] ring-2 outline-1 -outline-offset-[5px] outline-current/55",
        VERDICT_STYLE[verdict].chip,
        className,
      )}
    >
      <span aria-hidden className="font-bold">
        {ICON[verdict]}
      </span>
      {VERDICT_LABEL[verdict]}
    </span>
  );
}
