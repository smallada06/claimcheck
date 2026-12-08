import { describe, expect, it } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { scenarios } from "@/data/scenarios";
import type { EmailDraft } from "@/lib/domain/schemas";
import { cyNov, wNov } from "../helpers";

const draft = (body: string, subject = "Exclusive Stay"): EmailDraft => ({
  subject,
  preheader: "",
  body,
});

describe("Bug 1: Derived prices inherit input source authority", () => {
  it("fails a discounted price when the named offer is expired or out of scope", () => {
    // Courtyard Riverton King is $159/night.
    // SRC-OFF-CYR-FALL is "Fall Into Savings — 25% off (withdrawn)" which ended early.
    // Body price $119 (159 * 0.75 = 119.25) must inherit the expired offer's authority failure.
    const email = draft("Take advantage of Fall Into Savings and stay in a King room for $119 per night.", "Fall Into Savings");
    const { claims, verdicts } = checkEmail(email, cyNov);
    const priceClaim = claims.find((c) => c.text.includes("$119"));
    expect(priceClaim).toBeDefined();
    const verdict = verdicts[claims.indexOf(priceClaim!)];
    expect(verdict.result).toBe("CLARIFY");
    expect(verdict.reasonCode).toBe("EXPIRED");
    expect(verdict.matchedSourceIds).toContain("SRC-OFF-CYR-FALL");
    expect(verdict.matchedSourceIds).toContain("SRC-RATE-CYR-KING-2611");
    expect(verdict.explanation).toContain("Fall Into Savings — 25% off (withdrawn)");
  });
});

describe("Bug 2: Total for unrelated product does not satisfy fee disclosure", () => {
  it("does not allow a spa total to satisfy room destination fee disclosure", () => {
    // W Riverton has a $35 destination fee. Wonderful King is $289/night.
    // Total for spa ($324) must NOT satisfy fee disclosure for the room rate.
    const email = draft(
      "Wonderful King rooms start at $289 per night. Total: $324 for a spa treatment.",
    );
    const { claims, verdicts } = checkEmail(email, wNov);
    const roomRateClaim = claims.find((c) => c.text.includes("$289"));
    const spaClaim = claims.find((c) => c.text.includes("$324"));

    expect(roomRateClaim).toBeDefined();
    expect(spaClaim).toBeDefined();

    const roomVerdict = verdicts[claims.indexOf(roomRateClaim!)];
    const spaVerdict = verdicts[claims.indexOf(spaClaim!)];

    // Room rate must escalate for fee disclosure because $324 is for a spa treatment
    expect(roomVerdict.result).toBe("ESCALATE");
    expect(roomVerdict.reasonCode).toBe("FEE_DISCLOSURE");

    // Spa claim must be treated as its own price claim (unbacked in registry)
    expect(spaClaim?.value.kind === "money" && spaClaim.value.featureId).toBe("spa");
    expect(spaVerdict.result).not.toBe("PASS");
  });
});

describe("Bug 3: Wrong total with total wording is checked as total, not fee", () => {
  it("treats money with total wording as rate total, not fee, and suggests correct total", () => {
    // W Riverton: Wonderful King is $289, fee is $35, total is $324.
    // If copy says "Total with destination fee: $320 per night", $320 is extracted as total, not fee.
    const email = draft("Wonderful King rooms cost $289 nightly. Total with destination fee: $320 per night.");
    const { claims, verdicts } = checkEmail(email, wNov);

    const totalClaim = claims.find((c) => c.text.includes("$320"));
    expect(totalClaim).toBeDefined();
    expect(totalClaim?.value.kind === "money" && totalClaim.value.qualifier).toBe("total");
    expect(totalClaim?.value.kind === "money" && totalClaim.value.role).toBe("rate");

    const totalVerdict = verdicts[claims.indexOf(totalClaim!)];
    expect(totalVerdict.result).toBe("ESCALATE");
    expect(totalVerdict.reasonCode).toBe("CONTRADICTS_SOURCE");
    expect(totalVerdict.fix.kind).toBe("replace");
    if (totalVerdict.fix.kind === "replace") {
      expect(totalVerdict.fix.replacement).toContain("324");
      expect(totalVerdict.fix.replacement).not.toBe("$35");
    }
  });
});

describe("Bug 4: Units comparison (per-stay vs per-night)", () => {
  it("compares N-night per-stay amount against N × nightly rate", () => {
    // Courtyard Riverton: King is $159/night.
    // "Book a two-night King stay for $159 per stay" claims $159 for 2 nights (expected 2 * 159 = $318).
    const email = draft("Book a two-night King stay for $159 per stay.");
    const { claims, verdicts } = checkEmail(email, cyNov);

    const moneyClaim = claims.find((c) => c.text.includes("$159"));
    expect(moneyClaim).toBeDefined();
    const verdict = verdicts[claims.indexOf(moneyClaim!)];

    expect(verdict.result).toBe("ESCALATE");
    expect(verdict.reasonCode).toBe("CONTRADICTS_SOURCE");
    expect(verdict.fix.kind).toBe("replace");
    if (verdict.fix.kind === "replace") {
      expect(verdict.fix.replacement).toContain("318");
    }
  });

  it("does not compare a per-stay amount with nightly rates when N is not stated", () => {
    // Without stated N, per-stay amount only compares against per-stay packages, not nightly rates.
    const email = draft("Book a King suite for $159 per stay.");
    const { claims, verdicts } = checkEmail(email, cyNov);

    const moneyClaim = claims.find((c) => c.text.includes("$159"));
    expect(moneyClaim).toBeDefined();
    const verdict = verdicts[claims.indexOf(moneyClaim!)];
    // It must NOT match the $159 nightly King rate (must not be PASS)
    expect(verdict.result).not.toBe("PASS");
    expect(verdict.reasonCode).not.toBe("VERIFIED");
  });
});

describe("Bug 5: Suggested fixes copy safety and post-condition", () => {
  it("offers no auto-fix for universal audience quantifiers on restricted perks", () => {
    // "Every guest receives a complimentary room upgrade at check-in."
    // Upgrade requires Gold Elite tier; audience is all_guests.
    // Auto-fix inserting "for Gold Elite members and above" would contradict "Every guest".
    const base = scenarios.find((s) => s.id === "w-upgrade-wrong-audience")!;
    const email = { ...base.draft, body: "Every guest receives a complimentary room upgrade at check-in." };
    const { claims, verdicts } = checkEmail(email, { ...base.campaign, audienceSegment: { kind: "all_guests" } });

    const perkClaim = claims.find((c) => c.text.includes("room upgrade"));
    expect(perkClaim).toBeDefined();
    const verdict = verdicts[claims.indexOf(perkClaim!)];

    expect(verdict.result).toBe("ESCALATE");
    expect(verdict.reasonCode).toBe("AUDIENCE_NOT_ELIGIBLE");
    expect(verdict.fix.kind).toBe("none");
    expect(verdict.fix.description).toContain("Needs a manual rewrite: rewrite for the eligible audience");
    expect(verdict.nextSteps?.action).toContain("Needs a manual rewrite: rewrite for the eligible audience");
  });
});
