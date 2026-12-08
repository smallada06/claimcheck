import { describe, expect, it } from "vitest";
import { inventory } from "@/data/inventory";
import { owners } from "@/data/owners";
import { AUTHORITY_MAP } from "@/lib/authority/map";
import { ClaimType } from "@/lib/domain/schemas";
import { routeVerdictOwner } from "@/lib/authority/routing";
import { buildControlMatrix, CONNECTION_PROPOSAL_NOTE } from "@/lib/sme/control-matrix";
import { committedRoadmapMetrics, computeRoadmapMetrics, evaluateRoadmapGate, REVIEW_GATE_POLICY } from "@/lib/sme/review-roadmap";
import { smePackMarkdown } from "@/lib/sme/pack";
import firstRuns from "@/eval-results/first-runs.json";

describe("E18 control matrix", () => {
  it("covers each inventory entry and authority pair, with a routed failure owner", () => {
    const rows = buildControlMatrix();
    const expected = inventory.reduce((count, entry) =>
      count + (AUTHORITY_MAP.filter((rule) => rule.backedBy.includes(entry.id) || rule.modifiedBy.includes(entry.id)).length || ClaimType.options.length), 0);
    expect(rows).toHaveLength(expected);
    for (const entry of inventory) {
      const entryRows = rows.filter((row) => row.inventoryId === entry.id);
      expect(entryRows.length, entry.id).toBeGreaterThan(0);
      for (const row of entryRows) {
        expect(row.owner, entry.id).toBeTruthy();
        expect(row.systemOfRecord, entry.id).toBe(entry.productionAnalog);
        expect(row.connection, entry.id).toBe(entry.connection);
        expect(row.refresh, entry.id).toContain(`maximum age: ${entry.freshness.maxAgeDays !== null ? `${entry.freshness.maxAgeDays} day${entry.freshness.maxAgeDays === 1 ? "" : "s"}` : "event-driven"}`);
        expect(row.routedOwnerId, entry.id).toBe(routeVerdictOwner({ reasonCode: row.reasonCode, claimType: row.claimType, operatingModel: "managed" }).ownerId);
        expect(row.failureBehavior, entry.id).toContain(owners.find((owner) => owner.id === row.routedOwnerId)!.role);
        expect(row.failureBehavior, entry.id).toMatch(/^(CLARIFY|ESCALATE):/);
      }
    }
    expect(buildControlMatrix(inventory, "franchised").find((row) => row.inventoryId === "INV-RATES")?.routedOwnerId)
      .not.toBe(rows.find((row) => row.inventoryId === "INV-RATES")?.routedOwnerId);
  });

  it("exports the same matrix, proposal labels, and roadmap in the SME pack", () => {
    const md = smePackMarkdown("2026-10-30");
    expect(md).toContain(CONNECTION_PROPOSAL_NOTE);
    expect(md).toContain("Marketer → Drafter");
    expect(md).toContain("ClaimCheck never sends email");
    expect(md).toContain("agreement with human reviewers: not measured");
    for (const row of buildControlMatrix()) expect(md).toContain(row.failureBehavior);
  });
});

describe("E18 review roadmap gates", () => {
  it("weights fresh first runs and requires measured human agreement", () => {
    const sets = [
      { set: "holdout-a", kind: "fresh", metrics: { caught: 9, plantedTotal: 10, falsePositives: 1, correctTotal: 50 } },
      { set: "holdout-e", kind: "new-types", metrics: { caught: 10, plantedTotal: 10, falsePositives: 0, correctTotal: 50 } },
      { set: "v2", kind: "new-types", metrics: { caught: 0, plantedTotal: 100, falsePositives: 100, correctTotal: 100 } },
    ];
    const noStudy = computeRoadmapMetrics(sets);
    expect(noStudy).toMatchObject({ heldOutSets: 2, caught: 19, plantedTotal: 20, falsePositives: 1, correctTotal: 100, catchRate: 0.95, falsePositiveRate: 0.01, humanAgreement: null });
    expect(evaluateRoadmapGate(noStudy, "phase2")).toBe(false);
    expect(evaluateRoadmapGate(computeRoadmapMetrics(sets, { agreed: 27, total: 30 }), "phase2")).toBe(true);
    expect(evaluateRoadmapGate(computeRoadmapMetrics(sets, { agreed: 27, total: 30 }), "phase3")).toBe(false);
    expect(computeRoadmapMetrics([])).toMatchObject({ catchRate: null, falsePositiveRate: null, humanAgreement: null });
  });

  it("derives live display values from the committed first-run file without fixed expected rates", () => {
    const derived = computeRoadmapMetrics(firstRuns.sets);
    expect(committedRoadmapMetrics).toEqual(derived);
    expect(derived.heldOutSets).toBe(firstRuns.sets.filter((set) => set.set.startsWith("holdout")).length);
    expect(derived.humanAgreement).toBeNull();
    expect(derived.catchRate).toBe(derived.plantedTotal ? derived.caught / derived.plantedTotal : null);
    expect(derived.falsePositiveRate).toBe(derived.correctTotal ? derived.falsePositives / derived.correctTotal : null);
    expect(REVIEW_GATE_POLICY.phase3.catchRate).toBeGreaterThan(REVIEW_GATE_POLICY.phase2.catchRate);
  });
});
