import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

type Tone = "neutral" | "accent" | "pass" | "clarify" | "escalate";

const tones: Record<Tone, string> = {
  neutral: "bg-canvas text-ink-soft ring-line",
  accent: "bg-accent-soft text-accent ring-accent/30",
  pass: "bg-pass-soft text-pass ring-pass-line",
  clarify: "bg-clarify-soft text-clarify ring-clarify-line",
  escalate: "bg-escalate-soft text-escalate ring-escalate-line",
};

export function Badge({ tone = "neutral", className, ...props }: ComponentProps<"span"> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 font-label text-xs ring-1 ring-inset whitespace-nowrap",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}
