import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";

/**
 * Audit Nov 15, C16: when the only source for a claim is not valid for the campaign dates, the verdict is the date gap
 * (CLARIFY). If that source's value also differs from the claim, the explanation says so, because fixing the dates alone
 * would not make the claim pass. Verdict and reason are unchanged. Sentences are invented; the campaign is the Courtyard
 * Riverton demo scenario sent before the January rate is published.
 */
const CY = scenarios.find((s) => s.campaign.brandId === "courtyard" && s.campaign.region === "US")!.campaign;
const FOOTER = "\n\nCourtyard Riverton Downtown · 250 Market Avenue, Riverton\nUnsubscribe | Manage preferences";
const EARLY: Campaign = { ...CY, sendDate: "2026-10-20", bookingWindow: { start: "2026-10-20", end: "2026-11-20" }, stayWindow: { start: "2026-11-01", end: "2026-11-30" } };

function price(body: string) {
  const draft: EmailDraft = { subject: "Riverton this winter", preheader: "", body: body + FOOTER };
  const r = checkEmail(draft, EARLY);
  const i = r.claims.findIndex((c) => c.value.kind === "money");
  if (i < 0) throw new Error(`no price in: ${body}`);
  return r.verdicts[i];
}

describe("a value mismatch behind a date gap", () => {
  it("keeps the date-gap verdict and adds that the value differs, quoting the record", () => {
    const v = price("In January, King rooms enjoy a rate of $171 a night.");
    expect(v.result).toBe("CLARIFY");
    expect(v.reasonCode).toBe("NOT_YET_VALID");
    expect(v.explanation).toContain("The value also differs: the record says $139 per night");
  });

  it("says nothing about the value when it matches the record", () => {
    const v = price("In January, King rooms enjoy a rate of $139 a night.");
    expect(v.result).toBe("CLARIFY");
    expect(v.reasonCode).toBe("NOT_YET_VALID");
    expect(v.explanation).not.toContain("also differs");
  });

  it("leaves an ordinary contradiction with a valid source unchanged", () => {
    const v = price("King rooms are $171 a night in November.");
    expect(v.result).toBe("ESCALATE");
    expect(v.explanation).not.toContain("also differs");
  });
});
