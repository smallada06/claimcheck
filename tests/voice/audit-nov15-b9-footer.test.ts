import { describe, expect, it } from "vitest";
import { staticRegistry } from "@/lib/domain/registry";
import { scoreVoice } from "@/lib/voice/heuristic";

/** B9: mechanics are measured on the body minus its boilerplate, not on the body minus its last three lines. */
const brands = staticRegistry.brands;
const dim = (v: ReturnType<typeof scoreVoice>, id: string) => v.dimensions.find((d) => d.id === id)!;
const calm = "We have refreshed the rooms on the upper floors this autumn. Your stay includes a quiet corner to read and rest.";

describe("voice mechanics and the footer (B9)", () => {
  it("counts a shouting last paragraph that sits above a one-line footer", () => {
    const body = `${calm}\n\nDon't wait!!! Go go go!!! Unbelievable!!!\nUnsubscribe here.`;
    for (const brand of brands) {
      const v = scoreVoice({ subject: "Invented subject", preheader: "Invented preheader", body }, brand.id);
      const energy = dim(v, "energy");
      expect(energy.explanation, brand.id).toMatch(/^9 exclamation mark/);
      expect(energy.score, brand.id).not.toBe(5);
      expect(energy.evidence.map((e) => e.text)).toEqual(["Don't wait!", "Go go go!", "Unbelievable!"]);
    }
  });

  it("scores the same mechanics whatever the number of footer lines, when the footer is the brand's required elements", () => {
    const prose = `${calm} You can book a table at the bar! It is open late on Fridays.`;
    for (const brand of brands) {
      // Footer lines drawn from the brand's own required-element patterns (opt-out, terms), one or four lines long.
      const short = `${prose}\nTerms and conditions apply. Unsubscribe.`;
      const long = `${prose}\n\nTerms and conditions apply.\nRestrictions apply to every offer.\nManage your email preferences or unsubscribe.`;
      const mech = (body: string) =>
        scoreVoice({ subject: "Invented subject", preheader: "Invented preheader", body }, brand.id).dimensions
          .filter((d) => ["rhythm", "energy", "second_person"].includes(d.id)).map((d) => [d.id, d.score, d.explanation]);
      expect(mech(long), brand.id).toEqual(mech(short));
      expect(mech(long), brand.id).toEqual(mech(prose));
    }
  });

  it("keeps evidence offsets pointing at the real body", () => {
    const draft = {
      subject: "Invented subject", preheader: "Invented preheader",
      body: `Book at https://example.com/rooms now! ${calm}\n\nThis is great! Truly great, and you will love it!\nTerms apply. Unsubscribe.\n123 Invented Street`,
    };
    for (const brand of brands) {
      const v = scoreVoice(draft, brand.id);
      for (const d of v.dimensions) for (const e of d.evidence) expect(draft[e.part].slice(e.start, e.end), `${brand.id} ${d.id}`).toBe(e.text);
      const energy = dim(v, "energy");
      expect(energy.evidence.map((e) => e.text)).toEqual(["This is great!", "Truly great, and you will love it!"]);
      expect(energy.explanation).toMatch(/^3 exclamation mark/);
    }
  });
});
