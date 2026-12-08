import { describe, expect, it } from "vitest";
import { inventory } from "@/data/inventory";
import { scenarios } from "@/data/scenarios";
import { addDays } from "@/lib/dates";
import { staticRegistry, type Registry } from "@/lib/domain/registry";
import { extractClaims } from "@/lib/extract";
import { checkEmail } from "@/lib/pipeline";
import { buildAuditRecord } from "@/lib/review/audit";
import { GENESIS, sealAudit } from "@/lib/review/chain";
import { textHash } from "@/lib/review/hash";
import { applyOverrides } from "@/lib/runtime/store";
import { emptyState } from "@/lib/runtime/types";
import { approvalStatus } from "@/lib/api/v1";
import { sendDateBreakpoints, sendWindowReport } from "@/lib/temporal/send-window";
import { freshnessPolicy, isStaleOn, staleFrom } from "@/lib/temporal/staleness";
import { verifyClaims } from "@/lib/verify/verify";
import { sendIntent } from "../helpers";

const scenario = scenarios.find((s) => s.id === "w-holiday-clean")!;
const rateScenario = scenarios.find((s) => s.id === "w-edit-after-check")!;
const fact = staticRegistry.sources.find((s) => s.claimType === "property_fact" && s.scope.propertyIds?.includes(scenario.campaign.propertyId))!;
const withFactDate = (lastVerified: string): Registry => ({
  ...staticRegistry,
  sources: staticRegistry.sources.map((s) => s.id === fact.id ? { ...s, lastVerified } : s),
});

describe("source freshness", () => {
  it("derives every inventory age limit from its stated cadence", () => {
    for (const entry of inventory) {
      const cadence = entry.refreshCadence;
      const expected = /Daily/i.test(cadence) ? 1
        : /weekly/i.test(cadence) ? 7
        : /Monthly/i.test(cadence) ? 31
        : /Annual|Annually/i.test(cadence) ? 366
        : /quarterly/i.test(cadence) ? 92 : null;
      expect(entry.freshness, entry.id).toBeDefined();
      expect(entry.freshness.maxAgeDays, entry.id).toBe(expected);
      expect(entry.freshness.maintainedBy, entry.id).toBe(["INV-RATES", "INV-LINKS"].includes(entry.id) ? "system" : "person");
    }
    expect(inventory.find((e) => e.id === "INV-LINKS")!.freshness.maxAgeDays).toBe(7);
    expect(inventory.find((e) => e.id === "INV-LOYALTY")!.freshness.maxAgeDays).toBe(366);
  });

  it("becomes stale the day after its inclusive age limit, with maintenance filters", () => {
    const source = { inventoryId: "INV-FACTS", lastVerified: "2026-01-01" };
    const age = freshnessPolicy(source)!.maxAgeDays!;
    expect(staleFrom(source)).toBe(addDays(source.lastVerified, age + 1));
    expect(isStaleOn(source, addDays(source.lastVerified, age))).toBe(false);
    expect(isStaleOn(source, addDays(source.lastVerified, age + 1))).toBe(true);
    expect(isStaleOn(source, addDays(source.lastVerified, age + 1), "system")).toBe(false);
    expect(isStaleOn(source, addDays(source.lastVerified, age + 1), "person")).toBe(true);
    const eventDriven = { inventoryId: "INV-PROMOS", lastVerified: "2020-01-01" };
    expect(staleFrom(eventDriven)).toBeNull();
    expect(isStaleOn(eventDriven, "2030-01-01")).toBe(false);
  });

  it("clarifies a passing amenity when its fact sheet is stale, but leaves a stale system rate to the pre-send gate", () => {
    const claims = extractClaims(scenario.draft, { registry: staticRegistry, campaign: scenario.campaign });
    const baseline = verifyClaims(claims, scenario.campaign, staticRegistry);
    const index = baseline.findIndex((v) => v.result === "PASS" && v.matchedSourceIds.includes(fact.id));
    expect(index).toBeGreaterThanOrEqual(0);
    const old = verifyClaims(claims, scenario.campaign, withFactDate("2026-07-01"))[index];
    expect([old.result, old.reasonCode]).toEqual(["CLARIFY", "STALE_SOURCE"]);
    expect(old.ownerId).toBe(fact.ownerId);
    expect(old.explanation).toContain("Re-verify this record before send");
    expect(verifyClaims(claims, scenario.campaign, withFactDate("2026-11-01"))[index].result).toBe("PASS");

    const oldRates: Registry = { ...staticRegistry, sources: staticRegistry.sources.map((s) => s.inventoryId === "INV-RATES" ? { ...s, lastVerified: "2020-01-01" } : s) };
    const rateClaims = extractClaims(rateScenario.draft, { registry: staticRegistry, campaign: rateScenario.campaign });
    const rateBaseline = verifyClaims(rateClaims, rateScenario.campaign, staticRegistry);
    expect(rateBaseline.some((v) => v.result === "PASS" && v.matchedSourceIds.some((id) => staticRegistry.sources.find((s) => s.id === id)?.inventoryId === "INV-RATES"))).toBe(true);
    const results = verifyClaims(rateClaims, rateScenario.campaign, oldRates);
    expect(results.filter((_, i) => rateBaseline[i].result === "PASS").every((v) => v.reasonCode !== "STALE_SOURCE")).toBe(true);
  });

  it("includes the fact sheet expiry and matches a daily verifier sweep", () => {
    const registry = withFactDate("2026-07-01");
    const claims = extractClaims(scenario.draft, { registry, campaign: scenario.campaign });
    const report = sendWindowReport(claims, scenario.campaign, registry);
    const expiry = staleFrom(registry.sources.find((s) => s.id === fact.id)!)!;
    expect(expiry > report.range.start && expiry <= report.range.end).toBe(true);
    expect(sendDateBreakpoints(registry, report.range.start, report.range.end)).toContain(expiry);
    for (let day = report.range.start; day <= report.range.end; day = addDays(day, 1)) {
      const segment = report.segments.find((s) => s.start <= day && day <= s.end)!;
      const actual = verifyClaims(claims, { ...scenario.campaign, sendDate: day }, registry);
      expect(actual.map((v) => [v.result, v.reasonCode]), day).toEqual(segment.results.map((result, i) => [result, segment.reasons[i]]));
    }
  }, 60_000);

  it("blocks stale system sources only when today is supplied, then clears them with overrides", () => {
    const { claims, verdicts, emailChecks } = checkEmail(rateScenario.draft, rateScenario.campaign, staticRegistry);
    const audit = sealAudit(buildAuditRecord({ id: "AUD-staleness", reviewer: "Reviewer", campaign: rateScenario.campaign, draft: rateScenario.draft, claims, verdicts, emailChecks, overrideJustification: null, reviewDurationMs: 1, mode: "mock", registry: staticRegistry, textHash: textHash(rateScenario.draft) }), GENESIS);
    const hash = audit.textHash!;
    expect(approvalStatus(hash, [audit], staticRegistry, sendIntent(rateScenario.campaign))!.blockers).toEqual([]);
    const today = "2026-10-30";
    const blocked = approvalStatus(hash, [audit], staticRegistry, sendIntent(rateScenario.campaign), today)!;
    expect(blocked.sendable).toBe(false);
    const rate = staticRegistry.sources.find((s) => s.inventoryId === "INV-RATES" && verdicts.some((v) => v.result === "PASS" && v.matchedSourceIds.includes(s.id)))!;
    expect(rate).toBeDefined();
    expect(blocked.blockers.some((b) => b.includes(rate.title) && b.includes("must be re-verified"))).toBe(true);
    const state = emptyState();
    for (const source of staticRegistry.sources) {
      if (blocked.blockers.some((b) => b.includes(`"${source.title}"`))) state.overrides[source.id] = { lastVerified: today, note: "Re-verified", updatedAt: `${today}T00:00:00Z`, by: "Reviewer" };
    }
    const refreshed = { ...staticRegistry, sources: applyOverrides(staticRegistry.sources, state) };
    expect(approvalStatus(hash, [audit], refreshed, sendIntent(rateScenario.campaign), today)!.blockers.filter((b) => b.includes("must be re-verified"))).toEqual([]);
  });
});
