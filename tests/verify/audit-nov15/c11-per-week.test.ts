import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import type { EmailDraft } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";

/**
 * Audit Nov 15, C11: a price "per week / a week / weekly / per month / per hour" is not a nightly price and never passes
 * against a nightly rate (lib/extract/families.ts marks the period, lib/verify/candidates.ts backs no such price).
 * Sentences are invented; the hotel is the W Riverton demo scenario (Wonderful King $289 a night).
 */
const W = scenarios.find((s) => s.id === "w-destination-fee")!.campaign;
const FOOTER = "\n\nW Riverton · 100 Harbor Street, Riverton\nUnsubscribe | Manage preferences";
const T = " ($324 per night total, including the $35 destination fee)";
function price(body: string) {
  const draft: EmailDraft = { subject: "Harbor nights", preheader: "", body: body + FOOTER };
  const r = checkEmail(draft, W);
  const i = r.claims.findIndex((c) => c.value.kind === "money" && c.value.amount === 289);
  if (i < 0) throw new Error(`no $289 in: ${body}`);
  return { claim: r.claims[i], verdict: r.verdicts[i] };
}

describe("a price for a period other than a night", () => {
  for (const unit of ["a week", "per week", "weekly", "per month", "a month", "per hour", "for the whole week", "for a week-long stay"]) {
    it(`"$289 ${unit}" does not pass on the $289 nightly rate`, () => {
      const p = price(`Settle into a Wonderful King at $289 ${unit}${T}.`);
      expect(p.verdict.result).not.toBe("PASS");
    });
  }
});

describe("unchanged cases", () => {
  it("a nightly or unit-less price still passes", () => {
    expect(price(`Settle into a Wonderful King at $289 a night${T}.`).verdict.result).toBe("PASS");
    expect(price(`Settle into a Wonderful King at $289${T}.`).verdict.result).toBe("PASS");
  });

  it('"this week" or "per night this month" is not a price period', () => {
    expect(price(`Settle into a Wonderful King at $289 a night this month${T}.`).verdict.result).toBe("PASS");
    expect(price(`Settle into a Wonderful King at $289 this week only${T}.`).claim.value).not.toHaveProperty("period");
  });
});
