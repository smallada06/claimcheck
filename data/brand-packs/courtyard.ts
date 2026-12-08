import type { BrandPack } from "@/lib/domain/brand-resolver";

/**
 * Brand pack: Courtyard by Marriott. Voice data is the TEAM'S INTERPRETATION of public brand positioning, written for
 * this POC — not a Marriott brand standard. Text wordmark only.
 */
export const courtyard: BrandPack = {
  id: "courtyard",
  name: "Courtyard by Marriott",
  shortName: "Courtyard",
  domains: ["courtyard.example"],
  theme: { accent: "#0f766e", accentSoft: "#f0fdfa" },
  inventoryId: "INV-VOICE",
  groundedIn: "Team's interpretation of public Courtyard by Marriott positioning (brand website, press and social copy); not a Marriott brand standard.",
  positioning: "Practical, upbeat hotels for business and leisure travelers balancing productivity and comfort.",
  voiceDescriptors: ["practical", "upbeat", "efficient", "plain language", "business + leisure balance"],
  voiceDo: [
    "Lead with the practical benefit (Wi-Fi, workspace, location, breakfast)",
    "Use plain, friendly language",
    "Keep sentences clear and complete",
    "Show balance: get work done, then recharge",
  ],
  voiceDont: ["Hype and nightlife slang", "Unsupported superlatives", "Heavy exclamation marks", "W vocabulary (e.g., 'Whatever/Whenever', 'W Insider')"],
  bannedPhrases: ["epic", "insane", "turn up", "party all night", "lit", "wild night", "provocative", "after-party"],
  exclusiveTerms: ["The Bistro"],
  requiredElements: [],
  ipRules: ["Text wordmark only — never generate or recreate the Courtyard logo.", "Partner and designer names require a rights check before use."],
  style: { maxAvgSentenceWords: 20, maxExclamationsPer100Words: 1.5, secondPersonExpected: true },
  voiceNote: "Team's interpretation of public Courtyard by Marriott positioning (sample, not a brand standard).",
  toneTargets: {
    funny_serious: { target: 4, rationale: "Practical benefits call for a mostly serious presentation.", groundedIn: "Team's interpretation of public Courtyard by Marriott website and social copy; not a Marriott standard." },
    formal_casual: { target: 3, rationale: "Friendly plain language sits between formal and casual.", groundedIn: "Team's interpretation of public Courtyard by Marriott website and social copy; not a Marriott standard." },
    respectful_irreverent: { target: 2, rationale: "Helpful service copy favors a respectful tone.", groundedIn: "Team's interpretation of public Courtyard by Marriott website and social copy; not a Marriott standard." },
    enthusiastic_matter_of_fact: { target: 3, rationale: "Upbeat but practical copy balances energy with information.", groundedIn: "Team's interpretation of public Courtyard by Marriott website and social copy; not a Marriott standard." },
  },
  registerWords: ["work", "business", "meeting", "meetings", "productive", "easy", "simple", "comfortable", "convenient", "wi-fi", "desk", "breakfast", "recharge", "practical", "plan", "trip"],
  copy: {
    subjectWithOffer: "{offer} at {property}",
    subjectNoOffer: "Plan your stay at {property}",
    preheaderWithDiscount: "Save {percent}% on your next stay. Book by {bookBy}.",
    preheaderNoDiscount: "Simple, comfortable stays in {city}.",
    opener: "Traveling to {city}? We've made your stay simple.",
    offerLineWithParts: "With {offer}, you get {parts} on stays {stay}.",
    offerLineNoParts: "With {offer}, you get more for your stay on stays {stay}.",
    includesLine: " It comes with {includes}.",
    amenitiesLine: "The essentials are covered: {amenities}.",
    ctaLabel: "Book now",
    otherBrandRiskLine: "Your {otherTerm} will make it happen.",
    amenityOrder: ["wifi", "fitness_center", "meeting_space", "restaurant", "ev_charging"],
    restaurantPhrase: "dinner at {signature}",
    // Wording per traveler profile: no price, perk, amenity, date, superlative or guarantee of its own.
    profiles: {
      business: {
        subjectWithOffer: "{offer} for your next work trip",
        subjectNoOffer: "Your work trip to {city}, made simple",
        preheaderNoDiscount: "A comfortable base for a busy week in {city}.",
        opener: "In {city} for work? We've made the trip simple.",
        amenitiesLine: "What you need to get work done: {amenities}.",
        amenityLead: ["wifi", "meeting_space"],
      },
      leisure: {
        subjectWithOffer: "{offer}: time off in {city}, made easy",
        subjectNoOffer: "Time off in {city}, without the fuss",
        preheaderNoDiscount: "A comfortable room and an easy start to your time away.",
        opener: "Taking some time off in {city}? We've made it easy.",
        amenitiesLine: "The basics are taken care of, so your time is your own: {amenities}.",
        amenityLead: ["fitness_center"],
      },
    },
  },
  fallbacks: {
    rate: "Find current rates for your dates on our booking page.",
    offer: "Check our booking page for current promotions.",
    property_fact: "Contact our front desk team for details about hotel amenities.",
  },
};
