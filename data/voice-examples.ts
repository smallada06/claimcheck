import type { BrandId, Campaign, EmailDraft } from "@/lib/domain/schemas";
import { CITY } from "./config";

/**
 * Voice comparison examples (sponsor feedback after the Nov 6 demo): the same kind of message — a November stay offer
 * for Marriott Bonvoy members — at two hotels, each written twice: once in the hotel's own brand voice and once in the
 * other brand's voice. Both versions of a hotel's email state exactly the same facts; only the wording differs.
 *
 * Written by the team for this POC, not real Marriott emails. Nothing here is trusted: the page that shows these runs
 * every version through the checker, and tests/voice/examples.test.ts asserts that both versions of each email carry
 * the same claims and that every claim passes. SAMPLE data.
 */
export interface VoiceExample {
  id: string;
  /** The campaign both versions are checked against. */
  campaign: Campaign;
  /** Written in the hotel's own brand voice. */
  ownVoice: EmailDraft;
  /** The same facts written in another brand's voice. */
  otherVoice: EmailDraft & { voiceOf: BrandId };
}

const NOVEMBER = {
  region: "US" as const,
  audience: "Marriott Bonvoy members",
  audienceSegment: { kind: "members" as const },
  sendDate: "2026-11-10",
  bookingWindow: { start: "2026-11-10", end: "2026-11-20" },
  stayWindow: { start: "2026-11-13", end: "2026-11-29" },
};

const wFooter = `W ${CITY} · 100 Harbor Street, ${CITY}\nRates and offers subject to availability. Terms and conditions apply.\nUnsubscribe | Manage preferences`;
const cyFooter = `Courtyard ${CITY} Downtown · 250 Market Avenue, ${CITY}\nRates and offers subject to availability. Terms and conditions apply.\nUnsubscribe | Manage preferences`;
const wLink = "https://w-hotels.example/riverton/offers/winter-wet-deck-sessions";
const cyLink = "https://courtyard.example/riverton-downtown/offers/work-week-ready";

export const voiceExamples: VoiceExample[] = [
  {
    id: "VX-W-NOV",
    campaign: { ...NOVEMBER, brandId: "w-hotels", propertyId: "w-riverton", offerIntent: "Winter WET Deck Sessions" },
    ownVoice: {
      subject: "Winter WET Deck Sessions: you're on the list",
      preheader: `Your Saturdays just got louder at W ${CITY}.`,
      body: `Show up. Turn it up.\n\nWinter WET Deck Sessions is on for stays November 13 – November 29. Live DJ sets. A welcome cocktail in your hand. The heated rooftop pool, after dark.\n\nWonderful King rooms start at $289 per night — $324 per night total, including the $35 nightly destination fee.\n\nWant the spa? The lounge? Something else? Ask Whatever/Whenever. You name it.\n\nMarriott Bonvoy members save 10% with the Member Rate. Book by November 20.\n\nBook it: ${wLink}\n\n${wFooter}`,
    },
    otherVoice: {
      voiceOf: "courtyard",
      subject: `Winter WET Deck Sessions at W ${CITY}`,
      preheader: `Plan a simple, comfortable November trip to ${CITY}.`,
      body: `Planning a trip to ${CITY} this November? We've made your stay simple.\n\nWith Winter WET Deck Sessions, you get live DJ sets and a welcome cocktail on stays November 13 – November 29, and the heated rooftop pool is a convenient place to recharge after a productive day of meetings.\n\nWonderful King rooms start at $289 per night — $324 per night total, including the $35 nightly destination fee.\n\nThe essentials are covered: the spa, the lounge and our Whatever/Whenever service, which makes it easy to plan the rest of your trip. Please ask our team if you need anything else.\n\nMarriott Bonvoy members save 10% with the Member Rate. Book by November 20. We look forward to welcoming you.\n\nBook now: ${wLink}\n\n${wFooter}`,
    },
  },
  {
    id: "VX-CY-NOV",
    campaign: { ...NOVEMBER, brandId: "courtyard", propertyId: "courtyard-riverton-downtown", offerIntent: "Work Week Ready" },
    ownVoice: {
      subject: `Work Week Ready at Courtyard ${CITY} Downtown`,
      preheader: "Save 15% on your next stay. Book by November 20.",
      body: `Traveling to ${CITY} this November? We've made your stay simple.\n\nWith Work Week Ready, you get 15% off on stays November 13 – November 29.\n\nKing rooms start at $159 per night, with no resort fee.\n\nThe essentials are covered: free Wi-Fi, a 24-hour fitness center and meeting space. Start your morning at The Bistro, then head out with time to spare.\n\nMarriott Bonvoy members earn 1,000 bonus points per stay. Book by November 20.\n\nBook now: ${cyLink}\n\n${cyFooter}`,
    },
    otherVoice: {
      voiceOf: "w-hotels",
      subject: "Work Week Ready: you're on the list",
      preheader: `15% off. ${CITY} after dark. Book by November 20.`,
      body: `Show up. Turn it up.\n\nWork Week Ready is on for stays November 13 – November 29: 15% off. An epic week starts here.\n\nKing rooms start at $159 per night. No resort fee. Zero apologies.\n\nYour playground: free Wi-Fi, a 24-hour fitness center, meeting space. The Bistro sets the scene before the after-party.\n\nMarriott Bonvoy members earn 1,000 bonus points per stay. Book by November 20.\n\nBook it: ${cyLink}\n\n${cyFooter}`,
    },
  },
];

/**
 * Campaigns the comparison page drafts live with the template drafter, once per traveler profile: one hotel per brand,
 * same offer and dates, so the only thing that differs between the drafts is the reader.
 */
export const profileExampleCampaigns: Campaign[] = [
  { ...NOVEMBER, brandId: "w-hotels", propertyId: "w-riverton", offerIntent: "Winter WET Deck Sessions" },
  { ...NOVEMBER, brandId: "courtyard", propertyId: "courtyard-riverton-downtown", offerIntent: "Park & Stay" },
];

/**
 * One brand at three hotels in two regions, drafted live in the brand's standard wording: the voice stays the same;
 * the facts come from each hotel's own records and the rules from each region's rule set.
 */
export const placeExampleCampaigns: Campaign[] = [
  { ...NOVEMBER, brandId: "courtyard", propertyId: "courtyard-riverton-downtown", offerIntent: "Park & Stay" },
  { ...NOVEMBER, brandId: "courtyard", propertyId: "courtyard-riverton-airport", offerIntent: "Park, Sleep & Fly" },
  {
    brandId: "courtyard",
    propertyId: "courtyard-lisbon-sample",
    region: "EU",
    audience: "Leisure travelers, EU",
    audienceSegment: { kind: "all_guests" },
    offerIntent: "Winter City Break",
    sendDate: "2026-11-10",
    bookingWindow: { start: "2026-11-10", end: "2026-12-10" },
    stayWindow: { start: "2026-12-01", end: "2026-12-20" },
  },
];

