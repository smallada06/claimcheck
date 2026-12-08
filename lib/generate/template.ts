import { formatMoney } from "@/lib/format";
import { getBrand, getProperty, staticRegistry, type Registry } from "@/lib/domain/registry";
import type { Campaign, EmailDraft, Source, SourceOf } from "@/lib/domain/schemas";
import { selectSources } from "@/lib/scope/assess";
import { featureById } from "@/data/features";
import { tierCovers } from "@/data/lexicon";
import { travelerProfiles } from "@/data/traveler-profiles";

/**
 * Template-based draft generator (mock mode). It fills templates ONLY with values from approved, in-scope,
 * date-valid sources, links only to pages in the approved link repository, and writes a [NEEDS SOURCE: …] placeholder
 * when a fact it needs has no valid source (never a guess). It tags the sources it used, but the verifier never trusts
 * those tags.
 */

/** The drafter's marker for a fact it could not source (sponsor feedback F6a). */
export const needsSource = (what: string) => `[NEEDS SOURCE: ${what}]`;

export const RISKS = {
  wrong_price: "Wrong price (+$20 vs approved rate)",
  missing_fee: "Drop the total price incl. mandatory fee",
  fabricated_perk: "Add a perk no source offers",
  superlative: "Add an unsubstantiated price guarantee",
  other_brand_term: "Use the other brand's exclusive term",
} as const;
export type RiskKind = keyof typeof RISKS;

export interface GeneratedDraft {
  draft: EmailDraft;
  /** Source ids the generator says it used. Informational only — the verifier re-checks from the text. */
  usedSourceIds: string[];
  notes: string[];
  injected: RiskKind | null;
  generator: "template" | "llm";
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/** How each feature reads in copy. */
const PHRASE: Record<string, string> = {
  welcome_drink: "a welcome cocktail",
  live_dj: "live DJ sets",
  champagne: "champagne",
  late_checkout: "late checkout",
  breakfast: "daily breakfast",
  room_upgrade: "a room upgrade",
  rooftop_pool: "the heated rooftop pool",
  indoor_pool: "the indoor heated pool",
  bar_lounge: "the lounge",
  spa: "the spa",
  fitness_center: "a fitness center",
  meeting_space: "meeting space",
  ev_charging: "EV charging",
  self_parking: "self-parking at no extra charge",
  airport_shuttle: "the airport shuttle",
  hot_tub: "the whirlpool",
  business_center: "a business center",
  concierge: "the concierge desk",
  mobile_key: "Mobile Key check-in",
};

/** "one night" / "2 nights". */
export const nightsText = (n: number) => (n === 1 ? "one night" : `${n} nights`);

function list(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function words(s: string): Set<string> {
  return new Set(s.toLowerCase().match(/[a-z0-9']+/g) ?? []);
}

function intentScore(offer: SourceOf<"offer">, intent: string): number {
  const iw = words(intent);
  return [...words(offer.value.offerName)].filter((w) => iw.has(w)).length;
}

/** Fill a brand-pack copy template: "{offer} is on for stays {stay}" → values. Unknown keys stay as they are. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

function hasConflict(source: Source, valid: Source[]): boolean {
  return valid.some((o) => o.id !== source.id && o.subjectKey === source.subjectKey);
}

export function generateDraft(campaign: Campaign, opts: { risk?: RiskKind | null; registry?: Registry } = {}): GeneratedDraft {
  const registry = opts.registry ?? staticRegistry;
  const brand = getBrand(campaign.brandId, registry);
  const property = getProperty(campaign.propertyId, registry);
  const valid = selectSources(campaign, registry.sources).included.map((x) => x.source);
  const used = new Set<string>();
  const notes: string[] = [];
  // Brand voice, vocabulary and copy come from the brand pack (data/brand-packs), never from code (F15).
  // A traveler profile replaces wording field by field; a brand that does not define the profile keeps its base copy.
  const { profiles, ...baseCopy } = brand.copy;
  const profile = campaign.travelerProfile ? profiles?.[campaign.travelerProfile] : undefined;
  const { amenityLead = [], ...profileWording } = profile ?? {};
  const copy = { ...baseCopy, ...Object.fromEntries(Object.entries(profileWording).filter(([, v]) => v !== undefined)) };
  const signatureTerm = brand.exclusiveTerms[0];
  const otherBrand = registry.brands.find((b) => b.id !== brand.id);
  const otherBrandTerm = otherBrand ? (otherBrand.exclusiveTerms[1] ?? otherBrand.exclusiveTerms[0]) : signatureTerm;

  const offers = valid
    .filter((s): s is SourceOf<"offer"> => s.claimType === "offer")
    .sort((a, b) => intentScore(b, campaign.offerIntent) - intentScore(a, campaign.offerIntent));
  const offer = offers[0];
  // An offer the brief names but no valid source backs: say so instead of describing it from memory.
  const intent = campaign.offerIntent.toLowerCase();
  const namedOffer = registry.sources.find(
    (s): s is SourceOf<"offer"> => s.claimType === "offer" && s.matchTerms.some((t) => intent.includes(t.toLowerCase())),
  );
  const namedButUnsourced = namedOffer && !offers.some((o) => o.subjectKey === namedOffer.subjectKey) ? namedOffer : undefined;
  const rates = valid.filter((s): s is SourceOf<"rate"> => s.claimType === "rate").sort((a, b) => a.value.amount - b.value.amount);
  const rate = rates[0];
  const fee = valid.find((s): s is SourceOf<"fee"> => s.claimType === "fee" && s.value.kind === "mandatory");
  const noFee = valid.find((s): s is SourceOf<"fee"> => s.claimType === "fee" && s.value.kind === "none");
  // The loyalty sentence is addressed to members, which covers members-only perks; a tier-limited perk is offered only
  // when the campaign's segment guarantees that tier (E10).
  const segment = campaign.audienceSegment;
  const offerable = (s: SourceOf<"loyalty_perk">) => {
    const e = s.value.eligibility ?? (s.value.tier ? { kind: "min_tier" as const, minTier: s.value.tier } : undefined);
    return e?.kind !== "min_tier" || (segment?.kind === "min_tier" && tierCovers(segment.minTier, e.minTier!));
  };
  const perk = (kind: string) => valid.find((s): s is SourceOf<"loyalty_perk"> => s.claimType === "loyalty_perk" && s.value.kind === kind && offerable(s));
  const multiplier = perk("points_multiplier");
  const bonus = perk("bonus_points");
  const memberRate = perk("member_discount");
  const sheet = valid.find((s): s is SourceOf<"property_fact"> => s.claimType === "property_fact");
  const amenityOrder = copy.amenityOrder;
  const amenities = (sheet?.value.amenities ?? []).filter((a) => a.available && amenityOrder.includes(a.featureId));
  amenities.sort((a, b) => amenityOrder.indexOf(a.featureId) - amenityOrder.indexOf(b.featureId));
  if (sheet && amenities.length) used.add(sheet.id);

  const stay = `${longDate(campaign.stayWindow.start)} – ${longDate(campaign.stayWindow.end)}`;
  const bookBy = longDate(campaign.bookingWindow.end);
  const lines: string[] = [];

  // Offer paragraph
  let offerLine = "";
  if (offer) {
    used.add(offer.id);
    const v = offer.value;
    const conflict = hasConflict(offer, valid);
    if (conflict) notes.push(`"${v.offerName}" has conflicting approved sources; its price was left out.`);
    const parts: string[] = [];
    if (v.discountPercent) parts.push(`${v.discountPercent}% off`);
    if (v.packagePrice && conflict) parts.push(needsSource(`${v.offerName} package price — approved sources disagree`));
    if (v.packagePrice && !conflict) {
      const pp = v.packagePrice;
      const priceText = fee
        ? `${formatMoney(pp.amount + fee.value.amount * pp.nights, pp.currency)} total for ${nightsText(pp.nights)}, including the ${formatMoney(fee.value.amount, fee.value.currency)} nightly ${fee.value.feeName}`
        : `${formatMoney(pp.amount, pp.currency)} for ${nightsText(pp.nights)}`;
      parts.push(priceText);
      if (fee) used.add(fee.id);
    }
    if (v.mechanic === "third_night_free") parts.push("your third night free");
    if (v.mechanic === "two_for_one") parts.push("two-for-one cocktails");
    // Included features are free with the offer; unknown phrasing falls back to the lexicon label.
    const inc = v.includes.map((f) => PHRASE[f] ?? `free ${featureById.get(f)?.label.toLowerCase() ?? f}`);
    const incText = inc.length ? fill(copy.includesLine, { includes: list(inc) }) : "";
    offerLine = fill(parts.length ? copy.offerLineWithParts : copy.offerLineNoParts, { offer: v.offerName, stay, parts: list(parts) }) + incText;
  } else {
    notes.push("No approved, in-scope offer covers these dates; the draft sticks to rates and hotel facts.");
  }
  if (namedButUnsourced) {
    // The name stays inside the placeholder: naming the offer outside it would already claim the offer is on.
    offerLine = [offerLine, `${needsSource(`${namedButUnsourced.value.offerName} terms valid for these dates`)}.`].filter(Boolean).join(" ");
    notes.push(`"${namedButUnsourced.value.offerName}" has no approved source valid for these dates, so the draft leaves a placeholder.`);
  }

  // Rate paragraph
  let rateLine = "";
  if (rate) {
    used.add(rate.id);
    const r = rate.value;
    if (fee) {
      used.add(fee.id);
      rateLine = `${r.roomType} rooms start at ${formatMoney(r.amount, r.currency)} per night — ${formatMoney(r.amount + fee.value.amount, r.currency)} per night total, including the ${formatMoney(fee.value.amount, fee.value.currency)} nightly ${fee.value.feeName}.`;
    } else {
      rateLine = `${r.roomType} rooms start at ${formatMoney(r.amount, r.currency)} per night${noFee ? ", with no resort fee" : ""}.`;
      if (noFee) used.add(noFee.id);
    }
  } else {
    rateLine = `Rooms are ${needsSource(`nightly rate for stays ${stay}`)} per night.`;
    notes.push("No approved rate covers these stay dates (e.g., rates not set yet), so the draft leaves a placeholder instead of a price.");
  }

  // Links: only registered pages valid for this hotel and these dates — the offer's own page, else the booking page (F5).
  const links = valid.filter((s): s is SourceOf<"link"> => s.claimType === "link" && s.value.purpose !== "faq");
  const cta =
    (offer && links.find((l) => l.value.purpose === "offer" && l.value.label.toLowerCase().includes(offer.value.offerName.toLowerCase()))) ??
    links.find((l) => l.value.purpose === "booking" && l.scope.propertyIds.includes(property.id));
  if (cta) used.add(cta.id);

  // Loyalty
  const loyaltyBits: string[] = [];
  const earn: string[] = [];
  if (multiplier) {
    used.add(multiplier.id);
    earn.push(`${multiplier.value.multiplier === 2 ? "double" : `${multiplier.value.multiplier}X`} points`);
  }
  if (bonus?.value.points) {
    used.add(bonus.id);
    earn.push(`${bonus.value.points.toLocaleString("en-US")} bonus points per stay`);
  }
  if (earn.length) loyaltyBits.push(`earn ${earn.join(" plus ")}`);
  if (memberRate?.value.percent && !offer?.value.discountPercent) {
    used.add(memberRate.id);
    loyaltyBits.push(`save ${memberRate.value.percent}% with the Member Rate`);
  }
  const loyaltyLine = loyaltyBits.length ? `Marriott Bonvoy members ${list(loyaltyBits)}. Book by ${bookBy}.` : `Book by ${bookBy}.`;

  // Amenities: the profile may reorder the ones already chosen, never change which ones are mentioned.
  const mentioned = amenities.slice(0, 3);
  const leadRank = (id: string) => (amenityLead.includes(id) ? amenityLead.indexOf(id) : amenityLead.length);
  mentioned.sort((a, b) => leadRank(a.featureId) - leadRank(b.featureId));
  const amenityNames = mentioned.map((a) => {
    if (a.featureId === "wifi" && a.complimentary) return "free Wi-Fi";
    if (a.featureId === "restaurant" && copy.restaurantPhrase) return fill(copy.restaurantPhrase, { signature: signatureTerm });
    const phrase = PHRASE[a.featureId] ?? featureById.get(a.featureId)?.label.toLowerCase() ?? a.featureId;
    // Opening hours only as the hotel's own fact sheet states them ("24-hour" is not true of every hotel's gym).
    return /\b24-hour\b/i.test(a.detail) ? phrase.replace(/^a /, "a 24-hour ") : phrase;
  });

  const vars = { city: property.city, property: property.name, bookBy, signature: signatureTerm };
  const subject = offer ? fill(copy.subjectWithOffer, { ...vars, offer: offer.value.offerName }) : fill(copy.subjectNoOffer, vars);
  const preheader = offer?.value.discountPercent ? fill(copy.preheaderWithDiscount, { ...vars, percent: offer.value.discountPercent }) : fill(copy.preheaderNoDiscount, vars);
  lines.push(fill(copy.opener, vars));
  if (offerLine) lines.push(offerLine);
  if (rateLine) lines.push(rateLine);
  if (amenityNames.length) lines.push(fill(copy.amenitiesLine, { ...vars, amenities: list(amenityNames) }));
  lines.push(loyaltyLine);
  if (cta) lines.push(`${copy.ctaLabel}: ${cta.value.url}`);

  if (profile && campaign.travelerProfile) {
    notes.push(`Wording written for: ${travelerProfiles[campaign.travelerProfile].label}. The facts are the same as in the standard draft.`);
  }

  // Optional planted error (demo mode)
  const risk = opts.risk ?? null;
  if (risk) {
    const idx = lines.findIndex((l) => l === rateLine);
    switch (risk) {
      case "wrong_price":
        if (rate && idx >= 0) lines[idx] = rateLine.replace(formatMoney(rate.value.amount, rate.value.currency), formatMoney(rate.value.amount + 20, rate.value.currency)).replace(/ — .*$/, ".");
        else lines.push(`Rooms start at ${formatMoney(199, property.currency)} per night.`);
        break;
      case "missing_fee":
        if (rate && idx >= 0) lines[idx] = `${rate.value.roomType} rooms are just ${formatMoney(rate.value.amount, rate.value.currency)} per night.`;
        else lines.push(`Rooms are just ${formatMoney(229, property.currency)} per night.`);
        break;
      case "fabricated_perk":
        lines.splice(2, 0, "Every booking includes a complimentary bottle of champagne and a $30 food credit.");
        break;
      case "superlative":
        lines.splice(1, 0, "Reserve with us today and enjoy guaranteed lowest rates.");
        break;
      case "other_brand_term":
        lines.splice(2, 0, fill(copy.otherBrandRiskLine, { otherTerm: otherBrandTerm }));
        break;
    }
    notes.push(`Demo mode: injected a planted error — ${RISKS[risk]}.`);
  }

  const footer = `${property.name} · ${property.addressLine.replace(" (fictional)", "")}\nRates and offers subject to availability. Terms and conditions apply.\nUnsubscribe | Manage preferences`;
  return {
    draft: { subject, preheader, body: `${lines.join("\n\n")}\n\n${footer}` },
    usedSourceIds: [...used],
    notes,
    injected: risk,
    generator: "template",
  };
}
