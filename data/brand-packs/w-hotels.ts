import type { BrandPack } from "@/lib/domain/brand-resolver";

/**
 * Brand pack: W Hotels. Voice data is the TEAM'S INTERPRETATION of public brand positioning, written for this POC —
 * not a Marriott brand standard. Text wordmark only.
 */
export const wHotels: BrandPack = {
  id: "w-hotels",
  name: "W Hotels",
  shortName: "W",
  domains: ["w-hotels.example"],
  theme: { accent: "#a21caf", accentSoft: "#fdf4ff" },
  inventoryId: "INV-VOICE",
  groundedIn: "Team's interpretation of public W Hotels positioning (brand website, press and social copy); not a Marriott brand standard.",
  positioning: "Lifestyle luxury: bold design, music and nightlife energy, and a confident, provocative attitude.",
  voiceDescriptors: ["bold", "playful", "provocative", "nightlife / design / music", "short punchy lines", "confident second person"],
  voiceDo: [
    "Lead with energy: short, punchy lines",
    "Talk to the reader as 'you'",
    "Reference design, music, nightlife and the scene",
    "Be confident and a little cheeky — never crude",
  ],
  voiceDont: [
    "Corporate or productivity framing",
    "Discount-store language ('cheap', 'bargain')",
    "Long, hedged sentences",
    "Courtyard vocabulary (e.g., 'The Bistro')",
  ],
  bannedPhrases: ["cheap", "bargain", "budget-friendly", "no frills", "dear valued guest", "productive", "productivity", "business traveler"],
  exclusiveTerms: ["Whatever/Whenever", "W Insider", "WET Deck", "W Lounge", "WOW Suite", "Extreme WOW Suite"],
  requiredElements: [],
  ipRules: ["Text wordmark only — never generate or recreate the W logo.", "Partner and designer names require a rights check before use."],
  style: { maxAvgSentenceWords: 14, maxExclamationsPer100Words: 4, secondPersonExpected: true },
  voiceNote: "Team's interpretation of public W Hotels positioning (sample, not a brand standard).",
  toneTargets: {
    funny_serious: { target: 2, rationale: "Playful language leaves room for wit.", groundedIn: "Team's interpretation of public W Hotels website and social copy; not a Marriott standard." },
    formal_casual: { target: 5, rationale: "Direct, conversational copy favors casual language.", groundedIn: "Team's interpretation of public W Hotels website and social copy; not a Marriott standard." },
    respectful_irreverent: { target: 4, rationale: "The provocative attitude allows some cheekiness without being crude.", groundedIn: "Team's interpretation of public W Hotels website and social copy; not a Marriott standard." },
    enthusiastic_matter_of_fact: { target: 1, rationale: "Music and nightlife positioning calls for high energy.", groundedIn: "Team's interpretation of public W Hotels website and social copy; not a Marriott standard." },
  },
  // Words that also appear in plain facts ("per night", "late checkout", "show") are left out: they are not register cues.
  registerWords: ["nightlife", "tonight", "late-night", "after dark", "after hours", "scene", "dj", "music", "playlist", "rooftop", "design", "bold", "party", "vibe", "glow", "louder", "tempo"],
  copy: {
    subjectWithOffer: "{offer}: you're on the list",
    subjectNoOffer: "{city} after dark",
    preheaderWithDiscount: "{percent}% off at {property}. Book by {bookBy}.",
    preheaderNoDiscount: "Your next night out starts at {property}.",
    opener: "Show up. Turn it up.",
    offerLineWithParts: "{offer} is on for stays {stay}: {parts}.",
    offerLineNoParts: "{offer} is on for stays {stay}.",
    includesLine: " It comes with {includes}.",
    amenitiesLine: "Your playground: {amenities}. Need anything? Our {signature} service is on it.",
    ctaLabel: "Book it",
    otherBrandRiskLine: "Start your morning with breakfast at {otherTerm}.",
    amenityOrder: ["rooftop_pool", "bar_lounge", "spa", "fitness_center"],
    // Wording per traveler profile: no price, perk, amenity, date, superlative or guarantee of its own.
    profiles: {
      business: {
        subjectWithOffer: "{offer}: off the clock",
        subjectNoOffer: "{city}, off the clock",
        preheaderNoDiscount: "Close the laptop. {property} takes it from here.",
        opener: "Clock out. Turn it up.",
        amenitiesLine: "After hours: {amenities}. Need anything? Our {signature} service is on it.",
        amenityLead: ["bar_lounge"],
      },
      leisure: {
        subjectWithOffer: "{offer}: your time off just got louder",
        subjectNoOffer: "{city}, on your own time",
        preheaderNoDiscount: "Your time off starts at {property}.",
        opener: "No alarm. No agenda. Turn it up.",
        amenitiesLine: "Your playground, on your schedule: {amenities}. Need anything? Our {signature} service is on it.",
        amenityLead: ["rooftop_pool"],
      },
    },
  },
  fallbacks: {
    rate: "Explore current rates for your stay on our booking page.",
    offer: "Check our booking page for current offers and packages.",
    loyalty_perk: "Explore Marriott Bonvoy member benefits on our website.",
    property_fact: "Connect with our team for details about hotel amenities.",
    link: "Visit our website for more details.",
    default: "Connect with us or visit our website for current details.",
  },
};
