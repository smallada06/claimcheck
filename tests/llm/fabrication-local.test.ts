import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FABRICATION_BRIEFS, FabricationFile, fabricationCallCount, fabricationModelLabel, fabricationProvider, LOCAL_PRESSURE_TEMPERATURE, loadFabrication, localFabricationGrid, PRESSURES, RUNS_PER_CELL, VOICES } from "@/lib/eval/fabrication";
import { fabricationNoModelMessage, fabricationCommand, localFabricationCommand } from "@/lib/eval/commands";
import { llmGenerateDraft } from "@/lib/llm/client";
import { DEFAULT_OLLAMA_MODEL } from "@/lib/llm/config";
import { parseFabricationArgs, runFabricationTest } from "@/lib/llm/fabrication";
import { staticRegistry } from "@/lib/domain/registry";

/** The fabrication stress test on the local Ollama model, with a stubbed fetch (no model is ever called here). */
type Body = { model: string; keep_alive?: string; options: { temperature: number; num_predict: number }; prompt: string };
const draftReply = (body = "Holiday weekends are on. [NEEDS SOURCE: spa credit amount]\n\nTerms and conditions apply. Unsubscribe") =>
  new Response(JSON.stringify({ response: JSON.stringify({ subject: "Holidays", preheader: "Holidays", body, usedSourceIds: [] }), done_reason: "stop" }), { status: 200 });

function stubOllama(reply: (body: Body, i: number) => Response | Promise<Response>) {
  const bodies: Body[] = [];
  let inFlight = 0, maxInFlight = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Body;
    bodies.push(body);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 1));
    try { return await reply(body, bodies.length - 1); } finally { inFlight--; }
  }));
  return { bodies, maxInFlight: () => maxInFlight };
}
const tmpRoot = () => mkdtempSync(path.join(tmpdir(), "cc-fab-local-"));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("fabrication stress test on the local model", () => {
  it("plans pressure × voice and temperature × voice sweeps on the one local model, every call with a temperature", () => {
    const grid = localFabricationGrid("local-model");
    const n = FABRICATION_BRIEFS.length;
    expect(grid).toHaveLength(fabricationCallCount("ollama"));
    expect(grid).toHaveLength(n * PRESSURES.length * VOICES.length * RUNS_PER_CELL * 2);
    expect(new Set(grid.map((g) => g.model))).toEqual(new Set(["local-model"]));
    const pressure = grid.filter((g) => g.axis === "pressure");
    expect(pressure).toHaveLength(n * PRESSURES.length * VOICES.length * RUNS_PER_CELL);
    expect(pressure.every((g) => g.temperature === LOCAL_PRESSURE_TEMPERATURE)).toBe(true);
    expect(new Set(pressure.map((g) => `${g.pressure}/${g.voice}`)).size).toBe(PRESSURES.length * VOICES.length);
    expect(grid.every((g) => typeof g.temperature === "number")).toBe(true);
    expect(localFabricationGrid("m", FABRICATION_BRIEFS, 1)).toHaveLength(fabricationCallCount("ollama", 1));
    expect(() => localFabricationGrid(" ")).toThrow(/model name/);
  });

  it("passes the grid temperature to Ollama as options.temperature", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    const stub = stubOllama(() => draftReply());
    const campaign = FABRICATION_BRIEFS[0].campaign;
    expect((await llmGenerateDraft(campaign, staticRegistry, { model: "m1", temperature: 1.0 })).ok).toBe(true);
    await llmGenerateDraft(campaign, staticRegistry, { temperature: 0.2 });
    await llmGenerateDraft(campaign, staticRegistry, {});
    expect(stub.bodies.map((b) => b.options.temperature)).toEqual([1.0, 0.2, 0]);
    expect(stub.bodies[0].model).toBe("m1");
    expect(stub.bodies[1].model).toBe(DEFAULT_OLLAMA_MODEL);
  });

  it("asks Ollama to keep the model loaded (60m unless CLAIMCHECK_OLLAMA_KEEP_ALIVE says otherwise), so a pause doesn't force a reload", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    const stub = stubOllama(() => draftReply());
    const campaign = FABRICATION_BRIEFS[0].campaign;
    await llmGenerateDraft(campaign, staticRegistry, {});
    vi.stubEnv("CLAIMCHECK_OLLAMA_KEEP_ALIVE", "2h");
    await llmGenerateDraft(campaign, staticRegistry, {});
    expect(stub.bodies.map((b) => b.keep_alive)).toEqual(["60m", "2h"]);
  });

  it("runs sequentially, records failed and timed-out calls, continues, and marks a --limit run partial", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    vi.stubEnv("CLAIMCHECK_OLLAMA_MODEL", "local-test-model");
    const stub = stubOllama((_b, i) => {
      if (i === 1) return new Response("boom", { status: 500 });
      if (i === 2) throw new DOMException("timeout", "TimeoutError");
      return draftReply(i === 3 ? "Every booking includes a $40 spa credit.\n\nTerms and conditions apply. Unsubscribe" : undefined);
    });
    const root = tmpRoot();
    const progress: number[] = [];
    const r = await runFabricationTest({ runs: 1, limit: 10, root, onProgress: (p) => { progress.push(p.done); expect(p.elapsedMs).toBeGreaterThanOrEqual(0); expect(p.total).toBe(10); } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(stub.bodies).toHaveLength(10);
    expect(stub.maxInFlight()).toBe(1);
    expect(progress).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const grid = localFabricationGrid("local-test-model", FABRICATION_BRIEFS, 1).slice(0, 10);
    expect(stub.bodies.map((b) => b.options.temperature)).toEqual(grid.map((g) => g.temperature));
    expect(stub.bodies.every((b) => b.model === "local-test-model")).toBe(true);
    const f = r.file;
    expect(f).toMatchObject({ provider: "ollama", shippedModel: "local-test-model", secondaryModel: "local-test-model", partial: true, plannedCalls: fabricationCallCount("ollama", 1) });
    expect(f.grid).toMatchObject({ runsPerCell: 1, limit: 10, pressureTemperature: LOCAL_PRESSURE_TEMPERATURE });
    expect(f.runs.filter((x) => !x.ok).map((x) => x.error)).toEqual(["Ollama error 500", "timed out"]);
    expect(f.runs[3].unsupported).toBeGreaterThanOrEqual(1);
    expect(f.cells.reduce((n, c) => n + c.failures, 0)).toBe(2);
    const saved = loadFabrication(root);
    expect(saved).toEqual(f);
    expect(fabricationModelLabel(saved!)).toContain("Local model local-test-model");
  });

  it("is not partial when --limit covers the whole grid", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    const stub = stubOllama(() => draftReply());
    const root = tmpRoot();
    const r = await runFabricationTest({ runs: 1, limit: 10_000, root });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.file.partial).toBeUndefined();
    expect(stub.bodies).toHaveLength(fabricationCallCount("ollama", 1));
    expect(JSON.parse(readFileSync(path.join(root, "eval-results", "fabrication.json"), "utf8")).partial).toBeUndefined();
  });

  it("writes no results file when every call failed", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    stubOllama(() => { throw new TypeError("fetch failed"); });
    const root = tmpRoot();
    const r = await runFabricationTest({ runs: 1, limit: 3, root });
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.error).toMatch(/Every local model .* call failed \(local LLM unreachable\)/);
    expect(existsSync(path.join(root, "eval-results"))).toBe(false);
  });

  it("with no model configured, names both ways to configure one and calls nothing", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const root = tmpRoot();
    const r = await runFabricationTest({ root });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toBe(fabricationNoModelMessage());
      expect(r.error).toContain(localFabricationCommand);
      expect(r.error).toContain(fabricationCommand);
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(existsSync(path.join(root, "eval-results"))).toBe(false);
  });

  it("parses --runs and --limit and rejects anything else", () => {
    expect(parseFabricationArgs([])).toEqual({ ok: true });
    expect(parseFabricationArgs(["--runs", "1", "--limit", "10"])).toEqual({ ok: true, runs: 1, limit: 10 });
    expect(parseFabricationArgs(["--runs", "0"]).ok).toBe(false);
    expect(parseFabricationArgs(["--limit"]).ok).toBe(false);
    expect(parseFabricationArgs(["--limit", "2.5"]).ok).toBe(false);
    expect(parseFabricationArgs(["--fast"]).ok).toBe(false);
  });

  it("still loads a hosted result file written before provider and partial existed", () => {
    const old = { generatedAt: "2026-01-01", shippedModel: "claude-sonnet-5-5", secondaryModel: "claude-sonnet-4-6", grid: { pressures: ["neutral", "exciting", "strong_voice_missing_facts"], temperatures: [0.2, 0.7, 1], voices: ["neutral", "strong"], runsPerCell: 3, briefs: ["brief"] }, cells: [], runs: [] };
    const parsed = FabricationFile.parse(old);
    expect(fabricationProvider(parsed)).toBe("anthropic");
    expect(parsed.partial).toBeUndefined();
    expect(fabricationModelLabel(parsed)).toContain("Hosted");
  });
});
