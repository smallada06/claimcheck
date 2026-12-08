import { describe, expect, it } from "vitest";
import { staticRegistry } from "@/lib/domain/registry";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { extractClaims } from "@/lib/extract";
import { normalizeUrl } from "@/lib/extract/families";
import { draftAcceptance } from "@/lib/generate/accept";
import { generateDraft } from "@/lib/generate/template";
import { checkEmail } from "@/lib/pipeline";
import { applyFix } from "@/lib/review/apply-fix";
import { classifyDomain, registeredLinks } from "@/lib/verify/links";
import { cyDec, cyNov, wHoliday, wNov } from "../helpers";

/** New detectors and rules from sponsor feedback: links (F5), placeholders (F6a), exceptions (F9), opt-ins (F13). */
const body = (b: string): EmailDraft => ({ subject: "Test", preheader: "Test", body: b });
const only = (draft: EmailDraft, campaign: Campaign, text: string) => {
  const r = checkEmail(draft, campaign);
  const i = r.claims.findIndex((c) => c.text.includes(text));
  if (i < 0) throw new Error(`no claim containing "${text}" in ${JSON.stringify(r.claims.map((c) => c.text))}`);
  return { claim: r.claims[i], verdict: r.verdicts[i], all: r };
};

const wJan: Campaign = { ...wNov, sendDate: "2026-12-03", bookingWindow: { start: "2026-12-03", end: "2027-01-20" }, stayWindow: { start: "2027-01-11", end: "2027-01-31" } };
const cyJan: Campaign = { ...cyNov, sendDate: "2026-12-03", bookingWindow: { start: "2026-12-03", end: "2027-01-20" }, stayWindow: { start: "2027-01-11", end: "2027-01-31" } };

describe("links (F5)", () => {
  it("extracts http(s), www and bare-domain-with-path links, without trailing punctuation", () => {
    const claims = extractClaims(body("Go to https://w-hotels.example/riverton/book. Or www.bonvoy.example/terms, or courtyard.example/riverton-downtown!"), { referenceDate: "2026-11-10" });
    expect(claims.filter((c) => c.claimType === "link").map((c) => c.text)).toEqual([
      "https://w-hotels.example/riverton/book",
      "www.bonvoy.example/terms",
      "courtyard.example/riverton-downtown",
    ]);
  });

  it("normalizes for matching: https, no www, no query string or trailing slash", () => {
    expect(normalizeUrl("www.W-Hotels.example/riverton/book/?utm_source=email")!.key).toBe(normalizeUrl("https://w-hotels.example/riverton/book")!.key);
  });

  it("classifies domains per brand: own, enterprise, another brand's, unknown", () => {
    expect(classifyDomain("w-hotels.example", "w-hotels", staticRegistry).cls).toBe("brand");
    expect(classifyDomain("bonvoy.example", "courtyard", staticRegistry).cls).toBe("enterprise");
    expect(classifyDomain("courtyard.example", "w-hotels", staticRegistry).cls).toBe("other_brand");
    expect(classifyDomain("cheap-hotel-deals.com", "w-hotels", staticRegistry).cls).toBe("unknown");
  });

  it("a registered, in-scope, in-date page → PASS (query strings ignored)", () => {
    expect(registeredLinks("https://w-hotels.example/riverton/book?utm_campaign=x", staticRegistry)).toHaveLength(1);
    expect(only(body("Book at https://w-hotels.example/riverton/book?utm_campaign=x"), wNov, "riverton/book").verdict).toMatchObject({ result: "PASS", reasonCode: "VERIFIED" });
  });

  it("another brand's domain → ESCALATE / UNAPPROVED_LINK, with a registered same-brand page as the fix", () => {
    const { claim, verdict, all } = only(body("Compare at https://courtyard.example/riverton-downtown/book"), wNov, "courtyard.example");
    expect(verdict).toMatchObject({ result: "ESCALATE", reasonCode: "UNAPPROVED_LINK", ownerId: "own-digital" });
    expect(verdict.fix).toMatchObject({ kind: "replace", replacement: "https://w-hotels.example/riverton/book" });
    const fixed = applyFix(body("Compare at https://courtyard.example/riverton-downtown/book"), claim, verdict.fix);
    expect(checkEmail(fixed, wNov).verdicts.every((v) => v.result === "PASS")).toBe(true);
    expect(all.verdicts.length).toBe(1);
  });

  it("an unknown domain → ESCALATE / UNAPPROVED_LINK", () => {
    expect(only(body("Deals at https://cheap-hotel-deals.com/riverton"), wNov, "cheap-hotel").verdict).toMatchObject({ result: "ESCALATE", reasonCode: "UNAPPROVED_LINK" });
  });

  it("an approved domain but an unregistered page → CLARIFY / LINK_NOT_REGISTERED", () => {
    const { verdict } = only(body("Party at https://w-hotels.example/riverton/holiday-parties"), wHoliday, "holiday-parties");
    expect(verdict).toMatchObject({ result: "CLARIFY", reasonCode: "LINK_NOT_REGISTERED", ownerId: "own-digital" });
    if (verdict.fix.kind !== "replace") throw new Error("expected a replacement");
    expect(registeredLinks(verdict.fix.replacement, staticRegistry)).toHaveLength(1);
  });

  it("a registered page for another hotel of the same brand → CLARIFY / OUT_OF_SCOPE; an offer page past its publish window → EXPIRED", () => {
    expect(only(body("See https://courtyard.example/lisbon-sample"), cyNov, "lisbon").verdict.reasonCode).toBe("OUT_OF_SCOPE");
    const late: Campaign = { ...cyNov, sendDate: "2026-12-20", bookingWindow: { start: "2026-12-20", end: "2026-12-30" }, stayWindow: { start: "2026-12-26", end: "2026-12-30" } };
    expect(only(body("See https://courtyard.example/riverton-downtown/offers/work-week-ready"), late, "work-week").verdict.reasonCode).toBe("EXPIRED");
  });

  it("generated drafts link only to registered pages", () => {
    for (const c of [wNov, wHoliday, cyNov, cyDec]) {
      const r = checkEmail(generateDraft(c).draft, c);
      const links = r.claims.map((cl, i) => ({ cl, v: r.verdicts[i] })).filter((x) => x.cl.claimType === "link");
      expect(links.length, c.sendDate).toBeGreaterThan(0);
      for (const { cl, v } of links) expect(v.result, cl.text).toBe("PASS");
    }
  });
});

describe("placeholders (F6a)", () => {
  it("[NEEDS SOURCE: …] → CLARIFY / UNRESOLVED_PLACEHOLDER, routed by what it asks for", () => {
    const rate = only(body("King rooms are [NEEDS SOURCE: King nightly rate] per night."), cyDec, "NEEDS SOURCE").verdict;
    expect(rate).toMatchObject({ result: "CLARIFY", reasonCode: "UNRESOLVED_PLACEHOLDER", ownerId: "own-revenue-fr", matchedSourceIds: [] });
    const perk = only(body("Enjoy [needs source: Platinum member welcome amenity]."), wNov, "needs source").verdict;
    expect(perk).toMatchObject({ reasonCode: "UNRESOLVED_PLACEHOLDER", ownerId: "own-loyalty" });
  });

  it("the template drafter writes a placeholder instead of a price when no approved rate covers the stay", () => {
    const g = generateDraft(cyDec);
    expect(g.draft.body).toMatch(/\[NEEDS SOURCE: nightly rate for stays [^\]]+\]/);
    expect(g.draft.body).not.toMatch(/\$149/);
  });

  it("an LLM draft is acceptable with placeholders but not with an unsupported claim", () => {
    expect(draftAcceptance([{ result: "PASS", reasonCode: "VERIFIED" }, { result: "CLARIFY", reasonCode: "UNRESOLVED_PLACEHOLDER" }])).toEqual({ ok: true, unsupported: 0, placeholders: 1 });
    expect(draftAcceptance([{ result: "CLARIFY", reasonCode: "NO_SOURCE" }]).ok).toBe(false);
  });
});

describe("property exceptions (F9)", () => {
  it("promising the Platinum breakfast while the W's exception is active → ESCALATE / EXCEPTION_ACTIVE, fixed with the approved substitute copy", () => {
    const draft = body("Platinum Elite members also get complimentary breakfast.");
    const { claim, verdict } = only(draft, wHoliday, "breakfast");
    expect(verdict).toMatchObject({ result: "ESCALATE", reasonCode: "EXCEPTION_ACTIVE", ownerId: "own-loyalty" });
    expect(verdict.matchedSourceIds).toEqual(expect.arrayContaining(["SRC-EXC-WRV-PLAT-BREAKFAST", "SRC-LOY-PLAT-BREAKFAST"]));
    expect(verdict.checks.find((c) => c.id === "exception")?.status).toBe("fail");
    expect(verdict.fix.kind).toBe("replace_sentence");
    const fixed = applyFix(draft, claim, verdict.fix);
    expect(fixed.body).toContain("$20 food and beverage credit per night");
    expect(checkEmail(fixed, wHoliday).verdicts.every((v) => v.result === "PASS")).toBe(true);
  });

  it("the substitute itself passes for the covered tier, and is unsourced without the tier", () => {
    expect(only(body("Platinum Elite members get a $20 food and beverage credit per night."), wHoliday, "$20").verdict).toMatchObject({ result: "PASS" });
    expect(only(body("Every guest gets a $20 food and beverage credit per night."), wHoliday, "$20").verdict).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE" });
    expect(only(body("Platinum Elite members get a $30 food and beverage credit per night."), wHoliday, "$30").verdict).toMatchObject({ reasonCode: "CONTRADICTS_SOURCE" });
  });

  it("outside the exception's dates, or at a hotel without one, the standard benefit passes again", () => {
    const feb: Campaign = { ...wNov, sendDate: "2027-01-20", bookingWindow: { start: "2027-01-20", end: "2027-02-10" }, stayWindow: { start: "2027-02-05", end: "2027-02-10" } };
    expect(only(body("Platinum Elite members also get complimentary breakfast."), feb, "breakfast").verdict.result).toBe("PASS");
    expect(only(body("Platinum Elite members also get complimentary breakfast."), cyNov, "breakfast").verdict.result).toBe("PASS");
  });

  it("a tier-less 'free breakfast' at the W still contradicts the fact sheet (the elite benefit can't back it)", () => {
    expect(only(body("Every stay includes free breakfast."), wNov, "breakfast").verdict).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
  });
});

describe("enterprise campaign opt-ins (F13)", () => {
  const promo = body("Marriott Bonvoy members earn double points with Winter Double Up. Register at https://bonvoy.example/promotions/winter-double-up");

  it("at the W, which opted in → PASS (offer and registration link)", () => {
    const r = checkEmail(promo, wJan);
    expect(r.verdicts.map((v) => v.result)).toEqual(r.verdicts.map(() => "PASS"));
  });

  it("at the Courtyard, which declined → CLARIFY / NOT_PARTICIPATING for the offer and its link, routed to the hotel's marketing owner", () => {
    const r = checkEmail(promo, cyJan);
    expect(r.verdicts.length).toBeGreaterThanOrEqual(3);
    for (const v of r.verdicts) {
      expect(v).toMatchObject({ result: "CLARIFY", reasonCode: "NOT_PARTICIPATING", ownerId: "own-marketing-fr" });
      expect(v.checks.find((c) => c.id === "participation")).toMatchObject({ status: "fail" });
    }
    expect(r.verdicts[0].explanation).toMatch(/declined/);
  });
});
