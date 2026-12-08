import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import type { EmailDraft } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";

/**
 * Audit Nov 15, C13 (first half): a price whose own sentence names no room type takes the room type of the line directly
 * above it when that line is only a room-type name, or of the sentence immediately before it in the same paragraph
 * (lib/extract/rules.ts). Sentences are invented; the hotel is the W Riverton demo scenario (Wonderful King $289,
 * Spectacular Suite $649 in November, plus a $35 nightly destination fee each sentence discloses).
 */
const W = scenarios.find((s) => s.id === "w-destination-fee")!.campaign;
const FOOTER = "\n\nW Riverton · 100 Harbor Street, Riverton\nUnsubscribe | Manage preferences";
const draft = (body: string): EmailDraft => ({ subject: "Harbor nights", preheader: "", body: body + FOOTER });
function price(body: string, amount: number) {
  const r = checkEmail(draft(body), W);
  const i = r.claims.findIndex((c) => c.value.kind === "money" && c.value.amount === amount);
  if (i < 0) throw new Error(`no $${amount} in: ${body}`);
  return { claim: r.claims[i], verdict: r.verdicts[i] };
}

describe("a room type named just above the price", () => {
  it("is read from a heading line that is only the room-type name", () => {
    const wrong = price("Spectacular Suite\nWake up above the harbor for $289 per night ($324 per night total, including the $35 destination fee).", 289);
    expect(wrong.claim.value).toMatchObject({ roomType: "spectacular suite" });
    expect(wrong.verdict.result).toBe("ESCALATE");
    expect(price("Spectacular Suite\nWake up above the harbor for $649 per night ($684 per night total, including the $35 destination fee).", 649).verdict.result).toBe("PASS");
  });

  it("is read from the sentence just before, in the same paragraph", () => {
    const wrong = price("Our Spectacular Suites look straight down the bay. They come in at $289 per night ($324 per night total, including the $35 destination fee).", 289);
    expect(wrong.claim.value).toMatchObject({ roomType: "spectacular suite" });
    expect(wrong.verdict.result).not.toBe("PASS");
    expect(price("Our Spectacular Suites look straight down the bay. They come in at $649 per night ($684 per night total, including the $35 destination fee).", 649).verdict.result).toBe("PASS");
  });
});

describe("unchanged cases", () => {
  it("a blank line ends the paragraph, so the room type does not carry over", () => {
    const p = price("Our Spectacular Suites look straight down the bay.\n\nStays come in at $289 per night ($324 per night total, including the $35 destination fee).", 289);
    expect(p.claim.value).not.toHaveProperty("roomType");
  });

  it("a sentence before that names two room types gives none", () => {
    const p = price("Pick a Wonderful King or a Spectacular Suite. Stays come in at $289 per night ($324 per night total, including the $35 destination fee).", 289);
    expect(p.claim.value).not.toHaveProperty("roomType");
  });

  it("the price's own sentence still wins", () => {
    const p = price("Spectacular Suite\nA Wonderful King comes in at $289 per night ($324 per night total, including the $35 destination fee).", 289);
    expect(p.claim.value).toMatchObject({ roomType: "wonderful king" });
    expect(p.verdict.result).toBe("PASS");
  });
});
