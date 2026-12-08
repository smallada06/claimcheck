import { tierCovers } from "@/data/lexicon";
import type { AudienceSegment, Claim, Source } from "@/lib/domain/schemas";

/**
 * Audience eligibility (E10, S10): a perk backed by a members-only or tier-limited loyalty benefit may be promised only
 * to people entitled to it. Pure functions; the verifier applies them only when the campaign sets an audience segment.
 */

/** Who a source's benefit is for, if it is limited: its `eligibility`, else a tier gate implied by `tier`. */
export function requiredAudience(s: Source): AudienceSegment | undefined {
  if (s.claimType !== "loyalty_perk") return undefined;
  const e = s.value.eligibility ?? (s.value.tier ? ({ kind: "min_tier", minTier: s.value.tier } as AudienceSegment) : undefined);
  return e && e.kind !== "all_guests" ? e : undefined;
}

/** Claim values that promise a benefit someone receives (names, dates and links don't). */
export function promisesBenefit(claim: Claim): boolean {
  const v = claim.value;
  return v.kind === "feature" || v.kind === "percent" || v.kind === "multiplier" || v.kind === "points" || (v.kind === "money" && v.role === "credit");
}

export type EligibleVia = "sentence" | "segment";

/**
 * Is a claim backed by a benefit limited to `required` eligible? (a) its sentence states the qualifier — a tier at or
 * above the benefit's tier, or for a members-only benefit "members" or any tier; or (b) the segment guarantees it.
 */
export function eligibleVia(claim: Claim, required: AudienceSegment, segment: AudienceSegment): EligibleVia | null {
  const mention = claim.audienceMention;
  const v = claim.value;
  const statedTier = mention?.tier ?? ("tier" in v ? v.tier : undefined);
  if (required.kind === "members") {
    if (mention?.members || statedTier) return "sentence";
    return segment.kind === "members" || segment.kind === "min_tier" ? "segment" : null;
  }
  const minTier = required.minTier!;
  if (tierCovers(statedTier, minTier)) return "sentence";
  return segment.kind === "min_tier" && tierCovers(segment.minTier, minTier) ? "segment" : null;
}

/** Plain-language description of an audience ("Gold Elite members and above", "Marriott Bonvoy members", "all guests"). */
export function describeAudience(a: AudienceSegment): string {
  if (a.kind === "all_guests") return "all guests";
  if (a.kind === "members") return "Marriott Bonvoy members";
  return `${a.minTier} Elite members and above`;
}
