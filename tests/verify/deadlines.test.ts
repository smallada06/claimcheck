import { describe, expect, it } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { findDates } from "@/lib/extract/dates";
import { cyNov, wHoliday } from "../helpers";
import type { EmailDraft } from "@/lib/domain/schemas";

function emailWithBody(body: string): EmailDraft {
  return {
    subject: "Special Offer",
    preheader: "Exclusive savings for your next stay.",
    body,
  };
}

describe("R6.2: Date-claim matching and deadlines", () => {
  it("Item 1: end-only claim matching rejects inverted windows (probe: stays through October 25)", () => {
    // Work Week Ready (SRC-OFF-CYR-BIZ) covers stays Nov 1 – Dec 20, 2026.
    // Stays through October 25 ends before the offer opens.
    const email = emailWithBody("Save 15% with Work Week Ready on stays through October 25.\n\nBook now.");
    const { claims, verdicts } = checkEmail(email, cyNov);
    const dateClaim = claims.find((c) => c.text === "through October 25");
    expect(dateClaim).toBeDefined();
    const verdict = verdicts[claims.indexOf(dateClaim!)];
    expect(verdict.result).toBe("ESCALATE");
    expect(verdict.reasonCode).toBe("CONTRADICTS_SOURCE");
    const stayCheck = verdict.checks.find((c) => c.id === "stay_window");
    expect(stayCheck?.status).toBe("fail");
    expect(verdict.fix.kind).toBe("replace");
    if (verdict.fix.kind === "replace") {
      expect(verdict.fix.replacement).toBe("through Dec 20");
    }
  });

  it("Item 1: booking deadline before offer opens (probe: Book Work Week Ready by October 1)", () => {
    // Work Week Ready booking window starts Oct 15, 2026.
    // An Oct 1 deadline is before the offer opens.
    const email = emailWithBody("Book Work Week Ready by October 1 to save 15%.\n\nCourtyard Riverton Downtown.");
    const { claims, verdicts } = checkEmail(email, cyNov);
    const dateClaim = claims.find((c) => c.text === "by October 1");
    expect(dateClaim).toBeDefined();
    const verdict = verdicts[claims.indexOf(dateClaim!)];
    expect(verdict.result).toBe("ESCALATE");
    expect(verdict.reasonCode).toBe("CONTRADICTS_SOURCE");
    expect(verdict.checks.find((c) => c.id === "send_date_deadline")?.status).toBe("fail");
    expect(verdict.fix.kind).toBe("replace");
    if (verdict.fix.kind === "replace") {
      expect(verdict.fix.replacement).toBe("by Dec 15");
    }
  });

  it("Item 2: deadline before send date fails even when inside window (probe: Book Work Week Ready by October 18)", () => {
    // Sent Oct 20; Work Week Ready booking window is Oct 15 – Dec 15.
    // Oct 18 is inside the booking window, but before send date Oct 20.
    const email = emailWithBody("Book Work Week Ready by October 18 and save 15% on King rooms.\n\nBook now.");
    const { claims, verdicts } = checkEmail(email, cyNov);
    const dateClaim = claims.find((c) => c.text === "by October 18");
    expect(dateClaim).toBeDefined();
    const verdict = verdicts[claims.indexOf(dateClaim!)];
    expect(verdict.result).toBe("ESCALATE");
    expect(verdict.reasonCode).toBe("CONTRADICTS_SOURCE");

    // send_date_deadline check is present and failed
    const deadlineCheck = verdict.checks.find((c) => c.id === "send_date_deadline");
    expect(deadlineCheck).toBeDefined();
    expect(deadlineCheck?.label).toBe("Deadline is on or after the send date");
    expect(deadlineCheck?.status).toBe("fail");

    // Explanation names stated date and send date
    expect(verdict.explanation).toContain("Oct 18, 2026");
    expect(verdict.explanation).toContain("Oct 20, 2026");

    // Fix replaces date with approved window end and re-checks successfully
    expect(verdict.fix.kind).toBe("replace");
    if (verdict.fix.kind === "replace") {
      expect(verdict.fix.replacement).toBe("by Dec 15");
    }
  });

  it("Item 3: impossible dates with month names are flagged invalid (probe: through November 31)", () => {
    const email = emailWithBody("Save 15% with Work Week Ready on stays through November 31.\n\nBook now.");
    const { claims, verdicts } = checkEmail(email, cyNov);
    const dateClaim = claims.find((c) => c.text === "through November 31");
    expect(dateClaim).toBeDefined();
    expect(dateClaim?.value).toMatchObject({ invalid: true });
    const verdict = verdicts[claims.indexOf(dateClaim!)];
    expect(verdict.result).toBe("CLARIFY");
    expect(verdict.reasonCode).toBe("NO_SOURCE");
    expect(verdict.explanation).toContain("not a valid calendar date");
  });

  it("Item 3: February 30 is flagged invalid", () => {
    const hits = findDates("Valid through February 30.", "2026-10-20");
    expect(hits[0]).toMatchObject({ invalid: true });
  });

  it("Item 4: explicit past year fails per items 1–2 (probe: through November 30, 2025)", () => {
    // Send date is Oct 20, 2026. Stated year is 2025.
    const email = emailWithBody("Save 15% with Work Week Ready on stays through November 30, 2025.\n\nBook now.");
    const { claims, verdicts } = checkEmail(email, cyNov);
    const dateClaim = claims.find((c) => c.text === "through November 30, 2025");
    expect(dateClaim).toBeDefined();
    expect(dateClaim?.value).toMatchObject({ end: "2025-11-30" });
    const verdict = verdicts[claims.indexOf(dateClaim!)];
    expect(verdict.result).toBe("ESCALATE");
    expect(verdict.reasonCode).toBe("CONTRADICTS_SOURCE");
    expect(verdict.checks.find((c) => c.id === "send_date_deadline")?.status).toBe("fail");
  });

  it("Item 5: ISO dates extracted and verified (probe: Book by 2026-11-25)", () => {
    const email = emailWithBody("Book by 2026-11-25 to lock in King rooms with Work Week Ready.\n\nBook now.");
    const { claims, verdicts } = checkEmail(email, cyNov);
    const dateClaim = claims.find((c) => c.text === "by 2026-11-25");
    expect(dateClaim).toBeDefined();
    expect(dateClaim?.value).toMatchObject({
      kind: "date_range",
      start: null,
      end: "2026-11-25",
      role: "booking",
    });
    const verdict = verdicts[claims.indexOf(dateClaim!)];
    expect(verdict.result).toBe("PASS");
    expect(verdict.reasonCode).toBe("VERIFIED");
  });

  it("Item 5: ISO range extraction", () => {
    const hits = findDates("Stays 2026-11-02 to 2026-11-20.", "2026-10-20");
    expect(hits[0]).toMatchObject({
      startDate: "2026-11-02",
      endDate: "2026-11-20",
    });
  });

  it("Item 6: holiday names resolve after date prepositions (probe: through Christmas)", () => {
    // wHoliday send date: 2026-11-10. Stay window for Holiday Weekend Takeover: Dec 18, 2026 – Jan 3, 2027.
    // Christmas 2026 is Dec 25, which falls within the stay window.
    const email = emailWithBody("Save 20% with Holiday Weekend Takeover on stays through Christmas.\n\nBook now.");
    const { claims, verdicts } = checkEmail(email, wHoliday);
    const dateClaim = claims.find((c) => c.text === "through Christmas");
    expect(dateClaim).toBeDefined();
    expect(dateClaim?.value).toMatchObject({
      kind: "date_range",
      start: null,
      end: "2026-12-25",
    });
    const verdict = verdicts[claims.indexOf(dateClaim!)];
    expect(verdict.result).toBe("PASS");
    expect(verdict.reasonCode).toBe("VERIFIED");
  });

  it("Item 6: holiday calendar calculations across years", () => {
    const ref2026 = "2026-10-20";

    // Christmas Eve (Dec 24, 2026)
    expect(findDates("Valid through Christmas Eve.", ref2026)[0].endDate).toBe("2026-12-24");

    // Christmas Day (Dec 25, 2026)
    expect(findDates("Stays through Christmas Day.", ref2026)[0].endDate).toBe("2026-12-25");

    // New Year's Eve (Dec 31, 2026)
    expect(findDates("Book by New Year's Eve.", ref2026)[0].endDate).toBe("2026-12-31");

    // New Year's Day (next occurrence after Oct 2026 is Jan 1, 2027)
    expect(findDates("Stays through New Year's Day.", ref2026)[0].endDate).toBe("2027-01-01");
    expect(findDates("Stays through New Year's.", ref2026)[0].endDate).toBe("2027-01-01");

    // Thanksgiving 2026: 4th Thursday of November = Nov 26, 2026
    expect(findDates("Valid until Thanksgiving.", ref2026)[0].endDate).toBe("2026-11-26");

    // Black Friday 2026: Day after Thanksgiving = Nov 27, 2026
    expect(findDates("Book by Black Friday.", ref2026)[0].endDate).toBe("2026-11-27");

    // Valentine's Day (next occurrence after Oct 2026 is Feb 14, 2027)
    expect(findDates("Through Valentine's Day.", ref2026)[0].endDate).toBe("2027-02-14");

    // Labor Day (1st Monday of Sep: next occurrence is Sep 6, 2027)
    expect(findDates("Stays through Labor Day.", ref2026)[0].endDate).toBe("2027-09-06");

    // Memorial Day (last Monday of May: next occurrence is May 31, 2027)
    expect(findDates("Stays through Memorial Day.", ref2026)[0].endDate).toBe("2027-05-31");

    // July 4th / Independence Day (next occurrence is Jul 4, 2027)
    expect(findDates("Stays through July 4th.", ref2026)[0].endDate).toBe("2027-07-04");
    expect(findDates("Stays through Independence Day.", ref2026)[0].endDate).toBe("2027-07-04");
  });

  it("Item 6: offer names are never read as dates", () => {
    // Black Friday Flash Sale must not extract Black Friday as a date
    const email = emailWithBody("Black Friday Flash Sale: 30% off stays December through March.\n\nBook now.");
    const hits = findDates(email.body, "2026-10-20");
    const blackFridayDate = hits.find((h) => h.endDate === "2026-11-27");
    expect(blackFridayDate).toBeUndefined();

    // New Year's Eve Rooftop Package must not extract New Year's Eve as a date
    const hitsNYE = findDates("Enjoy our New Year's Eve Rooftop Package this winter.", "2026-10-20");
    expect(hitsNYE.find((h) => h.endDate === "2026-12-31")).toBeUndefined();

    // Valentine's Weekend Escape must not extract Valentine's as a date
    const hitsVal = findDates("Book the Valentine's Weekend Escape package today.", "2026-10-20");
    expect(hitsVal.find((h) => h.endDate === "2027-02-14")).toBeUndefined();
  });
});
