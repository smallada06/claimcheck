import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { wHoliday } from "../helpers";

/**
 * A Regenerate click must give a different draft. The local model answers a repeated prompt identically at its default
 * temperature of 0, so a repeat samples, and because a sampled draft fails the check more often it gets a few tries.
 * The first draft stays at 0 with one try. A stand-in Ollama server records what was asked and replies from a queue.
 */
let server: Server;
const asked: Array<{ temperature?: number }> = [];
const prompts: string[] = [];
const FOOTER = "\n\nW Riverton · 100 Harbor Street, Riverton\nTerms and conditions apply.\nUnsubscribe";
const CLEAN = `Hello from the hotel.${FOOTER}`;
const INVENTED = `Hello from the hotel. Valet parking is free all weekend.${FOOTER}`;
const NO_FOOTER = "Hello from the hotel.";
let replies: string[] = [];
const KEYS = ["CLAIMCHECK_LLM", "OLLAMA_URL", "ANTHROPIC_API_KEY", "CLAIMCHECK_LLM_CACHE_DIR"] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw) as { options: { temperature?: number }; prompt: string };
      asked.push(body.options);
      prompts.push(body.prompt);
      const draft = { subject: "A quiet note", preheader: "Nothing to claim.", body: replies.shift() ?? CLEAN, usedSourceIds: [] };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ response: JSON.stringify(draft), done_reason: "stop" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.CLAIMCHECK_LLM = "ollama";
  process.env.OLLAMA_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.CLAIMCHECK_LLM_CACHE_DIR;
});

beforeEach(() => {
  asked.length = 0;
  prompts.length = 0;
  replies = [];
});

afterAll(() => {
  server.close();
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("Regenerate asks the local model for a different draft", () => {
  it("the first draft is asked once at temperature 0 and a repeat at the redraft temperature", async () => {
    const { generateAction } = await import("@/app/actions/review");
    const { REDRAFT_TEMPERATURE } = await import("@/lib/llm/client");
    await generateAction({ campaign: wHoliday, risk: null, useLlm: true });
    await generateAction({ campaign: wHoliday, risk: null, useLlm: true, regenerate: true });
    expect(asked.map((o) => o.temperature)).toEqual([0, REDRAFT_TEMPERATURE]);
    expect(REDRAFT_TEMPERATURE).toBeGreaterThan(0);
  });

  it("a repeat whose draft the check rejects is tried again, and the first accepted draft is returned", async () => {
    const { generateAction } = await import("@/app/actions/review");
    replies = [INVENTED, INVENTED, CLEAN];
    const g = await generateAction({ campaign: wHoliday, risk: null, useLlm: true, regenerate: true });
    expect(asked).toHaveLength(3);
    expect(g.generator).toBe("llm");
    expect(g.draft.body).toBe(CLEAN);
    expect(g.modeNote).toBeUndefined();
    // The first try is the plain request; each later try carries what the check refused and the discarded draft.
    expect(prompts[0]).not.toContain("rejected by the fact checker");
    for (const later of prompts.slice(1)) {
      expect(later).toContain("Your previous draft was rejected by the fact checker.");
      expect(later).toMatch(/- "[^"]*[Vv]alet[^"]*": \S/);
      expect(later).toContain(`Previous draft body:\n${INVENTED}`);
    }
  });

  it("after the last try the template is used and the note says how many drafts were discarded", async () => {
    const { generateAction } = await import("@/app/actions/review");
    const { REDRAFT_ATTEMPTS } = await import("@/lib/llm/client");
    replies = Array.from({ length: REDRAFT_ATTEMPTS + 2 }, () => INVENTED);
    const g = await generateAction({ campaign: wHoliday, risk: null, useLlm: true, regenerate: true });
    expect(asked).toHaveLength(REDRAFT_ATTEMPTS);
    expect(g.generator).toBe("template");
    expect(g.modeNote).toBe(`The LLM wrote ${REDRAFT_ATTEMPTS} drafts and each had a claim without a valid approved source, so they were discarded; used the template generator.`);
  });

  it("a first draft the check rejects is retried with the rejection brief and returns the corrected draft", async () => {
    const { generateAction } = await import("@/app/actions/review");
    const { REDRAFT_TEMPERATURE } = await import("@/lib/llm/client");
    replies = [INVENTED, CLEAN];
    const g = await generateAction({ campaign: wHoliday, risk: null, useLlm: true });
    expect(asked.map((o) => o.temperature)).toEqual([0, REDRAFT_TEMPERATURE]);
    expect(g.generator).toBe("llm");
    expect(g.draft.body).toBe(CLEAN);
    expect(prompts[1]).toContain("Your previous draft was rejected by the fact checker.");
    expect(prompts[1]).toMatch(/- "[^"]*[Vv]alet[^"]*": \S/);
  });

  it("a draft missing required legal or brand email elements (footer, unsubscribe, terms) is rejected and retried", async () => {
    const { generateAction } = await import("@/app/actions/review");
    replies = [NO_FOOTER, CLEAN];
    const g = await generateAction({ campaign: wHoliday, risk: null, useLlm: true });
    expect(asked).toHaveLength(2);
    expect(g.generator).toBe("llm");
    expect(g.draft.body).toBe(CLEAN);
    expect(prompts[1]).toContain("Missing required email element");
  });

  it("a planted mistake uses the template, so no model call is made even on a repeat", async () => {
    const { generateAction } = await import("@/app/actions/review");
    const g = await generateAction({ campaign: wHoliday, risk: "missing_fee", useLlm: true, regenerate: true });
    expect(g.generator).toBe("template");
    expect(asked).toHaveLength(0);
  });

  it("a hosted model gets no temperature override, since the current ones reject the parameter", async () => {
    const { redraftOptions, REDRAFT_TEMPERATURE } = await import("@/lib/llm/client");
    expect(redraftOptions()).toEqual({ temperature: REDRAFT_TEMPERATURE });
    process.env.CLAIMCHECK_LLM = "";
    process.env.ANTHROPIC_API_KEY = "sk-test-not-a-real-key";
    expect(redraftOptions()).toEqual({});
    delete process.env.ANTHROPIC_API_KEY;
    process.env.CLAIMCHECK_LLM = "ollama";
  });
});
