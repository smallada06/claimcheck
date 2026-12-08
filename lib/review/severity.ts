import type { AudienceSegment, Claim, ReasonCode, Source, Verdict } from "@/lib/domain/schemas";

export const RECALL_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type RecallSeverity = (typeof RECALL_SEVERITIES)[number];

/** A 10% discrepancy raises severity by one tier; a 25% discrepancy raises it by two. */
export const MAGNITUDE_BUMP_ONE = 0.10;
export const MAGNITUDE_BUMP_TWO = 0.25;
export const HIGH_VALUE_TIERS = ["Platinum", "Titanium", "Ambassador"] as const;

const HIGH_REASON_CODES: ReadonlySet<ReasonCode> = new Set(["LEGAL_RULE", "FEE_DISCLOSURE", "AUDIENCE_NOT_ELIGIBLE", "CONTRADICTS_SOURCE", "SOURCE_CONFLICT", "EXCEPTION_ACTIVE"]);
const MEDIUM_REASON_CODES: ReadonlySet<ReasonCode> = new Set(["EXPIRED", "NOT_YET_VALID", "NOT_PARTICIPATING", "OUT_OF_SCOPE", "UNAPPROVED_LINK"]);

/**
 * SAMPLE recall triage, independent of the verifier: PASS is low; CLARIFY is low except medium for a medium/high-risk
 * reason; ESCALATE is high for legal, eligibility and source contradiction, medium otherwise. A known numeric price,
 * discount, multiplier or points discrepancy of at least 10% / 25% of the approved promise adds one / two tiers.
 * Campaigns limited to Platinum, Titanium or Ambassador add one tier. The result is capped at critical. Missing or zero
 * approved numbers do not add a magnitude bump. This prioritizes human review; it never changes a verdict.
 */
export function recallSeverity(input: {
  result: Verdict;
  reasonCode: ReasonCode;
  audienceSegment?: AudienceSegment;
  approvedValue?: number;
  newValue?: number;
}): RecallSeverity {
  let rank = input.result === "PASS" ? 0 : input.result === "CLARIFY" ? (HIGH_REASON_CODES.has(input.reasonCode) || MEDIUM_REASON_CODES.has(input.reasonCode) ? 1 : 0) : HIGH_REASON_CODES.has(input.reasonCode) ? 2 : 1;
  if (input.result !== "PASS" && input.approvedValue !== undefined && input.newValue !== undefined && input.approvedValue > 0 && Number.isFinite(input.newValue)) {
    const share = Math.abs(input.newValue - input.approvedValue) / input.approvedValue;
    rank += share >= MAGNITUDE_BUMP_TWO ? 2 : share >= MAGNITUDE_BUMP_ONE ? 1 : 0;
  }
  if (input.result !== "PASS" && input.audienceSegment?.kind === "min_tier" && HIGH_VALUE_TIERS.includes(input.audienceSegment.minTier as (typeof HIGH_VALUE_TIERS)[number])) rank += 1;
  return RECALL_SEVERITIES[Math.min(rank, RECALL_SEVERITIES.length - 1)];
}

/** Numeric promise in the approved email, paired only with the same kind of numeric registry value. */
export function numericPromise(claim: Claim, source: Source): { approvedValue: number; newValue: number } | null {
  const v = claim.value;
  if (v.kind === "money") {
    if (source.claimType === "rate" && v.role === "rate" && v.currency === source.value.currency && v.per === "night" && (!v.roomType || v.roomType === source.value.roomType)) return { approvedValue: v.amount, newValue: source.value.amount };
    if (source.claimType === "fee" && v.role === "fee" && v.currency === source.value.currency && v.per === source.value.per && (!v.feeName || v.feeName === source.value.feeName)) return { approvedValue: v.amount, newValue: source.value.amount };
    if (source.claimType === "offer" && v.role === "package" && source.value.packagePrice && v.currency === source.value.packagePrice.currency) return { approvedValue: v.amount, newValue: source.value.packagePrice.amount };
  }
  if (v.kind === "percent") {
    if (source.claimType === "offer" && source.value.discountPercent !== undefined && !v.bonusPoints) return { approvedValue: v.value, newValue: source.value.discountPercent };
    if (source.claimType === "loyalty_perk" && source.value.percent !== undefined) return { approvedValue: v.value, newValue: source.value.percent };
  }
  if (source.claimType === "loyalty_perk") {
    if (v.kind === "points" && source.value.points !== undefined) return { approvedValue: v.value, newValue: source.value.points };
    if (v.kind === "multiplier" && source.value.multiplier !== undefined) return { approvedValue: v.value, newValue: source.value.multiplier };
  }
  return null;
}
