"use client";

import { useId, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Figure, FigureRow } from "@/components/ui/figures";
import { computeImpact, DEFAULT_ASSUMPTIONS, type Assumptions, type MeasuredRouting, type Range } from "@/lib/impact/model";
import { cn } from "@/lib/cn";

type Mode = "rules" | "llm";
type Run = { label: string; measured: MeasuredRouting };

const one = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0, minimumFractionDigits: 0 });
const pct = new Intl.NumberFormat("en-US", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });

const interval = (r: Range) => `95% interval ${pct.format(r.low)} to ${pct.format(r.high)}`;

const FIELDS: Array<{ key: keyof Assumptions; label: string; unit: string; step: string; inputMode: "numeric" | "decimal" }> = [
  { key: "emailsPerMonth", label: "Emails reviewed per month", unit: "emails", step: "1", inputMode: "numeric" },
  { key: "manualMinutesPerClaim", label: "Minutes to check one claim by hand", unit: "minutes", step: "0.05", inputMode: "decimal" },
  { key: "flaggedMinutesPerClaim", label: "Minutes to resolve one flagged claim with its source shown", unit: "minutes", step: "0.05", inputMode: "decimal" },
  { key: "passedMinutesPerClaim", label: "Minutes to glance at one passed claim", unit: "minutes", step: "0.05", inputMode: "decimal" },
  { key: "hourlyCost", label: "Reviewer cost per hour, US dollars", unit: "dollars", step: "1", inputMode: "decimal" },
];

const toDrafts = (a: Assumptions) => Object.fromEntries(FIELDS.map((f) => [f.key, String(a[f.key])])) as Record<keyof Assumptions, string>;

const inputClass =
  "h-10 w-full rounded-md border border-control bg-paper px-3 text-sm text-ink tabular-nums focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30";

function Block({ id, title, tag, children }: { id: string; title: string; tag?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-14 border-t border-line-strong pt-8">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id={id} className="font-heading text-xl text-ink">
          {title}
        </h2>
        {tag}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

/** Below zero, "minus 1.2 min" (a negative saving), so the sign is spoken and not only shown. */
const signed = (x: number, f: (n: number) => string) => (x < 0 ? `minus ${f(-x)}` : f(x));

export function ImpactClient({ runs, targetMinutes }: { runs: Record<Mode, Run>; targetMinutes: number }) {
  const [mode, setMode] = useState<Mode>("rules");
  const [drafts, setDrafts] = useState(() => toDrafts(DEFAULT_ASSUMPTIONS));
  const uid = useId();

  const assumptions = Object.fromEntries(
    FIELDS.map((f) => {
      const n = Number.parseFloat(drafts[f.key]);
      return [f.key, Number.isFinite(n) && n > 0 ? n : 0];
    }),
  ) as unknown as Assumptions;
  const run = runs[mode];
  const m = run.measured;
  const r = computeImpact(m, assumptions);
  // The cautious way of working: every passed claim is still checked by hand, so only the flagged claims go faster.
  const full = computeImpact(m, { ...assumptions, passedMinutesPerClaim: assumptions.manualMinutesPerClaim });

  const minutes = (x: number) => `${one.format(x)} min`;
  const hours = (x: number) => `${one.format(x)} h`;
  const saved = r.savedMinutesPerEmail.point;
  const assisted = r.assistedMinutesPerEmail.point;

  return (
    <div className="min-w-0">
      <div role="group" aria-label="Measured run feeding the model" className="inline-flex max-w-full rounded-md border border-control bg-paper p-0.5">
        {(Object.keys(runs) as Mode[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={mode === k}
            onClick={() => setMode(k)}
            className={cn(
              "min-h-10 rounded-sm px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              mode === k ? "bg-accent text-white" : "text-ink-soft hover:bg-canvas hover:text-ink",
            )}
          >
            {runs[k].label}
          </button>
        ))}
      </div>

      <Block id={`${uid}-measured`} title="Measured on Holdout R" tag={<Badge tone="accent">Measured</Badge>}>
        <div data-testid="impact-measured">
          <FigureRow cols={4}>
            <Figure label="Claims checked per email" value={one.format(r.claimsPerEmail)} note={`${whole.format(m.claims)} claims in ${whole.format(m.emails)} emails · Measured`} />
            <Figure label="Share of claims sent to a person" value={pct.format(r.flaggedShare.point)} note={`${whole.format(m.flagged)} of ${whole.format(m.claims)} · ${interval(r.flaggedShare)} · Measured`} />
            <Figure label="Planted mistakes caught" value={`${whole.format(m.caught)} of ${whole.format(m.planted)}`} note={`${pct.format(r.catchRate.point)} · ${interval(r.catchRate)} · Measured`} />
            <Figure label="False alarms on correct claims" value={`${whole.format(m.falseAlarms)} of ${whole.format(m.correct)}`} note={`${pct.format(r.falseAlarmRate.point)} · ${interval(r.falseAlarmRate)} · Measured`} />
          </FigureRow>
          <p className="mt-4 max-w-[70ch] text-sm leading-6 text-ink-soft">
            The interval on the share sent to a person treats each claim as independent. Claims in the same email are not, so the
            interval is approximate.
          </p>
        </div>
      </Block>

      <Block id={`${uid}-assumptions`} title="Assumptions" tag={<Badge>Assumption</Badge>}>
        <p className="max-w-[70ch] text-sm leading-6 text-ink-soft">
          The defaults are placeholders, not measurements. Replace them with your team&apos;s own figures.
        </p>
        <div className="mt-5 grid max-w-5xl gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          {FIELDS.map((f) => {
            const id = `${uid}-${f.key}`;
            return (
              <div key={f.key} className="min-w-0">
                <div className="mb-1.5 flex items-start justify-between gap-3">
                  <label htmlFor={id} className="font-label text-[0.8125rem] leading-5 text-ink-soft">
                    {f.label}
                  </label>
                  <Badge className="shrink-0">Assumption</Badge>
                </div>
                <input
                  id={id}
                  type="number"
                  min={0}
                  step={f.step}
                  inputMode={f.inputMode}
                  value={drafts[f.key]}
                  onChange={(e) => setDrafts((d) => ({ ...d, [f.key]: e.target.value }))}
                  className={inputClass}
                />
              </div>
            );
          })}
        </div>
        <Button variant="secondary" size="sm" className="mt-5" onClick={() => setDrafts(toDrafts(DEFAULT_ASSUMPTIONS))}>
          Reset to defaults
        </Button>
      </Block>

      <Block id={`${uid}-result`} title="Result">
        <div aria-live="polite" data-testid="impact-result">
          <table className="w-full max-w-3xl border-collapse text-sm">
            <caption className="mb-3 text-left text-sm leading-6 text-ink-soft">Review time and cost under the assumptions above, using {run.label.toLowerCase()} routing</caption>
            <thead>
              <tr className="border-y border-line-strong bg-canvas text-left font-label text-xs text-ink-soft">
                <th scope="col" className="py-2.5 pr-2 pl-3 font-medium">
                  <span className="sr-only">Way of reviewing</span>
                </th>
                <th scope="col" className="px-2 py-2.5 text-right align-bottom font-medium">Minutes per email</th>
                <th scope="col" className="px-2 py-2.5 text-right align-bottom font-medium">Hours per month</th>
                <th scope="col" className="py-2.5 pr-3 pl-2 text-right align-bottom font-medium">Cost per month</th>
              </tr>
            </thead>
            <tbody className="text-ink tabular-nums">
              <tr className="border-b border-line">
                <th scope="row" className="py-3 pr-2 pl-3 text-left font-medium text-ink">By hand</th>
                <td className="px-2 py-3 text-right">{one.format(r.manualMinutesPerEmail)}</td>
                <td className="px-2 py-3 text-right">{one.format(r.manualHoursPerMonth)}</td>
                <td className="py-3 pr-3 pl-2 text-right">{dollars.format(r.manualCostPerMonth)}</td>
              </tr>
              <tr className="border-b border-line">
                <th scope="row" className="py-3 pr-2 pl-3 text-left font-medium text-ink">With ClaimCheck as triage</th>
                <td className="px-2 py-3 text-right" data-testid="impact-assisted-minutes">{one.format(assisted)}</td>
                <td className="px-2 py-3 text-right">{one.format(r.assistedHoursPerMonth)}</td>
                <td className="py-3 pr-3 pl-2 text-right">{dollars.format(r.assistedCostPerMonth)}</td>
              </tr>
              <tr className="border-b border-line-strong">
                <th scope="row" className="py-3 pr-2 pl-3 text-left font-medium text-ink">With ClaimCheck, passed claims still checked by hand</th>
                <td className="px-2 py-3 text-right" data-testid="impact-full-minutes">{one.format(full.assistedMinutesPerEmail.point)}</td>
                <td className="px-2 py-3 text-right">{one.format(full.assistedHoursPerMonth)}</td>
                <td className="py-3 pr-3 pl-2 text-right">{dollars.format(full.assistedCostPerMonth)}</td>
              </tr>
            </tbody>
          </table>

          <ul className="mt-6 max-w-[70ch] space-y-3 text-[0.9375rem] leading-7 text-ink-soft">
            <li data-testid="impact-saved">
              {saved >= 0 ? (
                <>
                  Time saved: <strong className="text-ink">{minutes(saved)}</strong> per email (range {signed(r.savedMinutesPerEmail.low, minutes)} to{" "}
                  {signed(r.savedMinutesPerEmail.high, minutes)}), or <strong className="text-ink">{hours(r.savedHoursPerMonth.point)}</strong> and{" "}
                  <strong className="text-ink">{dollars.format(r.savedCostPerMonth.point)}</strong> per month (range {signed(r.savedHoursPerMonth.low, hours)} to{" "}
                  {signed(r.savedHoursPerMonth.high, hours)}, {signed(r.savedCostPerMonth.low, dollars.format)} to {signed(r.savedCostPerMonth.high, dollars.format)}).
                </>
              ) : (
                <>
                  Under these assumptions the tool costs time: <strong className="text-ink">{minutes(-saved)}</strong> more per email, or{" "}
                  <strong className="text-ink">{hours(-r.savedHoursPerMonth.point)}</strong> and{" "}
                  <strong className="text-ink">{dollars.format(-r.savedCostPerMonth.point)}</strong> more per month (saving ranges from{" "}
                  {signed(r.savedMinutesPerEmail.low, minutes)} to {signed(r.savedMinutesPerEmail.high, minutes)} per email).
                </>
              )}
            </li>
            <li data-testid="impact-full">
              If the reviewer still checks every passed claim by hand, the saving is {signed(full.savedMinutesPerEmail.point, minutes)} per email, or{" "}
              {signed(full.savedHoursPerMonth.point, hours)} per month. The triage figure above depends on trusting a pass, and the checker misses some
              mistakes (see below).
            </li>
            <li className="text-sm leading-6 text-muted">
              The by-hand row counts the claims this run extracted. The two runs extract different numbers of claims, so their by-hand rows differ; that
              difference is not a saving.
            </li>
            <li className="text-sm leading-6 text-muted">The range comes only from the interval on the share sent to a person. The assumed times have no range.</li>
            <li data-testid="impact-break-even">
              {r.breakEvenFlaggedMinutes === null
                ? "No claim was sent to a person in this run, so there is no break-even point."
                : <>Nothing is saved once a flagged claim takes more than <strong className="text-ink">{minutes(r.breakEvenFlaggedMinutes)}</strong> to resolve.</>}
            </li>
            <li data-testid="impact-target">
              Under these assumptions, review with ClaimCheck takes {minutes(assisted)} per email, which is{" "}
              {assisted <= targetMinutes ? "within" : "above"} the project&apos;s review-time target of {whole.format(targetMinutes)} minutes per email. This
              compares assumed times with the target; it is not a measured result.
            </li>
          </ul>
        </div>
      </Block>

      <Block id={`${uid}-leaves-out`} title="What this leaves out">
        <ul className="max-w-[70ch] list-disc space-y-2.5 pl-5 text-[0.9375rem] leading-7 text-ink-soft marker:text-ink-soft">
          <li>
            Of every 100 mistakes in new copy, about {whole.format(r.missedPer100.point)} (range {whole.format(r.missedPer100.low)} to{" "}
            {whole.format(r.missedPer100.high)}) are not flagged. A reviewer who only glances at passed claims would not be prompted to look at them.
          </li>
          <li>Holdout R emails were written with several planted mistakes each, so real copy may send a different share of claims to a person.</li>
          <li>The time figures are assumptions: a timed reviewer study was out of scope for this project.</li>
          <li>Sentences the checker does not examine are not counted here.</li>
          <li>The cost of running the tool, and of owners answering clarification questions, is not included.</li>
        </ul>
      </Block>
    </div>
  );
}
