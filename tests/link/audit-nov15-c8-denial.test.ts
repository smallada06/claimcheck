import { describe, expect, it } from "vitest";
import { checkGuards, type GuardData } from "@/lib/link/guards";

/**
 * Audit Nov 15, C8 (link guard half): a sentence that denies what the proposed record offers is a guard mismatch
 * (lib/link/guards.ts `checkGuards`), so a wrong "same" link from the model cannot clear it. Sentences are invented.
 */
const REF = "2026-11-10";
const offered: GuardData = { numbers: [], times: [], days: [], dates: [], allHours: false, everyDay: false, free: false, charged: false, available: true };
const notOffered: GuardData = { ...offered, available: false };

describe("a sentence that denies what the record offers", () => {
  for (const text of [
    "Access to our garden sauna is not offered to hotel guests.",
    "There is no garden sauna at this hotel.",
    "Guests cannot use the garden sauna.",
    "The garden sauna isn't open to hotel guests.",
  ]) {
    it(`fails the guard: "${text}"`, () => {
      const g = checkGuards(text, REF, offered);
      expect(g.available).toBe(false);
      expect(g.mismatches.join(" ")).toMatch(/not offered/);
    });
  }
});

describe("unchanged cases", () => {
  it("a sentence that offers it passes against an offering record", () => {
    expect(checkGuards("Unwind in our garden sauna after a day in town.", REF, offered).available).toBe(true);
  });

  it("free wording and common idioms are not denials", () => {
    expect(checkGuards("The garden sauna is yours at no charge.", REF, offered).available).toBe(true);
    expect(checkGuards("No need to book: the garden sauna is open to every guest.", REF, offered).available).toBe(true);
    expect(checkGuards("Relax in the garden sauna without leaving the hotel.", REF, offered).available).toBe(true);
    expect(checkGuards("Don't miss the garden sauna on your next stay.", REF, offered).available).toBe(true);
  });

  it("a denial agrees with a record that says it is not offered", () => {
    expect(checkGuards("Pets aren't permitted in guest rooms.", REF, notOffered).available).toBe(true);
    expect(checkGuards("Bring your dog along to our garden.", REF, notOffered).available).toBe(false);
  });
});
