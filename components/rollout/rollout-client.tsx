"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { brands } from "@/data/brands";
import { properties } from "@/data/properties";
import type { Scenario } from "@/data/scenarios";
import { rolloutAction } from "@/app/actions/rollout";
import type {
  RolloutCell,
  RolloutCheckResult,
  RolloutEmailCell,
  RolloutHotelSummary,
} from "@/lib/review/rollout";
import { STORAGE_KEY, initialState, markResume } from "@/components/review/state";
import { BrandChip } from "@/components/badges";
import { VerdictChip } from "@/components/verdict";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { CLAIM_TYPE_LABEL, REASON_LABEL } from "@/lib/domain/labels";
import type { AudienceSegment, DateWindow, EliteTier, EmailDraft } from "@/lib/domain/schemas";
import { cn } from "@/lib/cn";

const inputClass =
  "h-10 w-full rounded-md border border-control bg-paper px-3 text-sm text-ink focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30";
const textareaClass =
  "w-full rounded-md border border-control bg-paper p-3 text-sm leading-6 text-ink focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30";
const labelClass = "font-label mb-1.5 block text-[0.8125rem] text-ink-soft";

const ELITE_TIERS: EliteTier[] = ["Silver", "Gold", "Platinum", "Titanium", "Ambassador"];

function exportCsv(result: RolloutCheckResult) {
  const escapeCol = (val: unknown) => `"${String(val ?? "").replace(/"/g, '""')}"`;

  const headers = [
    "Category",
    "Part / ID",
    "Claim Text / Check Label",
    "Type / Basis",
    "Passes",
    ...result.hotels.map(
      (h) => `${h.property.name} (${h.property.operatingModel === "managed" ? "Managed" : "Franchised"})`,
    ),
  ];

  const rows: string[][] = [];

  // Summary row
  rows.push([
    "Summary",
    "-",
    "Ready to Send as-is",
    "-",
    `${result.summary.readyHotelsCount} of ${result.summary.totalHotelsCount}`,
    ...result.hotels.map((h) => (h.readyToSend ? "Ready" : `${h.issuesCount} to fix`)),
  ]);

  // Claim rows
  for (const row of result.claimRows) {
    rows.push([
      "Claim",
      row.part,
      row.claimText,
      CLAIM_TYPE_LABEL[row.claimType] ?? row.claimType,
      `${row.passesCount} of ${row.totalHotels}`,
      ...result.hotels.map((h) => {
        const cell = row.cells[h.property.id];
        if (!cell || !cell.found) return "Not found at this hotel";
        return `${cell.verdict}: ${REASON_LABEL[cell.reasonCode] ?? cell.reasonCode}`;
      }),
    ]);
  }

  // Email check rows
  for (const row of result.emailCheckRows) {
    rows.push([
      "Email Check",
      row.checkId,
      row.label,
      row.basis,
      `${row.passesCount} of ${row.totalHotels}`,
      ...result.hotels.map((h) => {
        const cell = row.cells[h.property.id];
        if (!cell || !cell.found) return "Not found at this hotel";
        return cell.status === "pass" ? "PASS" : "FAIL";
      }),
    ]);
  }

  const csvContent = [headers.map(escapeCol).join(","), ...rows.map((r) => r.map(escapeCol).join(","))].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `rollout-check-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function RolloutClient({ scenarios }: { scenarios: Scenario[] }) {
  const defaultScenario = scenarios.find((s) => s.rolloutPreset) ?? scenarios[0];
  // Only the multi-hotel presets are listed; single-hotel review scenarios say nothing across hotels. Pasting your own copy below is the other path.
  const listedScenarios = scenarios.some((s) => s.rolloutPreset) ? scenarios.filter((s) => s.rolloutPreset) : scenarios;

  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(defaultScenario.id);
  const [template, setTemplate] = useState<EmailDraft>({ ...defaultScenario.draft });
  const [sendDate, setSendDate] = useState<string>(defaultScenario.campaign.sendDate);
  const [bookingWindow, setBookingWindow] = useState<DateWindow>({ ...defaultScenario.campaign.bookingWindow });
  const [stayWindow, setStayWindow] = useState<DateWindow>({ ...defaultScenario.campaign.stayWindow });
  const [audience, setAudience] = useState<string>(defaultScenario.campaign.audience);
  const [audienceSegment, setAudienceSegment] = useState<AudienceSegment | undefined>(
    defaultScenario.campaign.audienceSegment ? { ...defaultScenario.campaign.audienceSegment } : undefined,
  );
  const [offerIntent, setOfferIntent] = useState<string>(defaultScenario.campaign.offerIntent);

  const initialHotelIds = properties
    .filter((p) => p.brandId === defaultScenario.campaign.brandId)
    .map((p) => p.id);
  const [selectedHotelIds, setSelectedHotelIds] = useState<string[]>(
    initialHotelIds.length ? initialHotelIds : properties.map((p) => p.id),
  );

  const [result, setResult] = useState<RolloutCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSelectScenario(scenario: Scenario) {
    setSelectedScenarioId(scenario.id);
    setTemplate({ ...scenario.draft });
    setSendDate(scenario.campaign.sendDate);
    setBookingWindow({ ...scenario.campaign.bookingWindow });
    setStayWindow({ ...scenario.campaign.stayWindow });
    setAudience(scenario.campaign.audience);
    setAudienceSegment(scenario.campaign.audienceSegment ? { ...scenario.campaign.audienceSegment } : undefined);
    setOfferIntent(scenario.campaign.offerIntent);

    const brandProps = properties.filter((p) => p.brandId === scenario.campaign.brandId).map((p) => p.id);
    setSelectedHotelIds(brandProps.length ? brandProps : properties.map((p) => p.id));
    setResult(null);
    setError(null);
  }

  function toggleHotel(id: string) {
    setSelectedHotelIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function selectAllHotels() {
    setSelectedHotelIds(properties.map((p) => p.id));
  }

  function selectBrandHotels(brandId: string) {
    const ids = properties.filter((p) => p.brandId === brandId).map((p) => p.id);
    setSelectedHotelIds(ids);
  }

  function handleRunCheck() {
    if (selectedHotelIds.length === 0) {
      setError("Please select at least one hotel.");
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const res = await rolloutAction({
          template,
          base: {
            sendDate,
            bookingWindow,
            stayWindow,
            audience,
            audienceSegment,
            offerIntent,
          },
          propertyIds: selectedHotelIds,
        });
        setResult(res);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Rollout check failed. Please check inputs.";
        setError(msg);
      }
    });
  }

  function handleOpenInReview(hotel: RolloutHotelSummary) {
    try {
      const reviewState = {
        ...initialState(hotel.campaign),
        draft: hotel.mergedDraft,
        draftOrigin: "pasted" as const,
        step: 1 as const,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(reviewState));
      markResume();
    } catch {
      // client storage unavailable or blocked
    }
  }

  return (
    <div className="space-y-10">
      {/* Read-only notice */}
      <div
        role="region"
        aria-label="Simulation notice"
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-canvas px-4 py-3 text-sm leading-6 text-ink ring-1 ring-line ring-inset"
      >
        <div className="min-w-0 flex-1">
          <span className="font-semibold text-ink">Read-only check:</span>{" "}
          <span>Checks the email against each hotel you pick, using that hotel&apos;s sources, legal rules and amenities. Nothing is saved and nothing is sent.</span>
        </div>
      </div>

      {/* Template & Scenario Picker */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>1 · Email template</CardTitle>
              <p className="mt-1 max-w-[70ch] text-sm leading-6 text-ink-soft">
                Choose a demo email scenario to see cross-hotel differences, or edit and paste your own copy.
              </p>
            </div>
          </div>
        </CardHeader>
        <CardBody className="space-y-6">
          {/* Preset scenarios list */}
          <div>
            <h3 className="font-heading mb-2.5 text-base text-ink">
              Demo scenarios
            </h3>
            <div
              role="group"
              aria-label="Demo scenarios"
              className="grid border-t border-line-strong lg:grid-cols-2"
            >
              {listedScenarios.map((s) => {
                const active = selectedScenarioId === s.id;
                const hotel = properties.find((p) => p.id === s.campaign.propertyId);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleSelectScenario(s)}
                    aria-pressed={active}
                    className={cn(
                      "flex min-w-0 flex-col border-b border-line px-3 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent lg:even:border-l",
                      active ? "bg-accent-soft" : "bg-paper hover:bg-canvas",
                    )}
                  >
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <BrandChip brandId={s.campaign.brandId} short />
                      <span className="font-label text-xs text-ink-soft">
                        {hotel?.city} · {s.campaign.region}
                      </span>
                    </div>
                    <span className="font-heading text-[0.9375rem] leading-6 text-ink">{s.title}</span>
                    <span className="mt-0.5 line-clamp-2 text-[0.8125rem] leading-5 text-ink-soft">
                      {s.summary}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Merge token helper note */}
          <div className="rounded-lg bg-canvas px-4 py-3 text-sm leading-6 text-ink-soft">
            <span className="font-semibold text-ink">Merge tokens:</span> Use{" "}
            <code className="rounded-sm bg-paper px-1 py-0.5 font-mono text-ink">
              {"{{hotel_name}}"}
            </code>{" "}
            and{" "}
            <code className="rounded-sm bg-paper px-1 py-0.5 font-mono text-ink">
              {"{{city}}"}
            </code>{" "}
            to personalize content per property. Unknown tokens remain untouched and will be reported in the check results.
          </div>

          {/* Draft fields */}
          <div className="grid gap-5">
            <div>
              <label htmlFor="template-subject" className={labelClass}>
                Subject line
              </label>
              <input
                id="template-subject"
                type="text"
                className={inputClass}
                value={template.subject}
                maxLength={500}
                onChange={(e) => setTemplate((t) => ({ ...t, subject: e.target.value }))}
              />
            </div>
            <div>
              <label htmlFor="template-preheader" className={labelClass}>
                Preheader
              </label>
              <input
                id="template-preheader"
                type="text"
                className={inputClass}
                value={template.preheader}
                maxLength={500}
                onChange={(e) => setTemplate((t) => ({ ...t, preheader: e.target.value }))}
              />
            </div>
            <div>
              <label htmlFor="template-body" className={labelClass}>
                Email body
              </label>
              <textarea
                id="template-body"
                rows={6}
                className={textareaClass}
                value={template.body}
                maxLength={50000}
                onChange={(e) => setTemplate((t) => ({ ...t, body: e.target.value }))}
              />
            </div>
          </div>
        </CardBody>
      </Card>

      {/* Target Hotels selection */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>2 · Target hotels</CardTitle>
              <p className="mt-1 max-w-[70ch] text-sm leading-6 text-ink-soft">
                Select properties to evaluate this campaign against. Operating model drives local owner routing.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={selectAllHotels}>
                Select all hotels
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardBody className="space-y-6">
          {brands.map((b) => {
            const brandProps = properties.filter((p) => p.brandId === b.id);
            if (!brandProps.length) return null;
            return (
              <div key={b.id} className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-strong pb-2">
                  <div className="flex items-center gap-2">
                    <BrandChip brandId={b.id} />
                    <span className="font-label text-[0.8125rem] text-ink-soft">({brandProps.length} hotels)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectBrandHotels(b.id)}
                    className="text-sm font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent max-sm:min-h-10"
                  >
                    Select {b.shortName} only
                  </button>
                </div>
                <ul className="divide-y divide-line">
                  {brandProps.map((p) => {
                    const checked = selectedHotelIds.includes(p.id);
                    return (
                      <li key={p.id}>
                        <label
                          className={cn(
                            "-mx-2 flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-0.5 rounded-sm border-l-2 px-2 py-2 text-sm transition-colors",
                            checked ? "border-accent bg-canvas" : "border-transparent bg-paper hover:bg-canvas",
                          )}
                        >
                          <input
                            type="checkbox"
                            className="size-4 rounded border-control accent-accent"
                            checked={checked}
                            onChange={() => toggleHotel(p.id)}
                          />
                          <span className="font-medium text-ink">{p.name}</span>
                          <span className="font-label text-[0.8125rem] text-ink-soft">
                            {p.city} · {p.region} · {p.operatingModel === "managed" ? "Managed" : "Franchised"}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </CardBody>
      </Card>

      {/* Campaign Parameters */}
      <Card>
        <CardHeader>
          <CardTitle>3 · Campaign parameters</CardTitle>
          <p className="mt-1 max-w-[70ch] text-sm leading-6 text-ink-soft">
            Send date, booking and stay windows drive temporal validity. Audience eligibility applies to member perks.
          </p>
        </CardHeader>
        <CardBody className="grid gap-x-6 gap-y-5 md:grid-cols-3">
          <div>
            <label htmlFor="rollout-send-date" className={labelClass}>
              Send date
            </label>
            <input
              id="rollout-send-date"
              type="date"
              className={inputClass}
              value={sendDate}
              onChange={(e) => setSendDate(e.target.value)}
            />
          </div>

          <div>
            <label className={labelClass}>Booking window</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                id="rollout-booking-start"
                aria-label="Booking window start"
                type="date"
                className={inputClass}
                value={bookingWindow.start}
                onChange={(e) => setBookingWindow((w) => ({ ...w, start: e.target.value }))}
              />
              <input
                id="rollout-booking-end"
                aria-label="Booking window end"
                type="date"
                className={inputClass}
                value={bookingWindow.end}
                onChange={(e) => setBookingWindow((w) => ({ ...w, end: e.target.value }))}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>Stay window</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                id="rollout-stay-start"
                aria-label="Stay window start"
                type="date"
                className={inputClass}
                value={stayWindow.start}
                onChange={(e) => setStayWindow((w) => ({ ...w, start: e.target.value }))}
              />
              <input
                id="rollout-stay-end"
                aria-label="Stay window end"
                type="date"
                className={inputClass}
                value={stayWindow.end}
                onChange={(e) => setStayWindow((w) => ({ ...w, end: e.target.value }))}
              />
            </div>
          </div>

          <div>
            <label htmlFor="rollout-audience" className={labelClass}>
              Audience description
            </label>
            <input
              id="rollout-audience"
              type="text"
              className={inputClass}
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="rollout-segment" className={labelClass}>
              Audience segment
            </label>
            <div className="grid grid-cols-2 gap-2">
              <select
                id="rollout-segment"
                className={inputClass}
                value={audienceSegment?.kind ?? "all_guests"}
                onChange={(e) => {
                  const val = e.target.value as "all_guests" | "members" | "min_tier";
                  if (val === "min_tier") {
                    setAudienceSegment({ kind: "min_tier", minTier: "Gold" });
                  } else if (val === "members") {
                    setAudienceSegment({ kind: "members" });
                  } else {
                    setAudienceSegment(undefined);
                  }
                }}
              >
                <option value="all_guests">All guests</option>
                <option value="members">Members</option>
                <option value="min_tier">Elite Tier</option>
              </select>
              {audienceSegment?.kind === "min_tier" ? (
                <select
                  aria-label="Minimum Elite Tier"
                  className={inputClass}
                  value={audienceSegment.minTier ?? "Gold"}
                  onChange={(e) =>
                    setAudienceSegment({
                      kind: "min_tier",
                      minTier: e.target.value as EliteTier,
                    })
                  }
                >
                  {ELITE_TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {tier} &amp; above
                    </option>
                  ))}
                </select>
              ) : (
                <div />
              )}
            </div>
          </div>

          <div>
            <label htmlFor="rollout-intent" className={labelClass}>
              Offer intent
            </label>
            <input
              id="rollout-intent"
              type="text"
              className={inputClass}
              value={offerIntent}
              onChange={(e) => setOfferIntent(e.target.value)}
            />
          </div>
        </CardBody>
      </Card>

      {/* Action button & error */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Button onClick={handleRunCheck} disabled={isPending || selectedHotelIds.length === 0}>
          {isPending ? "Running rollout check…" : "Run rollout check across hotels"}
        </Button>
        {selectedHotelIds.length > 0 && (
          <span className="font-label text-[0.8125rem] text-ink-soft">
            {selectedHotelIds.length} {selectedHotelIds.length === 1 ? "hotel" : "hotels"} selected
          </span>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-escalate-soft px-4 py-3 text-sm font-medium text-escalate ring-1 ring-escalate-line ring-inset">
          {error}
        </div>
      )}

      {/* Results Section */}
      {result ? (
        <section aria-labelledby="rollout-results-title" className="space-y-5">
          {/* Header & Summary */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 id="rollout-results-title" className="font-heading text-xl text-ink">
                Ready to send as-is at {result.summary.readyHotelsCount} of {result.summary.totalHotelsCount} hotels
              </h2>
              <p className="mt-1 max-w-[70ch] text-sm leading-6 text-ink-soft">
                Differences arise from hotel amenities, mandatory fees, opt-in enterprise campaigns, and regional legal rules.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => exportCsv(result)}>
                Export CSV
              </Button>
            </div>
          </div>

          {/* Unknown tokens alert if any */}
          {result.unknownTokens.length > 0 && (
            <div className="rounded-lg bg-clarify-soft px-4 py-3 text-sm text-ink ring-1 ring-clarify-line ring-inset">
              <span className="font-semibold text-clarify">Unknown merge tokens detected:</span>{" "}
              {result.unknownTokens.map((t) => `{{${t}}}`).join(", ")}. These were left untouched in the drafts.
            </div>
          )}

          {/* Grid Container: horizontally scrollable, never overflows 1024px */}
          <div
            tabIndex={0}
            role="region"
            aria-label="Rollout check results table"
            className="w-full overflow-x-auto rounded-xl border border-line-strong bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <table className="w-full min-w-[760px] text-left text-sm">
              <caption className="sr-only">
                Rollout check results across {result.hotels.length} hotels
              </caption>
              <thead>
                <tr className="border-b border-line-strong bg-canvas">
                  <th scope="col" className="font-label sticky left-0 z-10 w-44 border-r sm:w-72 border-line-strong bg-canvas px-4 py-3 text-left text-xs font-medium text-ink-soft">
                    Aligned Claims &amp; Requirements
                  </th>
                  {result.hotels.map((h) => (
                    <th
                      key={h.property.id}
                      scope="col"
                      className="font-label min-w-[200px] border-r border-line px-4 py-3 text-left align-top text-xs font-medium text-ink-soft last:border-r-0"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <BrandChip brandId={h.property.brandId} short />
                          <Badge tone={h.readyToSend ? "pass" : "clarify"}>
                            {h.readyToSend ? "Ready" : `${h.issuesCount} to fix`}
                          </Badge>
                        </div>
                        <div className="font-heading text-sm text-ink">{h.property.name}</div>
                        <div className="text-xs text-ink-soft">
                          {h.property.city} · {h.property.region} ·{" "}
                          {h.property.operatingModel === "managed" ? "Managed" : "Franchised"}
                        </div>
                        <div className="pt-1">
                          <Link
                            href="/review"
                            onClick={() => handleOpenInReview(h)}
                            className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold text-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          >
                            Open in Review
                          </Link>
                        </div>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {/* Claims rows */}
                {result.claimRows.map((row) => (
                  <tr key={row.key}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-r border-line-strong bg-paper px-4 py-3 font-normal"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-label text-xs text-ink-soft">
                            {row.part}
                          </span>
                          <Badge>{CLAIM_TYPE_LABEL[row.claimType] ?? row.claimType}</Badge>
                        </div>
                        <div className="line-clamp-2 font-heading text-sm text-ink" title={row.claimText}>
                          &ldquo;{row.claimText}&rdquo;
                        </div>
                        <div className="text-xs text-ink-soft">
                          Passes at {row.passesCount} of {row.totalHotels} hotels
                        </div>
                      </div>
                    </th>
                    {result.hotels.map((h) => {
                      const cell = row.cells[h.property.id] as RolloutCell;
                      return (
                        <td
                          key={h.property.id}
                          className="border-r border-line px-4 py-3 align-top last:border-r-0"
                        >
                          {cell && cell.found ? (
                            <details className="group relative inline-block text-left w-full">
                              <summary className="-m-1 cursor-pointer list-none rounded-md p-1 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                                <div className="space-y-1">
                                  <VerdictChip verdict={cell.verdict} size="sm" />
                                  <span className="block text-[0.8125rem] leading-5 text-ink-soft">
                                    {REASON_LABEL[cell.reasonCode] ?? cell.reasonCode}
                                  </span>
                                </div>
                              </summary>
                              <div className="absolute left-0 z-30 mt-1 w-64 space-y-2 rounded-lg border border-line-strong bg-paper p-4 text-sm shadow-lg">
                                <p className="leading-6 text-ink">{cell.explanation}</p>
                                <div className="border-t border-line pt-2 text-[0.8125rem] leading-5 text-ink-soft">
                                  <span className="font-semibold text-ink">Owner:</span> {cell.ownerRole}
                                </div>
                                {cell.sourceTitles.length > 0 && (
                                  <div className="text-[0.8125rem] leading-5 text-ink-soft">
                                    <span className="font-semibold text-ink">Sources:</span>{" "}
                                    {cell.sourceTitles.join(", ")}
                                  </div>
                                )}
                              </div>
                            </details>
                          ) : (
                            <span className="text-[0.8125rem] text-muted italic">
                              Not found at this hotel
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}

                {/* Email-level checks separator header */}
                <tr className="border-t border-line-strong bg-canvas">
                  <th
                    colSpan={1 + result.hotels.length}
                    scope="colgroup"
                    className="font-heading px-4 py-2.5 text-sm text-ink"
                  >
                    Email-level requirements
                  </th>
                </tr>

                {/* Email-level check rows */}
                {result.emailCheckRows.map((row) => (
                  <tr key={row.key}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-r border-line-strong bg-paper px-4 py-3 font-normal"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-label text-xs text-ink-soft">
                            {row.basis}
                          </span>
                        </div>
                        <div className="font-heading text-sm text-ink">{row.label}</div>
                        <div className="text-xs text-ink-soft">
                          Passes at {row.passesCount} of {row.totalHotels} hotels
                        </div>
                      </div>
                    </th>
                    {result.hotels.map((h) => {
                      const cell = row.cells[h.property.id] as RolloutEmailCell;
                      return (
                        <td
                          key={h.property.id}
                          className="border-r border-line px-4 py-3 align-top last:border-r-0"
                        >
                          {cell && cell.found ? (
                            <details className="group relative inline-block text-left w-full">
                              <summary className="-m-1 cursor-pointer list-none rounded-md p-1 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                                <div className="space-y-1">
                                  <VerdictChip verdict={cell.verdict} size="sm" />
                                  <span className="block text-[0.8125rem] leading-5 text-ink-soft">
                                    {cell.status === "pass" ? "Compliant" : "Missing / non-compliant"}
                                  </span>
                                </div>
                              </summary>
                              <div className="absolute left-0 z-30 mt-1 w-64 space-y-2 rounded-lg border border-line-strong bg-paper p-4 text-sm shadow-lg">
                                <p className="leading-6 text-ink">{cell.detail}</p>
                                <div className="border-t border-line pt-2 text-[0.8125rem] leading-5 text-ink-soft">
                                  <span className="font-semibold text-ink">Owner:</span> {cell.ownerRole}
                                </div>
                                {cell.sourceTitles.length > 0 && (
                                  <div className="text-[0.8125rem] leading-5 text-ink-soft">
                                    <span className="font-semibold text-ink">Sources:</span>{" "}
                                    {cell.sourceTitles.join(", ")}
                                  </div>
                                )}
                              </div>
                            </details>
                          ) : (
                            <span className="text-[0.8125rem] text-muted italic">
                              Not evaluated
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        /* Empty state before first run */
        <EmptyState title="Ready to verify rollout across hotels">
          Run the check above to see every claim and email-level requirement side by side, one column per selected hotel.
        </EmptyState>
      )}
    </div>
  );
}
