import type { Claim, ClaimType, Source } from "@/lib/domain/schemas";

/**
 * Content authority map (sponsor feedback F8, Sep 25). Instead of one fixed ranking of sources, each content category
 * has its own authority: who has the final word, and what may modify it. The verifier asks `authorityFor(categoryOf(claim))`
 * for every claim; the map is also shown as a table on /how-it-works and in the SME briefing pack. Legal sits on top of
 * every claim; the other categories are peers, because each claim falls into exactly one of them.
 */
export type ContentCategory = "legal" | "brand" | "loyalty" | "enterprise_campaign" | "rates_fees" | "property_offers" | "amenities_facts" | "links" | "partner_marks";

export type AuthorityLevel = "region" | "brand" | "enterprise" | "property" | "link_repository";

export interface AuthorityRule {
  category: ContentCategory;
  /** Content category as people say it. */
  label: string;
  authority: AuthorityLevel;
  authorityLabel: string;
  /** How authority flows. */
  direction: string;
  /** Inventory entries whose records may back this content. */
  backedBy: string[];
  /** The only ways a property may change it (inventory entries). */
  modifiedBy: string[];
  /**
   * Display order. Only 0 (legal) affects evaluation: it is checked first on every claim and overrides everything.
   * Every other claim belongs to exactly one category (`categoryOf`), so the remaining rows never compete.
   */
  precedence: number;
  /** One-sentence rule, shown in the UI. */
  rule: string;
}

export const AUTHORITY_MAP: readonly AuthorityRule[] = [
  {
    category: "legal",
    label: "Legal and regulatory claims",
    authority: "region",
    authorityLabel: "Region",
    direction: "Overrides everything",
    backedBy: ["INV-LEGAL", "INV-SUBST"],
    modifiedBy: [],
    precedence: 0,
    rule: "The campaign's region tag (US, EU) selects the legal rule set. Legal rules are evaluated first; if one applies, it decides the result whatever any other source says.",
  },
  {
    category: "brand",
    label: "Brand voice, naming and IP",
    authority: "brand",
    authorityLabel: "Brand",
    direction: "Top-down",
    backedBy: ["INV-VOICE", "INV-BRAND-ASSETS", "INV-PAST-EMAILS"],
    modifiedBy: [],
    precedence: 1,
    rule: "Set by the brand for every hotel of that brand. A property cannot use another brand's vocabulary or recreate logos.",
  },
  {
    category: "loyalty",
    label: "Loyalty entitlements",
    authority: "enterprise",
    authorityLabel: "Enterprise (Marriott Bonvoy terms)",
    direction: "Top-down, with approved exceptions",
    backedBy: ["INV-LOYALTY"],
    modifiedBy: ["INV-EXCEPTIONS"],
    precedence: 2,
    rule: "Marriott Bonvoy terms apply everywhere. A hotel may deviate only through an approved, in-date entry in the property exception register.",
  },
  {
    category: "enterprise_campaign",
    label: "Enterprise campaign offers",
    authority: "enterprise",
    authorityLabel: "Enterprise campaign + property opt-in",
    direction: "Both must agree",
    backedBy: ["INV-CAMPAIGN-CAL"],
    modifiedBy: ["INV-OPTINS"],
    precedence: 3,
    rule: "The enterprise campaign defines the offer; it may be advertised at a hotel only if that hotel opted in.",
  },
  {
    category: "rates_fees",
    label: "Rates and fees",
    authority: "property",
    authorityLabel: "Property",
    direction: "Bottom-up",
    backedBy: ["INV-RATES"],
    modifiedBy: [],
    precedence: 4,
    rule: "Only this hotel's rate and fee table counts — another property's rate, or last month's, never backs a price.",
  },
  {
    category: "property_offers",
    label: "Property offers and packages",
    authority: "property",
    authorityLabel: "Property",
    direction: "Bottom-up",
    backedBy: ["INV-PROMOS"],
    modifiedBy: [],
    precedence: 5,
    rule: "Packages, discounts and their dates come from this hotel's approved offer records.",
  },
  {
    category: "amenities_facts",
    label: "Amenities and hotel facts",
    authority: "property",
    authorityLabel: "Property",
    direction: "Bottom-up",
    backedBy: ["INV-FACTS", "INV-PROMOS"],
    modifiedBy: [],
    precedence: 6,
    rule: "The hotel's fact sheet says what exists and what is complimentary; an approved offer may add a perk for the guests who book it.",
  },
  {
    category: "links",
    label: "Links",
    authority: "link_repository",
    authorityLabel: "Link repository",
    direction: "Registered links only",
    backedBy: ["INV-LINKS"],
    modifiedBy: [],
    precedence: 7,
    rule: "Every URL must be registered for this brand or hotel. Another brand's domain or an unknown domain escalates; an unregistered page on an approved domain needs clarification.",
  },
  {
    category: "partner_marks",
    label: "Partner names & third-party marks",
    authority: "enterprise",
    authorityLabel: "Enterprise (rights register)",
    direction: "Registered agreements only",
    backedBy: ["INV-RIGHTS"],
    modifiedBy: [],
    precedence: 8,
    rule: "Partner names & third-party marks → the rights register (agreements, scoped and dated); protected marks and implied endorsement → the region's legal rules.",
  },
];

const BY_CATEGORY = new Map(AUTHORITY_MAP.map((r) => [r.category, r]));

/** Pure lookup: the authority rule for a content category. */
export function authorityFor(category: ContentCategory): AuthorityRule {
  return BY_CATEGORY.get(category)!;
}

const BY_CLAIM_TYPE: Record<ClaimType, ContentCategory> = {
  legal_rule: "legal",
  brand_rule: "brand",
  loyalty_perk: "loyalty",
  rate: "rates_fees",
  fee: "rates_fees",
  offer: "property_offers",
  property_fact: "amenities_facts",
  link: "links",
  partner_mark: "partner_marks",
};

/**
 * Pure: the content category of a claim. Restricted language is legal; a claim that names an enterprise-campaign
 * source (opt-in required) is an enterprise campaign offer; otherwise the claim type decides.
 */
export function categoryOf(claim: Pick<Claim, "claimType" | "value" | "subjectRefs">, sources: Pick<Source, "id" | "enterpriseCampaignId">[] = []): ContentCategory {
  if (claim.value.kind === "restricted_phrase") return "legal";
  if (claim.value.kind === "money" && claim.value.role === "reference") return "legal";
  if (claim.value.kind === "urgency" && claim.value.scarcity) return "legal";
  if (claim.value.kind === "link") return "links";
  if (claim.value.kind === "brand_term" || claim.value.kind === "retired_term") return "brand";
  if (claim.subjectRefs.some((id) => sources.find((s) => s.id === id)?.enterpriseCampaignId)) return "enterprise_campaign";
  return BY_CLAIM_TYPE[claim.claimType];
}

/** Legal (precedence 0) is the only rule checked ahead of the others: it runs on every claim and overrides any result. */
export function isCheckedFirst(rule: Pick<AuthorityRule, "precedence">): boolean {
  return rule.precedence === 0;
}

/** Every rule in display order: legal first, then the peer categories. */
export function inDisplayOrder(): AuthorityRule[] {
  return [...AUTHORITY_MAP].sort((a, b) => a.precedence - b.precedence);
}
