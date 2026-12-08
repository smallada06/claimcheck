import { describe, expect, it } from "vitest";
import { brandPackAdditions, brandPacks } from "@/data/brand-packs";
import { enterprise } from "@/data/brand-packs/enterprise";
import { resolveBrand, type BrandPack } from "@/lib/domain/brand-resolver";
import { Brand } from "@/lib/domain/schemas";

describe("enterprise brand inheritance", () => {
  it("keeps every enterprise rule in every effective brand", () => {
    for (const brand of brandPacks) {
      expect(() => Brand.parse(brand)).not.toThrow();
      for (const field of ["voiceDo", "voiceDont", "bannedPhrases", "ipRules"] as const) {
        for (const rule of enterprise[field]) expect(brand[field]).toContain(rule);
      }
      for (const element of enterprise.requiredElements) expect(brand.requiredElements).toContainEqual(element);
    }
  });

  it("rejects removal, override and replacement of enterprise rules", () => {
    const pack = brandPackAdditions[0];
    expect(resolveBrand(enterprise, { ...pack, voiceDo: [], voiceDont: [], bannedPhrases: [], ipRules: [], requiredElements: [] }).voiceDo).toEqual(enterprise.voiceDo);
    expect(() => resolveBrand(enterprise, { ...pack, removes: ["unsubscribe"] } as unknown as BrandPack)).toThrow(/remove or override/);
    expect(() => resolveBrand(enterprise, { ...pack, overrides: { voiceDo: [] } } as unknown as BrandPack)).toThrow(/remove or override/);
    expect(() => resolveBrand(enterprise, { ...pack, requiredElements: [{ ...enterprise.requiredElements[0], patterns: ["different"] }] })).toThrow(/override enterprise element/);
  });

  it("allows zones to tighten but never loosen", () => {
    const pack = brandPackAdditions[0];
    expect(resolveBrand(enterprise, { ...pack, zones: { subjectLine: "guided", cta: "locked" } }).zones).toMatchObject({ subjectLine: "guided", cta: "locked" });
    expect(() => resolveBrand(enterprise, { ...pack, zones: { prices: "free" } })).toThrow(/cannot loosen/);
  });
});
