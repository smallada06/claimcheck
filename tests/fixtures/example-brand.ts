import { enterprise } from "@/data/brand-packs/enterprise";
import { resolveBrand, type BrandPack } from "@/lib/domain/brand-resolver";
import { staticRegistry, type Registry } from "@/lib/domain/registry";
import type { Brand, Campaign, Property, Source } from "@/lib/domain/schemas";

/**
 * TEST-ONLY third brand (sponsor feedback F15): a fictional "Example Stays" brand pack plus one hotel and its sources,
 * written exactly as docs/ADD_A_BRAND.md describes — data only. It is never registered in /data; tests add it to a
 * registry to prove that a new brand needs no change under /lib, /app or /components.
 */
const GROUNDED = "Test-only stub brand used to prove that brand packs need no code changes; not a real brand.";
const ALWAYS = { start: "2026-01-01", end: "2027-12-31" };

const examplePack: BrandPack = {
  id: "example-stays",
  name: "Example Stays",
  shortName: "Example",
  domains: ["example-stays.example"],
  theme: { accent: "#1e40af", accentSoft: "#eff6ff" },
  inventoryId: "INV-VOICE",
  groundedIn: GROUNDED,
  positioning: "Calm, design-light apartments for longer stays.",
  voiceDescriptors: ["calm", "warm", "uncluttered"],
  voiceDo: ["Keep it calm and warm", "Talk about space and routine"],
  voiceDont: ["Nightlife hype", "Exclamation marks"],
  bannedPhrases: ["epic", "party"],
  exclusiveTerms: ["Stay Studio"],
  requiredElements: [],
  ipRules: ["Text wordmark only."],
  style: { maxAvgSentenceWords: 18, maxExclamationsPer100Words: 0.5, secondPersonExpected: true },
  voiceNote: "Test-only stub, not a real brand.",
  toneTargets: {
    funny_serious: { target: 4, rationale: "Calm copy is mostly serious.", groundedIn: GROUNDED },
    formal_casual: { target: 3, rationale: "Warm copy balances both poles.", groundedIn: GROUNDED },
    respectful_irreverent: { target: 1, rationale: "A calm voice stays respectful.", groundedIn: GROUNDED },
    enthusiastic_matter_of_fact: { target: 4, rationale: "Uncluttered copy favors plain description.", groundedIn: GROUNDED },
  },
  registerWords: ["calm", "quiet", "space", "unwind", "routine", "settle", "studio"],
  copy: {
    subjectWithOffer: "{offer} at {property}",
    subjectNoOffer: "Settle in at {property}",
    preheaderWithDiscount: "{percent}% off longer stays. Book by {bookBy}.",
    preheaderNoDiscount: "Space to unwind in {city}.",
    opener: "A calm base in {city}, for as long as you need it.",
    offerLineWithParts: "{offer} gives you {parts} for stays {stay}.",
    offerLineNoParts: "{offer} is available for stays {stay}.",
    includesLine: " It includes {includes}.",
    amenitiesLine: "Every stay has the basics: {amenities}. Ask about your {signature}.",
    ctaLabel: "Reserve",
    otherBrandRiskLine: "Meet friends at {otherTerm}.",
    amenityOrder: ["wifi", "fitness_center"],
  },
};
export const exampleBrand: Brand = resolveBrand(enterprise, examplePack);

export const exampleProperty: Property = {
  id: "example-stays-riverton",
  brandId: "example-stays",
  name: "Example Stays Riverton",
  city: "Riverton",
  region: "US",
  currency: "USD",
  addressLine: "300 River Road, Riverton (fictional)",
  amenities: [
    { featureId: "wifi", available: true, complimentary: true, detail: "Complimentary Wi-Fi." },
    { featureId: "fitness_center", available: true, complimentary: true, detail: "Small fitness room." },
    { featureId: "rooftop_pool", available: false, complimentary: false, detail: "No pool." },
    { featureId: "valet", available: false, complimentary: false, detail: "No valet." },
  ],
  mandatoryFee: null,
  status: "open",
  operatingModel: "franchised",
  sampleNote: "Test-only fictional property.",
  inventoryId: "INV-FACTS",
  groundedIn: GROUNDED,
};

const sample = { kind: "SAMPLE" as const, note: "Test-only stub.", groundedIn: GROUNDED };
const scope = { brandIds: ["example-stays"], propertyIds: ["example-stays-riverton"], regions: ["US" as const] };
const common = { status: "approved" as const, version: "v1", provenance: sample, lastVerified: "2026-10-01" };

export const exampleSources: Source[] = [
  {
    ...common,
    id: "SRC-RATE-EXS-STD-2611",
    claimType: "rate",
    inventoryId: "INV-RATES",
    title: "Example Stays Riverton — Studio, November 2026",
    ownerId: "own-revenue-fr",
    scope,
    publishWindow: { start: "2026-10-01", end: "2026-11-30" },
    bookingWindow: { start: "2026-10-01", end: "2026-11-29" },
    stayWindow: { start: "2026-11-01", end: "2026-11-30" },
    subjectKey: "rate:example-stays-riverton:studio:2026-11",
    matchTerms: [],
    value: { roomType: "Studio", amount: 179, currency: "USD", per: "night" },
  },
  {
    ...common,
    id: "SRC-FEE-EXS-NONE",
    claimType: "fee",
    inventoryId: "INV-RATES",
    title: "Example Stays Riverton — no mandatory fee",
    ownerId: "own-revenue-fr",
    scope,
    publishWindow: ALWAYS,
    stayWindow: ALWAYS,
    subjectKey: "fee:example-stays-riverton:mandatory",
    matchTerms: [],
    value: { feeName: "resort fee", kind: "none", amount: 0, currency: "USD", per: "night" },
  },
  {
    ...common,
    id: "SRC-FACT-EXS",
    claimType: "property_fact",
    inventoryId: "INV-FACTS",
    title: "Example Stays Riverton — property fact sheet",
    ownerId: "own-propops-fr",
    scope,
    publishWindow: ALWAYS,
    stayWindow: ALWAYS,
    subjectKey: "facts:example-stays-riverton",
    matchTerms: [],
    value: { amenities: exampleProperty.amenities },
  },
  {
    ...common,
    id: "SRC-OFF-EXS-MIDWEEK",
    claimType: "offer",
    inventoryId: "INV-PROMOS",
    title: "Midweek Reset — 10% off",
    ownerId: "own-marketing-fr",
    scope,
    publishWindow: { start: "2026-10-01", end: "2026-11-30" },
    bookingWindow: { start: "2026-10-01", end: "2026-11-29" },
    stayWindow: { start: "2026-11-01", end: "2026-11-30" },
    subjectKey: "offer:example-stays-riverton:midweek-reset",
    matchTerms: ["Midweek Reset"],
    value: { offerName: "Midweek Reset", discountPercent: 10, includes: [], terms: "10% off Sunday–Wednesday nights." },
  },
  {
    ...common,
    id: "SRC-BR-EXS-TERMS",
    claimType: "brand_rule",
    inventoryId: "INV-BRAND-ASSETS",
    title: "Example Stays exclusive vocabulary",
    ownerId: "own-brand",
    scope: { brandIds: [], propertyIds: [], regions: [] },
    publishWindow: ALWAYS,
    subjectKey: "brand:example-stays:exclusive-terms",
    matchTerms: [],
    value: { ruleKind: "exclusive_terms", exclusiveTo: "example-stays", terms: ["Stay Studio"] },
  },
  {
    ...common,
    id: "SRC-BR-EXS-VOICE",
    claimType: "brand_rule",
    inventoryId: "INV-VOICE",
    title: "Example Stays voice & email standards",
    ownerId: "own-brand",
    scope: { brandIds: ["example-stays"], propertyIds: [], regions: ["US"] },
    publishWindow: ALWAYS,
    subjectKey: "brand:example-stays:voice",
    matchTerms: [],
    value: {
      ruleKind: "voice_and_assets",
      rules: ["Calm, warm, uncluttered copy", "Unsubscribe + terms + footer required"],
    },
  },
  {
    ...common,
    id: "SRC-LNK-EXS-BOOK",
    claimType: "link",
    inventoryId: "INV-LINKS",
    title: "Link — Example Stays Riverton booking page",
    ownerId: "own-digital",
    scope,
    publishWindow: ALWAYS,
    subjectKey: "link:https://example-stays.example/riverton/book",
    matchTerms: [],
    value: { url: "https://example-stays.example/riverton/book", label: "Example Stays Riverton booking page", purpose: "booking" },
  },
];

export const exampleRegistry: Registry = {
  ...staticRegistry,
  brands: [...staticRegistry.brands, exampleBrand],
  properties: [...staticRegistry.properties, exampleProperty],
  sources: [...staticRegistry.sources, ...exampleSources],
};

export const exampleCampaign: Campaign = {
  brandId: "example-stays",
  propertyId: "example-stays-riverton",
  region: "US",
  audience: "Long-stay guests",
  offerIntent: "Midweek Reset",
  sendDate: "2026-10-20",
  bookingWindow: { start: "2026-10-20", end: "2026-11-20" },
  stayWindow: { start: "2026-11-02", end: "2026-11-25" },
};
