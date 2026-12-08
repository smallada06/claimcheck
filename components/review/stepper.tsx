import { cn } from "@/lib/cn";
import type { Step } from "./state";

const STEPS: Array<{ n: Step; label: string; hint: string }> = [
  { n: 1, label: "Campaign", hint: "Set dates" },
  { n: 2, label: "Sources", hint: "Check scope" },
  { n: 3, label: "Draft", hint: "Write email" },
  { n: 4, label: "Check", hint: "Verify claims" },
  { n: 5, label: "Approve", hint: "Make decision" },
];

/** A connected progress rail, set in the page band: numbered nodes joined by a rule, the current step in accent, done steps ticked. */
export function Stepper({ step, reachable, onGo }: { step: Step; reachable: (s: Step) => boolean; onGo: (s: Step) => void }) {
  return (
    <nav aria-label="Review steps" className="mt-6 sm:mt-7">
      <ol className="grid grid-cols-5">
        {STEPS.map((s, i) => {
          const active = s.n === step;
          const done = s.n < step;
          const can = reachable(s.n);
          return (
            <li key={s.n} className="relative">
              {i < STEPS.length - 1 && (
                <span
                  aria-hidden
                  className={cn("absolute top-[21px] right-0 left-11 h-0.5", done ? "bg-accent" : "bg-line-strong")}
                />
              )}
              <button
                type="button"
                disabled={!can}
                onClick={() => onGo(s.n)}
                aria-current={active ? "step" : undefined}
                className={cn(
                  // Colors transition, the focus outline does not. An unreachable step is muted, never faded with opacity.
                  "group flex w-full flex-col items-start gap-2 rounded-md p-1.5 text-left transition-[color,background-color,border-color] sm:max-w-[calc(100%-1rem)]",
                  can && !active && "hover:bg-paper",
                  !can && "cursor-not-allowed",
                )}
              >
                <span
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full text-[0.8125rem] font-semibold tabular-nums transition-[color,background-color,box-shadow]",
                    active
                      ? "bg-accent text-white ring-4 ring-accent/20"
                      : done
                        ? "bg-paper text-accent ring-[1.5px] ring-accent ring-inset"
                        : can
                          ? "bg-paper text-ink-soft ring-[1.5px] ring-line-strong ring-inset group-hover:ring-ink-soft"
                          : "bg-paper text-muted ring-[1.5px] ring-line ring-inset",
                  )}
                >
                  {done ? "✓" : s.n}
                </span>
                <span className="block w-full min-w-0">
                  <span
                    className={cn(
                      "block text-xs sm:not-sr-only sm:truncate sm:text-sm",
                      // On a phone only the current step is named; it may run past its column (the rule ends at the next node).
                      active ? "font-heading whitespace-nowrap text-accent" : cn("sr-only font-medium", can ? "text-ink" : "text-muted"),
                    )}
                  >
                    {s.label}
                  </span>
                  <span className="hidden font-label text-xs text-ink-soft md:block">{s.hint}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
