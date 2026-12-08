import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

/**
 * B3: the hosted (Anthropic) path reports truncation, refusal, unparseable and schema-invalid output as such, the way the
 * Ollama path does, instead of a generic "LLM call failed". The HTTP layer is stubbed: no request leaves the process.
 */
const http = vi.hoisted(() => ({
  requests: [] as Array<Record<string, unknown>>,
  next: null as null | { status: number; body: unknown },
}));

const message = (text: string, stop_reason: string) => ({
  id: "msg_test",
  type: "message",
  role: "assistant",
  model: "test-model",
  content: [{ type: "text", text }],
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 10 },
});

const Schema = z.object({ n: z.number().int(), label: z.string() });

beforeAll(() => {
  vi.stubEnv("CLAIMCHECK_LLM", "");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key-not-real");
  vi.stubEnv("CLAIMCHECK_LLM_CACHE_DIR", "");
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    http.requests.push(JSON.parse(String(init.body)));
    const r = http.next ?? { status: 200, body: message('{"n":1,"label":"ok"}', "end_turn") };
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json", "request-id": "req_test" } });
  });
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  http.requests = [];
  http.next = null;
});

const { structured } = await import("@/lib/llm/client");
const call = () => structured(Schema, "system text", "user text", 500);

describe("anthropicStructured (B3)", () => {
  it("a valid answer is returned", async () => {
    expect(await call()).toEqual({ ok: true, value: { n: 1, label: "ok" } });
  });

  it("stop_reason max_tokens with half an object is 'output truncated'", async () => {
    http.next = { status: 200, body: message('{"n":1,"lab', "max_tokens") };
    expect(await call()).toEqual({ ok: false, error: "output truncated" });
  });

  it("stop_reason refusal is 'model declined'", async () => {
    http.next = { status: 200, body: message("I can't help with that.", "refusal") };
    expect(await call()).toEqual({ ok: false, error: "model declined" });
  });

  it("text that is not JSON is 'unparseable output'", async () => {
    http.next = { status: 200, body: message("not json at all", "end_turn") };
    expect(await call()).toEqual({ ok: false, error: "unparseable output" });
  });

  it("JSON that fails the schema is 'output failed validation'", async () => {
    http.next = { status: 200, body: message('{"n":1.5,"label":"ok"}', "end_turn") };
    expect(await call()).toEqual({ ok: false, error: "output failed validation" });
  });

  it("keeps the typed API errors", async () => {
    http.next = { status: 401, body: { type: "error", error: { type: "authentication_error", message: "bad key" } } };
    expect(await call()).toEqual({ ok: false, error: "invalid API key" });
  });

  it("sends the structured-output format with low effort, and no thinking or temperature field", async () => {
    await call();
    const req = http.requests[0];
    expect(req.output_config).toMatchObject({ effort: "low", format: { type: "json_schema", schema: expect.any(Object) } });
    expect(req.max_tokens).toBe(16_000); // B4: the hosted floor, although the caller asked for 500
    expect(req).not.toHaveProperty("thinking");
    expect(req).not.toHaveProperty("temperature");
  });
});
