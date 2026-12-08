import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { structured } from "@/lib/llm/client";

/** The opt-in response cache of `structured()` (CLAIMCHECK_LLM_CACHE_DIR), with the provider mocked at the HTTP layer. */

const dirs: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const Out = z.object({ answer: z.number() });

function mockOllama(status = 200) {
  vi.stubEnv("CLAIMCHECK_LLM", "ollama");
  let n = 0;
  const fetchMock = vi.fn(async () =>
    status === 200 ? new Response(JSON.stringify({ response: JSON.stringify({ answer: ++n }), done_reason: "stop" }), { status: 200 }) : new Response("", { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const cacheDir = () => {
  const d = mkdtempSync(path.join(tmpdir(), "cc-llm-cache-"));
  dirs.push(d);
  vi.stubEnv("CLAIMCHECK_LLM_CACHE_DIR", d);
  return d;
};

describe("structured() response cache", () => {
  it("is off unless CLAIMCHECK_LLM_CACHE_DIR is set", async () => {
    const fetchMock = mockOllama();
    expect(await structured(Out, "system", "user")).toEqual({ ok: true, value: { answer: 1 } });
    expect(await structured(Out, "system", "user")).toEqual({ ok: true, value: { answer: 2 } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("replays an identical call from disk and calls the model for a different one", async () => {
    const d = cacheDir();
    const fetchMock = mockOllama();
    expect(await structured(Out, "system", "user")).toEqual({ ok: true, value: { answer: 1 } });
    expect(await structured(Out, "system", "user")).toEqual({ ok: true, value: { answer: 1 } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readdirSync(d)).toHaveLength(1);
    expect(readdirSync(d)[0]).toMatch(/^[0-9a-f]{64}\.json$/);
    // Any part of the key changes the entry: prompt, system, max tokens, temperature, model, schema.
    await structured(Out, "system", "other user");
    await structured(Out, "other system", "user");
    await structured(Out, "system", "user", 100);
    await structured(Out, "system", "user", 4000, { temperature: 0.7 });
    await structured(Out, "system", "user", 4000, { model: "another-model" });
    await structured(z.object({ answer: z.number(), extra: z.string().optional() }), "system", "user");
    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect(readdirSync(d)).toHaveLength(7);
  });

  it("never caches a failure", async () => {
    const d = cacheDir();
    const fetchMock = mockOllama(500);
    expect(await structured(Out, "system", "user")).toEqual({ ok: false, error: "Ollama error 500" });
    expect(await structured(Out, "system", "user")).toEqual({ ok: false, error: "Ollama error 500" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(readdirSync(d)).toHaveLength(0);
  });
});
