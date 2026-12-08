import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import type { EmailDraft } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";
import { applyAllSafeFixes } from "@/lib/review/apply-all";

/**
 * Audit Nov 15, C12: a fee stated "per stay" or "for N nights" matches a per-night fee record (or a per-night charge on
 * the fact sheet) only as the multiplied amount (lib/verify/candidates.ts `feeAmountMatches`). A fee with no unit keeps
 * matching the nightly amount. Sentences are invented; the hotel is the W Riverton demo scenario (destination fee $35 a
 * night, valet $55 a night).
 */
const W = scenarios.find((s) => s.id === "w-destination-fee")!.campaign;
const FOOTER = "\n\nW Riverton · 100 Harbor Street, Riverton\nUnsubscribe | Manage preferences";
const draft = (body: string): EmailDraft => ({ subject: "Harbor nights", preheader: "", body: body + FOOTER });
function fee(body: string) {
  const r = checkEmail(draft(body), W);
  const i = r.claims.findIndex((c) => c.value.kind === "money" && c.value.role === "fee");
  if (i < 0) throw new Error(`no fee in: ${body}`);
  return r.verdicts[i];
}

describe("a per-night fee stated for a whole stay", () => {
  it("does not pass at the nightly amount", () => {
    expect(fee("Please note the destination fee is $35 for two nights.").result).not.toBe("PASS");
    expect(fee("Please note the destination fee is $35 per stay.").result).not.toBe("PASS");
    expect(fee("Overnight valet parking is $55 for two nights.").result).not.toBe("PASS");
    expect(fee("Overnight valet parking is $55 per stay.").result).not.toBe("PASS");
  });

  it("passes at the multiplied amount", () => {
    expect(fee("Please note the destination fee is $70 for two nights.").result).toBe("PASS");
    expect(fee("Overnight valet parking is $110 for two nights.").result).toBe("PASS");
  });

  it("the safe fixes never keep a wrong unit at the nightly amount", () => {
    const out = applyAllSafeFixes(draft("Overnight valet parking is $45 per stay."), W);
    expect(out.draft.body).not.toContain("$55 per stay");
  });
});

describe("unchanged cases", () => {
  it("a fee with no unit, or per night, still matches the nightly amount", () => {
    expect(fee("A $35 destination fee is added to your bill.").result).toBe("PASS");
    expect(fee("Please note the destination fee is $35 per night.").result).toBe("PASS");
    expect(fee("Overnight valet parking is $55 per night.").result).toBe("PASS");
  });
});
