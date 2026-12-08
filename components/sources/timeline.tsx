"use client";

import type { Campaign, DateWindow, Source } from "@/lib/domain/schemas";
import { plural } from "@/lib/format";
import { formatDate, formatWindow } from "@/lib/dates";
import { cn } from "@/lib/cn";

const DAY = 86_400_000;
const t = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** Validity windows as bars on a shared time axis, with the active campaign's dates overlaid. */
export function Timeline({ sources, campaign, onSelect }: { sources: Source[]; campaign: Campaign | null; onSelect: (id: string) => void }) {
  const axis: DateWindow = { start: "2026-09-01", end: "2027-04-30" };
  const a0 = t(axis.start);
  const span = t(axis.end) + DAY - a0;
  const pct = (iso: string) => Math.min(100, Math.max(0, ((t(iso) - a0) / span) * 100));
  const bar = (w: DateWindow) => ({ left: `${pct(w.start)}%`, width: `${Math.max(0.6, pct(w.end) + (DAY / span) * 100 - pct(w.start))}%` });
  const months: string[] = [];
  for (let d = new Date(a0); d.getTime() < t(axis.end); d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) months.push(d.toISOString().slice(0, 10));
  const mainOf = (s: Source) => s.stayWindow ?? s.bookingWindow ?? s.publishWindow;
  // Evergreen sources (valid across the whole axis) add no information here.
  const evergreen = (s: Source) => mainOf(s).start <= axis.start && mainOf(s).end >= axis.end && s.status === "approved";
  const rows = sources.filter((s) => !evergreen(s));
  const hidden = sources.length - rows.length;

  return (
    <div className="overflow-x-auto rounded-xl border border-line-strong bg-paper" tabIndex={0} role="region" aria-label="Source validity timeline">
      <div className="min-w-[1040px]">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line-strong bg-canvas px-5 py-3 text-[0.8125rem] text-ink-soft">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-6 rounded-sm bg-ink/80" />Stay window (approved)</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-6 rounded-sm bg-[repeating-linear-gradient(45deg,var(--color-mark-clarify),var(--color-mark-clarify)_4px,var(--color-clarify-line)_4px,var(--color-clarify-line)_8px)]" />Draft</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-6 rounded-sm bg-line-strong" />Retired</span>
          <span className="flex items-center gap-1.5"><span className="h-0.5 w-6 bg-accent" />Publish window</span>
          {campaign && (
            <>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-6 rounded-sm bg-pass/20 ring-1 ring-pass/40" />Campaign stay</span>
              <span className="flex items-center gap-1.5"><span className="h-3 w-0.5 bg-escalate" />Send date</span>
            </>
          )}
        </div>
        <div className="relative">
          <div className="grid grid-cols-[420px_1fr] border-b border-line-strong font-label text-xs text-ink-soft">
            <span className="flex items-center px-5 font-medium">Source</span>
            <div className="relative h-10">
              {months.map((m) => (
                <span key={m} className="absolute inset-y-0 flex items-center border-l border-line-strong pl-1.5 font-medium whitespace-nowrap text-ink-soft tabular-nums" style={{ left: `${pct(m)}%` }}>
                  {new Date(t(m)).toLocaleString("en-US", { month: "short", timeZone: "UTC" })} &rsquo;{m.slice(2, 4)}
                </span>
              ))}
            </div>
          </div>
          <div className="pointer-events-none absolute inset-0 grid grid-cols-[420px_1fr]">
            <span />
            <div className="relative">
              {months.map((m) => (
                <span key={m} aria-hidden className="absolute inset-y-0 border-l border-line" style={{ left: `${pct(m)}%` }} />
              ))}
              {campaign && (
                <>
                  <div className="absolute inset-y-0 bg-clarify/5" style={bar(campaign.bookingWindow)} title="Campaign booking window" />
                  <div className="absolute inset-y-0 border-x border-pass/40 bg-pass/10" style={bar(campaign.stayWindow)} />
                  <div className="absolute inset-y-0 w-0.5 bg-escalate" style={{ left: `${pct(campaign.sendDate)}%` }} />
                </>
              )}
            </div>
          </div>
          <ul>
            {rows.map((s) => {
              const main = mainOf(s);
              return (
                <li key={s.id} className="grid grid-cols-[420px_1fr] border-b border-line last:border-0 hover:bg-canvas/70">
                  <button type="button" onClick={() => onSelect(s.id)} className="truncate px-5 py-2 text-left text-[0.8125rem] leading-5 font-medium text-ink hover:whitespace-normal hover:underline" title={s.title}>
                    {s.title}
                  </button>
                  <div className="relative h-9">
                    <div className="absolute top-2 h-0.5 bg-accent/70" style={bar(s.publishWindow)} title={`Publish ${formatWindow(s.publishWindow)}`} />
                    <button
                      type="button"
                      onClick={() => onSelect(s.id)}
                      title={`${s.title}\n${s.status} · stay ${s.stayWindow ? formatWindow(s.stayWindow) : "—"} · publish ${formatWindow(s.publishWindow)}`}
                      className={cn(
                        "absolute top-3.5 h-3.5 rounded-sm",
                        s.status === "approved" && "bg-ink/80",
                        s.status === "draft" && "bg-[repeating-linear-gradient(45deg,var(--color-mark-clarify),var(--color-mark-clarify)_4px,var(--color-clarify-line)_4px,var(--color-clarify-line)_8px)]",
                        s.status === "retired" && "bg-line-strong",
                      )}
                      style={bar(main)}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        {hidden > 0 && <p className="border-t border-line bg-canvas px-5 py-3 text-[0.8125rem] leading-5 text-ink-soft">{plural(hidden, "evergreen source")} valid across the whole period are hidden (fees, fact sheets, brand and legal rules, standing perks).</p>}
        {campaign && (
          <p className="border-t border-line bg-canvas px-5 py-3 text-[0.8125rem] leading-5 text-ink-soft">
            Overlay from your active review: send {formatDate(campaign.sendDate)}, booking {formatWindow(campaign.bookingWindow)}, stay {formatWindow(campaign.stayWindow)}. A
            source backs a claim only if its bars fully cover the campaign dates.
          </p>
        )}
      </div>
    </div>
  );
}
