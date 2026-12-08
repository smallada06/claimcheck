import type { ReactNode } from "react";
import { formatInterval, wilson } from "@/lib/eval/stats";
import { cn } from "@/lib/cn";
import { HEAT_SHADES, heatStep } from "@/components/heat-shades";

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;

export interface IntervalRow {
  label: string;
  k: number;
  n: number;
  /** Small text under the label. */
  note?: ReactNode;
  /** Drawn darker (e.g., the pooled row or the shipped system). */
  emphasis?: boolean;
  /** Optional second mark: a pre-fix value drawn as a tick (needs a legend entry). */
  before?: { k: number; n: number };
}

/**
 * Proportions with their Wilson 95% interval: one series in the accent hue (thin bar to the point estimate), a hairline
 * whisker for the interval, the value at the tip, an optional target hairline, and an optional "before" tick.
 */
export function IntervalBars({ rows, target, caption, beforeLabel, labelWidth = 240 }: { rows: IntervalRow[]; target?: number; caption: ReactNode; beforeLabel?: string; labelWidth?: number }) {
  const labelCol = `min(${labelWidth}px, calc(100% - 230px))`;
  const grid = { gridTemplateColumns: `${labelCol} 1fr 130px` };
  return (
    <figure>
      <div className="relative">
        {target !== undefined && (
          <div className="pointer-events-none absolute inset-y-0" style={{ left: labelCol, right: 130 }}>
            <div className="absolute inset-y-0 w-px bg-ink-soft/50" style={{ left: `${target * 100}%` }} />
            <span className="absolute -top-5 -translate-x-1/2 font-label text-xs whitespace-nowrap text-ink-soft" style={{ left: `${target * 100}%` }}>
              {Math.round(target * 100)}% target
            </span>
          </div>
        )}
        <ul className={cn("space-y-2.5", target !== undefined && "pt-5")}>
          {rows.map((r) => {
            const i = wilson(r.k, r.n);
            const b = r.before ? r.before.k / r.before.n : null;
            const paren = r.label.lastIndexOf(" (");
            return (
              <li
                key={r.label}
                className="group grid items-center text-xs sm:text-[0.8125rem]"
                style={grid}
                title={`${r.label}: ${r.k}/${r.n} = ${pct(i.p)} (95% CI ${formatInterval(i)})${r.before ? `; before ${r.before.k}/${r.before.n}` : ""}`}
              >
                <span className="pr-3">
                  {/* Wraps rather than truncates: sibling rows often differ only at the end ("… (held-out wording)" / "… (held-out position)"). */}
                  <span className={cn("line-clamp-2 leading-[1.125rem]", r.emphasis ? "font-semibold text-ink" : "text-ink")}>
                    {paren > 0 ? (
                      <>
                        {r.label.slice(0, paren)} <span className="whitespace-nowrap">{r.label.slice(paren + 1)}</span>
                      </>
                    ) : (
                      r.label
                    )}
                  </span>
                  {r.note && <span className="mt-0.5 block text-xs leading-4 break-words text-ink-soft">{r.note}</span>}
                </span>
                <span className="relative h-6 rounded-sm group-hover:bg-canvas">
                  <span className={cn("absolute top-1/2 left-0 h-2.5 -translate-y-1/2 rounded-r-[4px]", r.emphasis ? "bg-accent" : "bg-accent/70")} style={{ width: `${Math.max(i.p * 100, 0.6)}%` }} />
                  {/* Wilson 95% interval */}
                  <span className="absolute top-1/2 h-px -translate-y-1/2 bg-ink" style={{ left: `${i.low * 100}%`, width: `${(i.high - i.low) * 100}%` }} />
                  <span className="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-ink" style={{ left: `${i.low * 100}%` }} />
                  <span className="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-ink" style={{ left: `calc(${i.high * 100}% - 1px)` }} />
                  {b !== null && <span aria-hidden className="absolute top-0.5 bottom-0.5 w-0.5 rounded-full bg-muted" style={{ left: `calc(${b * 100}% - 1px)` }} />}
                </span>
                <span className="pl-3 leading-[1.125rem] tabular-nums">
                  <span className="block text-ink">
                    {pct(i.p)} <span className="text-ink-soft">({r.k}/{r.n})</span>
                  </span>
                  <span className="block text-xs text-ink-soft">CI {formatInterval(i)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <figcaption className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-line pt-3 text-[0.8125rem] leading-5 text-ink-soft">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-2 w-4 rounded-r-[3px] bg-accent" /> Point estimate
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="relative h-2 w-5">
            <span className="absolute top-1/2 h-px w-full bg-ink" />
            <span className="absolute inset-y-0 left-0 w-px bg-ink" />
            <span className="absolute inset-y-0 right-0 w-px bg-ink" />
          </span>
          Wilson 95% interval
        </span>
        {beforeLabel && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-0.5 rounded-full bg-muted" /> {beforeLabel}
          </span>
        )}
        <span>{caption}</span>
      </figcaption>
    </figure>
  );
}


/**
 * Error type × configuration: caught / total per cell, shaded by the share MISSED (single-hue sequential; darker = more
 * planted mistakes slipped through). The darkest step switches to white text (see heat-shades.ts).
 */
export function ContributionMatrix({
  columns,
  rows,
}: {
  columns: Array<{ id: string; label: string }>;
  rows: Array<{ label: string; total: number; caught: Record<string, number> }>;
}) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Planted mistakes caught by error type and configuration">
      <table className="w-full min-w-[760px] text-[0.8125rem]">
        <caption className="sr-only">Planted mistakes caught, by error type (rows) and verifier configuration (columns)</caption>
        <thead>
          <tr className="border-y border-line-strong bg-canvas font-label text-xs text-ink-soft">
            <th className="px-2 py-2 text-left align-bottom font-medium">Error type</th>
            {columns.map((c) => (
              <th key={c.id} className="px-1 py-2 text-center align-bottom font-medium">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th className="px-2 py-0.5 text-left font-normal text-ink">
                {r.label} <span className="text-ink-soft">(n={r.total})</span>
              </th>
              {columns.map((c) => {
                const k = r.caught[c.id];
                const missed = r.total ? 1 - k / r.total : 0;
                const shade = HEAT_SHADES[heatStep(missed)];
                return (
                  <td key={c.id} className="p-0.5">
                    <div className={cn("rounded-md px-1.5 py-1.5 text-center tabular-nums", shade.bg, shade.text, shade.empty && "ring-1 ring-inset ring-line", missed > 0 && "font-semibold")} title={`${r.label} · ${c.label}: ${k}/${r.total} caught`}>
                      {k}/{r.total}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-[0.8125rem] text-ink-soft">
        Shading = share missed:
        {HEAT_SHADES.map((s, i) => (
          <span key={i} className="flex items-center gap-1">
            <span aria-hidden className={cn("size-3 rounded-sm ring-1 ring-inset ring-line", s.bg)} />
            {i === 0 ? "none" : i === HEAT_SHADES.length - 1 ? "most" : ""}
          </span>
        ))}
      </p>
    </div>
  );
}
