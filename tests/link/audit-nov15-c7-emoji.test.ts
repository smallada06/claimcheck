import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import type { EmailDraft } from "@/lib/domain/schemas";
import { linkTargets } from "@/lib/link/apply";
import { checkGuards, figuresIn, type GuardData } from "@/lib/link/guards";
import { checkEmail } from "@/lib/pipeline";

/**
 * Audit Nov 15, C7: the source-link guards index text by UTF-16 code units, as claim and regex offsets do, so astral
 * emoji in front of a figure no longer shift which characters are blanked (lib/link/apply.ts `linkTargets`,
 * lib/link/guards.ts `blank`). Sentences are invented.
 */
const REF = "2026-11-10";
const EMOJI = "\u{1F525}\u{1F525}\u{1F525} ";

describe("figures read with emoji in front", () => {
  it("blanks the clock time, not the characters after it", () => {
    expect(figuresIn(`${EMOJI}The cabana deck is open until 10 pm, 3 floors of fun.`, REF).numbers).toEqual(figuresIn("The cabana deck is open until 10 pm, 3 floors of fun.", REF).numbers);
    expect(figuresIn(`${EMOJI}The cabana deck is open until 10 pm, 3 floors of fun.`, REF).numbers).toContain(3);
  });

  it("a record without the sentence's figure fails the guard with or without emoji", () => {
    const rec: GuardData = { numbers: [10], times: [22 * 60], days: [], dates: [], allHours: false, everyDay: false, free: false, charged: false, available: true };
    expect(checkGuards("The cabana deck is open until 10 pm, 3 floors of fun.", REF, rec).figures).toBe(false);
    expect(checkGuards(`${EMOJI}The cabana deck is open until 10 pm, 3 floors of fun.`, REF, rec).figures).toBe(false);
  });
});

describe("the guard text of a link target", () => {
  it("blanks exactly the passed claims' characters", () => {
    const W = scenarios.find((s) => s.id === "w-destination-fee")!.campaign;
    const body = `${EMOJI}${EMOJI}Head up to the heated rooftop pool, 4 levels up.\n\nW Riverton · 100 Harbor Street, Riverton\nUnsubscribe | Manage preferences`;
    const draft: EmailDraft = { subject: "Harbor nights", preheader: "", body };
    const r = checkEmail(draft, W);
    const target = linkTargets(draft, r.claims, r.verdicts).find((t) => t.claim.text.includes("4"));
    expect(target).toBeDefined();
    expect(target!.guardText).toContain("4 levels");
    // Every passed claim in the sentence is blanked at its own offsets.
    for (const [i, c] of r.claims.entries()) {
      if (r.verdicts[i].result !== "PASS" || c.part !== "body" || c.start >= target!.guardText.length + 20) continue;
      expect(target!.guardText).not.toContain(c.text);
    }
  });
});
