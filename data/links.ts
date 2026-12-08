import type { DateWindow, LinkPurpose, Scope, Source } from "@/lib/domain/schemas";

/**
 * Approved link repository (inventory INV-LINKS, sponsor feedback F5). Every URL an email may contain, per brand and
 * property, plus shared enterprise pages and the FAQ pages shown in next steps. Domains use the reserved `.example`
 * TLD (RFC 2606) so no real Marriott URL is invented. A link on an approved domain that is not listed here needs
 * clarification; a link to another brand's domain or an unknown domain is escalated.
 */

/** Enterprise domains approved for every brand (loyalty pages and the internal brand hub). */
export const ENTERPRISE_DOMAINS = ["bonvoy.example", "brandhub.example"];

/** Allowed link query parameters (F5, R6.7). UTM tracking parameters pass; all other query parameters require review. */
export const ALLOWED_QUERY_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
] as const;

const ALWAYS: DateWindow = { start: "2026-01-01", end: "2027-12-31" };
const GROUNDED = "Link structure of public brand websites (property page, booking, offers, loyalty terms); the domain is a reserved .example name, so no real URL is invented.";
const W_SCOPE: Scope = { brandIds: ["w-hotels"], propertyIds: ["w-riverton"], regions: ["US"] };
const CY_SCOPE: Scope = { brandIds: ["courtyard"], propertyIds: ["courtyard-riverton-downtown"], regions: ["US"] };
const CYA_SCOPE: Scope = { brandIds: ["courtyard"], propertyIds: ["courtyard-riverton-airport"], regions: ["US"] };
const LIS_SCOPE: Scope = { brandIds: ["courtyard"], propertyIds: ["courtyard-lisbon-sample"], regions: ["EU"] };
const ALL: Scope = { brandIds: [], propertyIds: [], regions: [] };

function link(id: string, url: string, label: string, purpose: LinkPurpose, scope: Scope, publishWindow: DateWindow = ALWAYS, enterpriseCampaignId?: string): Source {
  return {
    id,
    claimType: "link",
    inventoryId: "INV-LINKS",
    ...(enterpriseCampaignId ? { enterpriseCampaignId } : {}),
    title: `Link — ${label}`,
    ownerId: "own-digital",
    scope,
    publishWindow,
    status: "approved",
    version: "v1",
    provenance: { kind: "SAMPLE", note: "Sample link repository entry.", groundedIn: GROUNDED },
    lastVerified: "2026-10-01",
    subjectKey: `link:${url}`,
    matchTerms: [],
    value: { url, label, purpose },
  };
}

export const linkSources: Source[] = [
  // W Riverton
  link("SRC-LNK-WRV-HOME", "https://w-hotels.example/riverton", "W Riverton home page", "property", W_SCOPE),
  link("SRC-LNK-WRV-BOOK", "https://w-hotels.example/riverton/book", "W Riverton booking page", "booking", W_SCOPE),
  link("SRC-LNK-WRV-HOLIDAY", "https://w-hotels.example/riverton/offers/holiday-weekend-takeover", "Holiday Weekend Takeover offer page", "offer", W_SCOPE, { start: "2026-11-01", end: "2026-12-31" }),
  link("SRC-LNK-WRV-WETDECK", "https://w-hotels.example/riverton/offers/winter-wet-deck-sessions", "Winter WET Deck Sessions offer page", "offer", W_SCOPE, { start: "2026-10-15", end: "2026-12-19" }),
  link("SRC-LNK-WRV-NYE", "https://w-hotels.example/riverton/offers/new-years-eve-rooftop", "New Year's Eve Rooftop Package page", "offer", W_SCOPE, { start: "2026-11-15", end: "2026-12-31" }),
  // Courtyard Riverton Downtown
  link("SRC-LNK-CYR-HOME", "https://courtyard.example/riverton-downtown", "Courtyard Riverton Downtown home page", "property", CY_SCOPE),
  link("SRC-LNK-CYR-BOOK", "https://courtyard.example/riverton-downtown/book", "Courtyard Riverton Downtown booking page", "booking", CY_SCOPE),
  link("SRC-LNK-CYR-WORKWEEK", "https://courtyard.example/riverton-downtown/offers/work-week-ready", "Work Week Ready offer page", "offer", CY_SCOPE, { start: "2026-10-15", end: "2026-12-15" }),
  link("SRC-LNK-CYR-PARKSTAY", "https://courtyard.example/riverton-downtown/offers/park-and-stay", "Park & Stay offer page", "offer", CY_SCOPE, { start: "2026-10-15", end: "2027-01-31" }),
  link("SRC-LNK-CYR-MEETINGS", "https://courtyard.example/riverton-downtown/meetings", "Courtyard Riverton Downtown meetings and events", "property", CY_SCOPE),
  link("SRC-LNK-CYR-WEEKEND", "https://courtyard.example/riverton-downtown/offers/weekend-recharge", "Weekend Recharge offer page", "offer", CY_SCOPE, { start: "2026-12-01", end: "2027-03-15" }),
  // W Riverton — more pages
  link("SRC-LNK-WRV-DINING", "https://w-hotels.example/riverton/dining", "W Riverton dining", "property", W_SCOPE),
  link("SRC-LNK-WRV-WELLNESS", "https://w-hotels.example/riverton/wellness", "W Riverton spa and fitness", "property", W_SCOPE),
  link("SRC-LNK-WRV-PETS", "https://w-hotels.example/riverton/pets", "W Riverton pet policy", "property", W_SCOPE),
  link("SRC-LNK-WRV-BLACKFRI", "https://w-hotels.example/riverton/offers/black-friday", "Black Friday Flash Sale offer page", "offer", W_SCOPE, { start: "2026-11-27", end: "2026-12-01" }),
  // Courtyard Riverton Airport
  link("SRC-LNK-CYA-HOME", "https://courtyard.example/riverton-airport", "Courtyard Riverton Airport home page", "property", CYA_SCOPE),
  link("SRC-LNK-CYA-BOOK", "https://courtyard.example/riverton-airport/book", "Courtyard Riverton Airport booking page", "booking", CYA_SCOPE),
  link("SRC-LNK-CYA-SHUTTLE", "https://courtyard.example/riverton-airport/shuttle", "Airport shuttle schedule", "property", CYA_SCOPE),
  link("SRC-LNK-CYA-PSF", "https://courtyard.example/riverton-airport/offers/park-sleep-fly", "Park, Sleep & Fly offer page", "offer", CYA_SCOPE, { start: "2026-10-01", end: "2027-03-31" }),
  link("SRC-LNK-CYA-ADVANCE", "https://courtyard.example/riverton-airport/offers/advance-purchase", "Advance Purchase Saver offer page", "offer", CYA_SCOPE, { start: "2026-10-15", end: "2027-02-28" }),
  // Courtyard Lisbon Sample (EU)
  link("SRC-LNK-CYL-HOME", "https://courtyard.example/lisbon-sample", "Courtyard Lisbon Sample home page", "property", LIS_SCOPE),
  link("SRC-LNK-CYL-WINTER", "https://courtyard.example/lisbon-sample/offers/winter-city-break", "Winter City Break offer page", "offer", LIS_SCOPE, { start: "2026-10-15", end: "2027-02-15" }),
  link("SRC-LNK-CYL-BOOK", "https://courtyard.example/lisbon-sample/reserve", "Courtyard Lisbon Sample booking page", "booking", LIS_SCOPE),
  link("SRC-LNK-CYL-NYE", "https://courtyard.example/lisbon-sample/offers/new-year", "New Year in Lisbon offer page", "offer", LIS_SCOPE, { start: "2026-11-15", end: "2026-12-31" }),
  // Enterprise pages (every brand)
  link("SRC-LNK-BONVOY-TERMS", "https://bonvoy.example/terms", "Marriott Bonvoy terms and conditions", "terms", ALL),
  link("SRC-LNK-BONVOY-JOIN", "https://bonvoy.example/join", "Join Marriott Bonvoy", "loyalty", ALL),
  link("SRC-LNK-BONVOY-PREFS", "https://bonvoy.example/email-preferences", "Email preferences / unsubscribe", "preferences", ALL),
  link("SRC-LNK-BONVOY-DOUBLEUP", "https://bonvoy.example/promotions/winter-double-up", "Winter Double Up registration page", "offer", { brandIds: [], propertyIds: [], regions: ["US"] }, { start: "2026-12-01", end: "2027-02-20" }, "CMP-WINTER-DOUBLE-UP"),
  link("SRC-LNK-BONVOY-SPRING", "https://bonvoy.example/promotions/spring-getaway-bonus", "Spring Getaway Bonus registration page", "offer", { brandIds: [], propertyIds: [], regions: ["US"] }, { start: "2027-02-15", end: "2027-04-30" }, "CMP-SPRING-BONUS"),
  link("SRC-LNK-BONVOY-ELITE", "https://bonvoy.example/elite-benefits", "Marriott Bonvoy elite benefits", "loyalty", ALL),
  link("SRC-LNK-BONVOY-MEMBER-RATES", "https://bonvoy.example/member-rates", "Marriott Bonvoy Member Rates", "loyalty", ALL),
  link("SRC-LNK-BONVOY-PRIVACY", "https://bonvoy.example/privacy", "Privacy statement", "terms", ALL),
  // FAQ pages for next steps (internal brand hub)
  link("SRC-LNK-FAQ-REVENUE", "https://brandhub.example/help/rates-and-fees", "FAQ — rates and fees", "faq", ALL),
  link("SRC-LNK-FAQ-LOYALTY", "https://brandhub.example/help/loyalty-benefits", "FAQ — loyalty benefits and campaigns", "faq", ALL),
  link("SRC-LNK-FAQ-OFFERS", "https://brandhub.example/help/offers-and-packages", "FAQ — offers and packages", "faq", ALL),
  link("SRC-LNK-FAQ-FACTS", "https://brandhub.example/help/property-facts", "FAQ — property facts and amenities", "faq", ALL),
  link("SRC-LNK-FAQ-BRAND", "https://brandhub.example/help/brand-voice-and-ip", "FAQ — brand voice, naming and IP", "faq", ALL),
  link("SRC-LNK-FAQ-LEGAL", "https://brandhub.example/help/legal-review", "FAQ — legal review of marketing claims", "faq", ALL),
  link("SRC-LNK-FAQ-LINKS", "https://brandhub.example/help/approved-links", "FAQ — approved links", "faq", ALL),
  link("SRC-LNK-FAQ-IP", "https://brandhub.example/help/partner-marks-and-ip", "FAQ — partner marks and IP rights", "faq", ALL),
  // Contact points (fictional 555-01xx numbers, RFC 2606 .example domains, R6.7)
  link("SRC-LNK-WRV-PHONE", "tel:+13125550141", "W Riverton phone", "contact", W_SCOPE),
  link("SRC-LNK-WRV-EMAIL", "mailto:riverton.reservations@w-hotels.example", "W Riverton reservations email", "contact", W_SCOPE),
  link("SRC-LNK-CYR-PHONE", "tel:+13125550152", "Courtyard Riverton Downtown phone", "contact", CY_SCOPE),
  link("SRC-LNK-CYR-EMAIL", "mailto:riverton.downtown@courtyard.example", "Courtyard Riverton Downtown email", "contact", CY_SCOPE),
  link("SRC-LNK-CYA-PHONE", "tel:+13125550163", "Courtyard Riverton Airport phone", "contact", CYA_SCOPE),
  link("SRC-LNK-CYA-EMAIL", "mailto:riverton.airport@courtyard.example", "Courtyard Riverton Airport email", "contact", CYA_SCOPE),
  link("SRC-LNK-CYL-PHONE", "tel:+351210000174", "Courtyard Lisbon Sample phone", "contact", LIS_SCOPE),
  link("SRC-LNK-CYL-EMAIL", "mailto:lisbon.sample@courtyard.example", "Courtyard Lisbon Sample email", "contact", LIS_SCOPE),
];
