import { LLM_SENTENCE_VALUE } from "@/lib/extract";
import { splitSentences } from "@/lib/extract/text";
import type { Registry } from "@/lib/domain/registry";
import type { Campaign, Claim, EmailDraft, EmailPart, Property, Source } from "@/lib/domain/schemas";
import { exampleProperty, exampleRegistry } from "../fixtures/example-brand";

/**
 * Invented facts for the source-linking tests: one fictional inn of the test-only Example Stays brand, with its own fact
 * sheet, rate, fee, offers and a loyalty benefit. Nothing here comes from the test corpus or the committed registry.
 */
const GROUNDED = "Test-only invented facts for the source-linking tests; not modeled on any real hotel.";
const ALWAYS = { start: "2026-01-01", end: "2027-12-31" };
const sample = { kind: "SAMPLE" as const, note: "Test-only stub.", groundedIn: GROUNDED };
const common = { status: "approved" as const, version: "v1", provenance: sample, lastVerified: "2026-10-01" };

export const inn: Property = {
  ...exampleProperty,
  id: "lantern-quay-inn",
  name: "Lantern Quay Inn",
  addressLine: "8 Lantern Quay, Riverton (fictional)",
  amenities: [
    { featureId: "bike_rental", available: true, complimentary: true, detail: "Loaner bicycles for guests, 7 am–7 pm." },
    { featureId: "mobile_key", available: true, complimentary: true, detail: "Phone-as-key entry through the guest app." },
    { featureId: "self_parking", available: true, complimentary: false, detail: "Covered garage, $23 per night." },
    { featureId: "airport_shuttle", available: false, complimentary: false, detail: "No shuttle service." },
    { featureId: "live_dj", available: true, complimentary: true, detail: "Quayside jazz trio Friday–Saturday from 8 pm." },
    // Also on the sister hotel's fact sheet (tests/fixtures/example-brand.ts), for the same-fact-at-this-hotel tests.
    { featureId: "wifi", available: true, complimentary: true, detail: "Fast wireless internet in every loft." },
  ],
};
const scope = { brandIds: ["example-stays"], propertyIds: [inn.id], regions: ["US" as const] };
const otherScope = { brandIds: ["example-stays"], propertyIds: [exampleProperty.id], regions: ["US" as const] };

export const innSources: Source[] = [
  {
    ...common,
    id: "SRC-FACT-LQI",
    claimType: "property_fact",
    inventoryId: "INV-FACTS",
    title: "Lantern Quay Inn — property fact sheet",
    ownerId: "own-propops-fr",
    scope,
    publishWindow: ALWAYS,
    stayWindow: ALWAYS,
    subjectKey: "facts:lantern-quay-inn",
    matchTerms: [],
    value: {
      amenities: inn.amenities,
      location: [{ place: "Riverton Old Mill", aliases: ["the old mill"], walkMinutes: 9 }],
      renovation: { completedOn: "2026-03-14", scope: "all guest rooms" },
    },
  },
  {
    ...common,
    id: "SRC-RATE-LQI-LOFT",
    claimType: "rate",
    inventoryId: "INV-RATES",
    title: "Lantern Quay Inn — Loft, late 2026",
    ownerId: "own-revenue-fr",
    scope,
    publishWindow: { start: "2026-10-01", end: "2026-12-31" },
    bookingWindow: { start: "2026-10-01", end: "2026-12-30" },
    stayWindow: { start: "2026-11-01", end: "2026-12-31" },
    subjectKey: "rate:lantern-quay-inn:loft",
    matchTerms: [],
    value: { roomType: "Loft", amount: 167, currency: "USD", per: "night" },
  },
  {
    ...common,
    id: "SRC-FEE-LQI-AMENITY",
    claimType: "fee",
    inventoryId: "INV-RATES",
    title: "Lantern Quay Inn — quay fee",
    ownerId: "own-revenue-fr",
    scope,
    publishWindow: ALWAYS,
    stayWindow: ALWAYS,
    subjectKey: "fee:lantern-quay-inn:quay",
    matchTerms: [],
    value: { feeName: "quay fee", kind: "optional", amount: 13, currency: "USD", per: "stay" },
  },
  {
    ...common,
    id: "SRC-OFF-LQI-LONG",
    claimType: "offer",
    inventoryId: "INV-PROMOS",
    title: "Long Quay Weekend",
    ownerId: "own-marketing-fr",
    scope,
    publishWindow: { start: "2026-10-01", end: "2026-12-31" },
    bookingWindow: { start: "2026-10-01", end: "2026-12-20" },
    stayWindow: { start: "2026-11-01", end: "2026-12-31" },
    subjectKey: "offer:lantern-quay-inn:long-weekend",
    matchTerms: ["Long Quay Weekend"],
    value: { offerName: "Long Quay Weekend", includes: ["self_parking"], minNights: 3, terms: "Garage parking at no charge for stays of three nights or more." },
  },
  {
    ...common,
    id: "SRC-OFF-LQI-AUTUMN",
    claimType: "offer",
    inventoryId: "INV-PROMOS",
    title: "Autumn Lantern Nights",
    ownerId: "own-marketing-fr",
    scope,
    publishWindow: { start: "2026-08-01", end: "2026-10-31" },
    bookingWindow: { start: "2026-08-01", end: "2026-10-30" },
    stayWindow: { start: "2026-09-01", end: "2026-10-31" },
    subjectKey: "offer:lantern-quay-inn:autumn",
    matchTerms: ["Autumn Lantern Nights"],
    value: { offerName: "Autumn Lantern Nights", discountPercent: 17, includes: [], terms: "17% off stays in autumn." },
  },
  {
    ...common,
    status: "draft",
    id: "SRC-OFF-LQI-WINTER",
    claimType: "offer",
    inventoryId: "INV-PROMOS",
    title: "Winter Quay Escape",
    ownerId: "own-marketing-fr",
    scope,
    publishWindow: ALWAYS,
    bookingWindow: ALWAYS,
    stayWindow: ALWAYS,
    subjectKey: "offer:lantern-quay-inn:winter",
    matchTerms: ["Winter Quay Escape"],
    value: { offerName: "Winter Quay Escape", includes: ["breakfast"], terms: "Breakfast for two each morning." },
  },
  {
    ...common,
    id: "SRC-OFF-EXS-CANAL",
    claimType: "offer",
    inventoryId: "INV-PROMOS",
    title: "Canal Kayak Morning",
    ownerId: "own-marketing-fr",
    scope: otherScope,
    publishWindow: ALWAYS,
    bookingWindow: ALWAYS,
    stayWindow: ALWAYS,
    subjectKey: "offer:example-stays-riverton:canal",
    matchTerms: ["Canal Kayak Morning"],
    value: { offerName: "Canal Kayak Morning", includes: [], terms: "Guided canal kayak at 6:30 am on Sundays." },
  },
];

export const linkRegistry: Registry = {
  ...exampleRegistry,
  properties: [...exampleRegistry.properties, inn],
  sources: [...exampleRegistry.sources, ...innSources],
};

export const innCampaign: Campaign = {
  brandId: "example-stays",
  propertyId: inn.id,
  region: "US",
  audience: "Weekend guests",
  offerIntent: "Long Quay Weekend",
  sendDate: "2026-11-12",
  bookingWindow: { start: "2026-11-12", end: "2026-11-30" },
  stayWindow: { start: "2026-11-20", end: "2026-12-10" },
};

/** One AI sentence-pass claim for a whole sentence of the draft, as lib/llm/triage.ts builds it. */
export function sentenceClaim(draft: EmailDraft, part: EmailPart, sentence: string): Claim {
  const s = splitSentences(draft[part]).find((x) => x.text === sentence);
  if (!s) throw new Error(`sentence not found: ${sentence}`);
  return {
    id: `llm-sentence-${part}-${s.start}-${s.end}`,
    part,
    start: s.start,
    end: s.end,
    text: s.text,
    sentenceId: `${part}:${s.index}`,
    claimType: "property_fact",
    value: { kind: "feature", featureId: null, name: LLM_SENTENCE_VALUE, complimentary: false, unreviewed: true },
    subjectRefs: [],
    confidence: 0.5,
    extractor: "llm",
  };
}
