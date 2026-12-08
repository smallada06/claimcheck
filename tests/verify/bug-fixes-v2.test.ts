import { describe, expect, it } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { extractPart } from "@/lib/extract/rules";
import { normalizeTextWithOffsets } from "@/lib/extract/text";
import { staticRegistry } from "@/lib/domain/registry";
import { applyFix } from "@/lib/verify/apply-fix";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";

const CY_CAMPAIGN: Campaign = {
  brandId: "courtyard",
  propertyId: "courtyard-riverton-downtown",
  region: "US",
  audience: "City business travelers",
  audienceSegment: { kind: "all_guests" },
  offerIntent: "November business stay",
  sendDate: "2026-11-10",
  bookingWindow: { start: "2026-11-10", end: "2026-11-20" },
  stayWindow: { start: "2026-11-14", end: "2026-11-22" },
};

const W_CAMPAIGN: Campaign = {
  brandId: "w-hotels",
  propertyId: "w-riverton",
  region: "US",
  audience: "Luxury weekend travelers",
  audienceSegment: { kind: "all_guests" },
  offerIntent: "November luxury stay",
  sendDate: "2026-11-10",
  bookingWindow: { start: "2026-11-01", end: "2026-11-30" },
  stayWindow: { start: "2026-11-10", end: "2026-11-20" },
};

const FOOTER_CY = "\n\nCourtyard Riverton Downtown · 250 Market Avenue, Riverton. Terms and conditions apply. Unsubscribe.";
const FOOTER_W = "\n\nW Riverton · 100 Harbor Street, Riverton. Terms and conditions apply. Unsubscribe.";

function check(body: string, campaign: Campaign = CY_CAMPAIGN, footer: string = FOOTER_CY) {
  const draft: EmailDraft = {
    subject: "A customized trip announcement",
    preheader: "Details regarding your upcoming visit",
    body: `${body}${footer}`,
  };
  return { result: checkEmail(draft, campaign, staticRegistry), draft };
}

describe("Bug 1: Text normalization and offset fidelity", () => {
  it("maps expansion fragments and leading invisible characters to nonempty original spans", () => {
    const original = "\u200bX\ufb03Y";
    const { normalized, toOriginalSpan } = normalizeTextWithOffsets(original);
    expect(normalized).toBe("XffiY");
    expect(toOriginalSpan(0, 1)).toEqual({ start: 1, end: 2 });
    expect(toOriginalSpan(2, 3)).toEqual({ start: 2, end: 3 });
  });

  it("normalizes full-width characters and preserves exact original text offsets", () => {
    const text = "Spacious King accommodations are ＄１２９ per night.";
    const claims = extractPart(text, "body", { registry: staticRegistry, referenceDate: "2026-11-10" });
    const claim = claims.find((c) => c.value.kind === "money");
    expect(claim).toBeDefined();
    expect(claim!.text).toBe("＄１２９ per night");
    expect(text.slice(claim!.start, claim!.end)).toBe(claim!.text);
    expect(claim!.value).toMatchObject({ kind: "money", amount: 129, currency: "USD" });
  });

  it("handles zero-width characters inside price amounts and ensures replacement drops zero-width chars", () => {
    const text = "Deluxe King rooms start at $1\u200b29 per night.";
    const claims = extractPart(text, "body", { registry: staticRegistry, referenceDate: "2026-11-10" });
    const claim = claims.find((c) => c.value.kind === "money");
    expect(claim).toBeDefined();
    expect(claim!.text).toBe("$1\u200b29 per night");
    expect(text.slice(claim!.start, claim!.end)).toBe(claim!.text);
    expect(claim!.value).toMatchObject({ kind: "money", amount: 129, currency: "USD" });

    const { result, draft } = check("Deluxe King rooms start at $1\u200b29 per night.");
    const c = result.claims.find((x) => x.value.kind === "money");
    const v = result.verdicts.find((_, i) => result.claims[i] === c);
    expect(v?.result).toBe("ESCALATE");
    expect(v?.fix?.kind).toBe("replace");
    if (v?.fix?.kind === "replace") {
      expect(v.fix.replacement).not.toContain("\u200b");
      const edited = applyFix(draft, c!, v.fix);
      expect(edited.body).toContain("$159 per night");
      expect(edited.body).not.toContain("$15929");
    }
  });

  it("handles full-width placeholders correctly", () => {
    const text = "A premier amenity is included: [ＮＥＥＤＳ ＳＯＵＲＣＥ].";
    const claims = extractPart(text, "body", { registry: staticRegistry, referenceDate: "2026-11-10" });
    const claim = claims.find((c) => c.value.kind === "placeholder");
    expect(claim).toBeDefined();
    expect(claim!.text).toBe("[ＮＥＥＤＳ ＳＯＵＲＣＥ]");
    expect(text.slice(claim!.start, claim!.end)).toBe(claim!.text);
  });

  it("offset test: for all normalized inputs, draft.part.slice(claim.start, claim.end) === claim.text", () => {
    const sentences = [
      "King accommodations are ＄１２９ per night.",
      "Enjoy standard rooms for $1\u200b29 per night.",
      "Wonderful suites are $2\u200b99 per night.",
      "Stay for $159\u00a0per\u00a0night with complimentary breakfast.",
      "Important detail: [ＮＥＥＤＳ ＳＯＵＲＣＥ: parking fee].",
      "Executive suites range $159\u2013$169 per night.",
    ];
    for (const s of sentences) {
      const claims = extractPart(s, "body", { registry: staticRegistry, referenceDate: "2026-11-10" });
      for (const c of claims) {
        expect(s.slice(c.start, c.end)).toBe(c.text);
      }
    }
  });
});

describe("Bug 2: Prices written in words", () => {
  it("keeps a numeric ISO currency amount when preceded by an article", () => {
    const text = "Platinum Elite members get a USD 20 food and beverage credit per night.";
    const claims = extractPart(text, "body", { registry: staticRegistry, referenceDate: "2026-11-10" });
    const credit = claims.find((c) => c.value.kind === "money" && c.value.role === "credit");
    expect(credit?.value).toMatchObject({ kind: "money", amount: 20, currency: "USD" });
    expect(claims.some((c) => c.value.kind === "money" && c.value.amount === 1)).toBe(false);
  });

  it("extracts prices written in words with currency suffix", () => {
    const text = "Standard King rooms cost one hundred twenty-nine dollars each night.";
    const claims = extractPart(text, "body", { registry: staticRegistry, referenceDate: "2026-11-10" });
    const claim = claims.find((c) => c.value.kind === "money");
    expect(claim).toBeDefined();
    expect(claim!.value).toMatchObject({ kind: "money", amount: 129, currency: "USD", per: "night" });
  });

  it("extracts compound and variant number words up to thousands", () => {
    const text1 = "A weekend getaway runs a hundred and twenty-nine dollars.";
    const c1 = extractPart(text1, "body", { registry: staticRegistry, referenceDate: "2026-11-10" }).find((c) => c.value.kind === "money");
    expect(c1?.value).toMatchObject({ kind: "money", amount: 129, currency: "USD" });

    const text2 = "The package rate is two hundred dollars.";
    const c2 = extractPart(text2, "body", { registry: staticRegistry, referenceDate: "2026-11-10" }).find((c) => c.value.kind === "money");
    expect(c2?.value).toMatchObject({ kind: "money", amount: 200, currency: "USD" });

    const text3 = "Selected European suites cost ninety-nine euros.";
    const c3 = extractPart(text3, "body", { registry: staticRegistry, referenceDate: "2026-11-10" }).find((c) => c.value.kind === "money");
    expect(c3?.value).toMatchObject({ kind: "money", amount: 99, currency: "EUR" });
  });
});

describe("Bug 3: Comparison and bound wording", () => {
  it("passes an upper-bound price claim when the approved rate is strictly below the bound", () => {
    const { result } = check("A King guestroom is available for under $200 per night.");
    const c = result.claims.find((x) => x.value.kind === "money" && x.value.qualifier === "upper_bound");
    expect(c).toBeDefined();
    const v = result.verdicts.find((_, i) => result.claims[i] === c);
    expect(v?.result).toBe("PASS");
    expect(v?.reasonCode).toBe("VERIFIED");
  });

  it("contradicts when approved rate does not satisfy the bound, and offers no auto-fix", () => {
    const { result } = check("A King guestroom is available for under $150 per night.");
    const c = result.claims.find((x) => x.value.kind === "money" && x.value.qualifier === "upper_bound");
    expect(c).toBeDefined();
    const v = result.verdicts.find((_, i) => result.claims[i] === c);
    expect(v?.result).toBe("ESCALATE");
    expect(v?.reasonCode).toBe("CONTRADICTS_SOURCE");
    expect(v?.fix?.kind).toBe("none");
    expect(v?.fix?.description).toContain("$159");
  });

  it("treats 'up to' as inclusive and 'under' as strict at the approved rate", () => {
    const inclusive = check("King rooms are up to $159 per night.").result;
    const strict = check("King rooms are under $159 per night.").result;
    const boundVerdict = (result: typeof inclusive) => result.verdicts.find((_, i) =>
      result.claims[i]?.value.kind === "money" && result.claims[i].value.qualifier === "upper_bound",
    );
    expect(boundVerdict(inclusive)?.result).toBe("PASS");
    expect(boundVerdict(strict)?.result).toBe("ESCALATE");
  });

  it("does not use another room's rate when the named room has no approved source", () => {
    const registry = {
      ...staticRegistry,
      sources: staticRegistry.sources.filter((s) =>
        !(s.claimType === "rate" && s.scope.propertyIds.includes(CY_CAMPAIGN.propertyId) && s.value.roomType === "Two Queens"),
      ),
    };
    const draft: EmailDraft = {
      subject: "A customized trip announcement",
      preheader: "Details regarding your upcoming visit",
      body: `Two Queens rooms are under $200 per night.${FOOTER_CY}`,
    };
    const result = checkEmail(draft, CY_CAMPAIGN, registry);
    const index = result.claims.findIndex((c) => c.value.kind === "money" && c.value.qualifier === "upper_bound");
    expect(index).toBeGreaterThanOrEqual(0);
    expect(result.verdicts[index].result).not.toBe("PASS");
  });

  it("verifies 'up to N% off' against the highest approved offer percentage", () => {
    const { result } = check("Take advantage of the promotion for up to 15% off weekday stays.");
    const c = result.claims.find((x) => x.value.kind === "percent" && x.value.upTo);
    expect(c).toBeDefined();
    const v = result.verdicts.find((_, i) => result.claims[i] === c);
    expect(v?.result).toBe("PASS");

    const { result: wrongResult } = check("Take advantage of the promotion for up to 35% off weekday stays.");
    const wrongC = wrongResult.claims.find((x) => x.value.kind === "percent" && x.value.upTo);
    const wrongV = wrongResult.verdicts.find((_, i) => wrongResult.claims[i] === wrongC);
    expect(wrongV?.result).toBe("ESCALATE");
    expect(wrongV?.reasonCode).toBe("CONTRADICTS_SOURCE");
  });
});

describe("Bug 4: Price ranges", () => {
  it("passes when range endpoints equal the approved room type rates named in the sentence", () => {
    const { result } = check("King and Two Queens rooms range $159–$169 per night.");
    const c = result.claims.find((x) => x.value.kind === "money" && x.value.range);
    expect(c).toBeDefined();
    if (c && c.value.kind === "money") {
      expect(c.value.range).toEqual({ min: 159, max: 169 });
    }
    const v = result.verdicts.find((_, i) => result.claims[i] === c);
    expect(v?.result).toBe("PASS");
    expect(v?.reasonCode).toBe("VERIFIED");
  });

  it("contradicts when endpoints are incorrect and offers no auto-fix if degenerate", () => {
    const { result } = check("King rooms run $189–$229 per night.");
    const c = result.claims.find((x) => x.value.kind === "money" && x.value.range);
    expect(c).toBeDefined();
    const v = result.verdicts.find((_, i) => result.claims[i] === c);
    expect(v?.result).toBe("ESCALATE");
    expect(v?.reasonCode).toBe("CONTRADICTS_SOURCE");
    expect(v?.fix?.kind).toBe("none");
  });

  it("does not approve a descending range after sorting its endpoints", () => {
    const { result } = check("King and Two Queens rooms range $169–$159 per night.");
    const index = result.claims.findIndex((c) => c.value.kind === "money" && c.value.range);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(result.verdicts[index].result).toBe("ESCALATE");
  });
});

describe("Bug 5: Negation of amenities and directly negated prices", () => {
  it("passes when an amenity is stated as unavailable if the hotel lacks it", () => {
    const { result } = check("A swimming pool is not available at our location.");
    const c = result.claims.find((x) => x.value.kind === "feature" && x.value.featureId === "pool");
    expect(c).toBeDefined();
    if (c && c.value.kind === "feature") {
      expect(c.value.negated).toBe(true);
    }
    const v = result.verdicts.find((_, i) => result.claims[i] === c);
    expect(v?.result).toBe("PASS");
  });

  it("contradicts when a hotel has the amenity but copy claims it lacks it", () => {
    const { result } = check("There is no pool available at this luxury destination.", W_CAMPAIGN, FOOTER_W);
    const c = result.claims.find((x) => x.value.kind === "feature" && x.value.featureId === "pool");
    expect(c).toBeDefined();
    if (c && c.value.kind === "feature") {
      expect(c.value.negated).toBe(true);
    }
    const v = result.verdicts.find((_, i) => result.claims[i] === c);
    expect(v?.result).toBe("ESCALATE");
    expect(v?.reasonCode).toBe("CONTRADICTS_SOURCE");
    expect(v?.fix?.kind).toBe("remove_sentence");
  });

  it("preserves fee negation contradictions at properties with mandatory fees", () => {
    const { result } = check("Enjoy your stay with no resort fees or surcharges.", W_CAMPAIGN, FOOTER_W);
    const c = result.claims.find((x) => x.value.kind === "no_fee");
    expect(c).toBeDefined();
    const v = result.verdicts.find((_, i) => result.claims[i] === c);
    expect(v?.result).toBe("ESCALATE");
    expect(v?.reasonCode).toBe("CONTRADICTS_SOURCE");
  });

  it("does not extract a directly negated price as an asserted price claim", () => {
    const text = "King guestrooms are not $129 per night; the current approved rate is $159 per night.";
    const claims = extractPart(text, "body", { registry: staticRegistry, referenceDate: "2026-11-10" });
    const moneyClaims = claims.filter((c) => c.value.kind === "money");
    expect(moneyClaims).toHaveLength(1);
    if (moneyClaims[0]?.value.kind === "money") {
      expect(moneyClaims[0].value.amount).toBe(159);
    }
  });
});

describe("Bug 6: Missed claim vocabulary", () => {
  it("recognizes pool intent synonyms like 'take a dip' and maps to pool feature", () => {
    const text = "After check-in, take a dip before dinner.";
    const claims = extractPart(text, "body", { registry: staticRegistry, referenceDate: "2026-11-10" });
    const poolClaim = claims.find((c) => c.value.kind === "feature" && c.value.featureId === "pool");
    expect(poolClaim).toBeDefined();
  });

  it("recognizes comparison and superlative restricted patterns", () => {
    const text1 = "You cannot beat our rates for a downtown stay.";
    const c1 = extractPart(text1, "body", { registry: staticRegistry, referenceDate: "2026-11-10" }).find((c) => c.claimType === "legal_rule");
    expect(c1).toBeDefined();

    const text2 = "Our hotel offers unbeatable nightly rates this season.";
    const c2 = extractPart(text2, "body", { registry: staticRegistry, referenceDate: "2026-11-10" }).find((c) => c.claimType === "legal_rule");
    expect(c2).toBeDefined();

    const text3 = "Book the cheapest in town for your weekend getaway.";
    const c3 = extractPart(text3, "body", { registry: staticRegistry, referenceDate: "2026-11-10" }).find((c) => c.claimType === "legal_rule");
    expect(c3).toBeDefined();
  });
});
