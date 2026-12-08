import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

type Tone = "ink" | "pass" | "clarify" | "escalate";

const toneClass: Record<Tone, string> = {
  ink: "text-ink",
  pass: "text-pass",
  clarify: "text-clarify",
  escalate: "text-escalate",
};

// `cols` is how many figures sit on one line at full width. Below that width the figures wrap without dividers.
const layouts = {
  2: "sm:grid-cols-2 sm:gap-x-0 sm:divide-x sm:[&>*]:px-6 sm:[&>*:first-child]:pl-0 sm:[&>*:last-child]:pr-0",
  3: "sm:grid-cols-3 sm:gap-x-0 sm:divide-x sm:[&>*]:px-6 sm:[&>*:first-child]:pl-0 sm:[&>*:last-child]:pr-0",
  4: "grid-cols-2 lg:grid-cols-4 lg:gap-x-0 lg:divide-x lg:[&>*]:px-6 lg:[&>*:first-child]:pl-0 lg:[&>*:last-child]:pr-0",
  5: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 lg:gap-x-0 lg:divide-x lg:[&>*]:px-5 lg:[&>*:first-child]:pl-0 lg:[&>*:last-child]:pr-0",
  6: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 xl:gap-x-0 xl:divide-x xl:[&>*]:px-5 xl:[&>*:first-child]:pl-0 xl:[&>*:last-child]:pr-0",
} as const;

/** A ruled row of figures: one band between two rules, the figures divided by vertical rules once they share a line. */
export function FigureRow({ cols, className, ...props }: ComponentProps<"dl"> & { cols: keyof typeof layouts }) {
  return <dl className={cn("grid gap-x-6 gap-y-6 divide-line border-y border-line-strong py-6", layouts[cols], className)} {...props} />;
}

/** One figure in a FigureRow: a label in the label cut, the value in the display cut, an optional note. Extra children must be `dd` elements. */
export function Figure({
  label,
  value,
  note,
  tone = "ink",
  className,
  children,
}: {
  label: ReactNode;
  value: ReactNode;
  note?: ReactNode;
  tone?: Tone;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col", className)}>
      <dt className="font-label text-[0.8125rem] leading-5 text-ink-soft">{label}</dt>
      <dd className={cn("mt-1.5 font-display text-[2rem] leading-none tabular-nums", toneClass[tone])}>{value}</dd>
      {note != null && <dd className="mt-2 text-[0.8125rem] leading-5 text-muted">{note}</dd>}
      {children}
    </div>
  );
}
