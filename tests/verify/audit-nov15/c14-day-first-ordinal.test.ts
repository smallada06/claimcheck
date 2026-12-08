import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { findDates } from "@/lib/extract/dates";
import { checkEmail } from "@/lib/pipeline";

/**
 * Audit Nov 15, C14: day-first dates with an ordinal and "of" ("the 10th of January", "the 31st of December") are read
 * wherever day-first dates are, and "early / mid / late <Month>" next to an offer is a vague date (lib/extract/dates.ts).
 * Sentences are invented; the offer is the W Riverton holiday offer (book by Dec 20, stays Dec 18 – Jan 3).
 */
const REF = "2026-11-10";
const read = (t: string) => findDates(t, REF).map((h) => ({ text: t.slice(h.start, h.end), start: h.startDate, end: h.endDate, vague: Boolean(h.vague) }));

describe("reading the dates", () => {
  it('reads "the Nth of <Month>" after a bound word', () => {
    expect(read("Offer valid through the 10th of January.")).toEqual([{ text: "valid through the 10th of January", start: null, end: "2027-01-10", vague: false }]);
    expect(read("Reserve by the 31st of December.")).toEqual([{ text: "by the 31st of December", start: null, end: "2026-12-31", vague: false }]);
    expect(read("Reserve by the 2nd December.")).toEqual([{ text: "by the 2nd December", start: null, end: "2026-12-02", vague: false }]);
  });

  it("reads a day-first range written with ordinals and of", () => {
    expect(read("Stays from the 20th to the 23rd of December.").map((h) => [h.start, h.end])).toEqual([["2026-12-20", "2026-12-23"]]);
    expect(read("Stays 20th of December – 2nd of January.").map((h) => [h.start, h.end])).toEqual([["2026-12-20", "2027-01-02"]]);
  });

  it('reads "early / mid / late <Month>" next to an offer as a vague date', () => {
    expect(read("Take 20% off stays through mid-January.")).toEqual([{ text: "through mid-January", start: null, end: "2027-01-20", vague: true }]);
    expect(read("Take 20% off stays in late December.")).toEqual([{ text: "late December", start: "2026-12-21", end: "2026-12-31", vague: true }]);
    expect(read("Take 20% off when you book by early December.")).toEqual([{ text: "by early December", start: null, end: "2026-12-10", vague: true }]);
  });

  it("leaves a month-part with no offer nearby unread, like other vague periods", () => {
    expect(read("The harbor is quiet in late January.")).toEqual([]);
  });
});

const W = scenarios.find((s) => s.id === "w-destination-fee")!.campaign;
const H: Campaign = { ...W, offerIntent: "holiday", sendDate: "2026-11-10", bookingWindow: { start: "2026-11-10", end: "2026-12-15" }, stayWindow: { start: "2026-12-18", end: "2027-01-03" } };
const FOOTER = "\n\nW Riverton · 100 Harbor Street, Riverton\nUnsubscribe | Manage preferences";
function dateVerdict(body: string) {
  const draft: EmailDraft = { subject: "Holiday at the harbor", preheader: "", body: body + FOOTER };
  const r = checkEmail(draft, H);
  const i = r.claims.findIndex((c) => c.value.kind === "date_range");
  if (i < 0) throw new Error(`no date in: ${body}`);
  return r.verdicts[i];
}

describe("checking them", () => {
  it("a wrong stay end or deadline written this way is caught", () => {
    expect(dateVerdict("Holiday Weekend Takeover takes 20% off stays through the 10th of January.").result).toBe("ESCALATE");
    expect(dateVerdict("Holiday Weekend Takeover takes 20% off your stay. Book by the 31st of December.").result).toBe("ESCALATE");
  });

  it("a true one passes", () => {
    expect(dateVerdict("Holiday Weekend Takeover takes 20% off stays through the 3rd of January.").result).toBe("PASS");
  });

  it("a vague month-part goes to a person", () => {
    expect(dateVerdict("Holiday Weekend Takeover takes 20% off stays through mid-January.")).toMatchObject({ result: "CLARIFY", reasonCode: "PARTIAL_COVERAGE" });
  });
});

describe("a price beside such a date", () => {
  it("does not take the date's month as its own", async () => {
    const { extractClaims } = await import("@/lib/extract");
    const claims = extractClaims({ subject: "", preheader: "", body: "Kings are $159 a night through the 10th of January." }, { campaign: H });
    const p = claims.find((c) => c.value.kind === "money");
    expect(p?.value).not.toHaveProperty("stayMonth");
  });
});
