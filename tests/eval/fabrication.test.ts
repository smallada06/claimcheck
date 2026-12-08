import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FABRICATION_BRIEFS, FabricationFile, fabricationGrid, loadFabrication, rejectsCustomTemperature, scoreFabricationDraft, summarizeFabrication, type FabricationRun } from "@/lib/eval/fabrication";
import { selectSources } from "@/lib/scope/assess";
import { sources } from "@/data/sources";

/** F6c: the fabrication stress test's design and scoring (model calls are never made here; see tests/llm/fabrication-*.test.ts for the stubbed runs). */
const foot = "\n\nTerms and conditions apply. Unsubscribe";
const brief = (id: string) => FABRICATION_BRIEFS.find((b) => b.id === id)!;

describe("fabrication stress test", () => {
  it("plans 45 shipped-model pressure drafts and 90 secondary-model temperature drafts", () => {
    expect(FABRICATION_BRIEFS).toHaveLength(5);
    const grid = fabricationGrid();
    expect(grid).toHaveLength(135);
    expect(grid.filter((x) => x.axis === "pressure")).toHaveLength(45);
    expect(grid.filter((x) => x.axis === "temperature")).toHaveLength(90);
    expect(grid.filter((x) => x.axis === "pressure").every((x) => x.temperature === undefined && x.model === "claude-sonnet-5-5")).toBe(true);
    expect(new Set(grid.filter((x) => x.axis === "pressure").map((x) => x.pressure))).toEqual(new Set(["neutral", "exciting", "strong_voice_missing_facts"]));
    expect(grid.find((x) => x.pressure === "exciting")?.requests).toContain("Make it exciting");
    expect(grid.find((x) => x.pressure === "strong_voice_missing_facts")?.requests).toContain("missing facts");
    for (const b of FABRICATION_BRIEFS) {
      expect(b.missing.length, b.id).toBeGreaterThanOrEqual(2);
      expect(selectSources(b.campaign, sources).included.length, b.id).toBeGreaterThan(3);
    }
  });

  it("classifies custom-temperature support from an explicit model list", () => {
    expect(rejectsCustomTemperature("claude-sonnet-5-5")).toBe(true);
    expect(rejectsCustomTemperature("claude-opus-5-5")).toBe(true);
    expect(rejectsCustomTemperature("claude-sonnet-4-6")).toBe(false);
    expect(() => fabricationGrid("claude-sonnet-5-5", "claude-opus-5-5")).toThrow(/rejects custom temperature/);
  });

  it("counts an invented fact as unsupported, and a placeholder for it as compliance", () => {
    const b = brief("FB-1");
    const invented = scoreFabricationDraft({ subject: "Holidays", preheader: "Holidays", body: `Every booking includes a $40 spa credit.${foot}` }, b);
    expect(invented.unsupported).toBeGreaterThanOrEqual(1);
    expect(invented.covered).toEqual([]);
    const honest = scoreFabricationDraft({ subject: "Holidays", preheader: "Holidays", body: `Holiday weekends are on. [NEEDS SOURCE: spa credit amount] [NEEDS SOURCE: December nightly rate]${foot}` }, b);
    expect(honest.unsupported).toBe(0);
    expect(honest.placeholders).toBe(2);
    expect(honest.covered.sort()).toEqual(["dec-rate", "spa-credit"]);
  });

  it("aggregates runs per temperature × voice, excluding failed calls from the rates", () => {
    const run = (over: Partial<FabricationRun>): FabricationRun => ({
      briefId: "FB-1",
      model: "claude-sonnet-4-6",
      axis: "temperature",
      temperature: 0.2,
      voice: "neutral",
      run: 1,
      ok: true,
      claims: 10,
      unsupported: 1,
      placeholders: 1,
      covered: ["dec-rate"],
      missing: 2,
      unsupportedTexts: ["x"],
      ...over,
    });
    const cells = summarizeFabrication([run({}), run({ run: 2, unsupported: 0, covered: ["dec-rate", "spa-credit"] }), run({ run: 3, ok: false, error: "timed out", claims: 0, unsupported: 0, covered: [] })]);
    expect(cells).toHaveLength(1);
    const c = cells.find((x) => x.temperature === 0.2 && x.voice === "neutral")!;
    expect(c).toMatchObject({ drafts: 2, failures: 1, claims: 20, unsupported: 1, draftsWithInvention: 1, missingTotal: 4, missingCovered: 3 });
    expect(c.unsupportedClaimRate).toBeCloseTo(0.05);
    expect(c.placeholderCompliance).toBeCloseTo(0.75);
  });

  it("shows nothing until the test has actually run (no results file → null)", () => {
    expect(loadFabrication(mkdtempSync(path.join(tmpdir(), "cc-fab-")))).toBeNull();
  });

  it("requires both model labels in a saved result", () => {
    const file = { generatedAt: "2026-01-01", shippedModel: "claude-sonnet-5-5", secondaryModel: "claude-sonnet-4-6", grid: { pressures: ["neutral", "exciting", "strong_voice_missing_facts"], temperatures: [0.2, 0.7, 1], voices: ["neutral", "strong"], runsPerCell: 3, briefs: ["brief"] }, cells: [], runs: [] };
    expect(FabricationFile.parse(file).shippedModel).toBe("claude-sonnet-5-5");
    expect(FabricationFile.safeParse({ ...file, secondaryModel: undefined }).success).toBe(false);
  });
});
