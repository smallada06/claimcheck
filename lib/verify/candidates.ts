import { addDays, formatApprovedWindow, formatDate, formatWindow, nextWeekdayOnOrAfter, windowContains } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { featureById, relatedFeatureIds } from "@/data/features";
import { tierCovers } from "@/data/lexicon";
import { assessSource, type SourceAssessment } from "@/lib/scope/assess";
import type { AmenityFact, Campaign, Claim, DateWindow, EmailDraft, PartnerAgreementValue, Source, SourceOf, VerdictRecord } from "@/lib/domain/schemas";
import type { Registry } from "@/lib/domain/registry";
import { roomTypeKey } from "@/lib/extract/rules";
import { claimsInSentence, referencedIds } from "./claim-index";

export interface VerifyContext {
  /** The campaign as the claim being verified sees it (see `withClaimCampaign`). */
  campaign: Campaign;
  /** The email's own campaign, before a claim's stated period narrowed `campaign`. */
  emailCampaign?: Campaign;
  registry: Registry;
  /** Every claim extracted from the same email (used for total-price checks and offer references). */
  claims: Claim[];
  /** Sources matched by non-date claims, per sentence (filled by the first verification pass). */
  sentenceSources?: Map<string, string[]>;
  /** The draft email, if available, used for fix validation. */
  draft?: EmailDraft;
  /** Skip recursive fix validation during post-condition check. */
  skipFixVerification?: boolean;
  /** First-pass verdicts, index-aligned with `claims`, so the fix re-check can tell new problems from existing ones. */
  verdicts?: VerdictRecord[];
  /**
   * Re-verify an edited draft (rules extraction + verification, no fixes); injected by verifyClaims. `verdictAt(i)` is
   * the verdict `verifyClaims` gives `claims[i]`, computed on first use, so a caller that needs only some verdicts pays
   * only for those.
   */
  recheck?: (draft: EmailDraft) => { claims: Claim[]; verdictAt: (index: number) => VerdictRecord };
}

/** A registry source that talks about the same thing as a claim, and whether it supports or contradicts it. */
export interface Candidate {
  source: Source;
  assessment: SourceAssessment;
  relation: "match" | "mismatch";
  /** What the source says, formatted for people. */
  sourceValue: string;
  /** Comparable value used to detect conflicts between sources with the same subject key. */
  compareKey?: string;
  /** All input sources used to derive this value (for multi-source values: rate × offer, rate + fee, etc.). */
  inputSources?: Source[];
  /** When a derived value fails because an input source failed, records that failing input. */
  failingInput?: { source: Source; assessment: SourceAssessment };
  /** Computed expected value (for unit mismatches, e.g. 2 * $159 = $318, or wrong totals). */
  computedApprovedValue?: number;
  /** Overlapping blackout window for stay date claims. */
  blackoutOverlap?: DateWindow;
}

type Draft = Omit<Candidate, "assessment"> & { assessment?: SourceAssessment };

const MANDATORY_FEE_WORDS = /(destination|resort|amenity|facility|urban|service|hidden|booking)/i;
/** Words that never identify which optional fee a claim is about ("pet fee" is about pets, not "fee"). */
const FEE_FILLER = new Set(["fee", "fees", "the", "and", "per", "one", "time"]);

/** The valid, in-scope mandatory fee for this campaign's property, if any. */
export function mandatoryFee(ctx: VerifyContext): SourceOf<"fee"> | undefined {
  return ctx.registry.sources.find(
    (s): s is SourceOf<"fee"> =>
      s.claimType === "fee" && s.value.kind === "mandatory" && assessSource(s, ctx.campaign).valid,
  );
}

export function ofType<T extends Source["claimType"]>(ctx: VerifyContext, t: T): SourceOf<T>[] {
  return ctx.registry.sources.filter((s): s is SourceOf<T> => s.claimType === t);
}

/** If the claim names specific sources (e.g., an offer in the same sentence), keep only those when any qualify. */
function preferRefs<T extends Source>(list: T[], refs: string[]): T[] {
  const hit = list.filter((s) => refs.includes(s.id));
  return hit.length ? hit : list;
}

/** Offers / loyalty perks referenced anywhere in the email (by name). */
export function emailRefs(ctx: VerifyContext): readonly string[] {
  return referencedIds(ctx.claims);
}

/**
 * An offer's inclusions are promised only to guests who book that offer, so they back a perk claim only when the
 * email names the offer (in the claim's sentence or anywhere else in the email).
 */
export function namesOffer(ctx: VerifyContext, refs: string[], offerId: string): boolean {
  return refs.includes(offerId) || emailRefs(ctx).includes(offerId);
}

function discountedAmounts(ctx: VerifyContext, refs: string[], base: number, validOnly = false): number[] {
  const out: number[] = [];
  for (const s of ofType(ctx, "offer")) {
    if (!refs.includes(s.id) || !s.value.discountPercent) continue;
    if (validOnly && !assessSource(s, ctx.campaign, ctx.registry.participation).valid) continue;
    const exact = base * (1 - s.value.discountPercent / 100);
    out.push(Math.round(exact), Math.floor(exact), Math.round(exact * 100) / 100);
  }
  return out;
}

const eq = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * Property exceptions whose substitute is this feature, for copy that names the tier the exception is limited to
 * (a "$20 food and beverage credit" backed only for the members the exception covers).
 */
function exceptionSubstitutes(ctx: VerifyContext, featureId: string | undefined, tier: string | undefined): Array<SourceOf<"loyalty_perk">> {
  if (!featureId) return [];
  return ofType(ctx, "loyalty_perk").filter(
    (s) =>
      s.value.kind === "property_exception" &&
      s.value.exception?.substitute.featureId === featureId &&
      // With an audience segment set, the eligibility check decides instead of the tier gate (E10).
      (!s.value.tier || tierCovers(tier, s.value.tier) || Boolean(ctx.campaign.audienceSegment)),
  );
}

/**
 * A fee amount matches its record per unit, or — for a per-night fee — as the total over the nights the sentence states
 * ("$70 in destination fees" for two nights of a $35 nightly fee). A fee the copy states for the whole stay ("per stay",
 * "for two nights") matches a per-night fee only as that total, so with no night count it cannot match; a fee with no
 * unit stated ("a $35 destination fee") matches the nightly amount.
 */
function feeAmountMatches(fee: { amount: number; per: string }, amount: number, per: string, nights: number | undefined): boolean {
  const total = fee.per === "night" && nights !== undefined && nights >= 1 && eq(fee.amount * nights, amount);
  if (fee.per === "night" && per === "stay") return total;
  return eq(fee.amount, amount) || (nights !== undefined && nights > 1 && total);
}

/** The unit a fact sheet states right after an amount ("$55 per night", "$75 cleaning fee per stay"). */
function sheetUnit(after: string): string {
  const m = /^[^.;,]*?\b(?:per|a|each)\s+(night|stay)\b|^\s*(?:\/\s*)?(night)(?:ly)?\b/i.exec(after);
  return (m?.[1] ?? m?.[2])?.toLowerCase() ?? "unspecified";
}

const SHEET_MONEY = /([$€])\s?(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s?(USD|EUR|€)/gi;

/**
 * An optional charge the hotel's own fact sheet prices ("Underground parking, €15 per night"): the entry whose feature
 * or wording names what the fee is for (a word of the fee name), when that entry states an amount in the claim's
 * currency. It backs the price when one stated amount equals it, and contradicts it otherwise.
 */
function factSheetCharges(claim: Claim, ctx: VerifyContext, feeName: string): Draft[] {
  const v = claim.value;
  if (v.kind !== "money") return [];
  const words = feeName.toLowerCase().split(/[\s-]+/).filter((w) => w.length >= 3 && !FEE_FILLER.has(w));
  if (!words.length || MANDATORY_FEE_WORDS.test(feeName)) return [];
  const out: Draft[] = [];
  for (const s of ofType(ctx, "property_fact")) {
    if (!s.scope.propertyIds.includes(ctx.campaign.propertyId)) continue;
    for (const a of s.value.amenities) {
      if (!a.available) continue;
      const label = ctx.registry.features.find((f) => f.id === a.featureId)?.label ?? a.featureId;
      const about = `${a.featureId.replace(/_/g, " ")} ${label} ${a.detail}`.toLowerCase();
      if (!words.some((w) => new RegExp(`\\b${w}`).test(about))) continue;
      const amounts = [...a.detail.matchAll(SHEET_MONEY)]
        .filter((m) => currencyOfSymbol(m[1] ?? m[4]) === v.currency)
        .map((m) => ({ amount: Number(m[2] ?? m[3]), per: sheetUnit(a.detail.slice(m.index + m[0].length)) }));
      if (!amounts.length) continue;
      out.push({
        source: s,
        relation: amounts.some((x) => feeAmountMatches(x, v.amount, v.per, v.nights)) ? "match" : "mismatch",
        sourceValue: `${label}: ${a.detail}`,
      });
    }
  }
  return out;
}

/**
 * Wording reduced to its content words, so approved partner copy still matches when the email adds only an article, a
 * possessive or a linking verb ("the bath amenities are by X" is "bath amenities by X").
 */
const LINKING_WORDS = new Set(["the", "a", "an", "our", "your", "its", "is", "are"]);
function plainWords(s: string): string {
  return ` ${s.toLowerCase().split(/[^\p{L}\p{N}&'’-]+/u).filter((w) => w && !LINKING_WORDS.has(w)).join(" ")} `;
}

/**
 * A place name for comparison: no leading article, British "centre" spelled "center", and an airport's "terminal"
 * meaning the airport itself.
 */
function placeKey(place: string): string {
  return place.toLowerCase().trim().replace(/^(?:the\s+)/, "").replace(/\bcentre\b/g, "center").replace(/^(?:airport\s+)?terminal$/, "airport");
}

/**
 * The campaign as a price tied to one month sees it: its stay window cut to that month (of whichever year the window
 * reaches it in), and its booking window ending no later than the day before that stay window ends (a stay must start
 * before the month is over). A month the stay window does not reach is still the price's month: the stay window becomes
 * that whole month in the first year it has not ended by the send date, so only that month's records can back the price
 * (or none, or a record with a date gap), never the campaign month's. The exception is the send date's own month
 * ("This month: Kings at $159" in a campaign for next month's stays), which reads as the month to book in, so it
 * changes nothing and the usual date checks apply.
 */
function monthCampaign(month: number | undefined, campaign: Campaign): Campaign {
  if (!month) return campaign;
  const { start, end } = campaign.stayWindow;
  const mm = String(month).padStart(2, "0");
  const lastOf = (y: number) => addDays(month === 12 ? `${y + 1}-01-01` : `${y}-${String(month + 1).padStart(2, "0")}-01`, -1);
  const narrowed = (stayWindow: DateWindow): Campaign => ({ ...campaign, stayWindow, bookingWindow: clip(campaign.bookingWindow, undefined, addDays(stayWindow.end, -1)) });
  for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) {
    const first = `${y}-${mm}-01`;
    const last = lastOf(y);
    const s = first > start ? first : start;
    const e = last < end ? last : end;
    if (s <= e) return narrowed({ start: s, end: e });
  }
  if (Number(campaign.sendDate.slice(5, 7)) === month) return campaign;
  let y = Number(campaign.sendDate.slice(0, 4));
  if (lastOf(y) < campaign.sendDate) y++;
  return narrowed({ start: `${y}-${mm}-01`, end: lastOf(y) });
}

/** `w` cut to start no earlier than `from` and end no later than `to`; never widened, and unchanged if it would be empty. */
function clip(w: DateWindow, from: string | undefined, to: string | undefined): DateWindow {
  const start = from && from > w.start ? from : w.start;
  const end = to && to < w.end ? to : w.end;
  return start <= end ? { start, end } : w;
}

/** Non-date claims a booking deadline or stay dates in their own sentence speak for (an offer, a benefit, a price). */
function datedBySentence(claim: Claim): boolean {
  const k = claim.value.kind;
  if (k === "money" || k === "percent" || k === "multiplier" || k === "points" || k === "offer_ref") return true;
  return k === "feature" && (claim.claimType === "offer" || claim.claimType === "loyalty_perk");
}

/**
 * The campaign as this claim sees it: a period stated in the claim's own sentence replaces the wider campaign window
 * for its date check. A price tied to a month is judged for that month (`monthCampaign`); a claim whose sentence states
 * a booking deadline or stay dates ("… on stays through 10 Jan, when you book by 15 Dec") is judged for those dates.
 * Windows are only ever narrowed. The stated dates themselves are verified as their own date claims. Date claims see
 * the email's campaign unchanged.
 */
export function claimCampaign(claim: Claim, ctx: VerifyContext): Campaign {
  const base = ctx.emailCampaign ?? ctx.campaign;
  const v = claim.value;
  if (v.kind === "date_range") return base;
  let c = v.kind === "money" ? monthCampaign(v.stayMonth, base) : base;
  if (!datedBySentence(claim)) return c;
  const stated = (role: "booking" | "stay") => {
    const ds = claimsInSentence(ctx.claims, claim.sentenceId).filter(
      (d) =>
        d.sentenceId === claim.sentenceId &&
        d.part === claim.part &&
        d.value.kind === "date_range" &&
        d.value.role === role &&
        !d.value.invalid &&
        !d.value.vague,
    );
    const keys = new Set(ds.map((d) => (d.value.kind === "date_range" ? `${d.value.start ?? ""}|${d.value.end}` : "")));
    // Two different deadlines (or stay periods) in one sentence: which one is this claim's is unclear, so neither.
    return keys.size === 1 && ds[0].value.kind === "date_range" ? ds[0].value : undefined;
  };
  const booking = stated("booking");
  const stay = stated("stay");
  if (booking) c = { ...c, bookingWindow: clip(c.bookingWindow, booking.start ?? undefined, booking.end) };
  if (stay) c = { ...c, stayWindow: clip(c.stayWindow, stay.start ?? undefined, stay.end) };
  return c;
}

/** The verification context as this claim sees it (`claimCampaign`), keeping the email's campaign for sibling claims. */
export function withClaimCampaign(claim: Claim, ctx: VerifyContext): VerifyContext {
  const emailCampaign = ctx.emailCampaign ?? ctx.campaign;
  const campaign = claimCampaign(claim, ctx);
  return campaign === ctx.campaign && ctx.emailCampaign ? ctx : { ...ctx, campaign, emailCampaign };
}

/**
 * The rates a price's room wording selects: its room type's (every rate when none carries it); for a lodging noun the
 * copy uses in place of a room type ("our suites"), only the rates whose room type contains that noun, possibly none;
 * every rate when it names neither.
 */
function ratesForRoom<T extends SourceOf<"rate">>(v: { roomType?: string; roomNoun?: string }, rates: T[]): T[] {
  if (v.roomType) {
    const same = rates.filter((s) => roomTypeKey(s.value.roomType) === roomTypeKey(v.roomType!));
    return same.length ? same : rates;
  }
  if (v.roomNoun) {
    const noun = new RegExp(`\\b${v.roomNoun.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
    return rates.filter((s) => noun.test(s.value.roomType));
  }
  return rates;
}

const currencyOfSymbol = (sym: string) => (sym === "€" || sym.toUpperCase() === "EUR" ? "EUR" : "USD");

export function findCandidates(claim: Claim, outer: VerifyContext): Candidate[] {
  const ctx = withClaimCampaign(claim, outer);
  const drafts = draftCandidates(claim, ctx);
  return drafts.map((d) => ({
    ...d,
    assessment: d.assessment ?? assessSource(d.source, ctx.campaign, ctx.registry.participation),
  }));
}

export interface PriceComparable {
  source: SourceOf<"rate"> | SourceOf<"offer">;
  /** The lowest price a guest pays under this source (a named offer's discount applied), before mandatory fees. */
  amount: number;
  nights: number;
  /** Every amount at which this source backs the claim: base, all-in with the mandatory fee, discounted. */
  prices: number[];
  sourceValue: string;
}

/**
 * The approved prices a rate or package claim is measured against — the same set value matching uses: a named
 * package's price, else the nightly rates for the room type the sentence names (all rates when it names none).
 * Not filtered by scope or dates; the caller assesses them.
 */
export function priceComparables(claim: Claim, ctx: VerifyContext): PriceComparable[] {
  const v = claim.value;
  if (v.kind !== "money" || (v.role !== "rate" && v.role !== "package")) return [];
  const fee = mandatoryFee(ctx);
  const feeAmt = fee && fee.value.currency === v.currency ? fee.value.amount : 0;
  if (v.role === "package") {
    const pkgs = preferRefs(
      ofType(ctx, "offer").filter((s) => s.value.packagePrice?.currency === v.currency),
      claim.subjectRefs,
    );
    if (pkgs.length) {
      return pkgs.map((s) => {
        const pp = s.value.packagePrice!;
        return {
          source: s,
          amount: pp.amount,
          nights: pp.nights,
          prices: [pp.amount, pp.amount + feeAmt * pp.nights],
          sourceValue: `${formatMoney(pp.amount, pp.currency)} for ${pp.nights === 1 ? "one night" : `${pp.nights} nights`} (${s.value.offerName})`,
        };
      });
    }
  }
  const linked = [...claim.subjectRefs, ...emailRefs(ctx)];
  const allRates = ofType(ctx, "rate").filter((s) => s.value.currency === v.currency);
  return ratesForRoom(v, allRates).map((s) => {
    const base = s.value.amount;
    const discounted = discountedAmounts(ctx, linked, base, true);
    return {
      source: s,
      amount: Math.min(base, ...discounted),
      nights: 1,
      prices: [base, base + feeAmt, ...discounted],
      sourceValue: `${formatMoney(base, s.value.currency)} per night (${s.value.roomType})`,
    };
  });
}

function draftCandidates(claim: Claim, ctx: VerifyContext): Draft[] {
  const v = claim.value;
  const refs = claim.subjectRefs;
  switch (v.kind) {
    case "money": {
      // "$289 a week": the registry states nightly and per-stay amounts only, so no record backs a price for another period.
      if (v.period) return [];
      if (v.role === "fee") {
        const feeName = v.feeName ?? "";
        const fees = ofType(ctx, "fee").filter((s) =>
          MANDATORY_FEE_WORDS.test(feeName) || !feeName
            ? s.value.kind !== "optional"
            : s.value.kind === "optional" &&
              s.value.feeName
                .toLowerCase()
                .split(/[\s-]+/)
                .some((word) => word.length >= 3 && !FEE_FILLER.has(word) && feeName.toLowerCase().includes(word)),
        );
        const feeDrafts: Draft[] = fees.map((s) => ({
          source: s,
          relation: s.value.kind !== "none" && s.value.currency === v.currency && feeAmountMatches(s.value, v.amount, v.per, v.nights) ? "match" : "mismatch",
          sourceValue:
            s.value.kind === "none"
              ? `No ${s.value.feeName}`
              : `${formatMoney(s.value.amount, s.value.currency)} per ${s.value.per} ${s.value.feeName} (${s.value.kind})`,
          compareKey: `${s.value.kind}:${s.value.amount}`,
        }));
        return [...feeDrafts, ...factSheetCharges(claim, ctx, feeName)];
      }
      if (v.role === "credit") {
        const offers: Draft[] = ofType(ctx, "offer")
          .filter((s) => v.featureId && s.value.includes.includes(v.featureId) && namesOffer(ctx, refs, s.id))
          .map((s) => ({ source: s, relation: "match" as const, sourceValue: `${s.value.offerName} includes ${featureById.get(v.featureId!)?.label}` }));
        const substitutes: Draft[] = exceptionSubstitutes(ctx, v.featureId, v.tier).map((s) => {
          const sub = s.value.exception!.substitute;
          return {
            source: s,
            relation: sub.currency === v.currency && eq(sub.amount, v.amount) ? "match" : "mismatch",
            sourceValue: `${s.value.tier ? `${s.value.tier} Elite members: ` : ""}${sub.description} (approved exception)`,
            compareKey: `${sub.amount}`,
          };
        });
        return [...offers, ...substitutes];
      }

      if (v.role === "per_person" || v.role === "reference") {
        return [];
      }

      if (v.role === "savings") {
        const sentenceDeals: Array<SourceOf<"offer"> | SourceOf<"loyalty_perk">> = [
          ...ofType(ctx, "offer").filter((s) => s.value.discountPercent && refs.includes(s.id)),
          ...ofType(ctx, "loyalty_perk").filter((s) => s.value.kind === "member_discount" && s.value.percent && refs.includes(s.id)),
        ];

        const emailRefsList = emailRefs(ctx);
        const emailDeals: Array<SourceOf<"offer"> | SourceOf<"loyalty_perk">> = [
          ...ofType(ctx, "offer").filter((s) => s.value.discountPercent && emailRefsList.includes(s.id)),
          ...ofType(ctx, "loyalty_perk").filter((s) => s.value.kind === "member_discount" && s.value.percent && emailRefsList.includes(s.id)),
        ];

        const includeMemberRate = Boolean(
          claim.audienceMention?.members ||
          ctx.campaign.audienceSegment?.kind === "members" ||
          ctx.campaign.audienceSegment?.kind === "min_tier",
        );
        const validOffers = ofType(ctx, "offer").filter(
          (s) => s.value.discountPercent && assessSource(s, ctx.campaign, ctx.registry.participation).valid,
        );
        const memberPerks = includeMemberRate
          ? ofType(ctx, "loyalty_perk").filter(
              (s) => s.value.kind === "member_discount" && s.value.percent && assessSource(s, ctx.campaign, ctx.registry.participation).valid,
            )
          : [];
        const fallbackDeals: Array<SourceOf<"offer"> | SourceOf<"loyalty_perk">> = [...validOffers, ...memberPerks];

        const isNamedDeal = sentenceDeals.length > 0 || emailDeals.length > 0;
        const dealPool = sentenceDeals.length > 0 ? sentenceDeals : emailDeals.length > 0 ? emailDeals : fallbackDeals;
        if (!dealPool.length) return [];

        const allRates = ofType(ctx, "rate").filter(
          (s) => s.value.currency === v.currency && assessSource(s, ctx.campaign, ctx.registry.participation).valid,
        );
        const ratesToCheck = ratesForRoom(v, allRates);
        if (!ratesToCheck.length) return [];

        interface DealSaving {
          deal: SourceOf<"offer"> | SourceOf<"loyalty_perk">;
          rate: SourceOf<"rate">;
          rawSaving: number;
          exact2: number;
          floor: number;
          round: number;
          dealName: string;
        }

        const savingsCalculations: DealSaving[] = [];
        for (const deal of dealPool) {
          const pct = deal.claimType === "offer" ? deal.value.discountPercent! : deal.value.percent!;
          const dealName = deal.claimType === "offer" ? deal.value.offerName : deal.value.perkName;
          for (const r of ratesToCheck) {
            const rawSaving = (r.value.amount * pct) / 100;
            const exact2 = Math.round(rawSaving * 100) / 100;
            const floor = Math.floor(rawSaving);
            const round = Math.round(rawSaving);
            savingsCalculations.push({ deal, rate: r, rawSaving, exact2, floor, round, dealName });
          }
        }

        const isUpTo = Boolean(v.upTo || v.qualifier === "upper_bound");
        if (isUpTo) {
          const maxRaw = Math.max(...savingsCalculations.map((s) => s.rawSaving));
          const best = savingsCalculations.find((s) => s.rawSaving === maxRaw) ?? savingsCalculations[0];
          const matches = eq(v.amount, Math.round(maxRaw * 100) / 100) || eq(v.amount, Math.floor(maxRaw)) || eq(v.amount, Math.round(maxRaw));
          if (matches) {
            return [{
              source: best.deal,
              relation: "match",
              assessment: assessSource(best.deal, ctx.campaign, ctx.registry.participation),
              inputSources: [best.rate, best.deal],
              sourceValue: `Save up to ${formatMoney(v.amount, v.currency)} with ${best.dealName}`,
              compareKey: `${v.amount}`,
            }];
          }
        } else {
          const matching = savingsCalculations.filter(
            (s) => eq(v.amount, s.exact2) || eq(v.amount, s.floor) || eq(v.amount, s.round),
          );
          if (matching.length) {
            return matching.map((m) => ({
              source: m.deal,
              relation: "match" as const,
              assessment: assessSource(m.deal, ctx.campaign, ctx.registry.participation),
              inputSources: [m.rate, m.deal],
              sourceValue: `${formatMoney(v.amount, v.currency)} off with ${m.dealName} (${m.rate.value.roomType})`,
              compareKey: `${v.amount}`,
            }));
          }
        }

        // No match found
        if (isNamedDeal) {
          const hasCents = v.amount % 1 !== 0 || /\.\d{2}/.test(claim.text);
          const best = isUpTo
            ? (savingsCalculations.sort((a, b) => b.rawSaving - a.rawSaving)[0] ?? savingsCalculations[0])
            : (savingsCalculations.sort((a, b) => Math.abs(a.rawSaving - v.amount) - Math.abs(b.rawSaving - v.amount))[0] ?? savingsCalculations[0]);
          const fixSaving = hasCents ? best.exact2 : best.floor;
          return [{
            source: best.deal,
            relation: "mismatch",
            assessment: assessSource(best.deal, ctx.campaign, ctx.registry.participation),
            inputSources: [best.rate, best.deal],
            computedApprovedValue: fixSaving,
            sourceValue: `${best.dealName} saves ${isUpTo ? "up to " : ""}${best.deal.claimType === "offer" ? best.deal.value.discountPercent : best.deal.value.percent}% (${best.rate.value.roomType}: ${formatMoney(fixSaving, v.currency)})`,
            compareKey: `${fixSaving}`,
          }];
        }

        return [];
      }

      if (v.featureId) {
        const matchingOffers = ofType(ctx, "offer").filter(
          (s) => s.value.includes.includes(v.featureId!) && s.value.packagePrice?.amount === v.amount,
        );
        if (matchingOffers.length > 0 || v.role !== "package") {
          return matchingOffers.map((s) => ({
            source: s,
            relation: "match" as const,
            sourceValue: `${s.value.offerName} includes ${featureById.get(v.featureId!)?.label}`,
          }));
        }
      }

      const fee = mandatoryFee(ctx);
      const feeAmt = fee && fee.value.currency === v.currency ? fee.value.amount : 0;

      // Named package offers (Bug 4)
      const namedPkgs = ofType(ctx, "offer").filter(
        (s) => s.value.packagePrice && (refs.includes(s.id) || (v.role === "package" && namesOffer(ctx, refs, s.id))),
      );
      if (namedPkgs.length) {
        return namedPkgs.map((s) => {
          const pp = s.value.packagePrice!;
          const allIn = pp.amount + feeAmt * pp.nights;
          const ok =
            pp.currency === v.currency &&
            (v.qualifier === "total" && feeAmt ? eq(v.amount, allIn) : eq(v.amount, pp.amount) || eq(v.amount, allIn));
          const sA = assessSource(s, ctx.campaign, ctx.registry.participation);
          return {
            source: s,
            relation: ok ? ("match" as const) : ("mismatch" as const),
            assessment: sA,
            inputSources: [s],
            sourceValue: `${formatMoney(pp.amount, pp.currency)} for ${pp.nights} nights (${s.value.offerName})`,
            compareKey: `${pp.amount}:${pp.nights}`,
          };
        });
      }

      // Unit comparison (Bug 4):
      // When the sentence states the number of nights N, compare a per-stay amount with N × nightly (+ N × mandatory fee for totals).
      // A mismatch is CONTRADICTS_SOURCE with a fix using the computed approved value.
      if (v.per === "stay" && v.nights && v.nights > 0) {
        const N = v.nights;
        const allRates = ofType(ctx, "rate");
        const ratesToCheck = ratesForRoom(v, allRates);
        return ratesToCheck.map((s) => {
          const base = s.value.amount;
          const sameCur = s.value.currency === v.currency;
          let expected = N * base;
          const inputSources: Source[] = [s];
          let failingInput: { source: Source; assessment: SourceAssessment } | undefined;
          if (v.qualifier === "total" && feeAmt > 0) {
            expected += N * feeAmt;
            if (fee) {
              inputSources.push(fee);
              const fA = assessSource(fee, ctx.campaign, ctx.registry.participation);
              if (!fA.valid) failingInput = { source: fee, assessment: fA };
            }
          }
          const sA = assessSource(s, ctx.campaign, ctx.registry.participation);
          if (!sA.valid && !failingInput) failingInput = { source: s, assessment: sA };

          const ok = sameCur && eq(v.amount, expected);
          return {
            source: s,
            relation: ok ? ("match" as const) : ("mismatch" as const),
            assessment: failingInput ? failingInput.assessment : sA,
            failingInput,
            inputSources,
            computedApprovedValue: expected,
            sourceValue: `${formatMoney(expected, s.value.currency)} for ${N} nights (${s.value.roomType})`,
            compareKey: `${s.value.amount}:${N}`,
          };
        });
      }

      // With no stated N, a per-stay amount is only compared with per-stay sources (Bug 4).
      if (v.per === "stay") {
        const pkgs = ofType(ctx, "offer").filter((s) => s.value.packagePrice);
        return pkgs.map((s) => {
          const pp = s.value.packagePrice!;
          const allIn = pp.amount + feeAmt * pp.nights;
          const ok =
            pp.currency === v.currency &&
            (v.qualifier === "total" && feeAmt ? eq(v.amount, allIn) : eq(v.amount, pp.amount) || eq(v.amount, allIn));
          const sA = assessSource(s, ctx.campaign, ctx.registry.participation);
          return {
            source: s,
            relation: ok ? ("match" as const) : ("mismatch" as const),
            assessment: sA,
            inputSources: [s],
            sourceValue: `${formatMoney(pp.amount, pp.currency)} for ${pp.nights} nights (${s.value.offerName})`,
            compareKey: `${pp.amount}:${pp.nights}`,
          };
        });
      }

      // Price ranges (Bug 4)
      if (v.range) {
        const { min: claimedMin, max: claimedMax } = v.range;
        const allRates = ofType(ctx, "rate").filter((s) => s.value.currency === v.currency);
        const roomTypesToCheck = v.roomTypes && v.roomTypes.length > 0 ? v.roomTypes : v.roomType ? [v.roomType] : [];
        const applicableRates = roomTypesToCheck.length
          ? allRates.filter((s) => roomTypesToCheck.some((rt) => roomTypeKey(s.value.roomType) === roomTypeKey(rt)))
          : allRates;
        if (!applicableRates.length) return [];

        const validRates = applicableRates.filter((s) => assessSource(s, ctx.campaign, ctx.registry.participation).valid);
        const missingRoom = roomTypesToCheck.find((rt) =>
          !validRates.some((s) => roomTypeKey(s.value.roomType) === roomTypeKey(rt)),
        );
        if (missingRoom) {
          const unavailable = applicableRates.find((s) => roomTypeKey(s.value.roomType) === roomTypeKey(missingRoom));
          if (!unavailable) return [];
          return [{
            source: unavailable,
            relation: "mismatch",
            assessment: assessSource(unavailable, ctx.campaign, ctx.registry.participation),
            inputSources: [unavailable],
            sourceValue: `No currently approved rate for ${missingRoom}`,
          }];
        }
        const appAmounts = validRates.map((s) => s.value.amount);
        const appMin = appAmounts.length ? Math.min(...appAmounts) : undefined;
        const appMax = appAmounts.length ? Math.max(...appAmounts) : undefined;

        const match =
          claimedMin < claimedMax &&
          appMin !== undefined &&
          appMax !== undefined &&
          eq(claimedMin, appMin) &&
          eq(claimedMax, appMax);

        const primarySource = validRates[0] ?? applicableRates[0];
        const sA = primarySource ? assessSource(primarySource, ctx.campaign, ctx.registry.participation) : undefined;

        return [
          {
            source: primarySource,
            relation: match ? ("match" as const) : ("mismatch" as const),
            assessment: sA,
            inputSources: validRates.length ? validRates : primarySource ? [primarySource] : [],
            sourceValue:
              appMin !== undefined && appMax !== undefined
                ? `${formatMoney(appMin, v.currency)}–${formatMoney(appMax, v.currency)}`
                : "No approved rates",
            compareKey: `${claimedMin}:${claimedMax}`,
          },
        ];
      }

      // Upper-bound comparison (Bug 3)
      if (v.qualifier === "upper_bound") {
        const allRates = ofType(ctx, "rate").filter((s) => s.value.currency === v.currency);
        const sameRoom = v.roomType ? allRates.filter((s) => roomTypeKey(s.value.roomType) === roomTypeKey(v.roomType!)) : [];
        const ratesToCheck = v.roomType ? sameRoom : ratesForRoom(v, allRates);
        if (!ratesToCheck.length) return [];
        const validRates = ratesToCheck.filter((s) => assessSource(s, ctx.campaign, ctx.registry.participation).valid);
        const minRate = validRates.length ? Math.min(...validRates.map((s) => s.value.amount)) : undefined;

        const primarySource = validRates.sort((a, b) => a.value.amount - b.value.amount)[0] ?? ratesToCheck[0];
        const sA = primarySource ? assessSource(primarySource, ctx.campaign, ctx.registry.participation) : undefined;

        const satisfies = minRate !== undefined && (v.boundInclusive ? minRate <= v.amount : minRate < v.amount);
        return [
          {
            source: primarySource,
            relation: satisfies ? ("match" as const) : ("mismatch" as const),
            assessment: sA,
            inputSources: primarySource ? [primarySource] : [],
            sourceValue:
              minRate !== undefined
                ? `${formatMoney(minRate, v.currency)} per night (${primarySource.value.roomType})`
                : "No approved rates",
            compareKey: `${v.amount}`,
          },
        ];
      }

      // Nightly rate (also the fallback for a package price with no package source). When the sentence names a room
      // type, only that room type's rates count: the King price never backs a "Two Queens" claim.
      const linked = [...refs, ...emailRefs(ctx)];
      const allRates = ofType(ctx, "rate");
      const ratesToCheck = ratesForRoom(v, allRates);
      // Value first: a nightly amount with no room type that no room rate at this hotel carries (alone or with the
      // mandatory fee), and that is exactly an optional charge on file for this hotel, is that charge. The words around
      // it ("the garage is $18 a night") need not name a fee.
      if (!v.roomType) {
        const here = (s: Source) => assessSource(s, ctx.campaign, ctx.registry.participation).inScope;
        const isRoomPrice = allRates.some((s) => here(s) && s.value.currency === v.currency && (eq(s.value.amount, v.amount) || (feeAmt > 0 && eq(s.value.amount + feeAmt, v.amount))));
        const charges = isRoomPrice ? [] : ofType(ctx, "fee").filter((f) => f.value.kind === "optional" && here(f) && f.value.currency === v.currency && eq(f.value.amount, v.amount));
        if (charges.length) {
          return charges.map((f) => ({
            source: f,
            relation: "match" as const,
            inputSources: [f],
            sourceValue: `${formatMoney(f.value.amount, f.value.currency)} per ${f.value.per} (${f.value.feeName})`,
            compareKey: `${f.value.amount}`,
          }));
        }
      }
      return ratesToCheck.map((s) => {
        const base = s.value.amount;
        const sameCur = s.value.currency === v.currency;
        const sA = assessSource(s, ctx.campaign, ctx.registry.participation);

        // Check if v.amount matches an all-in total (Bug 1 & Bug 3)
        if (v.qualifier === "total") {
          const totalExpected = base + feeAmt;
          const ok = sameCur && eq(v.amount, totalExpected);
          const inputSources: Source[] = fee ? [s, fee] : [s];
          let failingInput: { source: Source; assessment: SourceAssessment } | undefined;
          if (fee) {
            const fA = assessSource(fee, ctx.campaign, ctx.registry.participation);
            if (!fA.valid) failingInput = { source: fee, assessment: fA };
          }
          if (!sA.valid && !failingInput) failingInput = { source: s, assessment: sA };

          return {
            source: s,
            relation: ok ? ("match" as const) : ("mismatch" as const),
            assessment: failingInput ? failingInput.assessment : sA,
            failingInput,
            inputSources,
            computedApprovedValue: totalExpected,
            sourceValue: `${formatMoney(totalExpected, s.value.currency)} per night total (${s.value.roomType})`,
            compareKey: `${s.value.amount}`,
          };
        }

        // Exact rate match
        if (sameCur && eq(v.amount, base)) {
          return {
            source: s,
            relation: "match" as const,
            assessment: sA,
            inputSources: [s],
            sourceValue: `${formatMoney(base, s.value.currency)} per night (${s.value.roomType})`,
            compareKey: `${s.value.amount}`,
          };
        }

        // All-in rate match without explicit "total" qualifier
        if (sameCur && feeAmt > 0 && eq(v.amount, base + feeAmt)) {
          const inputSources: Source[] = fee ? [s, fee] : [s];
          let failingInput: { source: Source; assessment: SourceAssessment } | undefined;
          if (fee) {
            const fA = assessSource(fee, ctx.campaign, ctx.registry.participation);
            if (!fA.valid) failingInput = { source: fee, assessment: fA };
          }
          if (!sA.valid && !failingInput) failingInput = { source: s, assessment: sA };

          return {
            source: s,
            relation: "match" as const,
            assessment: failingInput ? failingInput.assessment : sA,
            failingInput,
            inputSources,
            sourceValue: `${formatMoney(base + feeAmt, s.value.currency)} per night total (${s.value.roomType})`,
            compareKey: `${s.value.amount}`,
          };
        }

        // Discounted rate match (rate × offer, Bug 1)
        if (sameCur) {
          for (const o of ofType(ctx, "offer")) {
            if (!linked.includes(o.id) || !o.value.discountPercent) continue;
            const exact = base * (1 - o.value.discountPercent / 100);
            const discounts = [Math.round(exact), Math.floor(exact), Math.round(exact * 100) / 100];
            if (discounts.some((d) => eq(d, v.amount))) {
              const oA = assessSource(o, ctx.campaign, ctx.registry.participation);
              const inputSources = [s, o];
              let failingInput: { source: Source; assessment: SourceAssessment } | undefined;
              if (!sA.valid) failingInput = { source: s, assessment: sA };
              else if (!oA.valid) failingInput = { source: o, assessment: oA };

              return {
                source: s,
                relation: "match" as const,
                assessment: failingInput ? failingInput.assessment : sA,
                failingInput,
                inputSources,
                sourceValue: `${formatMoney(v.amount, s.value.currency)} per night with ${o.value.offerName} (${s.value.roomType})`,
                compareKey: `${s.value.amount}`,
              };
            }
          }
        }

        // Mismatch
        return {
          source: s,
          relation: "mismatch" as const,
          assessment: sA,
          inputSources: [s],
          sourceValue: `${formatMoney(base, s.value.currency)} per night (${s.value.roomType})`,
          compareKey: `${s.value.amount}`,
        };
      });
    }
    case "no_fee":
      return ofType(ctx, "fee")
        .filter((s) => s.value.kind !== "optional")
        .map((s) => ({
          source: s,
          relation: s.value.kind === "none" ? "match" : "mismatch",
          sourceValue:
            s.value.kind === "none"
              ? `No ${s.value.feeName}`
              : `Mandatory ${s.value.feeName}: ${formatMoney(s.value.amount, s.value.currency)} per ${s.value.per}`,
          compareKey: s.value.kind,
        }));
    case "percent": {
      if (v.upTo) {
        const offers = ofType(ctx, "offer").filter((s) => s.value.discountPercent);
        const refOffers = offers.filter((s) => refs.includes(s.id));
        const pool = refOffers.length ? refOffers : offers;
        const validOffers = pool.filter((s) => assessSource(s, ctx.campaign, ctx.registry.participation).valid);
        const maxPct = validOffers.length ? Math.max(...validOffers.map((s) => s.value.discountPercent!)) : undefined;
        const bestOffer = validOffers.find((s) => s.value.discountPercent === maxPct) ?? validOffers[0] ?? pool[0];
        const sA = bestOffer ? assessSource(bestOffer, ctx.campaign, ctx.registry.participation) : undefined;
        const ok = maxPct !== undefined && eq(v.value, maxPct);
        return [
          {
            source: bestOffer,
            relation: ok ? ("match" as const) : ("mismatch" as const),
            assessment: sA,
            inputSources: bestOffer ? [bestOffer] : [],
            sourceValue: maxPct !== undefined ? `Up to ${maxPct}% off (${bestOffer.value.offerName})` : "No valid offer",
            compareKey: `${v.value}`,
          },
        ];
      }

      if (v.bonusPoints) {
        // An elite earning bonus: checked against the tier the copy names, else against every tier.
        const elite = ofType(ctx, "loyalty_perk").filter((s) => s.value.kind === "elite_bonus" && s.value.percent);
        const sameTier = v.tier ? elite.filter((s) => s.value.tier?.toLowerCase() === v.tier!.toLowerCase()) : [];
        return (sameTier.length ? sameTier : elite).map((s) => ({
          source: s,
          relation: eq(s.value.percent!, v.value) ? "match" : "mismatch",
          sourceValue: `${s.value.tier} Elite members earn ${s.value.percent}% bonus points`,
          compareKey: `${s.value.percent}`,
        }));
      }
      const loyalty = ofType(ctx, "loyalty_perk").filter((s) => s.value.kind === "member_discount" && s.value.percent);
      const offers = ofType(ctx, "offer").filter((s) => s.value.discountPercent);
      let pool: Source[];
      if (v.member) pool = loyalty;
      else {
        const refOffers = offers.filter((s) => refs.includes(s.id));
        pool = refOffers.length ? refOffers : [...offers, ...loyalty];
      }
      return pool.map((s) => {
        const pct = s.claimType === "offer" ? s.value.discountPercent! : s.claimType === "loyalty_perk" ? s.value.percent! : 0;
        const name = s.claimType === "offer" ? s.value.offerName : s.claimType === "loyalty_perk" ? s.value.perkName : s.title;
        return {
          source: s,
          relation: eq(pct, v.value) ? "match" : "mismatch",
          sourceValue: `${pct}% off (${name})`,
          compareKey: `${pct}`,
        };
      });
    }
    case "multiplier":
      return preferRefs(
        ofType(ctx, "loyalty_perk").filter((s) => s.value.kind === "points_multiplier"),
        refs,
      ).map((s) => ({
        source: s,
        relation: eq(s.value.multiplier ?? 0, v.value) ? "match" : "mismatch",
        sourceValue: `${s.value.multiplier}X points (${s.value.perkName})`,
        compareKey: `${s.value.multiplier}`,
      }));
    case "points":
      return preferRefs(
        ofType(ctx, "loyalty_perk").filter((s) => s.value.kind === "bonus_points"),
        refs,
      ).map((s) => ({
        source: s,
        relation: eq(s.value.points ?? 0, v.value) ? "match" : "mismatch",
        sourceValue: `${(s.value.points ?? 0).toLocaleString("en-US")} bonus points (${s.value.perkName})`,
        compareKey: `${s.value.points}`,
      }));
    case "mechanic":
      return preferRefs(
        ofType(ctx, "offer").filter((s) => s.value.mechanic),
        refs,
      ).map((s) => ({
        source: s,
        relation: s.value.mechanic === v.value ? "match" : "mismatch",
        sourceValue: `${s.value.mechanic === "third_night_free" ? "Third night free" : "Two-for-one"} (${s.value.offerName})`,
        compareKey: s.value.mechanic,
      }));
    case "feature": {
      if (!v.featureId) return [];
      const fid = v.featureId;
      const label = featureById.get(fid)?.label ?? v.name;
      const out: Draft[] = [];
      // A fact sheet describes only its own hotel: another property's sheet says nothing about this one.
      // Related entries (E9): a general claim ("pool") is answered by any of its kinds (rooftop or indoor pool); a claim
      // about a kind ("rooftop pool") is also contradicted when the sheet says the hotel has none of the general feature.
      const { kinds, parent } = relatedFeatureIds(fid, ctx.registry.features);

      if (v.negated) {
        for (const s of ofType(ctx, "property_fact")) {
          if (s.scope.propertyIds.length && !s.scope.propertyIds.includes(ctx.campaign.propertyId)) continue;
          const related = s.value.amenities.filter(
            (a) => a.featureId === fid || kinds.includes(a.featureId) || (parent !== undefined && a.featureId === parent),
          );
          if (!related.length) continue;
          const hasAvailable = related.some((a) => a.available);
          const ok = !hasAvailable;
          const entryLabel = ctx.registry.features.find((f) => f.id === fid)?.label ?? label;
          out.push({
            source: s,
            relation: ok ? "match" : "mismatch",
            sourceValue: `${entryLabel}: ${hasAvailable ? "available" : "not available"}`,
            compareKey: `negated:${hasAvailable}`,
          });
        }
        return out;
      }

      const fits = (a: AmenityFact) => a.available && (!v.complimentary || a.complimentary);
      for (const s of ofType(ctx, "property_fact")) {
        if (s.scope.propertyIds.length && !s.scope.propertyIds.includes(ctx.campaign.propertyId)) continue;
        const related = s.value.amenities.filter(
          (a) => a.featureId === fid || kinds.includes(a.featureId) || (parent !== undefined && a.featureId === parent && !a.available),
        );
        if (!related.length) continue;
        const entry = related.find(fits) ?? related.find((a) => a.featureId === fid) ?? related[0];
        const ok = fits(entry);
        const entryLabel = ctx.registry.features.find((f) => f.id === entry.featureId)?.label ?? label;
        out.push({
          source: s,
          relation: ok ? "match" : "mismatch",
          sourceValue: `${entryLabel}: ${entry.available ? (entry.complimentary ? "available, complimentary" : "available, not complimentary") : "not available"} — ${entry.detail}`,
          compareKey: `${entry.available}:${entry.complimentary}`,
        });
      }
      // A perk claimed "for every guest" can't be backed by a members-only perk or a bookable offer.
      if (v.universal && v.complimentary) return out;
      for (const s of ofType(ctx, "loyalty_perk")) {
        if (s.value.featureId !== fid || s.value.kind === "property_exception") continue;
        // A tier-limited benefit ("Platinum Elite breakfast") backs only copy that names that tier or a higher one —
        // unless the campaign says who it goes to: then the benefit is a candidate and the audience eligibility check
        // decides (E10).
        if (s.value.tier && !tierCovers(v.tier, s.value.tier) && !ctx.campaign.audienceSegment) continue;
        out.push({ source: s, relation: "match", sourceValue: `${s.value.perkName} — ${s.value.conditions}` });
      }
      for (const s of ofType(ctx, "offer")) {
        if (!s.value.includes.includes(fid) || !namesOffer(ctx, refs, s.id)) continue;
        out.push({ source: s, relation: "match", sourceValue: `${s.value.offerName} includes ${label.toLowerCase()}` });
      }
      for (const s of exceptionSubstitutes(ctx, fid, v.tier)) {
        out.push({ source: s, relation: "match", sourceValue: `${s.value.exception!.substitute.description} (approved exception)` });
      }
      return out;
    }
    case "date_range": {
      const claimed = v;
      const windowOf = (s: Source): DateWindow | undefined => (claimed.role === "booking" ? s.bookingWindow : s.stayWindow);
      const datable = ctx.registry.sources.filter(
        (s) => (s.claimType === "offer" || s.claimType === "loyalty_perk" || s.claimType === "rate") && windowOf(s),
      );
      let pool = datable.filter((s) => refs.includes(s.id));
      const inSentence = ctx.sentenceSources?.get(claim.sentenceId) ?? [];
      if (!pool.length) pool = datable.filter((s) => inSentence.includes(s.id));
      if (!pool.length) pool = datable.filter((s) => emailRefs(ctx).includes(s.id));
      if (!pool.length) pool = datable.filter((s) => s.claimType === "rate" || s.claimType === "offer");
      return pool.map((s) => {
        const w = windowOf(s)!;
        const claimStart = claimed.start ?? claimed.end;
        const claimEnd = claimed.end;
        const withinWindow =
          claimed.start === null
            ? w.start <= claimed.end && claimed.end <= w.end
            : claimed.start <= claimed.end && windowContains(w, { start: claimed.start, end: claimed.end });

        let blackoutOverlap: DateWindow | undefined;
        if (claimed.role === "stay" && s.claimType === "offer" && s.value.conditions?.blackout?.length) {
          blackoutOverlap = s.value.conditions.blackout.find(
            (bo) => bo.start <= claimStart && claimEnd <= bo.end,
          );
        }

        const matches = withinWindow && !blackoutOverlap;
        const boList = s.claimType === "offer" ? (s.value.conditions?.blackout ?? []) : [];
        return {
          source: s,
          relation: matches ? ("match" as const) : ("mismatch" as const),
          sourceValue: blackoutOverlap
            ? `Blackout dates: ${boList.map(formatApprovedWindow).join(", ")}`
            : `${claimed.role === "booking" ? "Book" : "Stay"} ${formatWindow(w)} (${s.title})`,
          compareKey: `${w.start}/${w.end}`,
          blackoutOverlap,
        };
      });
    }
    case "offer_ref":
      return ctx.registry.sources
        .filter((s) => refs.includes(s.id))
        .map((s) => ({ source: s, relation: "match", sourceValue: s.title }));
    case "brand_term":
      if (v.entity?.kind === "property") {
        // Another hotel's name: that hotel's own fact sheet is the record, and it is out of scope for this campaign.
        const other = ctx.registry.properties.find((p) => p.id === v.entity!.id);
        const here = ctx.registry.properties.find((p) => p.id === ctx.campaign.propertyId);
        return ofType(ctx, "property_fact")
          .filter((s) => s.scope.propertyIds?.length === 1 && s.scope.propertyIds[0] === v.entity!.id)
          .map((s) => ({
            source: s,
            relation: "match" as const,
            sourceValue: `"${v.term}" is another hotel${other ? ` (${ctx.registry.brands.find((b) => b.id === other.brandId)?.name ?? other.brandId})` : ""}; this campaign is for ${here?.name ?? ctx.campaign.propertyId}`,
          }));
      }
      if (v.entity?.kind === "brand") {
        // Another brand's name: that brand's naming rule says the name is exclusive to it.
        const brand = ctx.registry.brands.find((b) => b.id === v.entity!.id);
        return ofType(ctx, "brand_rule")
          .filter((s) => s.value.ruleKind === "exclusive_terms" && s.value.exclusiveTo === v.entity!.id)
          .map((s) => ({
            source: s,
            relation: "mismatch" as const,
            sourceValue: `"${v.term}" is the name of ${brand?.name ?? v.entity!.id}, another brand`,
          }));
      }
      return ofType(ctx, "brand_rule")
        .filter(
          (s) =>
            s.value.ruleKind === "exclusive_terms" &&
            s.value.terms.some((t) => t.toLowerCase() === v.term.toLowerCase()),
        )
        .map((s) => {
          const exclusiveTo = s.value.ruleKind === "exclusive_terms" ? s.value.exclusiveTo : undefined;
          return {
            source: s,
            relation: exclusiveTo === ctx.campaign.brandId ? "match" : "mismatch",
            sourceValue: `"${v.term}" is exclusive to ${ctx.registry.brands.find((b) => b.id === exclusiveTo)?.name ?? exclusiveTo}`,
          };
        });
    case "retired_term": {
      const term = v.term.toLowerCase();
      return ofType(ctx, "brand_rule")
        .filter((s) => s.value.ruleKind === "retired_terms" && s.value.terms.some((t) => t.term.toLowerCase() === term))
        .map((s) => ({ source: s, relation: "mismatch" as const, sourceValue: `"${v.term}" is no longer in use; the approved name is "${v.replacement}"` }));
    }
    case "partner_mark": {
      if (v.markKind === "protected_mark" || v.markKind === "affiliation") {
        // Judged before candidate matching: regional legal rules (Precedence 0)
        return [];
      }
      if (v.markKind === "brand") {
        const mark = ofType(ctx, "partner_mark").find((s) =>
          s.value.kind === "protected_mark" &&
          (refs.includes(s.id) || s.value.mark.toLowerCase() === v.name.toLowerCase()),
        );
        return ofType(ctx, "partner_mark")
          .filter((s) => s.value.kind === "partner_agreement" &&
            ((mark && s.value.coversMarkIds.includes(mark.id)) ||
              ((s.value.partner.toLowerCase() === v.name.toLowerCase() ||
                s.value.aliases.some((alias) => alias.toLowerCase() === v.name.toLowerCase())) &&
                s.value.permittedUses.includes("name"))))
          .map((s) => ({ source: s, relation: "match" as const, sourceValue: s.value.kind === "partner_agreement" ? s.value.approvedCopy : s.title }));
      }
      const name = (v.partner ?? v.name).toLowerCase();
      const agreements = ofType(ctx, "partner_mark").filter(
        (s): s is SourceOf<"partner_mark"> =>
          s.value.kind === "partner_agreement" &&
          (refs.includes(s.id) ||
            s.value.partner.toLowerCase() === name ||
            s.value.aliases.some((a) => a.toLowerCase() === name) ||
            s.matchTerms.some((t) => t.toLowerCase() === name || claim.text.toLowerCase().includes(t.toLowerCase())) ||
            claim.text.toLowerCase().includes(s.value.approvedCopy.toLowerCase())),
      );
      return agreements.map((s) => {
        const val = s.value as PartnerAgreementValue;
        const stated = claim.text.toLowerCase().trim();
        const bareName = [val.partner, ...val.aliases, ...s.matchTerms]
          .some((term) => term.toLowerCase() === stated);
        const matchesApproved =
          stated.includes(val.approvedCopy.toLowerCase()) ||
          plainWords(stated).includes(plainWords(val.approvedCopy)) ||
          (bareName && val.permittedUses.includes("name"));
        return {
          source: s,
          relation: matchesApproved ? ("match" as const) : ("mismatch" as const),
          sourceValue: val.approvedCopy,
          compareKey: val.partner,
        };
      });
    }
    case "stay_days": {
      const linked = ofType(ctx, "offer").filter((s) => refs.includes(s.id));
      return linked
        .filter((s) => s.value.conditions?.stayNights || s.value.conditions?.arrivalDays)
        .map((s) => {
          const cond = s.value.conditions!;
          let match = false;
          if (cond.stayNights) {
            match = v.days.every((d) => cond.stayNights!.includes(d));
          } else if (cond.arrivalDays) {
            match = v.days.every((d) => cond.arrivalDays!.includes(d));
          }
          return {
            source: s,
            relation: match ? ("match" as const) : ("mismatch" as const),
            sourceValue: s.value.terms,
            compareKey: cond.stayNights ? cond.stayNights.join(",") : cond.arrivalDays?.join(","),
          };
        });
    }
    case "min_stay": {
      const linked = ofType(ctx, "offer").filter((s) => refs.includes(s.id));
      return linked.map((s) => {
        const minNights = s.value.minNights ?? 1;
        const match = v.nights === minNights;
        return {
          source: s,
          relation: match ? ("match" as const) : ("mismatch" as const),
          sourceValue: s.value.terms,
          compareKey: String(minNights),
        };
      });
    }
    case "blackout": {
      const linked = ofType(ctx, "offer").filter((s) => refs.includes(s.id));
      return linked
        .filter((s) => s.value.conditions?.blackout !== undefined)
        .map((s) => {
          const bo = s.value.conditions!.blackout!;
          let match = false;
          if (v.none) {
            match = bo.length === 0;
          } else if (v.dates && bo.length > 0) {
            match = v.dates.every((d) => bo.some((b) => b.start === d.start && b.end === d.end));
          } else if (!v.none && bo.length > 0) {
            match = true;
          }
          return {
            source: s,
            relation: match ? ("match" as const) : ("mismatch" as const),
            sourceValue: s.value.terms,
            compareKey: bo.map((w) => `${w.start}:${w.end}`).join(",") || "none",
          };
        });
    }
    case "refund": {
      const linked = ofType(ctx, "offer").filter((s) => refs.includes(s.id));
      return linked
        .filter((s) => s.value.conditions?.refundable !== undefined)
        .map((s) => {
          const ref = s.value.conditions!.refundable!;
          const match = v.refundable === ref;
          return {
            source: s,
            relation: match ? ("match" as const) : ("mismatch" as const),
            sourceValue: s.value.terms,
            compareKey: String(ref),
          };
        });
    }
    case "advance_purchase": {
      const linked = ofType(ctx, "offer").filter((s) => refs.includes(s.id));
      return linked
        .filter((s) => s.value.conditions?.advancePurchaseDays !== undefined)
        .map((s) => {
          const adv = s.value.conditions!.advancePurchaseDays!;
          const match = v.days === adv;
          return {
            source: s,
            relation: match ? ("match" as const) : ("mismatch" as const),
            sourceValue: s.value.terms,
            compareKey: String(adv),
          };
        });
    }
    case "tax_statement": {
      const propertyId = ctx.campaign.propertyId;
      const factSheets = ofType(ctx, "property_fact").filter(
        (s) => s.scope.propertyIds.length === 0 || s.scope.propertyIds.includes(propertyId),
      );
      const factSheet = factSheets.find((s) => s.value.pricing !== undefined);
      if (!factSheet || !factSheet.value.pricing) return [];
      const p = factSheet.value.pricing;

      if (v.taxType === "vat") {
        if (p.vatIncluded === undefined) return [];
        const match = v.included === p.vatIncluded;
        return [
          {
            source: factSheet,
            relation: match ? ("match" as const) : ("mismatch" as const),
            sourceValue: p.approvedPhrase,
            compareKey: String(p.vatIncluded),
          },
        ];
      }

      const match = v.included === p.taxesIncluded;
      return [
        {
          source: factSheet,
          relation: match ? ("match" as const) : ("mismatch" as const),
          sourceValue: p.approvedPhrase,
          compareKey: String(p.taxesIncluded),
        },
      ];
    }
    case "location": {
      const propertyId = ctx.campaign.propertyId;
      const factSheets = ofType(ctx, "property_fact").filter(
        (s) => s.scope.propertyIds.length === 0 || s.scope.propertyIds.includes(propertyId),
      );
      const factSheet = factSheets.find((s) => s.value.location && s.value.location.length > 0);
      if (!factSheet || !factSheet.value.location) return [];

      const locEntries = factSheet.value.location;
      const claimPlace = placeKey(v.place);
      const entry = locEntries.find((e) => {
        const ePlace = placeKey(e.place);
        if (ePlace === claimPlace || ePlace.includes(claimPlace) || claimPlace.includes(ePlace)) return true;
        return e.aliases.some((a) => {
          const aPlace = placeKey(a);
          return aPlace === claimPlace || aPlace.includes(claimPlace) || claimPlace.includes(aPlace);
        });
      });

      if (!entry) return [];

      let recordedMinutes: number | undefined;
      if (v.mode === "walk") recordedMinutes = entry.walkMinutes;
      else if (v.mode === "drive") recordedMinutes = entry.driveMinutes;
      else {
        const times = [entry.walkMinutes, entry.driveMinutes].filter((x): x is number => x !== undefined);
        recordedMinutes = times.length ? Math.min(...times) : undefined;
      }

      if (recordedMinutes === undefined) return [];

      const claimedMinutes = v.minutes ?? 0;
      const match = claimedMinutes >= recordedMinutes;
      const modeStr = v.mode === "walk" ? "walk" : v.mode === "drive" ? "drive" : "distance";

      return [
        {
          source: factSheet,
          relation: match ? ("match" as const) : ("mismatch" as const),
          sourceValue: `${entry.place}: ${recordedMinutes} minutes (${modeStr})`,
          compareKey: String(recordedMinutes),
        },
      ];
    }
    case "renovation": {
      const propertyId = ctx.campaign.propertyId;
      const factSheets = ofType(ctx, "property_fact").filter(
        (s) => s.scope.propertyIds.length === 0 || s.scope.propertyIds.includes(propertyId),
      );
      const factSheet = factSheets.find((s) => s.value.renovation !== undefined);
      if (!factSheet || !factSheet.value.renovation) return [];

      const ren = factSheet.value.renovation;
      const brand = ctx.registry.brands.find((b) => b.id === ctx.campaign.brandId);
      const limitMonths = brand?.claimPolicies?.renovationClaimMonths ?? 24;

      const sendDate = ctx.campaign.sendDate;
      const [sy, sm, sd] = sendDate.split("-").map(Number);
      const [ry, rm, rd] = ren.completedOn.split("-").map(Number);
      const monthsDiff = (sy - ry) * 12 + (sm - rm) + (sd >= rd ? 0 : -0.5);

      // "Renovated last year" / "this spring" also names the year the work was finished.
      const yearOk = !v.relativeYear || ry === (v.relativeYear === "last" ? sy - 1 : sy);
      const match = monthsDiff >= 0 && monthsDiff <= limitMonths && yearOk;

      return [
        {
          source: factSheet,
          relation: match ? ("match" as const) : ("mismatch" as const),
          sourceValue: `Renovation completed ${ren.completedOn} (${ren.scope})`,
          compareKey: ren.completedOn,
        },
      ];
    }
    case "urgency": {
      if (v.scarcity) return [];

      const sentenceOffers = ofType(ctx, "offer").filter((s) => refs.includes(s.id));
      const emailOffers = ofType(ctx, "offer").filter((s) => emailRefs(ctx).includes(s.id));
      const sentenceRates = ofType(ctx, "rate").filter((s) => refs.includes(s.id));

      let deal: SourceOf<"offer"> | SourceOf<"rate"> | undefined;
      if (sentenceOffers.length > 0) deal = sentenceOffers[0];
      else if (emailOffers.length === 1) deal = emailOffers[0];
      else if (sentenceRates.length > 0) deal = sentenceRates[0];

      if (!deal) return [];

      const dealWindow = deal.bookingWindow ?? deal.publishWindow;
      let effectiveEnd: string | null = v.end;
      if (v.days !== undefined) effectiveEnd = addDays(ctx.campaign.sendDate, v.days);
      else if (v.hours !== undefined) effectiveEnd = addDays(ctx.campaign.sendDate, Math.ceil(v.hours / 24));
      else if (v.weekday !== undefined) effectiveEnd = nextWeekdayOnOrAfter(ctx.campaign.sendDate, v.weekday);
      else if (v.relative === "today" || v.relative === "tonight") effectiveEnd = ctx.campaign.sendDate;
      else if (v.relative === "tomorrow") effectiveEnd = addDays(ctx.campaign.sendDate, 1);
      else if (v.relative === "weekend" || v.relative === "week") effectiveEnd = nextWeekdayOnOrAfter(ctx.campaign.sendDate, "sun");
      else if (v.relative === "unresolvable") effectiveEnd = null;

      let match = false;
      if (effectiveEnd !== null) {
        const limit = addDays(effectiveEnd, 1);
        match = dealWindow.end <= limit;
      } else {
        const sevenDays = addDays(ctx.campaign.sendDate, 7);
        match = dealWindow.end <= sevenDays;
      }

      return [
        {
          source: deal,
          relation: match ? ("match" as const) : ("mismatch" as const),
          sourceValue: `Booking through ${formatDate(dealWindow.end)} (${deal.title})`,
          compareKey: dealWindow.end,
        },
      ];
    }
    case "restricted_phrase":
    case "link":
    case "placeholder":
    case "merge_field":
      // Judged before candidate matching: legal rules, the link repository, or "the drafter found no source".
      return [];
  }
}
