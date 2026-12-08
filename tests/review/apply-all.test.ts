import { describe, expect, it, beforeEach } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { checkEmail } from "@/lib/pipeline";
import { applyAllSafeFixes } from "@/lib/review/apply-all";
import { applyAllSafeFixesAction } from "@/app/actions/review";
import { asPersona } from "../helpers";

describe("applyAllSafeFixes", () => {
  it("fixes the scenario w-destination-fee to zero ESCALATE", () => {
    const sc = scenarios.find((s) => s.id === "w-destination-fee")!;
    const checkBefore = checkEmail(sc.draft, sc.campaign, staticRegistry);
    const escalationsBefore = checkBefore.verdicts.filter((v) => v.result === "ESCALATE");
    expect(escalationsBefore.length).toBeGreaterThan(0);

    const result = applyAllSafeFixes(sc.draft, sc.campaign, staticRegistry);
    expect(result.applied.length).toBe(2);
    expect(result.remaining).toEqual([]);

    const checkAfter = checkEmail(result.draft, sc.campaign, staticRegistry);
    const escalationsAfter = checkAfter.verdicts.filter((v) => v.result === "ESCALATE");
    expect(escalationsAfter).toHaveLength(0);
    expect(checkAfter.verdicts.filter((v) => v.result !== "PASS")).toHaveLength(0);
  });

  it("on cy-december-rates it applies nothing (fallback copy is a per-claim choice) and lists the owner questions", () => {
    const sc = scenarios.find((s) => s.id === "cy-december-rates")!;
    const checkBefore = checkEmail(sc.draft, sc.campaign, staticRegistry);
    // Each draft-rate claim offers approved fallback copy, but bulk apply never drops claims (review change).
    expect(checkBefore.verdicts.filter((v) => v.fix.kind === "replace_sentence" && v.fix.fallback)).toHaveLength(2);

    const result = applyAllSafeFixes(sc.draft, sc.campaign, staticRegistry);
    expect(result.applied).toHaveLength(0);
    expect(result.remaining).toHaveLength(2);
    for (const r of result.remaining) {
      expect(r.claimText).toBe("$149 per night");
      expect(r.result).toBe("CLARIFY");
      expect(r.reasonCode).toBe("NOT_YET_VALID");
    }
  });

  it("on edge-two-hotels it applies nothing for claims without auto-fixes and lists them as remaining", () => {
    const sc = scenarios.find((s) => s.id === "edge-two-hotels")!;
    const checkBefore = checkEmail(sc.draft, sc.campaign, staticRegistry);
    const hasNoneFix = checkBefore.verdicts.some((v) => v.fix.kind === "none");
    expect(hasNoneFix).toBe(true);

    const result = applyAllSafeFixes(sc.draft, sc.campaign, staticRegistry);
    const remainingNone = result.remaining.find((r) =>
      checkBefore.claims.some((c, i) => c.text === r.claimText && checkBefore.verdicts[i].fix.kind === "none"),
    );
    expect(remainingNone).toBeDefined();
  });

  it("never applies a removal", () => {
    // eu-guarantee has a restricted lowest-price guarantee claim that suggests removal
    const sc = scenarios.find((s) => s.id === "eu-guarantee")!;
    const checkBefore = checkEmail(sc.draft, sc.campaign, staticRegistry);
    const hasRemoval = checkBefore.verdicts.some((v) => v.fix.kind === "remove_sentence");
    expect(hasRemoval).toBe(true);

    const result = applyAllSafeFixes(sc.draft, sc.campaign, staticRegistry);
    for (const app of result.applied) {
      expect(app.after).toBeDefined();
      expect(app.before).toBeDefined();
    }
    const remainingRemoval = result.remaining.find((r) =>
      checkBefore.claims.some((c, i) => c.text === r.claimText && checkBefore.verdicts[i].fix.kind === "remove_sentence"),
    );
    expect(remainingRemoval).toBeDefined();
  });

  it("never leaves a previously passing claim failing (reverts the round and stops)", () => {
    // Construct a case using w-pool-exception where the address satisfying the footer check
    // is in the sentence containing the exception claim. Applying the replace_sentence fix
    // would remove the address and cause the passing footer check to fail.
    const sc = scenarios.find((s) => s.id === "w-pool-exception")!;
    const draft = {
      subject: sc.draft.subject,
      preheader: sc.draft.preheader,
      body: `Heated water. Cold drinks.
Platinum Elite members also get complimentary breakfast at 100 Harbor Boulevard, Riverton, IL 60601.
Wonderful King rooms are $289 per night — $324 per night total, including the $35 nightly destination fee.`,
    };

    const checkBefore = checkEmail(draft, sc.campaign, staticRegistry);
    const footerBefore = checkBefore.emailChecks.find((c) => c.id === "footer");
    expect(footerBefore?.status).toBe("pass");

    const result = applyAllSafeFixes(draft, sc.campaign, staticRegistry);
    // Because replacing the sentence would remove the address and cause footer to fail,
    // applyAllSafeFixes reverts the round and stops.
    expect(result.applied).toHaveLength(0);
    expect(result.draft).toEqual(draft);
    expect(result.remaining).toHaveLength(1);
    expect(result.remaining[0].claimText).toBe("complimentary breakfast");
  });

  it("never loops when an audience-qualifier replacement cannot resolve a contradictory tier mention", () => {
    const campaign = {
      brandId: "w-hotels" as const,
      propertyId: "w-riverton",
      region: "US" as const,
      audience: "Marriott Bonvoy Gold Elite members",
      audienceSegment: { kind: "min_tier" as const, minTier: "Gold" as const },
      offerIntent: "Holiday Weekend Takeover",
      sendDate: "2026-11-10",
      bookingWindow: { start: "2026-11-10", end: "2026-12-15" },
      stayWindow: { start: "2026-12-18", end: "2027-01-03" },
    };
    const draft = {
      subject: "Holiday getaway",
      preheader: "",
      body: "As a Gold Elite member, enjoy 4 pm late checkout.\n\nW Riverton · 100 Harbor Street, Riverton\nTerms apply.\nUnsubscribe",
    };

    const checked = checkEmail(draft, campaign, staticRegistry);
    const fourPmIndex = checked.claims.findIndex((c) => c.text === "4 pm");
    expect(fourPmIndex).toBeGreaterThanOrEqual(0);
    expect(checked.verdicts[fourPmIndex].result).toBe("ESCALATE");
    expect(checked.verdicts[fourPmIndex].reasonCode).toBe("AUDIENCE_NOT_ELIGIBLE");
    // Adding "for Platinum Elite members and above" after "4 pm" inside "As a Gold Elite member..." still fails, so
    // verifyCandidateFix must downgrade it to manual rewrite rather than offering a broken replace fix.
    expect(checked.verdicts[fourPmIndex].fix.kind).toBe("none");

    const result = applyAllSafeFixes(draft, campaign, staticRegistry);
    expect(result.applied).toHaveLength(0);
    expect(result.draft.body).toBe(draft.body);
  });

  it("verifies a named package price even when an included feature like self-parking sits right before the amount", () => {
    const sc = scenarios.find((s) => s.id === "cy-airport-park-fly")!;
    const draft = {
      subject: sc.draft.subject,
      preheader: "",
      body: "Book the Park, Sleep & Fly offer and get one night plus seven days of self-parking for $199.\n\nCourtyard Riverton Airport · 8 Runway Drive, Riverton\nTerms and conditions apply.\nUnsubscribe",
    };
    const checked = checkEmail(draft, sc.campaign, staticRegistry);
    const priceIdx = checked.claims.findIndex((c) => c.text === "$199");
    expect(priceIdx).toBeGreaterThanOrEqual(0);
    expect(checked.verdicts[priceIdx].result).toBe("PASS");
  });

  describe("applyAllSafeFixesAction", () => {
    beforeEach(() => {
      asPersona("rev-brand");
    });

    it("executes successfully for authorized persona", async () => {
      const sc = scenarios.find((s) => s.id === "w-destination-fee")!;
      const res = await applyAllSafeFixesAction({
        campaign: sc.campaign,
        draft: sc.draft,
      });
      expect(res.applied.length).toBe(2);
      expect(res.remaining).toHaveLength(0);
    });

    it("rejects unauthorized persona with PermissionDeniedError", async () => {
      asPersona("mkt-courtyard-riverton-downtown");
      const sc = scenarios.find((s) => s.id === "w-destination-fee")!;
      await expect(
        applyAllSafeFixesAction({
          campaign: sc.campaign,
          draft: sc.draft,
        }),
      ).rejects.toThrow();
    });
  });
});
