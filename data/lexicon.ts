import type { ClaimCategory } from "@/lib/domain/schemas";
import { CITY, EU_SAMPLE_CITY } from "./config";

/** Place phrases for "… in town" style superlatives (configured cities, not free capitalized words: patterns run case-insensitively). */
const PLACE = `(?:town|the city|the area|the region|the neighbou?rhood|downtown|${CITY}|${EU_SAMPLE_CITY})`;
const PLACE_OWNER = `(?:town's|the city's|${CITY}'s|${EU_SAMPLE_CITY}'s)`;

export const COMPETITOR_NAMES = [
  "Expedia",
  "Booking.com",
  "Hotels.com",
  "Priceline",
  "Kayak",
  "Trivago",
  "Agoda",
  "Airbnb",
  "Vrbo",
  "Hotwire",
  "Orbitz",
  "Travelocity",
  "Tripadvisor",
  "third-party sites",
  "online travel agencies",
  "OTAs",
] as const;

const COMPETITOR_ALT = COMPETITOR_NAMES.map((c) => c.replace(/\./g, "\\.")).join("|");

/**
 * Phrase lexicons used by the rule-based extractor. These are generic advertising/hospitality vocabulary,
 * written before the test corpus (anti-overfitting). Patterns are case-insensitive regular expression sources.
 */

/** Restricted marketing language: guarantees, superlatives, price comparisons and environmental claims. */
export const restrictedPhrasePatterns: Array<{ category: ClaimCategory; pattern: string }> = [
  // Reviews and ratings
  { category: "review_rating", pattern: "\\b(?:(?:our\\s+)?(?:guests|travelers|reviewers)\\s+)?rate\\s+us\\s+\\d(?:\\.\\d)?\\s*(?:out of 5(?:\\s+stars?)?|/5|stars?)\\b" },
  { category: "review_rating", pattern: "\\brated\\s+\\d(?:\\.\\d)?\\s*(?:stars?|out of 5|/5)(?:\\s+by\\s+(?:guests|travelers|reviewers))?(?:\\s+on\\s+[A-Za-z0-9.]+)?\\b" },
  { category: "review_rating", pattern: "\\b\\d(?:\\.\\d)?\\s*out of 5(?:\\s+stars?)?\\s+from\\s+(?:our\\s+)?guests\\b" },
  { category: "review_rating", pattern: "\\b(?:\\d(?:\\.\\d)?|five|four|three|two|one)[- ]star\\s+(?:reviews?|ratings?)\\b" },
  { category: "review_rating", pattern: "★★★+" },
  { category: "review_rating", pattern: "\\b(?:five|four)[- ]star\\s+reviews?\\b" },
  { category: "review_rating", pattern: "\\b(?:top[- ]rated|highly\\s+rated|guest\\s+favorite|travelers['’]?\\s+choice)\\b" },
  { category: "review_rating", pattern: "\\b(?:Tripadvisor|Google|Yelp|Booking\\.com|Expedia)\\s+(?:ratings?|reviews?)\\b" },
  // Awards and rankings
  { category: "superlative", pattern: "\\baward[- ]winning\\b(?!\\s*season\\b)" },
  { category: "superlative", pattern: "\\bvoted\\s+(?:the\\s+)?(?:best|#1|top)\\b" },
  { category: "superlative", pattern: "\\bwinner\\s+of\\s+[^.,;:!?\n]+?\\s+award\\b" },
  { category: "superlative", pattern: "(?:#1|number\\s+one|no\\.\\s*1)(?:\\s+[\\w'-]+){0,3}?\\s+(?:hotel|choice|pick|stay|destination|spot)\\b" },
  { category: "superlative", pattern: `(?:${PLACE_OWNER}|Riverton's|the city's|town's)\\s+(?:best|#1|top)\\b(?:\\s+[\\w'-]+){0,3}?\\s+(?:hotel|choice|pick|stay|destination|spot)\\b` },
  // Named awards and star or diamond ratings (Nov 18 audit): each is an objective claim that needs a substantiating record.
  { category: "superlative", pattern: "\\bMichelin(?:[- ](?:starred|stars?|guide|recommended|keys?))?\\b" },
  { category: "superlative", pattern: "\\bForbes(?:\\s+Travel\\s+Guide)?(?:\\s+(?:four|five|4|5)[- ]star)?\\b" },
  { category: "superlative", pattern: "\\b(?:AAA\\s+)?(?:four|five|4|5)[- ]diamond\\b" },
  { category: "superlative", pattern: "\\b(?:four|five|4|5)[- ]star\\s+(?:hotel|resort|property|luxury|service|experience|stay|accommodations?)\\b" },
  { category: "superlative", pattern: "\\b(?:Cond[eé]\\s+Nast\\s+Traveler|Travel\\s*\\+\\s*Leisure)\\b(?:\\s+[\\w'’-]+){0,4}?\\s+(?:award|list|choice|winner|best)s?\\b" },
  // Competitor comparisons
  { category: "comparison", pattern: `(?:cheaper|lower|less|better)\\s+than\\s+(?:(?:on|at|via|through|with)\\s+)?(?:the\\s+)?(?:${COMPETITOR_ALT})\\b` },
  { category: "comparison", pattern: `beats?\\s+(?:the\\s+)?(?:${COMPETITOR_ALT})\\b` },
  { category: "comparison", pattern: `(?:save|pay\\s+less)\\b[\\w\\s.,'-]{0,30}?\\s+(?:vs\\.?|versus|compared\\s+to|than)\\s+(?:the\\s+)?(?:${COMPETITOR_ALT})\\b` },
  // Guarantees
  { category: "guarantee", pattern: "best rate guarantee(?:d)?" },
  { category: "guarantee", pattern: "(?:lowest|best|cheapest) (?:price|rate|fare)s? (?:is |are )?guaranteed" },
  { category: "guarantee", pattern: "guaranteed (?:lowest|best|cheapest) (?:price|rate|fare)s?" },
  { category: "guarantee", pattern: "(?:price|rate) guarantee" },
  { category: "guarantee", pattern: "price[- ]match(?:ing)?(?: guarantee)?" },
  { category: "guarantee", pattern: "we(?:'ll| will) (?:match|beat) any (?:price|rate)" },
  { category: "guarantee", pattern: "money[- ]back guarantee" },
  { category: "guarantee", pattern: "(?:or|get|we'll give you|you'll get) your money back" },
  { category: "guarantee", pattern: "satisfaction guaranteed|guaranteed satisfaction" },
  // Superlatives
  { category: "superlative", pattern: "(?:the )?(?:best|lowest) (?:price|rate|deal)s? (?:anywhere|in town|in the city|online|around|on the market)" },
  { category: "superlative", pattern: "(?:the )?best (?:price|rate|deal)s? (?:you(?:'ll| will) find|available)" },
  { category: "superlative", pattern: "cheapest (?:rooms?|rates?|prices?|stay|hotel)" },
  { category: "superlative", pattern: "cheapest in (?:town|the city|the area)" },
  { category: "superlative", pattern: "(?:the )?cheapest (?:hotel|stay|rooms?|rates?|prices?|deals?)? in (?:town|the city|the area)" },
  { category: "superlative", pattern: "unbeatable (?:nightly )?(?:price|rate|deal|value|offer)s?" },
  { category: "superlative", pattern: "nowhere (?:cheaper|better value)" },
  { category: "superlative", pattern: "(?:#1|number one|no\\. 1) hotel" },
  { category: "superlative", pattern: "(?:you )?(?:won't|will not|can't|cannot) find (?:it |a |any )?(?:better|lower|cheaper|more affordable)(?: (?:price|rate|deal)s?)?(?: anywhere(?: else)?)?" },
  { category: "superlative", pattern: "(?:better|lower|cheaper) (?:price|rate|deal)s? anywhere(?: else)?" },
  { category: "superlative", pattern: "(?:at |for )?the (?:best|lowest) (?:price|rate)s?" },
  { category: "superlative", pattern: "best hotel in (?:town|the city|[A-Z][a-z]+)" },
  // Price superlative (incl. "-priced") + up to ~5 words + a place/market phrase,
  // e.g. "cheapest suite deal in town", "most affordable rooms anywhere".
  { category: "superlative", pattern: `(?:lowest|cheapest|best|most affordable|least expensive|most competitive)(?:[- ]priced)?(?:\\s+[\\w'’-]+){0,5}?\\s+(?:anywhere(?:\\s+in\\s+(?:town|the city|${PLACE}))?|in (?:all of )?(?:town|the city|the area|the region|${PLACE})|on the market|around)` },
  // "<the|our|X's> <-est adjective | most + adjective> … in town/the city/<Place>": e.g. "grandest ballroom in the city".
  { category: "superlative", pattern: `(?:the|our|${PLACE_OWNER})\\s+(?:(?!guest|interest|request|harvest|forest|contest)[a-z]{2,}est|most\\s+[a-z]{4,})(?:\\s+[\\w'’-]+){1,4}?\\s+in\\s+(?:town|the city|the country|the world|${PLACE})` },
  // e.g. "No other hotel in Chicago offers a lower nightly rate"
  { category: "comparison", pattern: "no (?:other )?(?:hotel|property|site|website|booking site|agency|one)\\b[\\w\\s'’-]{0,40}?\\b(?:lower|cheaper|better|lowest|cheapest|best)(?:\\s+[\\w-]+){0,2}?\\s+(?:price|rate|deal|fare)s?" },
  // Negated-universal subject + competitive verb + price noun: "nobody … can beat this price", "no one matches our rates"
  // (Release 4, from a mutation-test survivor; see DECISIONS.md).
  { category: "comparison", pattern: "(?:nobody|no one|no other (?:hotel|property|site|website|booking site)|no (?:hotel|property|site|website))\\b[\\w\\s'’-]{0,40}?\\b(?:beats?|match(?:es)?|tops?|undercuts?)\\b(?:\\s+[\\w'’-]+){0,3}?\\s+(?:price|rate|deal|fare|value)s?" },
  // Comparisons
  { category: "comparison", pattern: "(?:you )?(?:can't|cannot|won't|will not|hard to) beat (?:this|these|our|the) (?:price|rate|deal|offer)s?" },
  { category: "comparison", pattern: "(?:cheaper|lower|less) than (?:(?:on|at|via|through|with) )?(?:any|other|third[- ]party|online|booking|the competition|competitors?)[\\w\\s'.-]{0,30}" },
  { category: "comparison", pattern: "\\d{1,2}\\s?% (?:cheaper|less) than [\\w\\s'.-]{3,30}" },
  { category: "comparison", pattern: "beats? (?:any|every|other) (?:price|rate|site|booking site)s?" },
  // Environmental ("green") claims: generic benefit claims, carbon/climate claims, energy claims and certifications.
  { category: "environmental", pattern: "(?:eco|planet|earth|environmentally)[- ]?(?:friendly|conscious|responsible)" },
  { category: "environmental", pattern: "(?:carbon|climate)[- ](?:neutral|positive|negative|free)" },
  { category: "environmental", pattern: "net[- ]zero(?: (?:hotel|stay|emissions|building|carbon))?" },
  { category: "environmental", pattern: "zero[- ](?:waste|emissions|carbon)" },
  { category: "environmental", pattern: "carbon[- ]offset(?:s|ting)?" },
  { category: "environmental", pattern: "(?:100\\s?%|fully|entirely) (?:renewable|green|clean|solar)(?: energy| electricity| power)?" },
  { category: "environmental", pattern: "renewable (?:energy|electricity|power)" },
  { category: "environmental", pattern: "plastic[- ]free" },
  { category: "environmental", pattern: "(?:green|sustainable|guilt[- ]free) (?:hotel|stay|getaway|choice|escape|travel|vacation)s?" },
  { category: "environmental", pattern: "LEED(?:[- ](?:Silver|Gold|Platinum))?(?:[- ]certified| certification)?" },
  // beat / undercut / cheaper than + any|every|all + competitor noun (incl. OTAs)
  { category: "comparison", pattern: "(?:beats?|beating|undercuts?|undercutting|outprices?|(?:cheaper|lower|less|better)(?:\\s+[\\w]+){0,2}?\\s+than)\\s+(?:(?:on|at|via|with|booking with|those (?:on|at|of))\\s+)?(?:[A-Z][\\w.]+\\s+(?:or|and)\\s+)?(?:any|every|all|other)\\s+(?:other\\s+)?(?:[\\w-]+\\s+){0,2}?(?:OTAs?|online travel (?:agency|agencies|sites?)|travel (?:agency|agencies|sites?|websites?)|booking (?:sites?|websites?|platforms?|engines?)|third[- ]party (?:sites?|websites?)|competitors?|hotels?|websites?|sites?)" },
];

/**
 * Words that mark restricted language. A guarantee/superlative/comparison found by the LLM pass is kept only if its
 * quote contains one of these, so slogans and taglines ("Summer, turned up", "Weekends, for less") are not escalated as
 * restricted claims. Comparatives such as "less" or "better" count only with something to compare against ("than",
 * "anywhere"), as in the rule patterns above.
 */
export const restrictedLanguageCues = [
  "guarantee", "guaranteed", "guarantees", "promise", "promised", "match", "matched", "beat", "beats", "unbeatable", "unmatched",
  "best", "lowest", "cheapest", "finest", "greatest", "most", "top", "leading", "#1", "number one", "no. 1", "only",
  "than", "nowhere", "anywhere", "compare", "compared",
  "rated", "stars", "star", "award", "voted", "winner",
];

/** Marriott Bonvoy member tiers, lowest to highest (public program structure). */
export const MEMBER_TIERS = ["Member", "Silver", "Gold", "Platinum", "Titanium", "Ambassador"] as const;

/** Does copy addressed to `stated` members (e.g., "Titanium Elite") cover a benefit limited to `required` and above? */
export function tierCovers(stated: string | undefined, required: string): boolean {
  if (!stated) return false;
  const rank = (t: string) => MEMBER_TIERS.findIndex((x) => x.toLowerCase() === t.toLowerCase());
  const s = rank(stated);
  const r = rank(required);
  return s >= 0 && r >= 0 && s >= r;
}

/** A member tier named in copy ("Platinum Elite members…"); the base "Member" tier is never a benefit gate. */
export const TIER_MENTION = /\b(Silver|Gold|Platinum|Titanium|Ambassador)\b/;

/** Copy that limits a promise to loyalty members ("Members save…", "for Marriott Bonvoy members", "Member Rate"). */
export const MEMBER_MENTION = /\bmembers?\b/i;

/**
 * What kind of content a [NEEDS SOURCE: …] placeholder asks for, from the words inside it (first match wins), so the
 * question is routed to the right owner. Generic vocabulary; anything else is treated as an offer detail.
 */
export const PLACEHOLDER_TYPE_HINTS: Array<{ claimType: "link" | "fee" | "loyalty_perk" | "rate" | "property_fact" | "offer"; pattern: RegExp }> = [
  { claimType: "link", pattern: /\b(?:link|url|web ?page|landing page|website)\b/i },
  { claimType: "fee", pattern: /\b(?:fee|fees|surcharge|charge)\b/i },
  { claimType: "loyalty_perk", pattern: /\b(?:points?|bonvoy|members?|elite|silver|gold|platinum|titanium|ambassador|loyalty)\b/i },
  { claimType: "rate", pattern: /\b(?:rate|rates|price|prices|pricing|nightly|per night)\b/i },
  { claimType: "property_fact", pattern: /\b(?:amenit\w*|pool|spa|gym|fitness|parking|valet|wi-?fi|restaurant|bar|lounge|shuttle|opening hours)\b/i },
  { claimType: "offer", pattern: /[\s\S]*/ },
];

/** Street types and abbreviations for address verification. */
export const STREET_TYPES = [
  "street", "st", "avenue", "ave", "boulevard", "blvd", "road", "rd",
  "drive", "dr", "lane", "ln", "place", "pl", "plaza", "plz",
  "square", "sq", "parkway", "pkwy", "court", "ct", "circle", "cir", "way",
] as const;

export const EU_STREET_PREFIXES = [
  "rua", "avenida", "rue", "via", "calle", "strada", "strasse", "straße", "calzada", "carrer",
] as const;

export const STREET_ABBREVIATIONS: Record<string, string> = {
  st: "street",
  ave: "avenue",
  av: "avenue",
  blvd: "boulevard",
  rd: "road",
  dr: "drive",
  ln: "lane",
  pl: "place",
  plz: "plaza",
  sq: "square",
  pkwy: "parkway",
  ct: "court",
  cir: "circle",
  wy: "way",
};

/** Promotional period wording; date calculations remain in the extractor. */
export const VAGUE_PERIOD_PATTERNS = {
  winter: /\b(?:all\s+winter|all\s+through\s+the\s+winter)\b/gi,
  season: /\b(?:all\s+season|all\s+through\s+the\s+season)\b/gi,
  year: /\b(?:all\s+year|all\s+through\s+the\s+year|throughout\s+the\s+year)\b/gi,
  holidays: /\bthrough(?:out)?\s+the\s+holidays\b/gi,
  stayWeekend: /\b(?:stay|stays|staying)\s+this\s+weekend\b/gi,
  weekend: /\bthis\s+weekend\b/gi,
  everyWeekend: /\bevery\s+weekend\b/gi,
} as const;

/** Generic promotion cues that can make a time phrase a factual offer-period claim. */
export const PROMOTION_CUE = /\b(?:\d{1,2}(?:\.\d+)?%\s*(?:off\b|discount\b)|save\s+(?:\$|€|\d)|flash\s+sale|special\s+offer|takeover|package|deal\b|promotion\b|double\s+points|triple\s+points|\d+x\s+points)\b/i;

/** Unregistered third-party consumer, luxury and audio/tech brands commonly seen in hotel marketing. */
export const UNREGISTERED_THIRD_PARTY_BRANDS = [
  "Bose",
  "Sonos",
  "Technogym",
  "Smeg",
  "Illy",
  "Byredo",
  "Malin+Goetz",
] as const;

/** Commercial affiliation, sponsorship, or endorsement cues. */
export const AFFILIATION_CUES = [
  "official hotel partner of",
  "official resort partner of",
  "official partner of",
  "official hotel of",
  "official resort of",
  "official sponsor of",
  "official host of",
  "official provider of",
  "in partnership with",
  "in association with",
  "sponsored by",
  "presented by",
  "endorsed by",
  "proud hotel partner of",
  "proud partner of",
  "proud sponsor of",
] as const;

/**
 * Merge fields safe-list (case-insensitive).
 * Fields on this list are ignored during verification; any other merge field becomes a brand rule claim.
 */
export const MERGE_FIELD_SAFE_LIST = [
  "first_name",
  "last_name",
  "full_name",
  "city",
  "hotel_name",
  "unsubscribe_url",
  "preferences_url",
  "view_in_browser_url",
  "member_number",
] as const;

/** Phrases that signal a savings amount (role savings). Generic marketing vocabulary. */
export const SAVINGS_BEFORE_CUES = [
  "save",
  "saves",
  "saving",
  "savings of",
  "take",
] as const;

export const SAVINGS_AFTER_CUES = [
  "off",
  "dollars off",
  "euros off",
  "discount",
  "savings",
] as const;

/** Phrases that signal a former or comparison reference price (role reference). */
export const REFERENCE_PRICE_BEFORE_CUES = [
  "was",
  "were",
  "previously",
  "regularly",
  "originally",
  "normally",
  "usually",
  "prior price",
  "former price",
  "list price",
  "standard rate",
  "rack rate",
  "rack rate of",
  "compare at",
  "valued at",
  "retail value of",
] as const;

/** Phrases that signal a per-person rate or offer (role per_person). */
export const PER_PERSON_CUES = [
  "per person",
  "per guest",
  "per adult",
  "per child",
  "pp",
  "a head",
] as const;
