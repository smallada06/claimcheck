import { describe, expect, it } from "vitest";
import { brandPacks } from "@/data/brand-packs";
import { enterprise } from "@/data/brand-packs/enterprise";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { BrandFallbacks } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";
import { applyAllSafeFixes } from "@/lib/review/apply-all";
import { applyFix } from "@/lib/verify/apply-fix";

describe("R6.9 Approved fallback copy", () => {
  it("enterprise baseline has all 6 fallbacks and validates against BrandFallbacks schema", () => {
    expect(() => BrandFallbacks.parse(enterprise.fallbacks)).not.toThrow();
  });

  it("each registered brand's fallbacks contain no extractable claim and pass", () => {
    for (const brand of brandPacks) {
      expect(() => BrandFallbacks.parse(brand.fallbacks), brand.id).not.toThrow();
      const campaign = scenarios.find((s) => s.campaign.brandId === brand.id)?.campaign ?? {
        brandId: brand.id,
        propertyId: staticRegistry.properties.find((p) => p.brandId === brand.id)!.id,
        region: "US" as const,
        audience: "All guests",
        offerIntent: "Fallback test",
        sendDate: "2026-10-20",
        bookingWindow: { start: "2026-10-20", end: "2026-11-20" },
        stayWindow: { start: "2026-11-05", end: "2026-11-20" },
      };

      for (const [key, copy] of Object.entries(brand.fallbacks)) {
        const res = checkEmail({ subject: "Clean test", preheader: "", body: copy }, campaign, staticRegistry);
        expect(res.claims.length, `Brand ${brand.id} fallback "${key}" ("${copy}") must contain 0 claims`).toBe(0);
      }
    }
  });

  it("December-rates scene offers the fallback for its draft-rate claims and applying it leaves 0 CLARIFY", () => {
    const scene = scenarios.find((s) => s.id === "cy-december-rates")!;
    const res = checkEmail(scene.draft, scene.campaign, staticRegistry);

    const draftRateVerdicts = res.verdicts.filter(
      (v, i) => res.claims[i].value.kind === "money" && v.result === "CLARIFY" && v.reasonCode === "NOT_YET_VALID",
    );
    expect(draftRateVerdicts.length).toBe(2);

    for (const v of draftRateVerdicts) {
      expect(v.fix.kind).toBe("replace_sentence");
      if (v.fix.kind === "replace_sentence") {
        expect(v.fix.replacement).toBe("Find current rates for your dates on our booking page.");
        expect(v.fix.sourceIds).toContain("SRC-BR-CY-VOICE");
        expect(v.fix.description.toLowerCase()).toContain("approved fallback copy");
        expect(v.fix.description.toLowerCase()).toContain("can still be asked");
      }
    }

    // Bulk apply leaves fallbacks to the reviewer (review change); applying each one per claim resolves both.
    expect(applyAllSafeFixes(scene.draft, scene.campaign, staticRegistry).applied).toHaveLength(0);
    let draft = scene.draft;
    for (let round = 0; round < 3; round++) {
      const r = checkEmail(draft, scene.campaign, staticRegistry);
      const i = r.verdicts.findIndex((v) => v.fix.kind === "replace_sentence" && v.fix.fallback);
      if (i < 0) break;
      draft = applyFix(draft, r.claims[i], r.verdicts[i].fix);
    }

    const recheck = checkEmail(draft, scene.campaign, staticRegistry);
    const clarifyCount = recheck.verdicts.filter((v) => v.result === "CLARIFY").length;
    const escalateCount = recheck.verdicts.filter((v) => v.result === "ESCALATE").length;
    expect(clarifyCount).toBe(0);
    expect(escalateCount).toBe(0);
  });

  it("ESCALATE fixes remain unchanged (fee disclosure, legal rules)", () => {
    const wDest = scenarios.find((s) => s.id === "w-destination-fee")!;
    const res = checkEmail(wDest.draft, wDest.campaign, staticRegistry);
    const feeVerdicts = res.verdicts.filter((v) => v.reasonCode === "FEE_DISCLOSURE");
    expect(feeVerdicts.length).toBeGreaterThan(0);
    for (const v of feeVerdicts) {
      // Fee disclosure must offer fee replacement or none, never replace_sentence fallback
      expect(v.result).toBe("ESCALATE");
      expect(v.fix.kind).toBe("replace");
    }
  });
});
