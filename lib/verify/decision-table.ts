import type { ReasonCode, Verdict } from "@/lib/domain/schemas";

/**
 * Facts about one claim, computed by the verifier. The decision table below turns them into a verdict.
 * Keeping this a pure function over booleans makes every row independently testable.
 */
export interface DecisionFlags {
  /** Claim triggers a legal rule for the campaign's region (unsubstantiated superlative/guarantee, EU comparison). */
  legalRule: boolean;
  /** Price shown for a property with a mandatory fee, without the total price including that fee. */
  feeDisclosure: boolean;
  /** A link points to another brand's domain or a domain that is not approved at all. */
  unapprovedLink: boolean;
  /** Two or more approved, in-scope, date-valid sources disagree on the value. */
  sourceConflict: boolean;
  /** The claim promises an entitlement that an approved, active property exception replaces. */
  exceptionActive: boolean;
  /**
   * The perk is backed only by a members-only or tier-limited benefit, and neither the claim's sentence nor the
   * campaign's audience segment limits it to people entitled to it (E10). Only set when a segment is given.
   */
  audienceNotEligible: boolean;
  /** An approved, in-scope, date-valid source contradicts the claim. */
  contradictsSource: boolean;
  /** Matching source exists but is retired or its windows ended before the campaign dates. */
  expired: boolean;
  /** Matching source exists but is draft, or its windows start after the campaign dates. */
  notYetValid: boolean;
  /** Matching source is an enterprise campaign this hotel did not opt into. */
  notParticipating: boolean;
  /** Matching source exists but is out of scope (other property / region / brand). */
  outOfScope: boolean;
  /** Campaign dates only partially covered by the source's windows. */
  partialCoverage: boolean;
  /**
   * Every source that would back a PASS is older than its data's freshness limit on the send date (E12; records a
   * person re-attests — system-fed records are judged by the pre-send gate).
   */
  staleSource: boolean;
  /** A link on an approved domain that is not in the link repository. */
  linkNotRegistered: boolean;
  /** The draft still contains a [NEEDS SOURCE: …] placeholder. */
  unresolvedPlaceholder: boolean;
  /** No source of this claim type mentions it at all. */
  noSource: boolean;
  /** Approved, in scope, all windows cover campaign dates, and the value matches. */
  verified: boolean;
}

export type RuleGroup = "legal" | "conflict" | "gap" | "pass";

export interface DecisionRow {
  rule: number;
  flag: keyof DecisionFlags;
  result: Verdict;
  reasonCode: ReasonCode;
  /** Legal rows come first and override everything (F11); then conflicts/contradictions; then information gaps. */
  group: RuleGroup;
  condition: string;
}

/** Evaluated in order; first match wins. */
export const DECISION_TABLE: readonly DecisionRow[] = [
  { rule: 1, flag: "legalRule", result: "ESCALATE", reasonCode: "LEGAL_RULE", group: "legal", condition: "Claim triggers a legal rule in the campaign region's rule set (e.g., unsubstantiated superlative or guarantee; any guarantee or comparison in the EU)" },
  { rule: 2, flag: "feeDisclosure", result: "ESCALATE", reasonCode: "FEE_DISCLOSURE", group: "legal", condition: "Price shown for a property with a mandatory fee, and the email does not state the total price including that fee (US FTC fee rule)" },
  { rule: 3, flag: "unapprovedLink", result: "ESCALATE", reasonCode: "UNAPPROVED_LINK", group: "conflict", condition: "A link points to another brand's domain or to a domain that is not approved" },
  { rule: 4, flag: "sourceConflict", result: "ESCALATE", reasonCode: "SOURCE_CONFLICT", group: "conflict", condition: "Two or more approved, in-scope, date-valid sources disagree on the value" },
  { rule: 5, flag: "exceptionActive", result: "ESCALATE", reasonCode: "EXCEPTION_ACTIVE", group: "conflict", condition: "The claim promises a standard entitlement that an approved, in-date property exception replaces" },
  { rule: 6, flag: "audienceNotEligible", result: "ESCALATE", reasonCode: "AUDIENCE_NOT_ELIGIBLE", group: "conflict", condition: "A perk backed only by a members-only or tier-limited benefit is promised to an audience that isn't entitled to it: neither its sentence nor the campaign's audience segment limits it to eligible members" },
  { rule: 7, flag: "contradictsSource", result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE", group: "conflict", condition: "An approved, in-scope, date-valid source contradicts the claim" },
  { rule: 8, flag: "expired", result: "CLARIFY", reasonCode: "EXPIRED", group: "gap", condition: "Matching source exists but is retired or its windows ended before the send/booking/stay dates" },
  { rule: 9, flag: "notYetValid", result: "CLARIFY", reasonCode: "NOT_YET_VALID", group: "gap", condition: "Matching source exists but is draft, or its windows start after the campaign dates" },
  { rule: 10, flag: "notParticipating", result: "CLARIFY", reasonCode: "NOT_PARTICIPATING", group: "gap", condition: "The offer belongs to an enterprise campaign this hotel did not opt into" },
  { rule: 11, flag: "outOfScope", result: "CLARIFY", reasonCode: "OUT_OF_SCOPE", group: "gap", condition: "Matching source exists but is out of scope (other property / region / brand)" },
  { rule: 12, flag: "partialCoverage", result: "CLARIFY", reasonCode: "PARTIAL_COVERAGE", group: "gap", condition: "Campaign dates only partially covered by the source's windows" },
  { rule: 13, flag: "staleSource", result: "CLARIFY", reasonCode: "STALE_SOURCE", group: "gap", condition: "The source that would back a PASS was last verified longer ago than its data's freshness limit allows on the send date" },
  { rule: 14, flag: "linkNotRegistered", result: "CLARIFY", reasonCode: "LINK_NOT_REGISTERED", group: "gap", condition: "A link on an approved domain that is not in the link repository" },
  { rule: 15, flag: "unresolvedPlaceholder", result: "CLARIFY", reasonCode: "UNRESOLVED_PLACEHOLDER", group: "gap", condition: "The draft still contains a [NEEDS SOURCE: …] placeholder the drafter could not fill" },
  { rule: 16, flag: "noSource", result: "CLARIFY", reasonCode: "NO_SOURCE", group: "gap", condition: "No source of this claim type mentions it at all" },
  { rule: 17, flag: "verified", result: "PASS", reasonCode: "VERIFIED", group: "pass", condition: "Approved, in scope, all windows cover campaign dates, value matches" },
];

export interface Decision {
  result: Verdict;
  reasonCode: ReasonCode;
  rule: number;
}

/** The decision table as a pure function. If no flag is set, the claim has no usable source → CLARIFY / NO_SOURCE. */
export function decide(flags: DecisionFlags): Decision {
  for (const row of DECISION_TABLE) {
    if (flags[row.flag]) return { result: row.result, reasonCode: row.reasonCode, rule: row.rule };
  }
  const fallback = DECISION_TABLE.find((r) => r.reasonCode === "NO_SOURCE")!;
  return { result: fallback.result, reasonCode: fallback.reasonCode, rule: fallback.rule };
}

export const NO_FLAGS: DecisionFlags = {
  legalRule: false,
  feeDisclosure: false,
  unapprovedLink: false,
  sourceConflict: false,
  exceptionActive: false,
  audienceNotEligible: false,
  contradictsSource: false,
  expired: false,
  notYetValid: false,
  notParticipating: false,
  outOfScope: false,
  partialCoverage: false,
  staleSource: false,
  linkNotRegistered: false,
  unresolvedPlaceholder: false,
  noSource: false,
  verified: false,
};
