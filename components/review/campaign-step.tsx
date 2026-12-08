"use client";

import Link from "next/link";
import { brands } from "@/data/brands";
import { properties } from "@/data/properties";
import { owners, routeOwner } from "@/data/owners";
import { travelerProfiles } from "@/data/traveler-profiles";
import type { Scenario } from "@/data/scenarios";
import { formatMoney } from "@/lib/format";
import { Campaign as CampaignSchema, TravelerProfile, type Campaign, type DateWindow } from "@/lib/domain/schemas";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { BrandChip } from "@/components/badges";
import { RolePrompt } from "@/components/auth/role-prompt";
import type { Persona } from "@/data/personas";
import { cn } from "@/lib/cn";

const input =
  "h-10 w-full rounded-md border border-control bg-paper px-3 text-sm text-ink shadow-xs focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30";
const label = "font-label mb-1.5 block text-[0.8125rem] text-ink-soft";

function WindowInput({ id, value, onChange }: { id: string; value: DateWindow; onChange: (w: DateWindow) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <div>
        <label htmlFor={`${id}-start`} className="sr-only">
          Start
        </label>
        <input id={`${id}-start`} type="date" className={input} value={value.start} onChange={(e) => onChange({ ...value, start: e.target.value })} />
      </div>
      <div>
        <label htmlFor={`${id}-end`} className="sr-only">
          End
        </label>
        <input id={`${id}-end`} type="date" className={input} value={value.end} onChange={(e) => onChange({ ...value, end: e.target.value })} />
      </div>
    </div>
  );
}

function ScenarioCard({ scenario: s, active, onPick, scene }: { scenario: Scenario; active: boolean; onPick: () => void; scene?: number }) {
  const hotel = properties.find((p) => p.id === s.campaign.propertyId);
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={active}
      className={cn(
        "group flex min-w-0 items-start gap-4 border-b border-line px-3 py-4 text-left focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
        active ? "bg-accent-soft" : "bg-paper hover:bg-canvas",
      )}
    >
      {scene && (
        // The demo path is a real sequence: the scene number in the display cut, set in a ruled column like a form's line number.
        <span aria-hidden className="w-9 shrink-0 border-r border-line-strong pr-3 font-display text-[1.75rem] leading-none tabular-nums text-accent">
          {scene}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 font-label text-xs text-ink-soft">
          <BrandChip brandId={s.campaign.brandId} short />
          <span>{hotel?.city} · {s.campaign.region}{hotel ? ` · ${hotel.operatingModel}` : ""}</span>
        </span>
        <span className="font-heading mt-2 block text-[0.9375rem] leading-6 text-ink">{s.title}</span>
        <span className="mt-1 block text-sm leading-6 text-ink-soft">{s.summary}</span>
        <span className="font-label mt-2 block text-[0.8125rem] text-accent">{s.expect}</span>
      </span>
    </button>
  );
}

/** Who answers for this hotel: the operating model decides whether Marriott teams or the owner's staff own its facts. */
function HotelProfile({ propertyId, className }: { propertyId: string; className?: string }) {
  const p = properties.find((x) => x.id === propertyId);
  if (!p) return <div className={className} />;
  const role = (t: Parameters<typeof routeOwner>[0]) => owners.find((o) => o.id === routeOwner(t, p.operatingModel))?.role;
  const offered = p.amenities.filter((a) => a.available).length;
  return (
    <div className={cn("rounded-lg bg-canvas px-4 py-3.5 text-sm", className)} aria-label="Hotel profile">
      <p className="font-heading text-[0.9375rem] leading-6 text-ink">
        {p.name} · {p.operatingModel === "managed" ? "managed by Marriott" : "franchised (owner-operated)"}
      </p>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 border-t border-line pt-3 text-sm leading-6 text-ink-soft">
        <dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Rates &amp; fees</dt>
        <dd>{role("rate")}</dd>
        <dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Offers</dt>
        <dd>{role("offer")}</dd>
        <dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Mandatory fee</dt>
        <dd>{p.mandatoryFee ? `${formatMoney(p.mandatoryFee.amount, p.mandatoryFee.currency)}/night ${p.mandatoryFee.name} — prices must show the total` : "None"}</dd>
        <dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Fact sheet</dt>
        <dd>
          {offered} amenities offered, {p.amenities.length - offered} explicitly not · {p.region} · {p.currency}
        </dd>
      </dl>
    </div>
  );
}

export function CampaignStep({
  campaign,
  scenarios,
  activeScenario,
  persona,
  onChange,
  onScenario,
  onNext,
}: {
  campaign: Campaign;
  scenarios: Scenario[];
  activeScenario: string | null;
  persona?: Persona;
  onChange: (c: Campaign) => void;
  onScenario: (s: Scenario) => void;
  onNext: () => void;
}) {
  const parsed = CampaignSchema.safeParse(campaign);
  const errors = parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join(".") || "campaign"}: ${i.message}`);
  const windowErrors = [
    campaign.bookingWindow.start > campaign.bookingWindow.end && "Booking window starts after it ends.",
    campaign.stayWindow.start > campaign.stayWindow.end && "Stay window starts after it ends.",
  ].filter(Boolean) as string[];
  const brandProps = properties.filter((p) => p.brandId === campaign.brandId);
  const set = (patch: Partial<Campaign>) => onChange({ ...campaign, ...patch });
  // Only the profiles the selected brand writes copy for can be chosen.
  const brandProfiles = (brandId: Campaign["brandId"]) =>
    TravelerProfile.options.filter((id) => brands.find((b) => b.id === brandId)?.copy.profiles?.[id]);
  const withoutProfile = (c: Campaign): Campaign => {
    const next = { ...c };
    delete next.travelerProfile;
    return next;
  };

  const isMarketer = persona?.kind === "marketer";
  const inScope = !isMarketer || (persona?.propertyIds && persona.propertyIds.includes(campaign.propertyId));
  const currentHotel = properties.find((p) => persona?.propertyIds?.includes(p.id));
  const targetHotel = properties.find((p) => p.id === campaign.propertyId);
  const scopeMessage = `You're signed in as the ${currentHotel?.name ?? "another hotel"} marketer.`;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Step 1 · Campaign details</CardTitle>
            <Link href="/rollout" className="text-sm font-medium text-accent hover:underline max-sm:py-2.5">
              Check one email across hotels
            </Link>
          </div>
          <p className="mt-1 max-w-[70ch] text-sm leading-6 text-ink-soft">These dates drive temporal authority: every claim must be backed by a source valid on the send, booking and stay dates.</p>
        </CardHeader>
        <CardBody className="grid gap-x-6 gap-y-5 md:grid-cols-2">
          <div>
            <label htmlFor="brand" className={label}>
              Brand
            </label>
            <select
              id="brand"
              className={input}
              value={campaign.brandId}
              onChange={(e) => {
                const brandId = e.target.value as Campaign["brandId"];
                const p = properties.find((x) => x.brandId === brandId)!;
                const next = { ...campaign, brandId, propertyId: p.id, region: p.region };
                onChange(next.travelerProfile && !brandProfiles(brandId).includes(next.travelerProfile) ? withoutProfile(next) : next);
              }}
            >
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="property" className={label}>
              Hotel
            </label>
            <select
              id="property"
              className={input}
              value={campaign.propertyId}
              onChange={(e) => {
                const p = properties.find((x) => x.id === e.target.value)!;
                set({ propertyId: p.id, region: p.region });
              }}
            >
              {brandProps.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.region} · {p.operatingModel})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="region" className={label}>
              Region
            </label>
            <select id="region" className={input} value={campaign.region} onChange={(e) => set({ region: e.target.value as Campaign["region"] })}>
              <option value="US">US</option>
              <option value="EU">EU</option>
            </select>
            {properties.find((p) => p.id === campaign.propertyId)?.region !== campaign.region && (
              <p className="mt-1.5 text-[0.8125rem] leading-5 text-clarify">This hotel is in {properties.find((p) => p.id === campaign.propertyId)?.region}; most sources will be out of scope.</p>
            )}
          </div>
          <div>
            <label htmlFor="audience" className={label}>
              Audience
            </label>
            <input id="audience" className={input} value={campaign.audience} onChange={(e) => set({ audience: e.target.value })} placeholder="e.g., Marriott Bonvoy members, Riverton metro" />
          </div>
          <div>
            <label htmlFor="audience-segment" className={label}>
              Audience segment
            </label>
            <select
              id="audience-segment"
              className={input}
              value={campaign.audienceSegment?.kind ?? "unset"}
              onChange={(e) => {
                const kind = e.target.value;
                if (kind === "unset") {
                  const withoutSegment = { ...campaign };
                  delete withoutSegment.audienceSegment;
                  onChange(withoutSegment);
                } else if (kind === "min_tier") {
                  set({ audienceSegment: { kind, minTier: "Gold" } });
                } else {
                  set({ audienceSegment: { kind: kind as "all_guests" | "members" } });
                }
              }}
            >
              <option value="unset">Not set (eligibility not checked)</option>
              <option value="all_guests">All guests</option>
              <option value="members">Marriott Bonvoy members</option>
              <option value="min_tier">Elite tier and above</option>
            </select>
            {campaign.audienceSegment?.kind === "min_tier" && (
              <div className="mt-3">
                <label htmlFor="minimum-tier" className={label}>
                  Minimum elite tier
                </label>
                <select
                  id="minimum-tier"
                  className={input}
                  value={campaign.audienceSegment.minTier}
                  onChange={(e) => set({ audienceSegment: { kind: "min_tier", minTier: e.target.value as NonNullable<Campaign["audienceSegment"]>["minTier"] } })}
                >
                  {(["Silver", "Gold", "Platinum", "Titanium", "Ambassador"] as const).map((tier) => (
                    <option key={tier} value={tier}>{tier}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div>
            <label htmlFor="traveler-profile" className={label}>
              Traveler profile
            </label>
            <select
              id="traveler-profile"
              data-testid="traveler-profile"
              className={input}
              aria-describedby="traveler-profile-help"
              value={campaign.travelerProfile ?? "unset"}
              onChange={(e) => {
                const value = e.target.value;
                if (value === "unset") onChange(withoutProfile(campaign));
                else set({ travelerProfile: value as TravelerProfile });
              }}
            >
              <option value="unset">Not set (standard wording)</option>
              {brandProfiles(campaign.brandId).map((id) => (
                <option key={id} value={id}>
                  {travelerProfiles[id].label}
                </option>
              ))}
            </select>
            <p id="traveler-profile-help" className="mt-1.5 text-[0.8125rem] leading-5 text-ink-soft">
              Changes wording and emphasis only. Prices, fees, offers and hotel facts come from the registry either way.
            </p>
          </div>
          <div className="md:col-span-2">
            <label htmlFor="intent" className={label}>
              Offer intent
            </label>
            <input id="intent" className={input} value={campaign.offerIntent} onChange={(e) => set({ offerIntent: e.target.value })} placeholder="What should this email promote?" />
          </div>
          <div>
            <label htmlFor="send" className={label}>
              Send date
            </label>
            <input id="send" type="date" className={input} value={campaign.sendDate} onChange={(e) => set({ sendDate: e.target.value })} />
          </div>
          {/* The profile sits beside all three date fields (send, booking, stay) instead of leaving a gap under one; on a phone
              it follows them, so the three dates stay together. */}
          <HotelProfile propertyId={campaign.propertyId} className="max-md:order-last md:row-span-3 md:self-start" />
          <div>
            <span className={label}>Booking window (start – end)</span>
            <WindowInput id="booking" value={campaign.bookingWindow} onChange={(w) => set({ bookingWindow: w })} />
          </div>
          <div>
            <span className={label}>Stay window (start – end)</span>
            <WindowInput id="stay" value={campaign.stayWindow} onChange={(w) => set({ stayWindow: w })} />
          </div>
          {!inScope && (
            <RolePrompt
              message={scopeMessage}
              suggestPersonaId={`mkt-${campaign.propertyId}`}
              suggestLabel={targetHotel ? `Property marketer · ${targetHotel.name}` : undefined}
              className="rounded-lg bg-canvas px-4 py-3 text-sm ring-1 ring-line ring-inset md:col-span-2"
            />
          )}
          {(errors.length > 0 || windowErrors.length > 0) && (
            <ul className="space-y-1 rounded-lg bg-escalate-soft px-4 py-3 text-sm text-escalate ring-1 ring-escalate-line ring-inset md:col-span-2" role="alert">
              {[...new Set([...windowErrors, ...errors])].map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </CardBody>
        <div className="flex justify-end border-t border-line-strong bg-canvas px-5 py-3">
          <Button
            onClick={onNext}
            disabled={!parsed.success || !inScope}
            title={!inScope ? scopeMessage : !parsed.success ? "Check campaign details" : undefined}
          >
            Pull approved sources
          </Button>
        </div>
      </Card>

      <section aria-labelledby="scenarios-h" className="pt-6">
        <div className="mb-5 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
          <h2 id="scenarios-h" className="font-heading text-xl text-ink">
            Try a sample email
          </h2>
          <p className="text-sm text-ink-soft">Each loads a campaign and a sample draft, then jumps to Step 2.</p>
        </div>
        {(
          [
            ["core", "Demo path"],
            ["more", "More checks"],
          ] as const
        ).map(([group, heading]) => {
          const list = scenarios.filter((s) => (s.group ?? "core") === group);
          if (!list.length) return null;
          return (
            <div key={group} role="group" aria-labelledby={`scenario-group-${group}`} className="mb-8 last:mb-0">
              <h3 id={`scenario-group-${group}`} className="font-heading mb-2.5 text-base text-ink">
                {heading} <span className="font-label text-[0.8125rem] font-medium text-ink-soft">· {list.length} {group === "core" ? "scenes" : "checks"}</span>
              </h3>
              <div className={cn("border-t border-line-strong", group === "core" ? "grid md:grid-cols-2 md:gap-x-8" : "grid sm:grid-cols-2 sm:gap-x-8")}>
                {list.map((s, i) => (
                  <ScenarioCard key={s.id} scene={group === "core" ? i + 1 : undefined} scenario={s} active={activeScenario === s.id} onPick={() => onScenario(s)} />
                ))}
              </div>
            </div>
          );
        })}
        {scenarios.some((s) => s.group === "edge") && (
          <details className="mb-4 border-t border-line-strong py-4">
            <summary className="cursor-pointer font-heading text-base text-ink max-sm:py-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              Edge cases <span className="font-label text-[0.8125rem] font-medium text-ink-soft">· {scenarios.filter((s) => s.group === "edge").length}</span>
            </summary>
            <div className="mt-3 grid border-t border-line-strong sm:grid-cols-2 sm:gap-x-8">
              {scenarios.filter((s) => s.group === "edge").map((s) => (
                <ScenarioCard key={s.id} scenario={s} active={activeScenario === s.id} onPick={() => onScenario(s)} />
              ))}
            </div>
          </details>
        )}
      </section>
    </div>
  );
}
