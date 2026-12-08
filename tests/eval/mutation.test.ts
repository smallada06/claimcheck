import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { loadCorpus, ORIGINAL_SIX_SETS, type CorpusItem } from "@/lib/eval/corpus";
import { generateMutants, judge, OPERATORS, registryValues, runMutation, type MutationFile } from "@/lib/eval/mutation";

/** A scenario wrapped as a corpus item (no ground truth needed to generate mutants). */
const asItem = (id: string): CorpusItem => {
  const s = scenarios.find((x) => x.id === id)!;
  return { email: { id: `scenario-${id}`, kind: "control", brandId: s.campaign.brandId, campaign: s.campaign, email: s.draft }, truth: { emailId: `scenario-${id}`, planted: [], correct: [] } };
};

describe("mutation and metamorphic testing", () => {
  it("generates the same mutants every time (deterministic)", () => {
    const item = asItem("w-holiday-clean");
    expect(generateMutants(item, "x", 3, staticRegistry)).toEqual(generateMutants(item, "x", 3, staticRegistry));
  });

  it("value mutants never land on an amount, percentage, multiplier or points value the registry holds", () => {
    const vals = registryValues(staticRegistry);
    const sets: Record<string, Set<number>> = { price: vals.money, percent: vals.percents, multiplier: vals.multipliers, points: vals.points };
    for (const set of ORIGINAL_SIX_SETS) {
      loadCorpus(set).forEach((item, i) => {
        for (const m of generateMutants(item, set, i, staticRegistry).filter((x) => x.op in sets)) {
          const numbers = [...m.mutated.matchAll(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g)].map((x) => Number(x[0].replace(/,/g, "")));
          const original = [...m.original.matchAll(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g)].map((x) => Number(x[0].replace(/,/g, "")));
          const changed = numbers.filter((n) => !original.includes(n));
          expect(changed.length, `${m.op}: ${m.original} → ${m.mutated}`).toBeGreaterThan(0);
          for (const n of changed) expect(sets[m.op].has(n), `${m.op}: ${m.original} → ${m.mutated}`).toBe(false);
        }
      });
    }
  });

  it("a wrong price is flagged and a reworded price still passes (spot checks of the oracle)", () => {
    const mutants = generateMutants(asItem("w-holiday-clean"), "x", 0, staticRegistry);
    const price = mutants.find((m) => m.op === "percent")!;
    expect(judge(price, staticRegistry).outcome).toBe("killed");
    const reorder = mutants.find((m) => m.op === "inv-reorder")!;
    expect(judge(reorder, staticRegistry).outcome).toBe("preserved");
    const brand = mutants.find((m) => m.op === "inject-brand-term")!;
    expect(judge(brand, staticRegistry)).toMatchObject({ outcome: "killed", result: "ESCALATE" });
  });

  it("covers both directional and invariance operators", () => {
    expect(OPERATORS.some((o) => o.kind === "DIR")).toBe(true);
    expect(OPERATORS.some((o) => o.kind === "INV")).toBe(true);
  });

  it("the committed eval-results/mutation.json matches a fresh run (re-run `npm run eval:mutation` after a logic or data change)", () => {
    const fresh = runMutation(
      ORIGINAL_SIX_SETS.map((set) => ({ set, items: loadCorpus(set) })),
      staticRegistry,
    );
    const committed = JSON.parse(readFileSync(path.join(process.cwd(), "eval-results", "mutation.json"), "utf8")) as MutationFile;
    expect(committed.bySeed.length).toBe(73);
    const sumVariants = committed.bySeed.reduce((s, x) => s + x.variants, 0);
    const sumFlagged = committed.bySeed.reduce((s, x) => s + x.flagged, 0);
    expect(sumVariants).toBe(committed.totals.dirMutants - committed.totals.equivalent);
    expect(sumFlagged).toBe(committed.totals.killed);
    expect({ ...committed, generatedAt: "" }).toEqual({ ...JSON.parse(JSON.stringify(fresh)), generatedAt: "" });
  }, 60_000);
});
