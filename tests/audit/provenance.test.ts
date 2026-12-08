import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { hasProvenance } from "@/lib/eval/harness";
import { checkEmail } from "@/lib/pipeline";
import { allCorpusItems } from "../helpers";

/** Audit item 7 (provenance): every result shows a source (or an explicit "no source found") and an owner — 100%. */
describe("provenance coverage", () => {
  const runs = [
    ...allCorpusItems().map((x) => ({ label: x.email.id, ...checkEmail(x.email.email, x.email.campaign, staticRegistry) })),
    ...scenarios.map((s) => ({ label: s.id, ...checkEmail(s.draft, s.campaign, staticRegistry) })),
  ];

  it("is 100% across every corpus set and demo scenario", () => {
    const verdicts = runs.flatMap((r) => r.verdicts.map((v) => ({ label: r.label, v })));
    const missing = verdicts.filter(({ v }) => !hasProvenance(v, staticRegistry)).map(({ label, v }) => `${label} ${v.claimId} ${v.reasonCode}`);
    expect(missing).toEqual([]);
    expect(verdicts.length).toBeGreaterThan(400);
  });

  it("a verdict without sources is always an explicit 'no source found' case (no source, or a [NEEDS SOURCE] placeholder), and still names an owner", () => {
    for (const r of runs) {
      for (const v of r.verdicts) {
        if (v.matchedSourceIds.length === 0) expect(["NO_SOURCE", "UNRESOLVED_PLACEHOLDER"], `${r.label} ${v.claimId}`).toContain(v.reasonCode);
        expect(staticRegistry.owners.some((o) => o.id === v.ownerId), `${r.label} ${v.claimId}`).toBe(true);
      }
    }
  });

  it("every cited source id exists in the registry", () => {
    for (const r of runs) {
      for (const v of r.verdicts) {
        for (const sourceId of v.matchedSourceIds) {
          expect(staticRegistry.sources.some((s) => s.id === sourceId), `${r.label} ${v.claimId} cited unknown source ${sourceId}`).toBe(true);
        }
      }
    }
  });

  it("every verdict has a valid registered owner", () => {
    for (const r of runs) {
      for (const v of r.verdicts) {
        expect(v.ownerId, `${r.label} ${v.claimId} has missing ownerId`).toBeTruthy();
        expect(staticRegistry.owners.some((o) => o.id === v.ownerId), `${r.label} ${v.claimId} has unknown owner ${v.ownerId}`).toBe(true);
      }
    }
  });

  it("provenance split sums to total verdicts across all corpus items and demo scenarios", async () => {
    const { hasProvenanceWithSource, hasProvenanceNoSourceExplicit } = await import("@/lib/eval/harness");
    for (const r of runs) {
      let withSource = 0;
      let noSource = 0;
      for (const v of r.verdicts) {
        const hasSrc = hasProvenanceWithSource(v, staticRegistry);
        const hasNoSrc = hasProvenanceNoSourceExplicit(v, staticRegistry);
        expect(hasSrc && hasNoSrc).toBe(false);
        expect(hasSrc || hasNoSrc).toBe(true);
        if (hasSrc) withSource++;
        if (hasNoSrc) noSource++;
      }
      expect(withSource + noSource).toBe(r.verdicts.length);
    }
  });
});
