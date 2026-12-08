import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { staticRegistry } from "@/lib/domain/registry";
import { ABLATIONS, placeBlind, runAblation, statusBlind, timeBlind, withoutLegalRules, type AblationFile } from "@/lib/eval/ablation";
import { loadCorpus, ORIGINAL_SIX_SETS } from "@/lib/eval/corpus";
import { runEvaluation } from "@/lib/eval/harness";


describe("ablation study", () => {
  it("each transform removes exactly the information it names, without touching the base registry", () => {
    const before = JSON.stringify(staticRegistry);
    const time = timeBlind(staticRegistry);
    expect(time.sources.every((s) => s.publishWindow.start === "0001-01-01" && (!s.bookingWindow || s.bookingWindow.end === "9999-12-31") && (!s.stayWindow || s.stayWindow.end === "9999-12-31"))).toBe(true);
    // Windows that were absent stay absent (an unbound source stays unbound).
    expect(time.sources.filter((s) => !s.stayWindow).length).toBe(staticRegistry.sources.filter((s) => !s.stayWindow).length);

    const place = placeBlind(staticRegistry);
    for (const s of place.sources) {
      const ruleSet = s.claimType === "legal_rule" && s.value.ruleKind !== "substantiation";
      if (ruleSet) expect(s.scope).toEqual(staticRegistry.sources.find((x) => x.id === s.id)!.scope);
      else expect(s.scope).toEqual({ brandIds: [], propertyIds: [], regions: [] });
    }
    expect(place.participation.every((p) => p.status === "opted_in")).toBe(true);
    expect(place.participation.length).toBe(new Set(staticRegistry.sources.flatMap((s) => (s.enterpriseCampaignId ? [s.enterpriseCampaignId] : []))).size * staticRegistry.properties.length);

    expect(statusBlind(staticRegistry).sources.every((s) => s.status === "approved")).toBe(true);
    const noLegal = withoutLegalRules(staticRegistry);
    expect(noLegal.sources.some((s) => s.claimType === "legal_rule" && s.value.ruleKind !== "substantiation")).toBe(false);
    expect(noLegal.sources.filter((s) => s.claimType === "legal_rule").length).toBe(staticRegistry.sources.filter((s) => s.claimType === "legal_rule" && s.value.ruleKind === "substantiation").length);
    expect(JSON.stringify(staticRegistry)).toBe(before);
  });

  const items = ORIGINAL_SIX_SETS.map((set) => ({ set, items: loadCorpus(set) }));
  const fresh = runAblation(items, staticRegistry);

  it("the full configuration is the shipped system: it reproduces the normal evaluation of every set", () => {
    const full = fresh.runs.find((r) => r.id === "full")!;
    for (const { set, items: xs } of items) {
      const m = runEvaluation(xs, set).metrics;
      expect(full.perSet[set]).toMatchObject({ caught: m.caught, plantedTotal: m.plantedTotal, caughtCorrectVerdict: m.caughtCorrectVerdict, falsePositives: m.falsePositives });
    }
  });

  it("removing a layer never catches more planted mistakes than the full system, and the naive baseline catches the fewest", () => {
    const full = fresh.runs.find((r) => r.id === "full")!.pooled.caught;
    for (const r of fresh.runs) expect(r.pooled.caught).toBeLessThanOrEqual(full);
    const naive = fresh.runs.find((r) => r.id === "naive")!.pooled.caught;
    expect(Math.min(...fresh.runs.map((r) => r.pooled.caught))).toBe(naive);
    expect(ABLATIONS.map((a) => a.id)).toEqual(fresh.runs.map((r) => r.id));
  });

  it("the committed eval-results/ablation.json matches a fresh run (re-run `npm run eval:ablation` after a logic or data change)", () => {
    const committed = JSON.parse(readFileSync(path.join(process.cwd(), "eval-results", "ablation.json"), "utf8")) as AblationFile;
    expect({ ...committed, generatedAt: "" }).toEqual({ ...JSON.parse(JSON.stringify(fresh)), generatedAt: "" });
  });
});
