import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { wHoliday } from "../helpers";

/**
 * Audit item 16: with a key configured, an LLM endpoint that hangs or errors must time out / fail cleanly and the
 * app must fall back to the deterministic implementation. Uses a local HTTP server that never answers.
 */
let server: Server;
const saved = { key: process.env.ANTHROPIC_API_KEY, url: process.env.ANTHROPIC_BASE_URL, timeout: process.env.CLAIMCHECK_LLM_TIMEOUT_MS };

beforeAll(async () => {
  server = createServer(() => {
    /* never respond */
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.ANTHROPIC_API_KEY = "sk-test-not-a-real-key";
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${port}`;
  process.env.CLAIMCHECK_LLM_TIMEOUT_MS = "300";
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
  for (const [k, v] of [["ANTHROPIC_API_KEY", saved.key], ["ANTHROPIC_BASE_URL", saved.url], ["CLAIMCHECK_LLM_TIMEOUT_MS", saved.timeout]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("LLM timeouts fall back to mock mode", () => {
  it("the LLM client reports a timeout instead of throwing", async () => {
    const { llmExtractClaims } = await import("@/lib/llm/client");
    const r = await llmExtractClaims({ subject: "s", preheader: "p", body: "b" }, wHoliday, (await import("@/lib/domain/registry")).staticRegistry);
    expect(r).toEqual({ ok: false, error: "timed out" });
  }, 20_000);

  it("drafting falls back to the template generator with a visible note", async () => {
    const { generateAction } = await import("@/app/actions/review");
    const g = await generateAction({ campaign: wHoliday, risk: null, useLlm: true });
    expect(g.generator).toBe("template");
    expect(g.modeNote).toMatch(/LLM drafting unavailable \(timed out\)/);
    expect(g.draft.body.length).toBeGreaterThan(50);
  }, 20_000);
});
