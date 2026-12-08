import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

/** The hosted (Anthropic) fabrication path is unchanged: the drafting client is stubbed, so no API is called. */
const calls: { model?: string; temperature?: number; voice?: string }[] = [];
vi.mock("@/lib/llm/client", () => ({
  llmGenerateDraft: vi.fn(async (_c: unknown, _r: unknown, opts: { model?: string; temperature?: number; voice?: string }) => {
    calls.push(opts);
    return { ok: true, value: { draft: { subject: "Holidays", preheader: "Holidays", body: "Holiday weekends are on.\n\nTerms and conditions apply. Unsubscribe" }, usedSourceIds: [], notes: [], injected: null, generator: "llm" } };
  }),
}));
const { runFabricationTest } = await import("@/lib/llm/fabrication");

afterEach(() => vi.unstubAllEnvs());

describe("fabrication stress test on the hosted API", () => {
  it("runs the shipped-model pressure sweep without temperature and the secondary temperature sweep", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.stubEnv("CLAIMCHECK_MODEL", "");
    vi.stubEnv("CLAIMCHECK_FABRICATION_MODEL", "");
    const r = await runFabricationTest({ root: mkdtempSync(path.join(tmpdir(), "cc-fab-hosted-")) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(calls).toHaveLength(135);
    expect(calls.slice(0, 45).every((c) => c.model === "claude-sonnet-5-5" && c.temperature === undefined)).toBe(true);
    expect(calls.slice(45).every((c) => c.model === "claude-sonnet-4-6" && typeof c.temperature === "number")).toBe(true);
    expect(r.file).toMatchObject({ provider: "anthropic", shippedModel: "claude-sonnet-5-5", secondaryModel: "claude-sonnet-4-6", plannedCalls: 135 });
    expect(r.file.partial).toBeUndefined();
    expect(r.file.grid.runsPerCell).toBe(3);
    expect(r.file.grid.pressureTemperature).toBeUndefined();
  });
});
