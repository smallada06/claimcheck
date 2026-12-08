import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";

/**
 * Audit Nov 15, C13 (second half): a generic lodging noun in a price's sentence ("our suites", "the penthouse") that names
 * no room type of the registry ties the price to the hotel's room types containing that noun; when the hotel has none,
 * the price is unattributable instead of matching every rate. Sentences are invented. Hotels: the W Riverton demo
 * scenario (Wonderful King $289, Spectacular Suite $649, WOW Suite, $35 nightly destination fee) and Courtyard Riverton
 * (King $159, Two Queens $169, King Suite $219 in November, no resort fee).
 */
const W = scenarios.find((s) => s.id === "w-destination-fee")!.campaign;
const CY = scenarios.find((s) => s.campaign.brandId === "courtyard" && s.campaign.region === "US")!.campaign;
const CYNOV: Campaign = { ...CY, sendDate: "2026-10-20", bookingWindow: { start: "2026-10-20", end: "2026-11-20" }, stayWindow: { start: "2026-11-01", end: "2026-11-30" } };
const W_FOOT = "\n\nW Riverton · 100 Harbor Street, Riverton\nUnsubscribe | Manage preferences";
const CY_FOOT = "\n\nCourtyard Riverton Downtown · 250 Market Avenue, Riverton\nUnsubscribe | Manage preferences";
const total = (n: number) => `$${n} per night ($${n + 35} per night total, including the $35 destination fee)`;
function price(body: string, amount: number, campaign: Campaign = W) {
  const draft: EmailDraft = { subject: "Stay with us", preheader: "", body: body + (campaign === W ? W_FOOT : CY_FOOT) };
  const r = checkEmail(draft, campaign);
  const i = r.claims.findIndex((c) => c.value.kind === "money" && c.value.amount === amount);
  if (i < 0) throw new Error(`no $${amount} in: ${body}`);
  return r.verdicts[i];
}

describe("a lodging noun in place of a room type", () => {
  it("never passes on another room type's rate", () => {
    expect(price(`Our suites open onto the harbor at ${total(289)}.`, 289).result).not.toBe("PASS");
    expect(price(`The penthouse is yours for ${total(289)}.`, 289).result).not.toBe("PASS");
    expect(price("Treat yourself to a suite at $159 a night.", 159, CYNOV).result).not.toBe("PASS");
  });

  it("passes on the rate of the hotel's room type that contains it", () => {
    expect(price(`Our suites open onto the harbor at ${total(649)}.`, 649).result).toBe("PASS");
    expect(price("Treat yourself to a suite at $219 a night.", 219, CYNOV).result).toBe("PASS");
  });
});

describe("unchanged cases", () => {
  it("a sentence naming rooms as well as suites still reads as any room", () => {
    expect(price("Rooms and suites start at $159 a night.", 159, CYNOV).result).toBe("PASS");
  });

  it("a fitness studio is not a lodging noun", () => {
    expect(price("Stay with a fitness studio steps away, from $159 a night.", 159, CYNOV).result).toBe("PASS");
  });

  it("a registry room type in the sentence still decides", () => {
    expect(price("A King with a suite-style desk is $159 a night.", 159, CYNOV).result).toBe("PASS");
  });
});
