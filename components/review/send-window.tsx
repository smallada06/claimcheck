"use client";

import { useState } from "react";
import type { Campaign, Verdict } from "@/lib/domain/schemas";
import { addDays, formatDate, formatWindow, windowDays } from "@/lib/dates";
import { REASON_LABEL, VERDICT_LABEL } from "@/lib/domain/labels";
import { worstOf } from "@/lib/domain/severity";
import type { SendWindowChange, SendWindowReport } from "@/lib/temporal/send-window";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";

/** Chart-mark colors (validated trio, see globals.css); text never wears them. */
const MARK: Record<Verdict, string> = { PASS: "bg-mark-pass", CLARIFY: "bg-mark-clarify", ESCALATE: "bg-mark-escalate" };
const ICON: Record<Verdict, string> = { PASS: "✓", CLARIFY: "?", ESCALATE: "!" };
const MAX_ROWS = 7;

interface Row {
  label: string;
  count: number;
  results: Verdict[];
  reasons: string[];
  whole?: boolean;
}

/** Days from `a` to `b` (b − a). */
const daysFrom = (a: string, b: string) => windowDays({ start: a, end: b }) - 1;
const short = (iso: string) => formatDate(iso).replace(/, \d{4}$/, "");

/** "Holiday Weekend Takeover — 20% off" opens on Nov 1 → one line per source, with the claims it moves. */
function groupBySource(changes: SendWindowChange[]) {
  const groups = new Map<string, { title: string; edge?: "opens" | "closes"; date: string; texts: Set<string> }>();
  for (const c of changes) {
    const key = c.source?.id ?? `other:${c.date}`;
    const g = groups.get(key) ?? { title: c.source?.title ?? "", edge: c.source?.edge, date: c.date, texts: new Set<string>() };
    g.texts.add(c.text);
    groups.set(key, g);
  }
  return [...groups.values()];
}

export function SendWindowPanel({
  report: r,
  campaign,
  stale,
  busy,
  onMove,
}: {
  report: SendWindowReport;
  campaign: Campaign;
  stale: boolean;
  busy: boolean;
  /** Move the campaign's send date and re-check. */
  onMove: (sendDate: string) => void;
}) {
  const [tip, setTip] = useState<{ x: number; y: number; title: string; lines: string[] } | null>(null);
  const total = windowDays(r.range);
  const pos = (d: string) => (daysFrom(r.range.start, d) / total) * 100;
  const width = (s: string, e: string) => (windowDays({ start: s, end: e }) / total) * 100;
  const sensitive = new Set(r.timeSensitive);

  // Rows: the whole email, then each time-sensitive claim (identical text and history shown once, with a count).
  const rows: Row[] = [{ label: "Whole email", count: 1, results: r.segments.map((s) => worstOf(s.results)), reasons: [], whole: true }];
  r.claims.forEach((c, i) => {
    if (!sensitive.has(c.id)) return;
    const results = r.segments.map((s) => s.results[i]);
    const reasons = r.segments.map((s) => s.reasons[i]);
    const same = rows.find((x) => !x.whole && x.label === c.text && x.reasons.join() === reasons.join());
    if (same) same.count += 1;
    else rows.push({ label: c.text, count: 1, results, reasons });
  });
  const shown = rows.slice(0, MAX_ROWS + 1);
  const hidden = rows.length - shown.length;
  const highlight = r.window ?? r.nearest;
  const ticks: string[] = [];
  for (let d = r.range.start; d <= r.range.end; d = addDays(d, 1)) if (d.endsWith("-01")) ticks.push(d);

  const showTip = (e: { currentTarget: HTMLElement }, segIdx: number, row: Row) => {
    const seg = r.segments[segIdx];
    const box = e.currentTarget.getBoundingClientRect();
    const host = e.currentTarget.closest("[data-chart]")!.getBoundingClientRect();
    const failing = row.whole
      ? r.claims.map((c, i) => (seg.results[i] === "PASS" ? null : `${c.text}: ${REASON_LABEL[seg.reasons[i]]}`)).filter((x): x is string => Boolean(x))
      : [REASON_LABEL[row.reasons[segIdx] as keyof typeof REASON_LABEL]];
    const verdict = row.results[segIdx];
    // Keep the 16rem tooltip inside the chart, even for a segment at either end.
    const half = 136;
    setTip({
      x: Math.min(Math.max(box.left - host.left + box.width / 2, half), host.width - half),
      y: box.top - host.top,
      title: `${formatWindow({ start: seg.start, end: seg.end })} · ${ICON[verdict]} ${VERDICT_LABEL[verdict]}`,
      lines: failing.length ? failing.slice(0, 5).concat(failing.length > 5 ? [`+${failing.length - 5} more`] : []) : ["Every claim passes"],
    });
  };

  const opens = groupBySource(r.opens);
  const closes = groupBySource(r.closes);
  const canMove = !r.window && r.nearest && !stale;

  return (
    <section aria-labelledby="send-window-h" className="border-t border-line-strong pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 id="send-window-h" className="font-heading text-lg text-ink">
            Send window
          </h3>
          {stale && <Badge tone="clarify">Stale — re-check</Badge>}
        </div>
        <span className="font-label text-xs text-ink-soft">
          Booking {formatWindow(campaign.bookingWindow)} and stay {formatWindow(campaign.stayWindow)} held fixed
        </span>
      </div>

      {/* The answer first, in words; the chart backs it up. */}
      <div className="mt-2 max-w-[70ch] space-y-2 text-sm leading-6">
        {r.window && r.persistent.length === 0 && (
          <p className="text-ink">
            <span aria-hidden className="mr-1 font-bold text-pass">
              ✓
            </span>
            Sendable <strong>{formatWindow(r.window)}</strong>. Your planned date, {short(r.planned)}, is inside that window.
          </p>
        )}
        {!r.window && r.nearest && r.persistent.length === 0 && (
          <p className="text-ink">
            <span aria-hidden className="mr-1 font-bold text-clarify">
              ?
            </span>
            Not sendable on {short(r.planned)}. Every claim passes if it goes out <strong>{formatWindow(r.nearest)}</strong>.
          </p>
        )}
        {r.persistent.length > 0 && (
          <p className="text-ink">
            <span aria-hidden className="mr-1 font-bold text-escalate">
              !
            </span>
            {r.persistent.length === 1 ? "1 claim fails" : `${r.persistent.length} claims fail`} on every send date, so moving the date won&apos;t fix{" "}
            {r.persistent.length === 1 ? "it" : "them"}: {[...new Set(r.persistent.map((p) => `“${p.text}” (${REASON_LABEL[p.reasonCode].toLowerCase()})`))].join(", ")}.{" "}
            {highlight ? (
              <>
                The time-sensitive claims pass <strong>{formatWindow(highlight)}</strong>
                {r.window ? ", which includes your planned date." : "."}
              </>
            ) : null}
          </p>
        )}
        {!highlight && <p className="text-ink">No send date in the analysed range makes the time-sensitive claims pass.</p>}
        {highlight && opens.length > 0 && (
          <p className="text-ink-soft">
            <span className="font-medium text-ink">Earliest {short(highlight.start)}:</span>{" "}
            {opens.map((g) => (g.title ? `${g.title} ${g.edge === "opens" ? "may be published from that day" : "stops being publishable the day before"}` : "verdicts change that day")).join("; ")}.
          </p>
        )}
        {highlight && (
          <p className="text-ink-soft">
            <span className="font-medium text-ink">Latest {short(highlight.end)}:</span>{" "}
            {closes.length
              ? closes.map((g) => (g.title ? `${g.title} ${g.edge === "closes" ? `may be published only through ${short(highlight.end)}` : "starts the next day"}` : "verdicts change the next day")).join("; ")
              : r.rangeEnd === "booking_window"
                ? "the booking window closes, so a later send makes no sense."
                : "the end of the analysed range."}
          </p>
        )}
        {canMove && (
          <div className="pt-1">
            <Button size="sm" onClick={() => onMove(r.nearest!.start)} disabled={busy}>
              Move send date to {short(r.nearest!.start)} and re-check
            </Button>
          </div>
        )}
      </div>

      {r.timeSensitive.length === 0 ? (
        <p className="mt-3 text-sm leading-6 text-ink-soft">No claim in this email depends on the send date between {formatWindow(r.range)}.</p>
      ) : (
        <div className="mt-5" data-chart onMouseLeave={() => setTip(null)}>
          <p className="sr-only">
            Verdicts by send date from {formatWindow(r.range)}. Each segment of the whole-email row can be focused for its dates and verdict; the table view below lists
            the same data for every claim.
          </p>
          <div className="relative">
            {/* Workable window (wash) and planned send date (line), behind and across the rows. */}
            <div className="pointer-events-none absolute inset-y-0 right-0 left-40">
              {highlight && (
                <div className="absolute inset-y-0 rounded-md bg-pass-soft ring-1 ring-pass-line ring-inset" style={{ left: `${pos(highlight.start)}%`, width: `${width(highlight.start, highlight.end)}%` }} />
              )}
              <div className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: `calc(${pos(r.planned) + width(r.planned, r.planned) / 2}% - 1px)` }} />
            </div>
            <ul className="relative space-y-1.5 py-1">
              {shown.map((row, ri) => (
                <li key={ri} className="flex items-center gap-2">
                  <span className={cn("w-38 shrink-0 truncate text-xs", row.whole ? "font-semibold text-ink" : "text-ink-soft")} title={row.label}>
                    {row.label}
                    {row.count > 1 && <span className="text-muted"> ×{row.count}</span>}
                  </span>
                  <span className="relative h-3 flex-1" aria-hidden={row.whole ? undefined : true}>
                    {r.segments.map((seg, si) => {
                      const style = { left: `calc(${pos(seg.start)}% + 1px)`, width: `calc(${width(seg.start, seg.end)}% - 2px)` };
                      const cls = cn("absolute inset-y-0 rounded-[4px] outline-offset-1", MARK[row.results[si]], row.whole ? "" : "opacity-90");
                      // The whole-email row is keyboard-reachable (same tooltip as hover); claim rows repeat the table view.
                      return row.whole ? (
                        <button
                          key={si}
                          type="button"
                          aria-label={`${formatWindow({ start: seg.start, end: seg.end })}: ${VERDICT_LABEL[row.results[si]]}`}
                          onMouseEnter={(e) => showTip(e, si, row)}
                          onFocus={(e) => showTip(e, si, row)}
                          onBlur={() => setTip(null)}
                          className={cls}
                          style={style}
                        />
                      ) : (
                        <span key={si} onMouseEnter={(e) => showTip(e, si, row)} className={cls} style={style} />
                      );
                    })}
                  </span>
                </li>
              ))}
            </ul>
            {tip && (
              <div className="pointer-events-none absolute z-10 w-64 -translate-x-1/2 -translate-y-full rounded-lg border border-line-strong bg-paper px-3 py-2 text-xs leading-5 shadow-lg" style={{ left: tip.x, top: tip.y - 6 }}>
                <p className="font-semibold text-ink">{tip.title}</p>
                <ul className="mt-1 space-y-0.5 text-ink-soft">
                  {tip.lines.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {/* Month axis: hairline ticks at the first of each month. */}
          <div className="relative ml-40 h-6 border-t border-line">
            {ticks.map((d) => (
              <span key={d} className="absolute top-0 h-1.5 w-px bg-line-strong" style={{ left: `${pos(d)}%` }}>
                <span className={cn("absolute top-1.5 font-label text-xs whitespace-nowrap text-muted tabular-nums", pos(d) > 90 ? "right-1" : "left-1")}>{formatDate(d).replace(/^(\w+) 1, (\d{4})$/, d.slice(5, 7) === "01" || d === ticks[0] ? "$1 $2" : "$1")}</span>
              </span>
            ))}
          </div>
          {hidden > 0 && <p className="mt-1 text-xs text-muted">+{hidden} more time-sensitive claim{hidden === 1 ? "" : "s"} in the table.</p>}
          {/* Legend: identity never by color alone. */}
          <ul className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft" aria-label="Legend">
            {(["PASS", "CLARIFY", "ESCALATE"] as Verdict[]).map((v) => (
              <li key={v} className="flex items-center gap-1.5">
                <span aria-hidden className={cn("h-2.5 w-4 rounded-[3px]", MARK[v])} /> {ICON[v]} {VERDICT_LABEL[v]}
              </li>
            ))}
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="h-3 w-0.5 bg-ink" /> Planned send date ({short(r.planned)})
            </li>
            {highlight && (
              <li className="flex items-center gap-1.5">
                <span aria-hidden className="h-2.5 w-4 rounded-[3px] bg-pass-soft ring-1 ring-pass-line" /> {r.window ? "Workable window" : "Nearest workable window"}
              </li>
            )}
          </ul>
        </div>
      )}

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-medium text-accent hover:underline max-sm:py-2.5">Table view and method</summary>
        <div className="mt-3 overflow-x-auto border-y border-line-strong">
          <table className="w-full min-w-[480px] text-left">
            <thead className="bg-canvas font-label text-xs text-ink-soft">
              <tr>
                <th className="px-3 py-2 font-medium">Send dates</th>
                <th className="py-2 pr-3 font-medium">Email</th>
                <th className="py-2 pr-3 font-medium">Claims not passing</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line border-t border-line">
              {r.segments.map((s, i) => {
                const bad = r.claims.map((c, j) => (s.results[j] === "PASS" ? null : `${c.text} (${REASON_LABEL[s.reasons[j]].toLowerCase()})`)).filter(Boolean);
                return (
                  <tr key={i} className="align-top">
                    <td className="px-3 py-2.5 whitespace-nowrap text-ink tabular-nums">{formatWindow({ start: s.start, end: s.end })}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-ink">
                      {ICON[worstOf(s.results)]} {VERDICT_LABEL[worstOf(s.results)]}
                    </td>
                    <td className="py-2.5 pr-3 text-ink-soft">{bad.length ? [...new Set(bad)].join("; ") : "None"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 max-w-[70ch] leading-6 text-ink-soft">
          ClaimCheck re-ran the deterministic verifier for every send date from {formatWindow(r.range)}
          {r.rangeEnd === "booking_window" ? " (a later send would miss the booking window)" : ""}. Verdicts can only change on a day when some source&apos;s publish window opens or
          closes, so it evaluated those {r.evaluations} dates exactly instead of all {total}. The claims are the same on every date — only the date they are judged on
          changes.
        </p>
      </details>
    </section>
  );
}
