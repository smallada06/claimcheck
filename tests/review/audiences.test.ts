import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { applyFix } from "@/lib/review/apply-fix";
import { checkEmail } from "@/lib/pipeline";
import { describeAudience } from "@/lib/verify/audience";
import { audienceSweep, SWEEP_SEGMENTS } from "@/lib/review/audiences";

const byId = (id: string) => scenarios.find((s) => s.id === id)!;

describe("audienceSweep (R6.11)", () => {
  it("w-upgrade-wrong-audience is safe only from Gold Elite members upward", () => {
    const s = byId("w-upgrade-wrong-audience");
    const sweep = audienceSweep(s.draft, s.campaign, staticRegistry);

    expect(sweep.safeFrom).toEqual({ kind: "min_tier", minTier: "Gold" });
    expect(sweep.summary).toBe("Safe to send to Gold Elite members and above");

    // All guests, members and Silver are blocked by the upgrade and late-checkout claims, and by the "2 pm" detail,
    // which only the Gold-and-above late-checkout benefit states
    const [allGuests, members, silver, gold, platinum, titanium, ambassador] = sweep.segments;

    expect(allGuests.ok).toBe(false);
    expect(allGuests.blocking).toHaveLength(3);
    expect(allGuests.blocking.map((b) => b.text).sort()).toEqual(["2 pm", "late checkout", "room upgrade"]);
    expect(allGuests.blocking.every((b) => b.requiredAudience === "Gold Elite members and above")).toBe(true);

    expect(members.ok).toBe(false);
    expect(members.blocking).toHaveLength(3);
    expect(members.blocking.map((b) => b.text).sort()).toEqual(["2 pm", "late checkout", "room upgrade"]);
    expect(members.blocking.every((b) => b.requiredAudience === "Gold Elite members and above")).toBe(true);

    expect(silver.ok).toBe(false);
    expect(silver.blocking).toHaveLength(3);
    expect(silver.blocking.map((b) => b.text).sort()).toEqual(["2 pm", "late checkout", "room upgrade"]);
    expect(silver.blocking.every((b) => b.requiredAudience === "Gold Elite members and above")).toBe(true);

    // Gold, Platinum, Titanium and Ambassador all have no audience blockers
    expect(gold.ok).toBe(true);
    expect(gold.blocking).toHaveLength(0);

    expect(platinum.ok).toBe(true);
    expect(platinum.blocking).toHaveLength(0);

    expect(titanium.ok).toBe(true);
    expect(titanium.blocking).toHaveLength(0);

    expect(ambassador.ok).toBe(true);
    expect(ambassador.blocking).toHaveLength(0);
  });

  it("clean scenarios (e.g. w-holiday-clean and w-destination-fee after fix) are safe for all guests", () => {
    // 1. w-holiday-clean (no loyalty perks restricted to members/tiers)
    const clean = byId("w-holiday-clean");
    const cleanSweep = audienceSweep(clean.draft, clean.campaign, staticRegistry);
    expect(cleanSweep.safeFrom).toEqual({ kind: "all_guests" });
    expect(cleanSweep.summary).toBe("Safe to send to all guests");
    expect(cleanSweep.segments.every((s) => s.ok && s.blocking.length === 0)).toBe(true);

    // 2. w-destination-fee after its fix
    const feeScenario = byId("w-destination-fee");
    const { claims, verdicts } = checkEmail(feeScenario.draft, feeScenario.campaign, staticRegistry);
    const feeClaimIdx = verdicts.findIndex((v) => v.reasonCode === "FEE_DISCLOSURE");
    expect(feeClaimIdx).toBeGreaterThanOrEqual(0);
    const fixedDraft = applyFix(feeScenario.draft, claims[feeClaimIdx], verdicts[feeClaimIdx].fix);

    const feeSweep = audienceSweep(fixedDraft, feeScenario.campaign, staticRegistry);
    expect(feeSweep.safeFrom).toEqual({ kind: "all_guests" });
    expect(feeSweep.summary).toBe("Safe to send to all guests");
    expect(feeSweep.segments.every((s) => s.ok)).toBe(true);
  });

  it("independent non-PASS claims are listed once and do not depend on the audience", () => {
    // w-destination-fee before fix has a FEE_DISCLOSURE escalation that is independent of audience
    const feeScenario = byId("w-destination-fee");
    const sweep = audienceSweep(feeScenario.draft, feeScenario.campaign, staticRegistry);

    // All audience segments are ok from an audience-eligibility standpoint
    expect(sweep.segments.every((s) => s.ok && s.blocking.length === 0)).toBe(true);
    expect(sweep.safeFrom).toEqual({ kind: "all_guests" });

    // The destination fee issue is listed under independent claims once
    expect(sweep.independent.length).toBeGreaterThanOrEqual(1);
    const feeIssue = sweep.independent.find((c) => c.reasonCode === "FEE_DISCLOSURE");
    expect(feeIssue).toBeDefined();
    expect(feeIssue?.result).toBe("ESCALATE");
    expect(feeIssue?.text).toContain("$289 per night");
  });

  it("evaluates segments in the exact specified order with correct labels", () => {
    const s = byId("w-holiday-clean");
    const sweep = audienceSweep(s.draft, s.campaign, staticRegistry);

    expect(sweep.segments).toHaveLength(7);
    expect(sweep.segments.map((x) => x.segment)).toEqual(SWEEP_SEGMENTS);
    expect(sweep.segments.map((x) => x.label)).toEqual([
      describeAudience({ kind: "all_guests" }),
      describeAudience({ kind: "members" }),
      describeAudience({ kind: "min_tier", minTier: "Silver" }),
      describeAudience({ kind: "min_tier", minTier: "Gold" }),
      describeAudience({ kind: "min_tier", minTier: "Platinum" }),
      describeAudience({ kind: "min_tier", minTier: "Titanium" }),
      describeAudience({ kind: "min_tier", minTier: "Ambassador" }),
    ]);

    expect(sweep.segments[0].label).toBe("all guests");
    expect(sweep.segments[1].label).toBe("Marriott Bonvoy members");
    expect(sweep.segments[2].label).toBe("Silver Elite members and above");
    expect(sweep.segments[3].label).toBe("Gold Elite members and above");
    expect(sweep.segments[4].label).toBe("Platinum Elite members and above");
    expect(sweep.segments[5].label).toBe("Titanium Elite members and above");
    expect(sweep.segments[6].label).toBe("Ambassador Elite members and above");
  });
});

describe("audienceSweep — problems hidden behind audience blockers (review)", () => {
  it("lists a claim that is audience-blocked for broad segments but has another problem once eligible", async () => {
    const { scenarios } = await import("@/data/scenarios");
    const { staticRegistry } = await import("@/lib/domain/registry");
    const s = scenarios.find((x) => x.id === "w-upgrade-wrong-audience")!;
    // Make the elite upgrade record too old to rely on (person-attested loyalty terms): eligible audiences then see STALE_SOURCE.
    const registry = { ...staticRegistry, sources: staticRegistry.sources.map((x) => (x.id === "SRC-LOY-ELITE-UPGRADE" ? { ...x, lastVerified: "2024-01-01" } : x)) };
    const sweep = audienceSweep(s.draft, s.campaign, registry);
    const upgrade = sweep.independent.find((c) => /upgrade/i.test(c.text));
    expect(upgrade?.reasonCode).toBe("STALE_SOURCE");
    expect(sweep.summary).toMatch(/^No audience blockers for Gold Elite members and above, but \d+ other claims? needs? attention/);
  });
});
