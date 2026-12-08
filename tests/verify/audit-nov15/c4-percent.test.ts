import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import type { EmailDraft } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";

/**
 * Audit Nov 15, C4: three-digit discounts ("100% off", "100 percent off") are extracted, "half off" / "half price" read as
 * 50%, and the claim-free safety net flags a sentence holding a percentage no extractor read (lib/extract/families.ts
 * `extractPercent`, lib/extract/rules.ts `unreviewedSentences`). Sentences are invented; the hotel is the W Riverton demo
 * scenario, whose offers take 20% off.
 */
const W = scenarios.find((s) => s.id === "w-destination-fee")!.campaign;
const FOOTER = "\n\nW Riverton · 100 Harbor Street, Riverton\nUnsubscribe | Manage preferences";
function check(body: string) {
  const draft: EmailDraft = { subject: "Harbor nights", preheader: "", body: body + FOOTER };
  const r = checkEmail(draft, W);
  return r.claims.map((c, i) => ({ claim: c, verdict: r.verdicts[i] })).filter((x) => x.claim.part === "body" && x.claim.start < body.length);
}
const percentOf = (body: string) => check(body).find((x) => x.claim.value.kind === "percent");

describe("percent claims", () => {
  it("reads a three-digit discount, which no offer backs", () => {
    for (const body of ["Take 100% off your second night with us.", "Take 100 percent off your second night with us."]) {
      const p = percentOf(body);
      expect(p?.claim.value).toMatchObject({ kind: "percent", value: 100 });
      expect(p?.verdict.result).not.toBe("PASS");
    }
  });

  it('reads "half off" and "half price" as 50%', () => {
    for (const body of ["Your second night is half off.", "Your second night is half price.", "Second nights are half-price this winter."]) {
      const p = percentOf(body);
      expect(p?.claim.value).toMatchObject({ kind: "percent", value: 50 });
      expect(p?.verdict.result).not.toBe("PASS");
    }
  });

  it("does not read a three-digit figure that is not a discount as an offer", () => {
    const p = percentOf("Our harbor terrace is 100% smoke-free.");
    expect(p).toBeUndefined();
  });
});

describe("the claim-free safety net", () => {
  it("flags a sentence with a percentage no extractor read", () => {
    const rows = check("Our harbor terrace is 100% smoke-free.");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((x) => x.verdict.result !== "PASS")).toBe(true);
  });

  it("unchanged: a two-digit discount is read as before", () => {
    expect(percentOf("Take 20% off your stay this winter.")?.claim.value).toMatchObject({ kind: "percent", value: 20 });
  });
});
