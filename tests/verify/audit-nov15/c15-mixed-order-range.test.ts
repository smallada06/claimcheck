import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { findDates } from "@/lib/extract/dates";
import { checkEmail } from "@/lib/pipeline";

/**
 * Audit Nov 15, C15: "December 18 through 3 January" (month-first start, day-first end) is one range ending 3 January, and
 * a range whose end month is left to default to the start's never rolls into the next year (lib/extract/dates.ts).
 * Sentences are invented; the offer is the W Riverton holiday offer (stays Dec 18 – Jan 3).
 */
const REF = "2026-11-10";
const read = (t: string) => findDates(t, REF).map((h) => ({ text: t.slice(h.start, h.end), start: h.startDate, end: h.endDate, invalid: Boolean(h.invalid) }));

describe("reading the range", () => {
  it("a month-first start with a day-first end is one range", () => {
    expect(read("Stays December 18 through 3 January.")).toEqual([{ text: "December 18 through 3 January", start: "2026-12-18", end: "2027-01-03", invalid: false }]);
    expect(read("Stays Dec 18th to the 3rd of January.")).toEqual([{ text: "Dec 18th to the 3rd of January", start: "2026-12-18", end: "2027-01-03", invalid: false }]);
  });

  it("an end earlier than the start in the same month is not read as next year", () => {
    const [h] = read("Stays Dec 18 – 3.");
    expect(h.invalid).toBe(true);
    const [d] = read("Stays 28–3 January.");
    expect(d.invalid).toBe(true);
  });

  it("unchanged: ranges that name both months still roll into the new year", () => {
    expect(read("Stays December 18 – January 3.")).toEqual([{ text: "December 18 – January 3", start: "2026-12-18", end: "2027-01-03", invalid: false }]);
    expect(read("Stays 18 December – 3 January.")).toEqual([{ text: "18 December – 3 January", start: "2026-12-18", end: "2027-01-03", invalid: false }]);
    expect(read("Stays Dec 18–20.")).toEqual([{ text: "Dec 18–20", start: "2026-12-18", end: "2026-12-20", invalid: false }]);
  });
});

const W = scenarios.find((s) => s.id === "w-destination-fee")!.campaign;
const H: Campaign = { ...W, offerIntent: "holiday", sendDate: "2026-11-10", bookingWindow: { start: "2026-11-10", end: "2026-12-15" }, stayWindow: { start: "2026-12-18", end: "2027-01-03" } };
const FOOTER = "\n\nW Riverton · 100 Harbor Street, Riverton\nUnsubscribe | Manage preferences";

describe("checking it", () => {
  it("the true mixed-order stay range passes", () => {
    const draft: EmailDraft = { subject: "Holiday at the harbor", preheader: "", body: "Holiday Weekend Takeover takes 20% off stays December 18 through 3 January." + FOOTER };
    const r = checkEmail(draft, H);
    const i = r.claims.findIndex((c) => c.value.kind === "date_range");
    expect(r.claims[i].text).toBe("December 18 through 3 January");
    expect(r.verdicts[i].result).toBe("PASS");
  });
});
