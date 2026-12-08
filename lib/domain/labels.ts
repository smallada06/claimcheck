import type { ClaimType, LinkProvenance, ReasonCode, Verdict } from "./schemas";

export const CLAIM_TYPE_LABEL: Record<ClaimType, string> = {
  rate: "Rate",
  fee: "Fee",
  offer: "Offer",
  loyalty_perk: "Loyalty perk",
  property_fact: "Property fact",
  brand_rule: "Brand rule",
  legal_rule: "Legal",
  link: "Link",
  partner_mark: "Partner & third-party marks",
};

export const VERDICT_LABEL: Record<Verdict, string> = {
  PASS: "Pass",
  CLARIFY: "Clarify",
  ESCALATE: "Escalate",
};

export const REASON_LABEL: Record<ReasonCode, string> = {
  LEGAL_RULE: "Legal rule applies",
  FEE_DISCLOSURE: "Total price with mandatory fee not shown",
  UNAPPROVED_LINK: "Link to an unapproved or other-brand domain",
  SOURCE_CONFLICT: "Approved sources conflict",
  EXCEPTION_ACTIVE: "Replaced by an approved property exception",
  AUDIENCE_NOT_ELIGIBLE: "Perk promised to an audience that isn't eligible",
  CONTRADICTS_SOURCE: "Contradicts an approved source",
  EXPIRED: "Source expired or retired",
  NOT_YET_VALID: "Source not yet valid",
  NOT_PARTICIPATING: "Hotel did not opt into this campaign",
  OUT_OF_SCOPE: "Source out of scope",
  PARTIAL_COVERAGE: "Dates only partially covered",
  STALE_SOURCE: "Source too old to rely on at send",
  LINK_NOT_REGISTERED: "Link not in the approved repository",
  UNRESOLVED_PLACEHOLDER: "Unresolved [NEEDS SOURCE] placeholder",
  NO_SOURCE: "No source found",
  VERIFIED: "Verified",
};

/** How a verdict reached through source linking (lib/link) is labelled wherever it is shown: claim card, audit record, print. */
export function linkLabel(link: Pick<LinkProvenance, "outcome">): string {
  return link.outcome === "closest_record" ? "Closest record proposed by AI reading" : "Source proposed by AI reading";
}
