import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";
import { applyAllSafeFixes } from "@/lib/review/apply-all";

/**
 * Audit Nov 15, C5: a price tied to a month the campaign's stay window does not reach is judged for that month
 * (lib/verify/candidates.ts `monthCampaign`), not on the campaign's own month. Sentences are invented; the campaign is
 * the Courtyard Riverton demo scenario with its dates moved.
 */
const CY = scenarios.find((s) => s.campaign.brandId === "courtyard" && s.campaign.region === "US")!.campaign;
const FOOTER = "\n\nCourtyard Riverton Downtown · 250 Market Avenue, Riverton\nUnsubscribe | Manage preferences";
/** A November-only campaign, sent in October. */
const NOV: Campaign = { ...CY, sendDate: "2026-10-20", bookingWindow: { start: "2026-10-20", end: "2026-11-20" }, stayWindow: { start: "2026-11-01", end: "2026-11-30" } };
/** A campaign whose stay window reaches January. */
const NOVJAN: Campaign = { ...CY, sendDate: "2026-11-16", bookingWindow: { start: "2026-11-16", end: "2026-11-28" }, stayWindow: { start: "2026-11-20", end: "2027-01-31" } };

const draft = (body: string): EmailDraft => ({ subject: "Riverton this winter", preheader: "", body: body + FOOTER });
function price(body: string, campaign: Campaign) {
  const r = checkEmail(draft(body), campaign);
  const i = r.claims.findIndex((c) => c.value.kind === "money");
  if (i < 0) throw new Error(`no price in: ${body}`);
  return r.verdicts[i];
}

describe("a price tied to a month the campaign's stay window does not reach", () => {
  it("does not pass on the campaign month's rate", () => {
    const v = price("In January, King rooms enjoy a rate of $159 a night.", NOV);
    expect(v.result).not.toBe("PASS");
    expect(v.matchedSourceIds).not.toContain("SRC-RATE-CYR-KING-2611");
  });

  it("is judged on that month's own record: a date gap, not a contradiction with a fix to the other month's rate", () => {
    const v = price("In January, King rooms enjoy a rate of $139 a night.", NOV);
    expect(v.result).not.toBe("ESCALATE");
    expect(v.fix?.kind === "replace" ? v.fix.replacement : "").not.toContain("159");
  });

  it("the safe fixes never rewrite the true January price into the November one", () => {
    const body = "In January, King rooms enjoy a rate of $139 a night.";
    const out = applyAllSafeFixes(draft(body), NOV);
    expect(out.draft.body).toContain("$139 a night");
    expect(out.draft.body).not.toContain("$159");
  });
});

describe("unchanged cases", () => {
  it("a price for the campaign's own month, or with no month, still passes", () => {
    expect(price("In November, King rooms enjoy a rate of $159 a night.", NOV).result).toBe("PASS");
    expect(price("King rooms enjoy a rate of $159 a night.", NOV).result).toBe("PASS");
  });

  it("the send date's own month reads as the month to book in, so it is judged on the campaign as before", () => {
    expect(price("This month only, King rooms enjoy a rate of $159 a night.", NOV).result).toBe("PASS");
  });

  it("a campaign that reaches the month still judges it for that month", () => {
    expect(price("In January, King rooms enjoy a rate of $139 a night.", NOVJAN)).toMatchObject({ result: "PASS", matchedSourceIds: ["SRC-RATE-CYR-KING-2701"] });
    expect(price("In January, King rooms enjoy a rate of $159 a night.", NOVJAN)).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
  });
});
