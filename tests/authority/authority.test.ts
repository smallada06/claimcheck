import { describe, expect, it } from "vitest";
import { inventory } from "@/data/inventory";
import { AUTHORITY_MAP, authorityFor, categoryOf, inDisplayOrder, isCheckedFirst } from "@/lib/authority/map";
import { routeVerdictOwner } from "@/lib/authority/routing";
import { staticRegistry } from "@/lib/domain/registry";
import { legalRuleSet } from "@/lib/verify/legal";
import { verifyClaims } from "@/lib/verify/verify";
import type { Campaign } from "@/lib/domain/schemas";
import { claim, cyDec, cyNov, lisbonDec, money, wNov } from "../helpers";

describe("content authority map (F8) — a pure function, one row per content category", () => {
  it("maps each content category to the authority the sponsor specified", () => {
    const row = (c: Parameters<typeof authorityFor>[0]) => authorityFor(c);
    expect(row("legal")).toMatchObject({ authority: "region", direction: "Overrides everything", precedence: 0 });
    expect(row("brand")).toMatchObject({ authority: "brand", direction: "Top-down" });
    expect(row("loyalty")).toMatchObject({ authority: "enterprise", backedBy: ["INV-LOYALTY"], modifiedBy: ["INV-EXCEPTIONS"] });
    expect(row("enterprise_campaign")).toMatchObject({ authority: "enterprise", backedBy: ["INV-CAMPAIGN-CAL"], modifiedBy: ["INV-OPTINS"] });
    expect(row("rates_fees")).toMatchObject({ authority: "property", backedBy: ["INV-RATES"] });
    expect(row("amenities_facts")).toMatchObject({ authority: "property" });
    expect(row("links")).toMatchObject({ authority: "link_repository", backedBy: ["INV-LINKS"] });
    expect(row("partner_marks")).toMatchObject({ authority: "enterprise", backedBy: ["INV-RIGHTS"] });
  });

  it("is pure and complete: same answer every time; every inventory reference exists; legal is evaluated first", () => {
    for (const r of AUTHORITY_MAP) {
      expect(authorityFor(r.category)).toEqual(authorityFor(r.category));
      for (const id of [...r.backedBy, ...r.modifiedBy]) expect(inventory.some((e) => e.id === id), `${r.category} → ${id}`).toBe(true);
    }
    expect(AUTHORITY_MAP.filter(isCheckedFirst).map((r) => r.category)).toEqual(["legal"]);
    expect(inDisplayOrder()[0].category).toBe("legal");
    expect(new Set(AUTHORITY_MAP.map((r) => r.precedence)).size).toBe(AUTHORITY_MAP.length);
  });

  it("categorizes claims: restricted language → legal; brand terms → brand; enterprise-campaign refs → enterprise campaign", () => {
    expect(categoryOf(claim("lowest price guaranteed", "legal_rule", { kind: "restricted_phrase", category: "guarantee", phrase: "x" }))).toBe("legal");
    expect(categoryOf(claim("W Insider", "brand_rule", { kind: "brand_term", term: "W Insider" }))).toBe("brand");
    expect(categoryOf(claim("$159", "rate", money(159)))).toBe("rates_fees");
    expect(categoryOf(claim("pool", "property_fact", { kind: "feature", featureId: "rooftop_pool", name: "pool", complimentary: false }))).toBe("amenities_facts");
    const mult = { kind: "multiplier" as const, value: 2 };
    expect(categoryOf(claim("double points", "loyalty_perk", mult), staticRegistry.sources)).toBe("loyalty");
    expect(categoryOf(claim("double points", "loyalty_perk", mult, ["SRC-LOY-ENT-DOUBLEUP"]), staticRegistry.sources)).toBe("enterprise_campaign");
  });

  it("every verdict records its content category and authority", () => {
    const [v] = verifyClaims([claim("$159 per night", "rate", money(159))], cyNov);
    expect(v.authority).toEqual({ category: "rates_fees", label: "Rates and fees", authorityLabel: "Property" });
  });
});

describe("owner routing by operating model (F12)", () => {
  it("rate questions go to Marriott Revenue Management at the managed W and to the franchisee's revenue manager at the Courtyard", () => {
    const [w] = verifyClaims([claim("$999 per night total", "rate", money(999, { qualifier: "total" }))], wNov);
    const [cy] = verifyClaims([claim("$149 a night", "rate", money(149))], cyDec);
    expect(staticRegistry.owners.find((o) => o.id === w.ownerId)?.role).toBe("Marriott Revenue Management");
    expect(staticRegistry.owners.find((o) => o.id === cy.ownerId)?.role).toBe("Owner's Revenue Manager (franchisee)");
  });

  it("a claim with no source is routed by content type and operating model", () => {
    const fact = { kind: "feature" as const, featureId: null, name: "butler", complimentary: true };
    const [w] = verifyClaims([claim("free butler", "property_fact", fact)], wNov);
    const [cy] = verifyClaims([claim("free butler", "property_fact", fact)], cyNov);
    expect([w.reasonCode, w.ownerId]).toEqual(["NO_SOURCE", "own-propops"]);
    expect([cy.reasonCode, cy.ownerId]).toEqual(["NO_SOURCE", "own-propops-fr"]);
    expect(cy.routedBecause).toMatch(/franchised/);
  });

  it("another hotel's offer is routed to this hotel's own offer owner, not the other hotel's", () => {
    const [v] = verifyClaims([claim("Winter WET Deck Sessions", "offer", { kind: "offer_ref", name: "x" }, ["SRC-OFF-WRV-WINTERWET"])], cyNov);
    expect(v.reasonCode).toBe("OUT_OF_SCOPE");
    expect(v.ownerId).toBe("own-marketing-fr");
    expect(v.routedBecause).toMatch(/another hotel or brand/);
  });

  it("legal results go to Legal; enterprise loyalty content keeps its enterprise owner at every hotel", () => {
    const [legal] = verifyClaims([claim("cheapest rooms", "legal_rule", { kind: "restricted_phrase", category: "superlative", phrase: "x" })], cyNov);
    expect(legal.ownerId).toBe("own-legal");
    const [loy] = verifyClaims([claim("Member Rate", "loyalty_perk", { kind: "offer_ref", name: "Member Rate" }, ["SRC-LOY-MEMBER-RATE"])], cyNov);
    expect(loy.ownerId).toBe("own-loyalty");
  });

  it("is a pure function of its inputs", () => {
    const input = { reasonCode: "NOT_PARTICIPATING" as const, claimType: "loyalty_perk" as const, operatingModel: "franchised" as const };
    expect(routeVerdictOwner(input)).toEqual(routeVerdictOwner(input));
    expect(routeVerdictOwner(input).ownerId).toBe("own-marketing-fr");
    expect(routeVerdictOwner({ ...input, reasonCode: "LINK_NOT_REGISTERED" }).ownerId).toBe("own-digital");
  });

  it("partner_mark routes to own-ip for both managed and franchised hotels", () => {
    expect(routeVerdictOwner({ reasonCode: "NO_SOURCE", claimType: "partner_mark", operatingModel: "managed" }).ownerId).toBe("own-ip");
    expect(routeVerdictOwner({ reasonCode: "NO_SOURCE", claimType: "partner_mark", operatingModel: "franchised" }).ownerId).toBe("own-ip");
  });
});

describe("regional rule sets, evaluated first (F11)", () => {
  it("the region tag selects the legal rule set", () => {
    const us = legalRuleSet("US", wNov, staticRegistry).map((s) => s.id);
    const eu = legalRuleSet("EU", lisbonDec, staticRegistry).map((s) => s.id);
    expect(us).toEqual(expect.arrayContaining(["SRC-LEG-US-FTC-FEES", "SRC-LEG-US-SUBST", "SRC-LEG-FROM-PRICE"]));
    expect(us).not.toContain("SRC-LEG-EU-UCPD");
    expect(eu).toEqual(expect.arrayContaining(["SRC-LEG-EU-UCPD", "SRC-LEG-FROM-PRICE"]));
    expect(eu).not.toContain("SRC-LEG-US-FTC-FEES");
  });

  it("the same guarantee passes under the US rule set (substantiated) and escalates under the EU rule set", () => {
    const brg = () => claim("Best Rate Guarantee", "legal_rule", { kind: "restricted_phrase", category: "guarantee", phrase: "best rate guarantee" });
    const usCampaign: Campaign = { ...lisbonDec, region: "US" };
    expect(verifyClaims([brg()], usCampaign)[0].result).toBe("PASS");
    expect(verifyClaims([brg()], lisbonDec)[0]).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE" });
  });

  it("a legal result overrides a contradiction: a wrong W price without the total escalates on the fee rule", () => {
    const [v] = verifyClaims([claim("$249 per night", "rate", money(249))], wNov);
    expect(v.reasonCode).toBe("FEE_DISCLOSURE");
  });
});
