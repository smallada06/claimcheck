/**
 * Five-step single-hue ramp for heatmap cells, mixed from the accent. Step 0 is "none" (paper; callers outline it with a
 * line ring so it reads as empty); steps 1-4 deepen. Text stays ink on steps 0-3 (>= 6.9:1) and turns white on step 4 (6.1:1).
 */
export const HEAT_SHADES = [
  { bg: "bg-paper", text: "text-ink", empty: true },
  { bg: "bg-[color-mix(in_srgb,var(--color-accent)_12%,var(--color-paper))]", text: "text-ink", empty: false },
  { bg: "bg-[color-mix(in_srgb,var(--color-accent)_28%,var(--color-paper))]", text: "text-ink", empty: false },
  { bg: "bg-[color-mix(in_srgb,var(--color-accent)_48%,var(--color-paper))]", text: "text-ink", empty: false },
  { bg: "bg-[color-mix(in_srgb,var(--color-accent)_80%,var(--color-paper))]", text: "text-white", empty: false },
] as const;

/** Step for a share in [0, 1]: exactly 0 is step 0, anything above it at least step 1. */
export function heatStep(share: number): number {
  if (!(share > 0)) return 0;
  return Math.min(HEAT_SHADES.length - 1, Math.max(1, Math.ceil(share * (HEAT_SHADES.length - 1))));
}
