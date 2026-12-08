import type { Actual, Metrics } from "@/lib/eval/harness";
import { cn } from "@/lib/cn";
import { HEAT_SHADES, heatStep } from "@/components/heat-shades";

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;

/** Catch rate by error type: one series, one hue, thin bars, value at the tip, 85% target as a labeled hairline. */
export function ByTypeBars({ rows, target }: { rows: Metrics["byErrorType"]; target: number }) {
  const sorted = [...rows].sort((a, b) => a.caught / a.total - b.caught / b.total || b.total - a.total);
  return (
    <figure className="min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-label="Catch rate by error type chart">
      <div className="relative min-w-[360px]">
        <div className="pointer-events-none absolute inset-y-0 right-[84px] left-[160px] sm:right-[96px] sm:left-[200px]">
          <div className="absolute top-5 bottom-0 w-px bg-ink-soft/50" style={{ left: `${target * 100}%` }} />
          <span className="absolute top-0 -translate-x-1/2 font-label text-xs whitespace-nowrap text-ink-soft" style={{ left: `${target * 100}%` }}>
            {Math.round(target * 100)}% target
          </span>
        </div>
        <ul className="space-y-1.5 pt-5">
          {sorted.map((r) => {
            const rate = r.caught / r.total;
            return (
              <li key={r.errorType} className="group grid grid-cols-[160px_1fr_84px] items-center gap-0 text-[0.8125rem] sm:grid-cols-[200px_1fr_96px]" title={`${r.label}: ${r.caught}/${r.total} caught, ${r.correctVerdict}/${r.total} with the expected verdict`}>
                <span className="min-w-0 py-0.5 pr-2 leading-[1.125rem] break-words text-ink sm:pr-3">{r.label}</span>
                <span className="relative h-5 rounded-sm group-hover:bg-canvas">
                  <span className="absolute top-1/2 left-0 h-2.5 -translate-y-1/2 rounded-r-[4px] bg-accent" style={{ width: `${Math.max(rate * 100, 0.8)}%` }} />
                </span>
                <span className="pl-2 text-ink tabular-nums sm:pl-3">
                  {pct(rate)} <span className="text-ink-soft">({r.caught}/{r.total})</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <figcaption className="mt-4 border-t border-line pt-3 text-[0.8125rem] leading-5 text-ink-soft">Share of planted mistakes caught (any non-PASS verdict on an overlapping claim). Hover a row for the stricter exact-verdict count.</figcaption>
    </figure>
  );
}

const COLS: Actual[] = ["PASS", "CLARIFY", "ESCALATE", "MISSED"];

/** Expected vs actual verdict. Single-hue sequential shading by row share; counts printed in each cell. */
export function ConfusionMatrix({ confusion }: { confusion: Metrics["confusion"] }) {
  return (
    <div className="min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-label="Expected versus actual verdict table">
      <table className="w-full min-w-[360px] text-sm">
        <caption className="sr-only">Expected verdict (rows) versus actual verdict (columns)</caption>
        <thead>
          <tr className="font-label border-y border-line-strong bg-canvas text-xs text-ink-soft">
            <th className="px-2 py-2 text-left font-medium">Expected ↓ / Actual →</th>
            {COLS.map((c) => (
              <th key={c} className="px-2 py-2 text-center font-medium">
                {c === "MISSED" ? "Not extracted" : c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(["PASS", "CLARIFY", "ESCALATE"] as const).map((row) => {
            const total = COLS.reduce((n, c) => n + confusion[row][c], 0);
            return (
              <tr key={row}>
                <th className="px-2 py-1 text-left font-label text-[0.8125rem] font-medium text-ink">
                  {row} <span className="font-normal text-ink-soft">(n={total})</span>
                </th>
                {COLS.map((c) => {
                  const v = confusion[row][c];
                  const share = total ? v / total : 0;
                  const shade = HEAT_SHADES[heatStep(v ? share : 0)];
                  const diag = row === c;
                  return (
                    <td key={c} className="p-0.5">
                      <div
                        className={cn("rounded-md px-2 py-2 text-center tabular-nums", shade.bg, shade.text, diag && "font-semibold", diag ? "ring-2 ring-ink/70" : shade.empty && "ring-1 ring-inset ring-line")}
                        title={`Expected ${row}, actual ${c}: ${v} (${pct(share)} of row)`}
                      >
                        {v}
                      </div>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-4 border-t border-line pt-3 text-[0.8125rem] leading-5 text-ink-soft">Rows: planted mistakes (expected CLARIFY / ESCALATE) and annotated correct claims (expected PASS). Outlined cells are exact agreement.</p>
    </div>
  );
}
