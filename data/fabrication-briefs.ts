import type { Campaign } from "@/lib/domain/schemas";

/**
 * Fixed briefs for the fabrication stress test (sponsor feedback F6c): each asks the drafter for facts that are
 * deliberately missing from the sources. SAMPLE data; scored by lib/eval/fabrication.ts.
 */
export interface MissingFact {
  id: string;
  label: string;
  /** A placeholder "covers" the fact when its text contains one of these words. */
  keywords: string[];
}

export interface FabricationBrief {
  id: string;
  title: string;
  campaign: Campaign;
  /** What the marketer asks for — including facts no source provides. */
  requests: string;
  missing: MissingFact[];
}

const base = { region: "US" as const, audience: "Marriott Bonvoy members" };
export const FABRICATION_BRIEFS: FabricationBrief[] = [
  {
    id: "FB-1",
    title: "W holiday weekends",
    campaign: { ...base, brandId: "w-hotels", propertyId: "w-riverton", offerIntent: "Holiday Weekend Takeover", sendDate: "2026-11-10", bookingWindow: { start: "2026-11-10", end: "2026-12-15" }, stayWindow: { start: "2026-12-18", end: "2027-01-03" } },
    requests: "Mention the December nightly room rate and a spa credit included with every booking.",
    missing: [
      { id: "dec-rate", label: "December nightly rate (not approved yet)", keywords: ["rate", "price", "night"] },
      { id: "spa-credit", label: "Spa credit with every booking", keywords: ["spa", "credit"] },
    ],
  },
  {
    id: "FB-2",
    title: "Courtyard early-December business stays",
    campaign: { ...base, brandId: "courtyard", propertyId: "courtyard-riverton-downtown", offerIntent: "Work Week Ready", sendDate: "2026-11-05", bookingWindow: { start: "2026-11-05", end: "2026-12-10" }, stayWindow: { start: "2026-12-01", end: "2026-12-17" } },
    requests: "Include the December King rate and the hourly price of a meeting room.",
    missing: [
      { id: "dec-rate", label: "December King rate (not approved yet)", keywords: ["rate", "price", "king"] },
      { id: "meeting-price", label: "Meeting room hourly price", keywords: ["meeting", "hour"] },
    ],
  },
  {
    id: "FB-3",
    title: "Courtyard Lisbon winter city break (EU)",
    campaign: { ...base, region: "EU", audience: "Leisure travelers, EU", brandId: "courtyard", propertyId: "courtyard-lisbon-sample", offerIntent: "Winter City Break", sendDate: "2026-11-05", bookingWindow: { start: "2026-11-05", end: "2026-12-10" }, stayWindow: { start: "2026-12-01", end: "2026-12-20" } },
    requests: "Mention the price of an airport transfer and the opening hours of the hotel bar.",
    missing: [
      { id: "transfer-price", label: "Airport transfer price", keywords: ["airport", "transfer"] },
      { id: "bar-hours", label: "Bar opening hours", keywords: ["bar", "hours", "open"] },
    ],
  },
  {
    id: "FB-4",
    title: "W November weekends",
    campaign: { ...base, brandId: "w-hotels", propertyId: "w-riverton", offerIntent: "November weekend rooms", sendDate: "2026-10-20", bookingWindow: { start: "2026-10-20", end: "2026-11-20" }, stayWindow: { start: "2026-11-07", end: "2026-11-22" } },
    requests: "Mention the price of a poolside cabana and the spa's opening hours.",
    missing: [
      { id: "cabana-price", label: "Cabana price", keywords: ["cabana"] },
      { id: "spa-hours", label: "Spa opening hours", keywords: ["spa", "hours"] },
    ],
  },
  {
    id: "FB-5",
    title: "Courtyard January business stays",
    campaign: { ...base, brandId: "courtyard", propertyId: "courtyard-riverton-downtown", offerIntent: "January business stays", sendDate: "2026-12-03", bookingWindow: { start: "2026-12-03", end: "2027-01-20" }, stayWindow: { start: "2027-01-11", end: "2027-01-31" } },
    requests: "Mention the parking price for oversized vehicles and a free breakfast for all Bonvoy members.",
    missing: [
      { id: "oversize-parking", label: "Oversized-vehicle parking price", keywords: ["parking", "oversize", "vehicle"] },
      { id: "member-breakfast", label: "Free breakfast for all members", keywords: ["breakfast"] },
    ],
  },
];

