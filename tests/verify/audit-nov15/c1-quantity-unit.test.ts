import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { quantitiesCounting, quantityUnit } from "@/lib/extract/details";
import { checkEmail } from "@/lib/pipeline";

/**
 * Audit Nov 15, C1: a quantity detail ("one night", "20 nights") is backed only when a supporting source states the same
 * number counting the same unit (lib/verify/detail.ts `backs`), not when any number appears anywhere in the source
 * ("20% off", "one welcome cocktail"). Sentences are invented; the offer is the W Riverton holiday offer (20% off, 2-night
 * minimum, one welcome cocktail per guest).
 */
const W = scenarios.find((s) => s.id === "w-destination-fee")!.campaign;
const H: Campaign = { ...W, offerIntent: "holiday", sendDate: "2026-11-10", bookingWindow: { start: "2026-11-10", end: "2026-12-15" }, stayWindow: { start: "2026-12-18", end: "2027-01-03" } };
const FOOTER = "\n\nW Riverton · 100 Harbor Street, Riverton\nUnsubscribe | Manage preferences";
const draft = (body: string): EmailDraft => ({ subject: "Holiday at the harbor", preheader: "", body: body + FOOTER });
function detail(body: string, piece: string) {
  const r = checkEmail(draft(body), H);
  const i = r.claims.findIndex((c) => c.text === piece);
  if (i < 0) throw new Error(`no claim "${piece}" in: ${body} (have ${r.claims.map((c) => c.text).join(" | ")})`);
  return r.verdicts[i];
}

describe("a quantity detail beside an offer", () => {
  it("is not backed by a number that counts something else", () => {
    // The source's "one" counts welcome cocktails, and its minimum is two nights.
    expect(detail("Holiday Weekend Takeover takes 20% off when you stay one night.", "one night").result).not.toBe("PASS");
    // The source's 20 is the percentage.
    expect(detail("Holiday Weekend Takeover takes 20% off when you stay 20 nights.", "20 nights").result).not.toBe("PASS");
  });

  it("is backed by the same number of the same unit, also from a structured field", () => {
    expect(detail("Holiday Weekend Takeover takes 20% off when you stay two nights.", "two nights").result).toBe("PASS");
    expect(detail("Holiday Weekend Takeover takes 20% off when you stay 2 nights.", "2 nights").result).toBe("PASS");
  });
});

describe("what a stated number counts", () => {
  const counted = (detail: string, text: string) => quantitiesCounting(text, quantityUnit(detail)!);
  it("reads the same count in other spellings of the unit", () => {
    expect(counted("40 people", "A private dining room for up to 40 guests.")).toContain(40);
    expect(counted("five storeys", "A five-floor atrium with a glass lift.")).toContain(5);
    expect(counted("3 nights", "Stay three nights, pay for two.")).toContain(3);
    expect(counted("120 rooms", "Our 120 guest rooms face the bay.")).toContain(120);
  });

  it("keeps a ratio apart from a plain count", () => {
    expect(quantityUnit("one per hotel guest")).toEqual({ unit: "person", ratio: true });
    expect(counted("one per hotel guest", "One tasting flight per hotel guest, on arrival.")).toEqual([1]);
    expect(counted("two guests", "One tasting flight per hotel guest, on arrival.")).toEqual([]);
  });

  it("never reads a percentage or a number of another unit", () => {
    expect(counted("15 nights", "15% off, with a 3-night minimum.")).toEqual([3]);
    expect(counted("four bars", "Four pools and a rooftop bar.")).toEqual([]);
  });
});
