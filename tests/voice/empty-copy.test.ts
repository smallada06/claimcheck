import { describe, expect, it } from "vitest";
import { staticRegistry } from "@/lib/domain/registry";
import { isAssessed, scoreVoice } from "@/lib/voice/heuristic";
import { brandFidelity } from "@/lib/voice/fidelity";

/** B10: an empty or near-empty email is not scored on rhythm, energy or second person, and no claims is not "verified". */
const brandIds = staticRegistry.brands.map((b) => b.id);
const PROSE_SCALES = ["rhythm", "energy", "second_person"];

describe("voice mechanics with too little prose (B10)", () => {
  const tiny = [
    { subject: "", preheader: "", body: "" },
    { subject: "Hi", preheader: "", body: "Hello." },
    { subject: "Invented note", preheader: "Short", body: "Lorem ipsum dolor sit amet, consectetur adipiscing elit." },
  ];

  it("marks rhythm, energy and second person not assessed below 15 words, and leaves them out of the score", () => {
    for (const brandId of brandIds) {
      for (const draft of tiny) {
        const v = scoreVoice(draft, brandId);
        for (const id of PROSE_SCALES) {
          const d = v.dimensions.find((x) => x.id === id)!;
          expect(d.assessed, `${brandId} ${id}`).toBe(false);
          expect(d.explanation).toMatch(/Not assessed/);
        }
        const counted = v.dimensions.filter(isAssessed);
        expect(v.overall).toBeCloseTo(counted.reduce((n, d) => n + d.score, 0) / counted.length, 1);
        const mech = v.dimensions.filter((d) => d.layer === "mechanics" && isAssessed(d));
        expect(v.mechanics).toBeCloseTo(mech.reduce((n, d) => n + d.score, 0) / mech.length, 1);
      }
    }
  });

  it("assesses every mechanics scale for a draft of 15 words or more", () => {
    const draft = { subject: "Invented subject", preheader: "Invented preheader", body: "This invented paragraph has more than fifteen words so that every mechanics scale can be measured on it today." };
    for (const brandId of brandIds) {
      const v = scoreVoice(draft, brandId);
      expect(v.dimensions.filter((d) => d.layer === "mechanics").every(isAssessed)).toBe(true);
    }
  });
});

describe("brand fidelity with no claims (B10)", () => {
  it("says 'Nothing to verify' and is not labelled on brand", () => {
    const f = brandFidelity([], 4.5, 0);
    expect(f.onBrand).toBe(false);
    expect(f.summary).toMatch(/^Nothing to verify/);
    expect(f.summary).not.toMatch(/every claim verified/);
  });

  it("still reports compliance issues for an email with no claims", () => {
    expect(brandFidelity([], 4.5, 1).summary).toMatch(/compliance issue/);
  });

  it("an email with verified claims is unchanged", () => {
    const f = brandFidelity([{ result: "PASS", reasonCode: "VERIFIED" } as Parameters<typeof brandFidelity>[0][number]], 4.5, 0);
    expect(f).toMatchObject({ onBrand: true, summary: "On brand: every claim verified, no compliance issues, voice 4.5/5." });
  });
});
