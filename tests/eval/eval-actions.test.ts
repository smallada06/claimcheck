import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FabricationFile } from "@/lib/eval/fabrication";

/**
 * B13: the evaluation actions. The fabrication run is admin-only, refuses a second run while one is in flight, and
 * writes to the runtime folder, never to the committed eval-results/fabrication.json. The evaluation run stays open to
 * every persona in rules mode; the model run is admin-only; both refuse a second run in flight. Model calls and the
 * scoring harness are stubbed.
 */
const fab = vi.hoisted(() => ({
  calls: [] as Array<{ outPath?: string; root?: string }>,
  gate: null as null | Promise<void>,
  fail: false,
}));
const harness = vi.hoisted(() => ({ gate: null as null | Promise<void>, llmRuns: 0, rulesRuns: 0 }));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/llm/config", async (original) => ({ ...(await original<typeof import("@/lib/llm/config")>()), llmConfigured: () => true }));
vi.mock("@/lib/llm/fabrication", async (original) => ({
  ...(await original<typeof import("@/lib/llm/fabrication")>()),
  runFabricationTest: async (options: { outPath?: string; root?: string } = {}) => {
    fab.calls.push(options);
    if (fab.gate) await fab.gate;
    if (fab.fail) throw new Error("stub failure");
    // A valid file (the committed result with the model renamed), so the loader's schema check accepts it.
    const { loadFabrication } = await import("@/lib/eval/fabrication");
    const file = { ...(loadFabrication() as FabricationFile), shippedModel: "stub-model" };
    if (options.outPath) {
      mkdirSync(path.dirname(options.outPath), { recursive: true });
      writeFileSync(options.outPath, JSON.stringify(file));
    }
    return { ok: true, file };
  },
}));
vi.mock("@/lib/eval/harness", async (original) => {
  const real = await original<typeof import("@/lib/eval/harness")>();
  const report = (set: string) => ({ set, mode: "mock", generatedAt: "2026-11-10T00:00:00.000Z", metrics: { caught: 0, plantedTotal: 0 }, emails: [] });
  return {
    ...real,
    runEvaluation: (_items: unknown, set: string) => {
      harness.rulesRuns += 1;
      return report(set);
    },
    runEvaluationWithExtra: async (_items: unknown, set: string) => {
      harness.llmRuns += 1;
      if (harness.gate) await harness.gate;
      return { ...report(set), mode: "llm", llmFailures: 0 };
    },
  };
});

import { runEvalAction, runFabricationAction } from "@/app/actions/eval";
import { FABRICATION_FILE, loadLatestFabrication } from "@/lib/eval/fabrication";
import { runtimeDir } from "@/lib/runtime/paths";
import { asPersona } from "../helpers";

const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((r) => (release = r));
  return { promise, release };
};

beforeEach(() => {
  fab.calls = [];
  fab.gate = null;
  fab.fail = false;
  harness.gate = null;
  harness.llmRuns = 0;
  harness.rulesRuns = 0;
});

describe("runFabricationAction (B13)", () => {
  it("refuses every persona but the demo administrator, without calling the model", async () => {
    for (const p of ["mkt-w-riverton", "rev-brand"]) {
      asPersona(p);
      expect(await runFabricationAction()).toMatchObject({ ok: false, error: expect.stringMatching(/administrator/) });
    }
    expect(fab.calls).toHaveLength(0);
  });

  it("writes to the runtime folder, not the committed file, and the loader prefers it", async () => {
    asPersona("admin-demo");
    const committed = path.join(process.cwd(), FABRICATION_FILE);
    const before = existsSync(committed) ? readFileSync(committed, "utf8") : null;
    expect(await runFabricationAction()).toEqual({ ok: true });
    expect(fab.calls).toHaveLength(1);
    expect(fab.calls[0].outPath?.startsWith(runtimeDir())).toBe(true);
    expect(existsSync(committed) ? readFileSync(committed, "utf8") : null).toBe(before);
    expect(loadLatestFabrication()?.shippedModel).toBe("stub-model");
  });

  it("refuses a second run while one is in flight, and clears the flag even when a run throws", async () => {
    asPersona("admin-demo");
    const d = deferred();
    fab.gate = d.promise;
    const first = runFabricationAction();
    await new Promise((r) => setTimeout(r, 10));
    expect(await runFabricationAction()).toMatchObject({ ok: false, error: expect.stringMatching(/already running/) });
    d.release();
    expect(await first).toEqual({ ok: true });
    fab.gate = null;
    fab.fail = true;
    await expect(runFabricationAction()).rejects.toThrow(/stub failure/);
    fab.fail = false;
    expect(await runFabricationAction()).toEqual({ ok: true });
  });
});

describe("runEvalAction (B13)", () => {
  it("rules mode stays open to every persona", async () => {
    for (const p of ["mkt-w-riverton", "rev-brand", "admin-demo"]) {
      asPersona(p);
      expect(await runEvalAction({})).toMatchObject({ ok: true });
    }
    expect(harness.llmRuns).toBe(0);
  });

  it("the model run needs the demo administrator", async () => {
    asPersona("rev-brand");
    expect(await runEvalAction({ llm: true })).toMatchObject({ ok: false, error: expect.stringMatching(/administrator/) });
    expect(harness.llmRuns).toBe(0);
    asPersona("admin-demo");
    expect(await runEvalAction({ llm: true })).toMatchObject({ ok: true });
    expect(harness.llmRuns).toBeGreaterThan(0);
  });

  it("refuses a second run while one is in flight", async () => {
    asPersona("admin-demo");
    const d = deferred();
    harness.gate = d.promise;
    const first = runEvalAction({ llm: true });
    await new Promise((r) => setTimeout(r, 10)); // let the first run pass its permission check and start
    expect(await runEvalAction({})).toMatchObject({ ok: false, error: expect.stringMatching(/already running/) });
    d.release();
    expect(await first).toMatchObject({ ok: true });
    expect(await runEvalAction({})).toMatchObject({ ok: true });
  });
});
