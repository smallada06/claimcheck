import { z } from "zod";

// In the browser, skip Zod's `new Function` feature probe: the CSP (next.config.ts) has no 'unsafe-eval', and the
// probe would log a securitypolicyviolation. The server keeps Zod's faster compiled parsers.
if (typeof window !== "undefined") z.config({ jitless: true });

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

export const ISODate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), {
    message: "Not a real calendar date",
  });
export type ISODate = z.infer<typeof ISODate>;

/** Inclusive date window: both `start` and `end` days are inside the window. */
export const DateWindow = z
  .object({ start: ISODate, end: ISODate })
  .refine((w) => w.start <= w.end, { message: "Window start must be on or before end" });
export type DateWindow = z.infer<typeof DateWindow>;

export const DayOfWeek = z.enum(["sun", "mon", "tue", "wed", "thu", "fri", "sat"]);
export type DayOfWeek = z.infer<typeof DayOfWeek>;

/** Brand ids come from the registered brand packs (data/brand-packs); adding a brand needs no code change (F15). */
export const BrandId = z.string().regex(/^[a-z0-9-]+$/);
export type BrandId = z.infer<typeof BrandId>;

export const Region = z.enum(["US", "EU"]);
export type Region = z.infer<typeof Region>;

export const Currency = z.enum(["USD", "EUR"]);
export type Currency = z.infer<typeof Currency>;

export const ClaimType = z.enum(["rate", "fee", "offer", "loyalty_perk", "property_fact", "brand_rule", "legal_rule", "link", "partner_mark"]);
export type ClaimType = z.infer<typeof ClaimType>;

export const SourceStatus = z.enum(["approved", "draft", "retired"]);
export type SourceStatus = z.infer<typeof SourceStatus>;

export const Verdict = z.enum(["PASS", "CLARIFY", "ESCALATE"]);
export type Verdict = z.infer<typeof Verdict>;

export const ReasonCode = z.enum([
  "LEGAL_RULE",
  "FEE_DISCLOSURE",
  "UNAPPROVED_LINK",
  "SOURCE_CONFLICT",
  "EXCEPTION_ACTIVE",
  "AUDIENCE_NOT_ELIGIBLE",
  "CONTRADICTS_SOURCE",
  "EXPIRED",
  "NOT_YET_VALID",
  "NOT_PARTICIPATING",
  "OUT_OF_SCOPE",
  "PARTIAL_COVERAGE",
  "STALE_SOURCE",
  "LINK_NOT_REGISTERED",
  "UNRESOLVED_PLACEHOLDER",
  "NO_SOURCE",
  "VERIFIED",
]);
export type ReasonCode = z.infer<typeof ReasonCode>;

/** How a hotel is run: by Marriott (managed) or by an outside owner under the brand (franchised). Drives owner routing. */
export const OperatingModel = z.enum(["managed", "franchised"]);
export type OperatingModel = z.infer<typeof OperatingModel>;

/** Data source inventory entry IDs (see data/inventory.ts); every data record links to one. */
export const InventoryId = z.string().regex(/^INV-[A-Z-]+$/);

/** "What this sample record is modeled on" — required on every SAMPLE record (F4). */
export const GroundedIn = z.string().min(20);

/* ------------------------------------------------------------------ */
/* Owners, brands, features, properties                                */
/* ------------------------------------------------------------------ */

export const Owner = z.object({
  id: z.string().min(1),
  /** Role name only — never a real person. */
  role: z.string().min(1),
  team: z.string().min(1),
  owns: z.array(ClaimType).min(1),
  /** Operating models this owner serves; empty = every hotel (enterprise-level owners). */
  operatingModels: z.array(OperatingModel),
  description: z.string().min(1),
  /** Response SLA in business hours (sample). */
  slaHours: z.number().int().positive(),
  /** Approved FAQ link (a link source in the repository). */
  faqLinkId: z.string().regex(/^SRC-LNK-[A-Z0-9-]+$/),
  /** Sample helpline (fictional 555-01xx numbers). */
  helpline: z.string().min(1),
  /** Who an unanswered ticket goes to when the SLA is breached. */
  escalatesTo: z.string().min(1),
  inventoryId: InventoryId,
  groundedIn: GroundedIn,
});
export type Owner = z.infer<typeof Owner>;

export const RequiredElement = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** Case-insensitive regular expression sources; the element is present if any matches. */
  patterns: z.array(z.string().min(1)).min(1),
});
export type RequiredElement = z.infer<typeof RequiredElement>;

const Hex = z.string().regex(/^#[0-9a-f]{6}$/i);

/** Who an email's copy is written for. Changes wording and emphasis only, never which facts are stated. */
export const TravelerProfile = z.enum(["business", "leisure"]);
export type TravelerProfile = z.infer<typeof TravelerProfile>;

/**
 * Copy a brand writes for one traveler profile. Every field is optional and replaces the base copy field of the same
 * name; a field left out falls back to the base. It must carry no checkable claim: the facts come from the sources.
 */
export const ProfileCopy = z.object({
  subjectWithOffer: z.string().min(1).optional(),
  subjectNoOffer: z.string().min(1).optional(),
  preheaderWithDiscount: z.string().min(1).optional(),
  preheaderNoDiscount: z.string().min(1).optional(),
  opener: z.string().min(1).optional(),
  amenitiesLine: z.string().min(1).optional(),
  ctaLabel: z.string().min(1).optional(),
  /** Feature ids to mention first. Reorders the amenities already chosen; never changes which ones are mentioned. */
  amenityLead: z.array(z.string().min(1)).optional(),
});
export type ProfileCopy = z.infer<typeof ProfileCopy>;

/** Draft copy for the template drafter; {placeholders} are filled only with values from approved sources. */
export const BrandCopy = z.object({
  subjectWithOffer: z.string().min(1),
  subjectNoOffer: z.string().min(1),
  preheaderWithDiscount: z.string().min(1),
  preheaderNoDiscount: z.string().min(1),
  opener: z.string().min(1),
  offerLineWithParts: z.string().min(1),
  offerLineNoParts: z.string().min(1),
  includesLine: z.string().min(1),
  amenitiesLine: z.string().min(1),
  ctaLabel: z.string().min(1),
  /** Demo only: a line that plants another brand's term (to show detection). */
  otherBrandRiskLine: z.string().min(1),
  /** Amenities to feature, in order (feature ids). */
  amenityOrder: z.array(z.string().min(1)).min(1),
  /** How the restaurant is named in copy, if the brand names it ("dinner at {signature}"). */
  restaurantPhrase: z.string().optional(),
  /** Wording per traveler profile. A brand may define none, one or several profiles. */
  profiles: z.partialRecord(TravelerProfile, ProfileCopy).optional(),
});
export type BrandCopy = z.infer<typeof BrandCopy>;

/** Creative freedom is ordered: a brand may tighten but never loosen the enterprise baseline. */
export const CreativeZone = z.enum(["locked", "guided", "free"]);
export const BrandZones = z.strictObject({
  prices: CreativeZone, fees: CreativeZone, offerTerms: CreativeZone, footer: CreativeZone,
  offerFraming: CreativeZone, cta: CreativeZone, subjectLine: CreativeZone, imagery: CreativeZone,
});
export type BrandZones = z.infer<typeof BrandZones>;

export const BrandFallbacks = z.strictObject({
  rate: z.string().min(1),
  offer: z.string().min(1),
  loyalty_perk: z.string().min(1),
  property_fact: z.string().min(1),
  link: z.string().min(1),
  default: z.string().min(1),
});
export type BrandFallbacks = z.infer<typeof BrandFallbacks>;

const ToneTarget = z.object({
  target: z.number().int().min(1).max(5),
  rationale: z.string().min(1).refine((s) => !/[\r\n]/.test(s)),
  groundedIn: GroundedIn,
});
export const ToneTargets = z.strictObject({
  funny_serious: ToneTarget,
  formal_casual: ToneTarget,
  respectful_irreverent: ToneTarget,
  enthusiastic_matter_of_fact: ToneTarget,
});

export const Brand = z.object({
  id: BrandId,
  name: z.string().min(1),
  /** Web domains approved for this brand's links (the link repository's domain policy). */
  domains: z.array(z.string().regex(/^[a-z0-9.-]+$/)).min(1),
  /** Chip colors (text wordmark only — never a logo). */
  theme: z.object({ accent: Hex, accentSoft: Hex }),
  copy: BrandCopy,
  zones: BrandZones,
  fallbacks: BrandFallbacks,
  /** Words that signal the brand's register, for the heuristic voice scorer. */
  registerWords: z.array(z.string().min(1)).min(3),
  inventoryId: InventoryId,
  groundedIn: GroundedIn,
  shortName: z.string().min(1),
  positioning: z.string().min(1),
  voiceDescriptors: z.array(z.string()).min(1),
  voiceDo: z.array(z.string()).min(1),
  voiceDont: z.array(z.string()).min(1),
  bannedPhrases: z.array(z.string()).min(1),
  /** Vocabulary that must NOT appear in the other brand's emails. */
  exclusiveTerms: z.array(z.string()).min(1),
  requiredElements: z.array(RequiredElement).min(1),
  ipRules: z.array(z.string()).min(1),
  /** Target writing style used by the heuristic voice scorer. */
  style: z.object({
    maxAvgSentenceWords: z.number().positive(),
    maxExclamationsPer100Words: z.number().nonnegative(),
    secondPersonExpected: z.boolean(),
  }),
  voiceNote: z.string().min(1),
  toneTargets: ToneTargets,
  claimPolicies: z.object({ renovationClaimMonths: z.number().int().positive().optional() }).optional(),
});
export type Brand = z.infer<typeof Brand>;

/** A feature is anything a hotel, offer or loyalty program can provide: an amenity or a perk. */
export const Feature = z.object({
  id: z.string().regex(/^[a-z_]+$/),
  label: z.string().min(1),
  kind: z.enum(["amenity", "perk"]),
  /** Lower-case phrases that refer to this feature in email copy. */
  synonyms: z.array(z.string().min(1)).min(1),
  /**
   * A more general feature this one is a kind of (an indoor pool is a pool). A claim about the general feature is backed
   * by any of its kinds; a claim about a kind is contradicted when the hotel has none of the general feature at all.
   */
  parent: z.string().regex(/^[a-z_]+$/).optional(),
});
export type Feature = z.infer<typeof Feature>;

export const AmenityFact = z.object({
  featureId: z.string().min(1),
  available: z.boolean(),
  /** True when the feature is included at no extra charge for every guest. */
  complimentary: z.boolean(),
  detail: z.string().min(1),
});
export type AmenityFact = z.infer<typeof AmenityFact>;

export const MandatoryFee = z.object({
  name: z.string().min(1),
  amount: z.number().positive(),
  currency: Currency,
  per: z.literal("night"),
});
export type MandatoryFee = z.infer<typeof MandatoryFee>;

export const Property = z.object({
  id: z.string().min(1),
  brandId: BrandId,
  name: z.string().min(1),
  city: z.string().min(1),
  region: Region,
  currency: Currency,
  addressLine: z.string().min(1),
  amenities: z.array(AmenityFact).min(1),
  mandatoryFee: MandatoryFee.nullable(),
  status: z.enum(["open", "pre-opening", "closed"]),
  /** Managed by Marriott or franchised; decides who owns rates, facts and local offers (F12). */
  operatingModel: OperatingModel,
  sampleNote: z.string().min(1),
  inventoryId: InventoryId,
  groundedIn: GroundedIn,
});
export type Property = z.infer<typeof Property>;

/* ------------------------------------------------------------------ */
/* Sources (the authority registry)                                    */
/* ------------------------------------------------------------------ */

export const Provenance = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("PUBLIC"), url: z.url(), citation: z.string().min(1) }),
  z.object({ kind: z.literal("SAMPLE"), note: z.string().min(1), groundedIn: GroundedIn }),
]);
export type Provenance = z.infer<typeof Provenance>;

/** Empty arrays mean "applies to all". */
export const Scope = z.object({
  brandIds: z.array(BrandId),
  propertyIds: z.array(z.string()),
  regions: z.array(Region),
});
export type Scope = z.infer<typeof Scope>;

export const Mechanic = z.enum(["third_night_free", "two_for_one"]);
export type Mechanic = z.infer<typeof Mechanic>;

export const RateValue = z.object({
  roomType: z.string().min(1),
  amount: z.number().positive(),
  currency: Currency,
  per: z.literal("night"),
});
export const FeeValue = z.object({
  feeName: z.string().min(1),
  kind: z.enum(["mandatory", "optional", "none"]),
  amount: z.number().nonnegative(),
  currency: Currency,
  per: z.enum(["night", "stay"]),
});
export const OfferConditions = z.object({
  stayNights: z.array(DayOfWeek).optional(),
  arrivalDays: z.array(DayOfWeek).optional(),
  advancePurchaseDays: z.number().int().nonnegative().optional(),
  blackout: z.array(DateWindow).optional(),
  refundable: z.boolean().optional(),
});
export type OfferConditions = z.infer<typeof OfferConditions>;

export const OfferValue = z.object({
  offerName: z.string().min(1),
  discountPercent: z.number().positive().max(100).optional(),
  packagePrice: z
    .object({ amount: z.number().positive(), currency: Currency, nights: z.number().int().positive() })
    .optional(),
  mechanic: Mechanic.optional(),
  includes: z.array(z.string()),
  minNights: z.number().int().positive().optional(),
  conditions: OfferConditions.optional(),
  terms: z.string().min(1),
});
/** An approved, dated deviation from a standard entitlement at one property (the exception register, F9). */
export const PropertyException = z.object({
  /** The enterprise entitlement this exception modifies. */
  replacesSourceId: z.string().regex(/^SRC-[A-Z0-9-]+$/),
  replacesFeatureId: z.string().min(1),
  /** What guests get instead, while the exception is active. */
  substitute: z.object({
    featureId: z.string().min(1),
    amount: z.number().positive(),
    currency: Currency,
    /** Short wording of the substitute, as guests would read it (e.g., a nightly dining credit). */
    description: z.string().min(1),
    /** Guest-facing sentence approved with the exception; suggested fixes use it verbatim. */
    approvedCopy: z.string().min(1),
  }),
  approverRole: z.string().min(1),
  reason: z.string().min(1),
});
export type PropertyException = z.infer<typeof PropertyException>;

/** Marriott Bonvoy elite tiers, lowest to highest (public program structure); "Member" is the base, never a gate. */
export const EliteTier = z.enum(["Silver", "Gold", "Platinum", "Titanium", "Ambassador"]);
export type EliteTier = z.infer<typeof EliteTier>;

/**
 * Who a campaign is sent to, or who a loyalty benefit is for (E10, S10): everyone, Marriott Bonvoy members, or members at
 * a minimum elite tier. `minTier` is required exactly when `kind` is "min_tier".
 */
export const AudienceSegment = z
  .object({ kind: z.enum(["all_guests", "members", "min_tier"]), minTier: EliteTier.optional() })
  .refine((a) => (a.kind === "min_tier") === (a.minTier !== undefined), {
    message: "minTier is required for a min_tier segment and not allowed otherwise",
    path: ["minTier"],
  });
export type AudienceSegment = z.infer<typeof AudienceSegment>;

export const LoyaltyValue = z.object({
  perkName: z.string().min(1),
  /** `elite_bonus`: a tier's bonus on base points (e.g., Platinum Elite earns a bonus on base points), in `percent`. */
  kind: z.enum(["points_multiplier", "member_discount", "bonus_points", "elite_bonus", "benefit", "property_exception"]),
  multiplier: z.number().positive().optional(),
  percent: z.number().positive().max(100).optional(),
  points: z.number().int().positive().optional(),
  featureId: z.string().optional(),
  /** Member tier the benefit is limited to (e.g., "Platinum"); a claim must name the tier to be backed by it. */
  tier: z.string().optional(),
  exception: PropertyException.optional(),
  conditions: z.string().min(1),
  /** Who is entitled to this benefit (E10). Checked against the campaign's audience segment when one is set. */
  eligibility: AudienceSegment.optional(),
  /**
   * Approved qualifier wording for copy sent to a wider audience ("for Gold Elite members and above"). Fixes insert it
   * verbatim; ClaimCheck never composes qualifier wording itself.
   */
  audienceCopy: z.string().min(1).optional(),
});
export const PropertyPricing = z.object({
  taxesIncluded: z.boolean(),
  vatIncluded: z.boolean().optional(),
  approvedPhrase: z.string().min(1),
  note: z.string().optional(),
});
export type PropertyPricing = z.infer<typeof PropertyPricing>;

export const PropertyLocation = z.object({
  place: z.string().min(1),
  aliases: z.array(z.string()),
  walkMinutes: z.number().nonnegative().optional(),
  driveMinutes: z.number().nonnegative().optional(),
  note: z.string().optional(),
});
export type PropertyLocation = z.infer<typeof PropertyLocation>;

export const PropertyRenovation = z.object({
  completedOn: ISODate,
  scope: z.string().min(1),
});
export type PropertyRenovation = z.infer<typeof PropertyRenovation>;

export const PropertyFactValue = z.object({
  amenities: z.array(AmenityFact).min(1),
  pricing: PropertyPricing.optional(),
  location: z.array(PropertyLocation).optional(),
  renovation: PropertyRenovation.optional(),
});
export const BrandRuleValue = z.discriminatedUnion("ruleKind", [
  z.object({ ruleKind: z.literal("exclusive_terms"), exclusiveTo: BrandId, terms: z.array(z.string().min(1)).min(1) }),
  z.object({ ruleKind: z.literal("voice_and_assets"), rules: z.array(z.string().min(1)).min(1) }),
  /** Names that are no longer in use (e.g., a retired loyalty program) and the approved name that replaces each. */
  z.object({
    ruleKind: z.literal("retired_terms"),
    terms: z.array(z.object({ term: z.string().min(1), replacement: z.string().min(1) })).min(1),
  }),
]);
/** Restricted marketing language: guarantees, superlatives, price comparisons and environmental ("green") claims, plus third-party marks and affiliations. */
export const ClaimCategory = z.enum([
  "guarantee",
  "superlative",
  "comparison",
  "environmental",
  "third_party_mark",
  "affiliation",
  "reference_price",
  "review_rating",
  "scarcity",
]);
export type ClaimCategory = z.infer<typeof ClaimCategory>;
export const LegalRuleValue = z.discriminatedUnion("ruleKind", [
  /** Prices must be shown as the total including mandatory fees. */
  z.object({ ruleKind: z.literal("total_price_disclosure"), summary: z.string().min(1) }),
  /** "From" prices must be genuinely available for the advertised dates. */
  z.object({ ruleKind: z.literal("from_price_availability"), summary: z.string().min(1) }),
  /** Superlative / guarantee / comparison language is restricted. */
  z.object({
    ruleKind: z.literal("claim_restriction"),
    categories: z.array(ClaimCategory).min(1),
    /** If true, a substantiating source is not enough: Legal must review every such claim. */
    requiresLegalReview: z.boolean(),
    summary: z.string().min(1),
  }),
  /** An approved substantiation for a specific restricted phrase (e.g., a rate-guarantee program). */
  z.object({
    ruleKind: z.literal("substantiation"),
    category: ClaimCategory,
    summary: z.string().min(1),
    price: z.object({ amount: z.number().positive(), currency: Currency, roomType: z.string().optional() }).optional(),
  }),
  /**
   * Elements every commercial email must contain in this region (e.g., an opt-out and a postal address under US
   * CAN-SPAM). Element ids refer to the shared required-element definitions; checked once per email, not per claim.
   */
  z.object({ ruleKind: z.literal("email_requirements"), requires: z.array(z.string().min(1)).min(1), summary: z.string().min(1) }),
]);
export type LegalRuleValue = z.infer<typeof LegalRuleValue>;

export const LinkPurpose = z.enum(["property", "booking", "offer", "loyalty", "terms", "preferences", "faq", "contact"]);
export type LinkPurpose = z.infer<typeof LinkPurpose>;
/** An entry in the approved link repository (F5). */
export const LinkValue = z.object({
  url: z.url().regex(/^(?:https:\/\/.+|mailto:[^\s@]+@[^\s@]+$|tel:\+\d+$)/),
  label: z.string().min(1),
  purpose: LinkPurpose,
});

export const PartnerPermittedUse = z.enum(["name", "product", "event", "affiliation"]);
export type PartnerPermittedUse = z.infer<typeof PartnerPermittedUse>;

export const ProtectedMarkType = z.enum(["event", "league", "award", "brand"]);
export type ProtectedMarkType = z.infer<typeof ProtectedMarkType>;

export const ProtectedMarkOnMention = z.enum(["legal_review", "rights_check"]);
export type ProtectedMarkOnMention = z.infer<typeof ProtectedMarkOnMention>;

export const PartnerAgreementValue = z.object({
  kind: z.literal("partner_agreement"),
  partner: z.string().min(1),
  aliases: z.array(z.string()),
  permittedUses: z.array(PartnerPermittedUse),
  /** Protected mark source IDs this agreement licenses. */
  coversMarkIds: z.array(z.string()),
  /** Guest-facing wording the agreement allows. */
  approvedCopy: z.string().min(1),
  summary: z.string().min(1),
});
export type PartnerAgreementValue = z.infer<typeof PartnerAgreementValue>;

export const ProtectedMarkValue = z.object({
  kind: z.literal("protected_mark"),
  mark: z.string().min(1),
  variants: z.array(z.string()),
  rightsHolder: z.string().min(1),
  markType: ProtectedMarkType,
  onMention: ProtectedMarkOnMention,
  /** Clearly generic wording only. */
  approvedAlternative: z.string().min(1).optional(),
  summary: z.string().min(1),
});
export type ProtectedMarkValue = z.infer<typeof ProtectedMarkValue>;

export const PartnerMarkValue = z.discriminatedUnion("kind", [PartnerAgreementValue, ProtectedMarkValue]);
export type PartnerMarkValue = z.infer<typeof PartnerMarkValue>;

const sourceBase = {
  id: z.string().regex(/^SRC-[A-Z0-9-]+$/),
  title: z.string().min(1),
  ownerId: z.string().min(1),
  /** Data source inventory entry this record belongs to (F3). */
  inventoryId: InventoryId,
  /** Part of an enterprise campaign: valid at a property only if that property opted in (F13). */
  enterpriseCampaignId: z.string().regex(/^CMP-[A-Z0-9-]+$/).optional(),
  scope: Scope,
  /** When the content may appear in sent marketing; checked against the send date. */
  publishWindow: DateWindow,
  /** Absent = not bound to booking dates. */
  bookingWindow: DateWindow.optional(),
  /** Absent = not bound to stay dates. */
  stayWindow: DateWindow.optional(),
  status: SourceStatus,
  version: z.string().regex(/^v\d+$/),
  provenance: Provenance,
  lastVerified: ISODate,
  /** Sources describing the same fact share a subject key; approved, valid sources with one key must agree. */
  subjectKey: z.string().min(1),
  /** Names/phrases that identify this source in email copy (offer names, program names). */
  matchTerms: z.array(z.string().min(1)),
  notes: z.string().optional(),
};

export const Source = z.discriminatedUnion("claimType", [
  z.object({ ...sourceBase, claimType: z.literal("rate"), value: RateValue }),
  z.object({ ...sourceBase, claimType: z.literal("fee"), value: FeeValue }),
  z.object({ ...sourceBase, claimType: z.literal("offer"), value: OfferValue }),
  z.object({ ...sourceBase, claimType: z.literal("loyalty_perk"), value: LoyaltyValue }),
  z.object({ ...sourceBase, claimType: z.literal("property_fact"), value: PropertyFactValue }),
  z.object({ ...sourceBase, claimType: z.literal("brand_rule"), value: BrandRuleValue }),
  z.object({ ...sourceBase, claimType: z.literal("legal_rule"), value: LegalRuleValue }),
  z.object({ ...sourceBase, claimType: z.literal("link"), value: LinkValue }),
  z.object({ ...sourceBase, claimType: z.literal("partner_mark"), value: PartnerMarkValue }),
]);
export type Source = z.infer<typeof Source>;
export type SourceOf<T extends ClaimType> = Extract<Source, { claimType: T }>;

/* ------------------------------------------------------------------ */
/* Data source inventory, campaign participation, past emails          */
/* ------------------------------------------------------------------ */

export const InventoryLevel = z.enum(["enterprise", "property", "governance"]);
export type InventoryLevel = z.infer<typeof InventoryLevel>;

/** One kind of data the tool needs, why, who owns it and what it would be in production (F3). */
export const InventoryEntry = z.object({
  id: InventoryId,
  name: z.string().min(1),
  level: InventoryLevel,
  /** Owner role(s); routed per operating model where it applies. */
  ownerRole: z.string().min(1),
  scope: z.string().min(1),
  refreshCadence: z.string().min(1),
  /**
   * Machine-readable freshness (E12), derived from `refreshCadence`: how many days after `lastVerified` a record may
   * still back a claim (null: event-driven, no age limit — its windows govern it), and who keeps it current. Records a
   * person re-attests are judged on the send date by the verifier; records a system keeps current are judged when the
   * pre-send gate is asked.
   */
  freshness: z.object({ maxAgeDays: z.number().int().positive().nullable(), maintainedBy: z.enum(["person", "system"]) }),
  /** Claim types / content it backs. */
  backs: z.array(z.string().min(1)).min(1),
  /** What goes wrong without it — usually "the model fills the gap by inventing X". */
  whyNeeded: z.string().min(1),
  /** Proposed integration pattern; no Marriott system connection is implemented. */
  connection: z.enum(["mcp", "api", "sql", "file", "web", "manual"]),
  productionAnalog: z.string().min(1),
  /** Public basis for the sample data. */
  publicBasis: z.string().min(1),
});
export type InventoryEntry = z.infer<typeof InventoryEntry>;

/** Whether a property opted into an enterprise campaign (F13). */
export const CampaignParticipation = z.object({
  id: z.string().regex(/^OPT-[A-Z0-9-]+$/),
  campaignId: z.string().regex(/^CMP-[A-Z0-9-]+$/),
  propertyId: z.string().min(1),
  status: z.enum(["opted_in", "declined"]),
  decidedByRole: z.string().min(1),
  decidedOn: ISODate,
  note: z.string().min(1),
  inventoryId: InventoryId,
  groundedIn: GroundedIn,
});
export type CampaignParticipation = z.infer<typeof CampaignParticipation>;

/** An approved past email kept as a voice example (not a fact source). */
export const PastEmail = z.object({
  id: z.string().regex(/^PE-[A-Z0-9-]+$/),
  brandId: BrandId,
  approvedOn: ISODate,
  subject: z.string().min(1),
  preheader: z.string().min(1),
  body: z.string().min(1),
  voiceNotes: z.string().min(1),
  inventoryId: InventoryId,
  groundedIn: GroundedIn,
});
export type PastEmail = z.infer<typeof PastEmail>;

/* ------------------------------------------------------------------ */
/* Campaigns, drafts, claims, verdicts                                 */
/* ------------------------------------------------------------------ */

export const Campaign = z
  .object({
    brandId: BrandId,
    propertyId: z.string().min(1),
    region: Region,
    /** Free-text audience label, for display. */
    audience: z.string(),
    /**
     * Who the email goes to, machine-readable (E10). Absent on legacy corpora and old API callers: the audience
     * eligibility check is then not applied.
     */
    audienceSegment: AudienceSegment.optional(),
    /**
     * Who the copy is written for. Changes wording and emphasis only, never which facts are stated. Absent means the
     * brand's standard wording.
     */
    travelerProfile: TravelerProfile.optional(),
    offerIntent: z.string(),
    sendDate: ISODate,
    bookingWindow: DateWindow,
    stayWindow: DateWindow,
  })
  .refine((c) => c.sendDate <= c.bookingWindow.end, {
    message: "The booking window must not end before the send date",
    path: ["bookingWindow"],
  });
export type Campaign = z.infer<typeof Campaign>;

export const EmailDraft = z.object({
  subject: z.string(),
  preheader: z.string(),
  body: z.string(),
});
export type EmailDraft = z.infer<typeof EmailDraft>;

export const EmailPart = z.enum(["subject", "preheader", "body"]);
export type EmailPart = z.infer<typeof EmailPart>;

export const NormalizedValue = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("money"),
    amount: z.number().nonnegative(),
    currency: Currency,
    per: z.enum(["night", "stay", "unspecified"]),
    /** What the amount describes, inferred from surrounding words. */
    role: z.enum(["rate", "package", "fee", "credit", "savings", "reference", "per_person"]),
    qualifier: z.enum(["from", "exact", "total", "upper_bound"]),
    /** "Up to" includes the stated amount; "under", "below", and "less than" do not. */
    boundInclusive: z.boolean().optional(),
    /** "up to $X" upper-bound money claim (savings/discount). */
    upTo: z.boolean().optional(),
    nights: z.number().int().positive().optional(),
    feeName: z.string().optional(),
    featureId: z.string().optional(),
    /** Member tier the copy ties a credit or perk to ("Platinum Elite members get a $20 credit"). */
    tier: z.string().optional(),
    /** Room type the sentence names ("Wonderful King rooms are $289"); a nightly rate is then checked against that room type. */
    roomType: z.string().optional(),
    /** Room types named in the sentence for ranges ("King and Two Queens rooms range $159–$169"). */
    roomTypes: z.array(z.string()).optional(),
    /** Price range endpoints in written order ("$159–$169"). */
    range: z.object({ min: z.number(), max: z.number() }).optional(),
    /**
     * The one month the price's own clause names ("December Kings come in at $124"), 1–12. When the email prices the same
     * room type for another month too, the price is promised for stays in its month only, so a nightly rate is judged for
     * the part of the campaign's stay window in that month.
     */
    stayMonth: z.number().int().min(1).max(12).optional(),
    /**
     * A generic lodging noun the price's sentence uses in place of a room type ("our suites", "the penthouse"), singular
     * and lower-case, when it names no room type: only rates whose room type contains the noun back the price.
     */
    roomNoun: z.string().optional(),
    /** A period other than a night or a stay the price is stated for ("$289 a week"): no nightly record backs it. */
    period: z.enum(["week", "month", "hour", "year"]).optional(),
  }),
  z.object({ kind: z.literal("no_fee"), feeName: z.string() }),
  z.object({
    kind: z.literal("percent"),
    value: z.number(),
    member: z.boolean(),
    /** "N% bonus points": a bonus on earned points (an elite benefit), not a price discount. */
    bonusPoints: z.boolean().optional(),
    /** Member tier the copy ties the percentage to ("Platinum Elite members earn N% bonus points"). */
    tier: z.string().optional(),
    /** "up to N% off" upper-bound discount claim. */
    upTo: z.boolean().optional(),
  }),
  z.object({ kind: z.literal("multiplier"), value: z.number() }),
  z.object({ kind: z.literal("points"), value: z.number() }),
  z.object({ kind: z.literal("mechanic"), value: Mechanic }),
  z.object({
    kind: z.literal("feature"),
    featureId: z.string().nullable(),
    name: z.string(),
    complimentary: z.boolean(),
    /** Claimed for every guest (not only through an offer). */
    universal: z.boolean().optional(),
    /** Safety net: a claim-like sentence that no pattern family recognized (always needs a person). */
    unreviewed: z.boolean().optional(),
    /** Member tier the copy ties the perk to ("Platinum Elite members get…"); tier-limited benefits need it. */
    tier: z.string().optional(),
    /** Negated amenity/feature ("no pool", "A pool is not available"). */
    negated: z.boolean().optional(),
    /**
     * Safety net (unverified detail): a schedule, a universal or exclusive word, an inclusion or a bare quantity next to
     * other claims. The verifier judges it against the sources those claims match (lib/verify/detail.ts).
     */
    detail: z.enum(["schedule", "universal", "inclusion", "quantity"]).optional(),
    /** Unverified detail: the span (offsets in the same email part) whose claims the detail is read against. */
    context: z.object({ start: z.number().int().nonnegative(), end: z.number().int().nonnegative() }).optional(),
  }),
  z.object({
    kind: z.literal("date_range"),
    start: ISODate.nullable(),
    end: ISODate,
    role: z.enum(["stay", "booking", "unknown"]),
    vague: z.boolean().optional(),
    invalid: z.boolean().optional(),
  }),
  z.object({ kind: z.literal("offer_ref"), name: z.string() }),
  z.object({
    kind: z.literal("brand_term"),
    term: z.string(),
    /**
     * Set when the term is the name of a brand or hotel other than the campaign's own (a copy left over from another
     * hotel's template): judged against that brand's naming rule or that hotel's own records, never this campaign's.
     */
    entity: z.object({ kind: z.enum(["brand", "property"]), id: z.string() }).optional(),
  }),
  /** A name that is no longer in use (e.g., a retired loyalty program name). */
  z.object({ kind: z.literal("retired_term"), term: z.string(), replacement: z.string() }),
  z.object({ kind: z.literal("restricted_phrase"), category: ClaimCategory, phrase: z.string() }),
  /** A URL in the email (checked against the approved link repository). */
  z.object({ kind: z.literal("link"), url: z.string(), host: z.string() }),
  /** A [NEEDS SOURCE: …] placeholder the drafter left instead of guessing. */
  z.object({ kind: z.literal("placeholder"), need: z.string() }),
  /** A partner name, third-party brand, protected mark, or commercial affiliation. */
  z.object({
    kind: z.literal("partner_mark"),
    name: z.string(),
    markKind: z.enum(["partner", "protected_mark", "brand", "affiliation"]),
    partner: z.string().optional(),
    cue: z.string().optional(),
  }),
  /** An un-safelisted merge field (e.g. {{custom}}, *|CUSTOM|*, %%custom%%). */
  z.object({ kind: z.literal("merge_field"), name: z.string() }),
  /** Offer conditions (R6.5) */
  z.object({ kind: z.literal("stay_days"), days: z.array(DayOfWeek) }),
  z.object({ kind: z.literal("min_stay"), nights: z.number().int().positive() }),
  z.object({ kind: z.literal("blackout"), none: z.boolean(), dates: z.array(DateWindow).optional() }),
  z.object({ kind: z.literal("refund"), refundable: z.boolean() }),
  z.object({ kind: z.literal("advance_purchase"), days: z.number().int().nonnegative() }),
  /** New claim families (R6.6) */
  z.object({
    kind: z.literal("tax_statement"),
    included: z.boolean(),
    taxType: z.enum(["vat", "local"]).optional(),
  }),
  z.object({
    kind: z.literal("location"),
    place: z.string(),
    minutes: z.number().nonnegative().optional(),
    mode: z.enum(["walk", "drive", "any"]),
    vague: z.boolean().optional(),
  }),
  /** `relativeYear`: the copy dates the work ("renovated last year", "redone this spring"), relative to the send date. */
  z.object({ kind: z.literal("renovation"), relativeYear: z.enum(["this", "last"]).optional() }),
  z.object({
    kind: z.literal("urgency"),
    end: ISODate.nullable(),
    scarcity: z.boolean(),
    days: z.number().int().positive().optional(),
    hours: z.number().int().positive().optional(),
    weekday: DayOfWeek.optional(),
    relative: z.enum(["today", "tonight", "tomorrow", "weekend", "week", "unresolvable"]).optional(),
  }),
]);
export const PartnerMarkKind = z.enum(["partner", "protected_mark", "brand", "affiliation"]);
export type PartnerMarkKind = z.infer<typeof PartnerMarkKind>;
export type NormalizedValue = z.infer<typeof NormalizedValue>;

export const Claim = z.object({
  id: z.string().min(1),
  part: EmailPart,
  /** Offsets into the email part's text: text.slice(start, end) === claim.text. */
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  text: z.string().min(1),
  /** "<part>:<index>" — claims in the same sentence qualify each other (e.g., a date and an offer). */
  sentenceId: z.string(),
  claimType: ClaimType,
  value: NormalizedValue,
  /** Registry source ids named in the same sentence (offer/program names), used to narrow matching. */
  subjectRefs: z.array(z.string()),
  /**
   * Who the claim's sentence addresses (E10): the elite tier it names ("Gold Elite members…") and whether it limits the
   * promise to members at all. Used by the audience eligibility check.
   */
  audienceMention: z.object({ tier: z.string().optional(), members: z.boolean() }).optional(),
  confidence: z.number().min(0).max(1),
  extractor: z.enum(["rules", "llm"]),
});
export type Claim = z.infer<typeof Claim>;

export const CheckId = z.enum([
  "approved",
  "property_scope",
  "region_scope",
  "publish_window",
  "booking_window",
  "stay_window",
  "send_date_deadline",
  "value_match",
  "offer_terms",
  "legal",
  "fee_disclosure",
  "link_domain",
  "participation",
  "exception",
  "audience_eligibility",
  /** A date not tied to any offer in its sentence, against the campaign's own window for that role (Nov 18 audit). */
  "campaign_window",
]);
export type CheckId = z.infer<typeof CheckId>;

export const Check = z.object({
  id: CheckId,
  label: z.string(),
  status: z.enum(["pass", "fail", "na"]),
  detail: z.string(),
});
export type Check = z.infer<typeof Check>;

export const SuggestedFix = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("replace"), replacement: z.string(), sourceIds: z.array(z.string()), description: z.string() }),
  /** Replace the whole sentence containing the claim with approved copy (e.g., an exception's guest-facing text). */
  z.object({
    kind: z.literal("replace_sentence"),
    replacement: z.string(),
    sourceIds: z.array(z.string()),
    description: z.string(),
    /** Approved fallback wording that drops the unverifiable claim (R6.9): offered per claim, never applied in bulk. */
    fallback: z.boolean().optional(),
  }),
  z.object({ kind: z.literal("remove_sentence"), description: z.string() }),
  z.object({ kind: z.literal("none"), description: z.string() }),
]);
export type SuggestedFix = z.infer<typeof SuggestedFix>;

/** What to do about a non-PASS result, and whom to ask (F7, F10). SLA and helpline are sample values. */
export const NextSteps = z.object({
  action: z.string(),
  ownerRole: z.string(),
  faqUrl: z.string(),
  faqLabel: z.string(),
  helpline: z.string(),
  /** Response SLA in business hours. */
  slaHours: z.number(),
  /** Who an unanswered ticket goes to when the SLA passes. */
  escalatesTo: z.string(),
});
export type NextSteps = z.infer<typeof NextSteps>;

/** How the AI reading related a statement to the catalog records it proposed (lib/llm/link.ts). */
export const LinkRelation = z.enum(["same", "conflicts", "not_covered"]);
export type LinkRelation = z.infer<typeof LinkRelation>;

/** One reference to a catalog record (lib/link/catalog.ts): the key the model used, and the record it resolves to. */
export const LinkRef = z.object({ key: z.string(), sourceId: z.string(), path: z.string().optional() });
export type LinkRef = z.infer<typeof LinkRef>;

/**
 * The model's source-linking answer for one statement, stored with an LLM-mode check and replayed deterministically
 * (lib/link/apply.ts). It is matched to a claim again by the claim's part, text and full sentence, so it never attaches
 * to a different statement after an edit.
 */
export const LinkProposal = z.object({
  part: EmailPart,
  text: z.string(),
  sentence: z.string(),
  refs: z.array(LinkRef).max(3),
  relation: LinkRelation,
});
export type LinkProposal = z.infer<typeof LinkProposal>;

/** Provenance of a verdict changed or annotated by source linking (see VerdictRecord.link). */
export const LinkProvenance = z.object({
  by: z.literal("model"),
  /** Catalog keys the model proposed (lib/link/catalog.ts), valid for the registry and campaign of that check. */
  keys: z.array(z.string()),
  sourceIds: z.array(z.string()),
  relation: z.enum(["same", "conflicts"]),
  /** Whether every figure, time, day, date and free/charged statement in the sentence is in the proposed record(s). */
  guards: z.enum(["passed", "failed"]),
  outcome: z.enum(["passed", "source_status", "contradiction", "closest_record"]),
});
export type LinkProvenance = z.infer<typeof LinkProvenance>;

export const VerdictRecord = z.object({
  claimId: z.string(),
  result: Verdict,
  reasonCode: ReasonCode,
  explanation: z.string(),
  matchedSourceIds: z.array(z.string()),
  /** Always present: routed by content type, source and the hotel's operating model (see lib/authority/routing.ts). */
  ownerId: z.string().min(1),
  /** Why this owner was chosen, in plain language. */
  routedBecause: z.string(),
  /** The content category and who has authority over it (lib/authority/map.ts). */
  authority: z.object({ category: z.string(), label: z.string(), authorityLabel: z.string() }),
  checks: z.array(Check),
  fix: SuggestedFix,
  /** Present on every CLARIFY and ESCALATE. */
  nextSteps: NextSteps.optional(),
  /**
   * The decision trace: the decision-table row that decided (first match wins) and every flag that was true, so the
   * precedence is visible (e.g., a price that matches its source but lacks the all-in total: row 2 outranks row 15).
   */
  decision: z.object({ rule: z.number().int(), flags: z.array(z.string()) }).optional(),
  /**
   * Source linking (LLM mode only, lib/link): the AI reading proposed registry record(s) for a claim no wording rule tied
   * to a source, and the deterministic rules judged the proposal. Present only on a verdict the proposal changed or
   * annotated; `outcome` says which: a PASS ("passed"), the proposed record's own status ("source_status"), a contradiction
   * found by rules ("contradiction"), or an unchanged NO_SOURCE result that names the closest record ("closest_record").
   */
  link: LinkProvenance.optional(),
});
export type VerdictRecord = z.infer<typeof VerdictRecord>;
