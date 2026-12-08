import { describe, expect, it } from "vitest";
import { staticRegistry, getSource } from "@/lib/domain/registry";
import { assessSource } from "@/lib/scope/assess";
import { verifyClaims } from "@/lib/verify/verify";
import type { Campaign, Claim } from "@/lib/domain/schemas";
import { claim, cyDec, cyNov, lisbonDec, money, wHoliday, wNov } from "../helpers";

function run(campaign: Campaign, claims: Claim[]) {
  const out = verifyClaims(claims, campaign, staticRegistry);
  return Object.fromEntries(claims.map((c, i) => [c.text, out[i]]));
}

// Courtyard Riverton Downtown is franchised (F12), so its rate, offer and fact owners are the franchisee roles (*-fr).
describe("verifier — PASS", () => {
  it("approved Courtyard November rate passes", () => {
    const r = run(cyNov, [claim("$159 per night", "rate", money(159))]);
    expect(r["$159 per night"]).toMatchObject({ result: "PASS", reasonCode: "VERIFIED", ownerId: "own-revenue-fr" });
    expect(r["$159 per night"].matchedSourceIds[0]).toBe("SRC-RATE-CYR-KING-2611");
  });

  it("W rate passes when the email also states the all-in total", () => {
    const r = run(wNov, [
      claim("$289 per night", "rate", money(289)),
      claim("$324 per night total", "rate", money(324, { qualifier: "total" })),
    ]);
    expect(r["$289 per night"].result).toBe("PASS");
    expect(r["$324 per night total"].result).toBe("PASS");
  });

  it("own-brand exclusive term passes", () => {
    const r = run(wNov, [claim("Whatever/Whenever", "brand_rule", { kind: "brand_term", term: "Whatever/Whenever" })]);
    expect(r["Whatever/Whenever"]).toMatchObject({ result: "PASS", ownerId: "own-brand" });
  });

  it("'Best Rate Guarantee' passes in the US with an approved substantiation", () => {
    const r = run(wNov, [claim("Best Rate Guarantee", "legal_rule", { kind: "restricted_phrase", category: "guarantee", phrase: "best rate guarantee" })]);
    expect(r["Best Rate Guarantee"]).toMatchObject({ result: "PASS", ownerId: "own-legal" });
  });

  it("no resort fee at Courtyard passes", () => {
    const r = run(cyNov, [claim("no resort fees", "fee", { kind: "no_fee", feeName: "resort fee" })]);
    expect(r["no resort fees"].result).toBe("PASS");
  });

  it("free parking at Courtyard passes via Park & Stay when the email names the offer", () => {
    const r = run(cyNov, [
      claim("Park & Stay", "offer", { kind: "offer_ref", name: "Park & Stay" }, ["SRC-OFF-CYR-PARKSTAY"]),
      claim("free parking", "property_fact", { kind: "feature", featureId: "self_parking", name: "parking", complimentary: true }),
    ]);
    expect(r["free parking"].result).toBe("PASS");
    expect(r["free parking"].matchedSourceIds).toContain("SRC-OFF-CYR-PARKSTAY");
  });

  it("an offer's perk does not back the claim when the email never names the offer", () => {
    const r = run(cyNov, [claim("free parking", "property_fact", { kind: "feature", featureId: "self_parking", name: "parking", complimentary: true })]);
    expect(r["free parking"]).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    expect(r["free parking"].matchedSourceIds).not.toContain("SRC-OFF-CYR-PARKSTAY");
  });
});

describe("verifier — each reason code in context", () => {
  it("LEGAL_RULE: unsubstantiated guarantee in the US", () => {
    const r = run(wNov, [claim("lowest price guaranteed", "legal_rule", { kind: "restricted_phrase", category: "guarantee", phrase: "x" })]);
    expect(r["lowest price guaranteed"]).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE", ownerId: "own-legal" });
  });

  it("LEGAL_RULE: even a substantiated guarantee escalates in the EU", () => {
    const r = run(lisbonDec, [claim("Best Rate Guarantee", "legal_rule", { kind: "restricted_phrase", category: "guarantee", phrase: "x" })]);
    expect(r["Best Rate Guarantee"]).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE" });
    expect(r["Best Rate Guarantee"].matchedSourceIds).toContain("SRC-LEG-EU-UCPD");
  });

  it("FEE_DISCLOSURE: W price without a total", () => {
    const r = run(wNov, [claim("$289 per night", "rate", money(289))]);
    expect(r["$289 per night"]).toMatchObject({ result: "ESCALATE", reasonCode: "FEE_DISCLOSURE", ownerId: "own-legal" });
    expect(r["$289 per night"].matchedSourceIds).toEqual(expect.arrayContaining(["SRC-FEE-WRV-DEST", "SRC-LEG-US-FTC-FEES"]));
    expect(r["$289 per night"].fix).toMatchObject({ kind: "replace" });
    if (r["$289 per night"].fix.kind === "replace") expect(r["$289 per night"].fix.replacement).toContain("$324");
  });

  it("SOURCE_CONFLICT: Holiday Family Getaway price", () => {
    const campaign: Campaign = { ...cyDec, bookingWindow: { start: "2026-11-05", end: "2026-12-10" }, stayWindow: { start: "2026-12-18", end: "2027-01-03" } };
    const r = run(campaign, [claim("$399", "offer", money(399, { role: "package", per: "stay" }), ["SRC-OFF-CYR-HOLFAM-A", "SRC-OFF-CYR-HOLFAM-B"])]);
    expect(r["$399"]).toMatchObject({ result: "ESCALATE", reasonCode: "SOURCE_CONFLICT", ownerId: "own-marketing-fr" });
    expect(r["$399"].fix.kind).toBe("none");
  });

  it("CONTRADICTS_SOURCE: wrong Courtyard rate, fix uses the approved value", () => {
    const r = run(cyNov, [claim("$139 per night", "rate", money(139))]);
    expect(r["$139 per night"]).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    expect(r["$139 per night"].fix).toMatchObject({ kind: "replace", replacement: "$159 per night" });
  });

  it("CONTRADICTS_SOURCE: wrong discount percent on a named offer", () => {
    const r = run(wHoliday, [claim("25% off", "offer", { kind: "percent", value: 25, member: false }, ["SRC-OFF-WRV-HOLIDAY"])]);
    expect(r["25% off"]).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    expect(r["25% off"].fix).toMatchObject({ kind: "replace", replacement: "20% off" });
  });

  it("CONTRADICTS_SOURCE: wrong points multiplier", () => {
    const r = run(wHoliday, [claim("triple points", "loyalty_perk", { kind: "multiplier", value: 3 })]);
    expect(r["triple points"]).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    expect(r["triple points"].fix).toMatchObject({ kind: "replace", replacement: "double points" });
  });

  it("CONTRADICTS_SOURCE: amenity the property explicitly lacks", () => {
    const r = run(cyNov, [claim("rooftop pool", "property_fact", { kind: "feature", featureId: "rooftop_pool", name: "rooftop pool", complimentary: false })]);
    expect(r["rooftop pool"]).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE", ownerId: "own-propops-fr" });
  });

  it("CONTRADICTS_SOURCE: other brand's exclusive term", () => {
    const r = run(cyNov, [claim("W Insider", "brand_rule", { kind: "brand_term", term: "W Insider" })]);
    expect(r["W Insider"]).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE", ownerId: "own-brand" });
  });

  it("CONTRADICTS_SOURCE: 'no resort fees' at a property with a mandatory fee", () => {
    const r = run(wNov, [claim("no resort fees", "fee", { kind: "no_fee", feeName: "resort fee" })]);
    expect(r["no resort fees"]).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
  });

  it("CONTRADICTS_SOURCE: stay dates outside the offer window", () => {
    const r = run(wHoliday, [
      claim("Holiday Weekend Takeover", "offer", { kind: "offer_ref", name: "Holiday Weekend Takeover" }, ["SRC-OFF-WRV-HOLIDAY"]),
      claim("Dec 18 – Jan 10", "offer", { kind: "date_range", start: "2026-12-18", end: "2027-01-10", role: "stay" }),
    ]);
    expect(r["Holiday Weekend Takeover"].result).toBe("PASS");
    expect(r["Dec 18 – Jan 10"]).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    expect(r["Dec 18 – Jan 10"].fix).toMatchObject({ kind: "replace", replacement: "Dec 18, 2026 – Jan 3, 2027" });
  });

  it("a correct date claim passes on its own window even when the offer only partly covers the campaign", () => {
    // Holiday Double Points: book Oct 15 – Dec 15, stay Nov 15 – Jan 10. The campaign's stays run to Jan 31.
    const jan: Campaign = { ...wNov, sendDate: "2026-11-20", bookingWindow: { start: "2026-11-20", end: "2026-12-15" }, stayWindow: { start: "2027-01-04", end: "2027-01-31" } };
    const sentence = (c: Claim) => ({ ...c, sentenceId: "body:dp" });
    const r = run(jan, [
      sentence(claim("double points", "loyalty_perk", { kind: "multiplier", value: 2 })),
      sentence(claim("by December 15", "offer", { kind: "date_range", start: null, end: "2026-12-15", role: "booking" })),
    ]);
    expect(r["double points"]).toMatchObject({ result: "CLARIFY", reasonCode: "PARTIAL_COVERAGE" });
    expect(r["by December 15"]).toMatchObject({ result: "PASS", reasonCode: "VERIFIED" });
    expect(r["by December 15"].checks.find((k) => k.id === "booking_window")?.status).toBe("pass");
  });

  it("EXPIRED: retired offer", () => {
    const r = run(cyNov, [claim("Fall Into Savings", "offer", { kind: "offer_ref", name: "Fall Into Savings" }, ["SRC-OFF-CYR-FALL"])]);
    expect(r["Fall Into Savings"]).toMatchObject({ result: "CLARIFY", reasonCode: "EXPIRED", ownerId: "own-marketing-fr" });
  });

  it("EXPIRED: approved offer whose windows have ended", () => {
    const r = run(wNov, [claim("Summer WET Deck Series", "offer", { kind: "offer_ref", name: "x" }, ["SRC-OFF-WRV-SUMMER"])]);
    expect(r["Summer WET Deck Series"]).toMatchObject({ result: "CLARIFY", reasonCode: "EXPIRED" });
  });

  it("NOT_YET_VALID: December rates not set yet", () => {
    const r = run(cyDec, [claim("$149 a night", "rate", money(149))]);
    expect(r["$149 a night"]).toMatchObject({ result: "CLARIFY", reasonCode: "NOT_YET_VALID", ownerId: "own-revenue-fr" });
    expect(r["$149 a night"].matchedSourceIds[0]).toBe("SRC-RATE-CYR-KING-2612");
  });

  it("NOT_YET_VALID: approved offer with a future publish window", () => {
    const r = run(wHoliday, [claim("Valentine's Weekend Escape", "offer", { kind: "offer_ref", name: "x" }, ["SRC-OFF-WRV-VALENTINE"])]);
    expect(r["Valentine's Weekend Escape"]).toMatchObject({ result: "CLARIFY", reasonCode: "NOT_YET_VALID" });
  });

  it("OUT_OF_SCOPE: other property's offer", () => {
    const r = run(cyNov, [claim("Winter WET Deck Sessions", "offer", { kind: "offer_ref", name: "x" }, ["SRC-OFF-WRV-WINTERWET"])]);
    expect(r["Winter WET Deck Sessions"]).toMatchObject({ result: "CLARIFY", reasonCode: "OUT_OF_SCOPE" });
  });

  it("PARTIAL_COVERAGE: campaign stays begin before the points promo", () => {
    const r = run(cyNov, [claim("double points", "loyalty_perk", { kind: "multiplier", value: 2 })]);
    expect(r["double points"]).toMatchObject({ result: "CLARIFY", reasonCode: "PARTIAL_COVERAGE", ownerId: "own-loyalty" });
  });

  it("NO_SOURCE: fabricated perk, owner falls back to the claim type's default owner", () => {
    const r = run(wNov, [claim("free champagne on arrival", "offer", { kind: "feature", featureId: null, name: "champagne on arrival", complimentary: true })]);
    expect(r["free champagne on arrival"]).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE", ownerId: "own-marketing", matchedSourceIds: [] });
  });
});

describe("verifier — invariants", () => {
  it("every verdict has an owner and a non-empty explanation and checks", () => {
    const claims = [
      claim("$999", "rate", money(999)),
      claim("unknown", "offer", { kind: "feature", featureId: null, name: "x", complimentary: true }),
      claim("cheapest rooms", "legal_rule", { kind: "restricted_phrase", category: "superlative", phrase: "x" }),
    ];
    for (const v of verifyClaims(claims, wNov)) {
      expect(v.ownerId).toBeTruthy();
      expect(v.explanation.length).toBeGreaterThan(20);
      expect(v.checks.length).toBeGreaterThanOrEqual(7);
    }
  });

  it("replacement fixes only use approved, in-scope, date-valid sources", () => {
    const cases: Array<[Campaign, Claim]> = [
      [cyNov, claim("$139 per night", "rate", money(139))],
      [wNov, claim("$299 per night", "rate", money(299))],
      [wHoliday, claim("30% off", "offer", { kind: "percent", value: 30, member: false }, ["SRC-OFF-WRV-HOLIDAY"])],
      [wHoliday, claim("4X points", "loyalty_perk", { kind: "multiplier", value: 4 })],
    ];
    for (const [campaign, c] of cases) {
      const [v] = verifyClaims([c], campaign);
      expect(v.fix.kind, c.text).toBe("replace");
      if (v.fix.kind !== "replace") continue;
      for (const id of v.fix.sourceIds) {
        const s = getSource(id)!;
        expect(assessSource(s, campaign).valid, `${c.text} → ${id}`).toBe(true);
      }
    }
  });
});
