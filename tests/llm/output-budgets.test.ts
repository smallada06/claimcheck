import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { wNov } from "../helpers";

/**
 * B4: output budgets. A short email's extraction request is exactly what it was before the change (pinned below); a long
 * body is sent in paragraph-aligned pieces of about 2,000 characters; source linking gets at least 1,000 tokens. The local
 * (Ollama) HTTP API is stubbed: nothing leaves the process. All email text here is invented.
 */
type Answer = { claims: Array<Record<string, unknown>> } | "fail";
const http = vi.hoisted(() => ({ bodies: [] as Array<Record<string, unknown>>, raw: [] as string[], answers: [] as Answer[] }));

beforeAll(() => {
  vi.stubEnv("CLAIMCHECK_LLM", "ollama");
  vi.stubEnv("CLAIMCHECK_LLM_CACHE_DIR", "");
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    http.raw.push(String(init.body));
    http.bodies.push(JSON.parse(String(init.body)));
    const answer = http.answers.shift() ?? { claims: [] };
    if (answer === "fail") return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ response: JSON.stringify(answer), done_reason: "stop" }), { status: 200 });
  });
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  http.bodies = [];
  http.raw = [];
  http.answers = [];
});

const { llmExtractClaims } = await import("@/lib/llm/client");
const { llmLinkClaims } = await import("@/lib/llm/link");

const SYSTEM =
  "You extract factual marketing claims from hotel emails: prices, fees, 'no fee' statements, discounts, points multipliers, bonus points, perks and amenities, date ranges, and superlative/guarantee/comparison language (wording such as 'best', 'lowest', 'guaranteed', 'cheaper than'; slogans and taglines without such wording are not claims). Quote each claim exactly as written (a short span, verbatim). Do not judge truth. Dates as YYYY-MM-DD; infer years relative to the send date.";

const feature = (part: string, quote: string) => ({
  part, quote, kind: "feature", claimType: "property_fact", amount: null, currency: null, perNight: null, isTotal: null, number: null,
  featureName: "rooftop pool", complimentary: false, startDate: null, endDate: null, dateRole: null, category: null,
});

describe("extraction request for an email of 2,000 characters or fewer (B4)", () => {
  it("is byte-for-byte the request sent before the change", async () => {
    const draft = { subject: "Invented weekend note", preheader: "A short invented preheader", body: "Stay two nights in an invented city.\n\nRates from $189 per night through the invented season.\n\nUnsubscribe at the invented link." };
    await llmExtractClaims(draft, wNov);
    expect(http.bodies).toHaveLength(1);
    const body = http.bodies[0] as { prompt: string; system: string; options: { num_predict: number } };
    expect(body.prompt).toBe("Send date: 2026-10-20.\n\nSUBJECT: Invented weekend note\nPREHEADER: A short invented preheader\nBODY:\nStay two nights in an invented city.\n\nRates from $189 per night through the invented season.\n\nUnsubscribe at the invented link.");
    expect(body.system.startsWith(`${SYSTEM}\n\nRespond only with JSON matching this JSON Schema:\n`)).toBe(true);
    expect(body.options.num_predict).toBe(4000);
    // The whole request body, captured from the code before the change. The one later addition is `keep_alive` (Nov 28):
    // it tells Ollama how long to keep the model in memory and has no effect on sampling or the answer, so it is taken
    // out and everything else must still hash to the original bytes.
    const { keep_alive: keepAlive, ...rest } = JSON.parse(http.raw[0]) as Record<string, unknown>;
    expect(keepAlive).toBe("60m");
    expect(createHash("sha256").update(JSON.stringify(rest)).digest("hex")).toBe("354856643355f4ada8b16c371f5d7b09f6afe9d87bd31fff6d520f425e93aa21");
  });
});

describe("extraction of a long body (B4)", () => {
  const para = (i: number) => `Invented paragraph ${i} describes a quiet afternoon by the rooftop pool and nothing else of note at all here.`.padEnd(300, " filler");
  const paragraphs = Array.from({ length: 16 }, (_, i) => para(i + 1)); // about 4,800 characters
  const draft = { subject: "Invented long note", preheader: "Invented preheader", body: paragraphs.join("\n\n") };

  it("sends paragraph-aligned pieces of at most about 2,000 characters, subject and preheader with the first only", async () => {
    await llmExtractClaims(draft, wNov);
    const prompts = http.bodies.map((b) => String(b.prompt));
    expect(prompts.length).toBeGreaterThan(1);
    expect(prompts[0]).toContain("SUBJECT: Invented long note\nPREHEADER: Invented preheader\nBODY:\n");
    for (const p of prompts.slice(1)) {
      expect(p).not.toContain("SUBJECT:");
      expect(p).not.toContain("PREHEADER:");
      expect(p.startsWith("Send date: 2026-10-20.\n\n")).toBe(true);
    }
    const pieces = prompts.map((p) => p.slice(p.indexOf("BODY:\n") + "BODY:\n".length));
    for (const piece of pieces) {
      expect(piece.length).toBeLessThanOrEqual(2000);
      expect(paragraphs.some((x) => piece.startsWith(x))).toBe(true); // starts on a paragraph boundary
    }
    expect(pieces.join("\n\n")).toBe(draft.body); // in order, nothing lost
    expect(http.bodies.every((b) => (b.options as { num_predict: number }).num_predict === 4000)).toBe(true);
  });

  it("locates each quote inside its own piece of the full body", async () => {
    // Every piece answers the same quote; each claim lands in that piece's range, so there is one claim per piece.
    http.answers = Array.from({ length: 10 }, () => ({ claims: [feature("body", "quiet afternoon")] }));
    const r = await llmExtractClaims(draft, wNov);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const pieces = http.bodies.length;
    expect(r.value).toHaveLength(pieces);
    const starts = r.value.map((c) => c.start);
    expect(new Set(starts).size).toBe(pieces);
    // The claim from the last piece is in the last paragraphs, not the first occurrence in the email.
    expect(Math.max(...starts)).toBeGreaterThan(draft.body.length / 2);
    for (const c of r.value) expect(draft.body.slice(c.start, c.end)).toBe("quiet afternoon");
  });

  it("drops subject or preheader claims that a later piece returns", async () => {
    http.answers = [{ claims: [] }, { claims: [feature("subject", "Invented long note")] }, { claims: [] }];
    const r = await llmExtractClaims(draft, wNov);
    expect(r.ok && r.value.filter((c) => c.part === "subject")).toEqual([]);
  });

  it("fails the whole pass when any piece fails", async () => {
    http.answers = [{ claims: [feature("body", "rooftop pool")] }, "fail"];
    expect((await llmExtractClaims(draft, wNov)).ok).toBe(false);
  });
});

describe("source-linking budget (B4)", () => {
  it("is at least 1,000 tokens for a single statement", async () => {
    http.answers = [{ links: [] } as unknown as Answer];
    await llmLinkClaims([{ part: "body", text: "an invented claim", sentence: "An invented claim sentence." }], [], wNov);
    expect((http.bodies[0].options as { num_predict: number }).num_predict).toBeGreaterThanOrEqual(1000);
  });
});
