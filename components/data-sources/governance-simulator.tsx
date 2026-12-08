"use client";

import { useMemo, useState, type ReactNode } from "react";
import { inDisplayOrder, type ContentCategory } from "@/lib/authority/map";
import { simulateGovernanceTrace, type TraceSituation } from "@/lib/sme/pack";
import type { Property } from "@/lib/domain/schemas";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { VERDICT_STYLE } from "@/components/verdict";

interface Preset {
  id: string;
  label: string;
  subtitle: string;
  category: ContentCategory;
  propertyIndex: number;
  situation: TraceSituation;
}

const PRESETS: Preset[] = [
  {
    id: "franchised-draft-rate",
    label: "Franchised draft rate",
    subtitle: "A December rate that isn't approved yet, at a franchised hotel. It goes to the owner's revenue manager, not Marriott.",
    category: "rates_fees",
    propertyIndex: 1,
    situation: "gap",
  },
  {
    id: "managed-mandatory-fee",
    label: "Mandatory destination fee",
    subtitle: "A nightly rate quoted without the hotel's destination fee. The US total-price rule outranks the rate, so Legal decides.",
    category: "legal",
    propertyIndex: 0,
    situation: "contradiction",
  },
  {
    id: "loyalty-exception",
    label: "Loyalty renovation exception",
    subtitle: "Platinum breakfast is replaced by a $20 food and beverage credit while the restaurant is closed for renovation.",
    category: "loyalty",
    propertyIndex: 0,
    situation: "modifier",
  },
  {
    id: "declined-optin",
    label: "Declined campaign opt-in",
    subtitle: "An enterprise double-points promotion at a hotel that chose not to join it.",
    category: "enterprise_campaign",
    propertyIndex: 1,
    situation: "modifier",
  },
  {
    id: "eu-guarantee",
    label: "EU price guarantee",
    subtitle: "A price guarantee in an EU email. The EU rule set applies first and sends it to Legal.",
    category: "legal",
    propertyIndex: 3,
    situation: "modifier",
  },
];

const SITUATIONS: Array<{ id: TraceSituation; label: string; hint: string }> = [
  { id: "verified", label: "Verified match", hint: "The source is approved, in scope, covers the dates and the value matches." },
  { id: "gap", label: "Information gap", hint: "The source is a draft, has expired, or is missing." },
  { id: "contradiction", label: "Contradiction", hint: "Wrong value, a missing fee disclosure or an unapproved link." },
  { id: "modifier", label: "Exception or opt-in", hint: "An active exception, a declined campaign or conflicting sources." },
];

const selectCls = "mt-1.5 h-10 w-full rounded-md border border-control bg-paper px-3 text-sm font-normal text-ink [font-stretch:100%]";

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="grid gap-x-6 gap-y-2 px-5 py-5 md:grid-cols-[13.5rem_1fr]">
      <div className="flex items-start gap-3">
        <span aria-hidden className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border-[1.5px] border-accent text-xs font-semibold text-accent tabular-nums">
          {n}
        </span>
        <p className="pt-0.5 font-heading text-[0.9375rem] leading-6 text-ink">{title}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </li>
  );
}

export function GovernanceSimulator({ properties }: { properties: Property[] }) {
  const [category, setCategory] = useState<ContentCategory>("rates_fees");
  const [propertyId, setPropertyId] = useState<string>(() => properties[1]?.id ?? properties[0]?.id ?? "");
  const [situation, setSituation] = useState<TraceSituation>("gap");

  const trace = useMemo(() => simulateGovernanceTrace(category, propertyId, situation), [category, propertyId, situation]);

  const applyPreset = (p: Preset) => {
    const targetProp = properties[p.propertyIndex] ?? properties[0];
    setCategory(p.category);
    if (targetProp) setPropertyId(targetProp.id);
    setSituation(p.situation);
  };

  const activePreset = PRESETS.find((p) => {
    const targetProp = properties[p.propertyIndex] ?? properties[0];
    return category === p.category && propertyId === targetProp?.id && situation === p.situation;
  });

  const verdictStyle = VERDICT_STYLE[trace.verdict].chip;

  return (
    <div className="overflow-hidden rounded-xl border border-line-strong bg-paper">
      <div className="border-b border-line-strong bg-canvas px-5 py-4">
        <p className="font-label text-[0.8125rem] font-medium text-ink-soft">Pick a scenario</p>
        <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Scenarios">
          {PRESETS.map((p) => {
            const active = activePreset?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p)}
                aria-pressed={active}
                className={cn(
                  "inline-flex h-9 items-center rounded-full border px-3.5 text-sm transition-colors max-sm:h-auto max-sm:min-h-10 max-sm:py-1.5",
                  active ? "border-accent bg-accent font-medium text-white" : "border-control bg-paper text-ink hover:border-ink-soft",
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        <p className="mt-3 min-h-6 max-w-[75ch] text-sm leading-6 text-ink">{activePreset ? activePreset.subtitle : "Custom scenario: set the three inputs below."}</p>
      </div>

      <div className="grid gap-4 border-b border-line-strong px-5 py-5 md:grid-cols-[1fr_1.4fr_1fr]">
        <label className="font-label text-[0.8125rem] font-medium text-ink-soft">
          Content type
          <select value={category} onChange={(e) => setCategory(e.target.value as ContentCategory)} className={selectCls}>
            {inDisplayOrder().map((r) => (
              <option key={r.category} value={r.category}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className="font-label text-[0.8125rem] font-medium text-ink-soft">
          Hotel
          <select value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className={selectCls}>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.operatingModel === "managed" ? "managed" : "franchised"}, {p.region})
              </option>
            ))}
          </select>
        </label>
        <label className="font-label text-[0.8125rem] font-medium text-ink-soft">
          Situation
          <select value={situation} onChange={(e) => setSituation(e.target.value as TraceSituation)} className={selectCls}>
            {SITUATIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <span className="mt-1.5 block text-[0.8125rem] leading-5 font-normal text-ink-soft [font-stretch:100%]">{SITUATIONS.find((s) => s.id === situation)?.hint}</span>
        </label>
      </div>

      <ol className="divide-y divide-line">
        <Step n={1} title="Who has the final word">
          <p className="text-sm text-ink">
            <span className="font-semibold">{trace.categoryLabel}</span>
            <span className="text-ink-soft">
              {" "}
              · {trace.checkedFirst ? "checked first on every claim, overrides everything else" : "the only category that decides this claim"}
            </span>
          </p>
          <p className="mt-1 text-sm text-ink-soft">
            Final word: <span className="font-medium text-ink">{trace.authorityLabel}</span> ({trace.direction.toLowerCase()})
          </p>
          <p className="mt-2 text-sm leading-6 text-ink-soft">{trace.ruleText}</p>
        </Step>

        <Step n={2} title="Data checked">
          <ul className="grid gap-3 lg:grid-cols-2">
            {trace.backedByEntries.map((e) => (
              <li key={e.id}>
                <a href={`#${e.id}`} className="block h-full rounded-lg bg-canvas px-4 py-3 transition-colors hover:bg-accent-soft">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-ink">{e.name}</span>
                    <span className="shrink-0 font-label text-[0.8125rem] text-ink-soft tabular-nums">{e.matchingRecords} records</span>
                  </span>
                  <span className="mt-1 block text-[0.8125rem] leading-5 text-ink-soft">Proposed production analog: {e.productionAnalog}</span>
                </a>
              </li>
            ))}
            {trace.modifiedByEntries.map((e) => (
              <li key={e.id}>
                <a href={`#${e.id}`} className="block h-full rounded-lg bg-canvas px-4 py-3 transition-colors hover:bg-accent-soft">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-ink">
                      <span className="font-normal text-ink-soft">Can override: </span>
                      {e.name}
                    </span>
                    <span className="shrink-0 font-label text-[0.8125rem] text-ink-soft tabular-nums">{e.matchingRecords} records</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </Step>

        <Step n={3} title="Result">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className={cn("inline-flex items-center rounded-[3px] px-2 py-1 font-stamp text-[11.5px] leading-none ring-[1.5px] ring-inset", verdictStyle)}>{trace.verdict}</span>
            <span className="text-sm font-medium text-ink">{trace.reasonLabel}</span>
          </div>
          <p className="mt-2 text-sm leading-6 text-ink-soft">{trace.scenarioExplanation}</p>
        </Step>

        <Step n={4} title="Who gets the ticket">
          <p className="text-sm">
            <span className="font-semibold text-ink">{trace.ownerRole}</span>
            <span className="text-ink-soft"> · {trace.ownerTeam}</span>
          </p>
          <p className="mt-1 text-sm leading-6 text-ink-soft">
            {trace.routedBecause}
            {trace.ownerSplitsByModel && (
              <>
                {" "}
                At {trace.propertyName} this goes to {trace.operatingModel === "franchised" ? "the owner's staff, not Marriott" : "the Marriott team"}.
              </>
            )}
          </p>
          <p className="mt-2 text-[0.8125rem] leading-5 text-ink-soft">
            Responds within {trace.slaHours} business hours · then escalates to {trace.escalatesTo} · {trace.helpline.replace(/\s*\(sample\)$/, "")}
          </p>
        </Step>
      </ol>
    </div>
  );
}

export function SmePackDrawerButton({ markdown }: { markdown: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={buttonClass("secondary", "sm")}
      >
        Preview pack
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-ink/40 backdrop-blur-xs"
          onClick={() => setOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="sme-pack-preview-title"
            className="flex h-full w-full max-w-3xl flex-col bg-paper shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-canvas px-6 py-4">
              <div>
                <p className="text-xs text-muted">Generated from the live registry</p>
                <h2 id="sme-pack-preview-title" className="text-lg font-semibold text-ink">
                  Data-owner briefing
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className={buttonClass("secondary", "sm")}
                >
                  {copied ? "✓ Copied" : "Copy text"}
                </button>
                <a className={buttonClass("primary", "sm")} href="/api/sme-pack?format=md" download>
                  Download .md
                </a>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close preview"
                  className="rounded-lg p-1.5 text-ink-soft hover:bg-line/60 hover:text-ink"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              <pre className="rounded-xl border border-line bg-canvas p-5 font-mono text-xs leading-6 whitespace-pre-wrap text-ink">
                {markdown}
              </pre>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
