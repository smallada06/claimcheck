import { afterEach, describe, expect, it, vi } from "vitest";
import { llmExtractClaims, llmGenerateDraft, llmScoreVoice } from "@/lib/llm/client";
import { llmModel, llmProvider, DEFAULT_MODEL, DEFAULT_OLLAMA_MODEL } from "@/lib/llm/config";
import { staticRegistry } from "@/lib/domain/registry";
import { mergeClaims } from "@/lib/pipeline";
import { extractClaims } from "@/lib/extract";
import type { Claim } from "@/lib/domain/schemas";
import { wHoliday } from "../helpers";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("optional LLM mode", () => {
  const draft = { subject: "s", preheader: "p", body: "The Holiday Weekend Takeover: free champagne at check-in." };

  it("without an API key every LLM call reports failure so callers fall back to mock mode", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "");
    const saved = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    expect((await llmGenerateDraft(wHoliday, staticRegistry)).ok).toBe(false);
    expect((await llmExtractClaims(draft, wHoliday, staticRegistry)).ok).toBe(false);
    expect((await llmScoreVoice(draft, "w-hotels")).ok).toBe(false);
    if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
  });

  it("defaults to the model named in the brief", () => {
    vi.stubEnv("CLAIMCHECK_LLM", "");
    const saved = process.env.CLAIMCHECK_MODEL;
    delete process.env.CLAIMCHECK_MODEL;
    expect(llmModel()).toBe(DEFAULT_MODEL);
    expect(DEFAULT_MODEL).toBe("claude-sonnet-5-5");
    if (saved !== undefined) process.env.CLAIMCHECK_MODEL = saved;
  });

  it("LLM-found claims are merged only where rules found nothing, and inherit same-sentence offer links", () => {
    const base = extractClaims(draft, { campaign: wHoliday });
    const overlapping: Claim = { ...base[0], id: "llm-1", extractor: "llm", subjectRefs: [] };
    const fresh: Claim = {
      id: "llm-2",
      part: "body",
      start: draft.body.indexOf("check-in"),
      end: draft.body.indexOf("check-in") + 8,
      text: "check-in",
      sentenceId: base[0].sentenceId,
      claimType: "offer",
      value: { kind: "feature", featureId: null, name: "check-in", complimentary: false },
      subjectRefs: [],
      confidence: 0.7,
      extractor: "llm",
    };
    const merged = mergeClaims(base, [overlapping, fresh]);
    expect(merged.filter((c) => c.extractor === "llm").map((c) => c.id)).toEqual(["llm-2"]);
    expect(merged.find((c) => c.id === "llm-2")!.subjectRefs).toContain("SRC-OFF-WRV-HOLIDAY");
  });
});

describe("local Ollama provider", () => {
  const draft = { subject: "s", preheader: "p", body: "Enjoy free Wi-Fi throughout your stay." };
  const reply = (content: string, done_reason = "stop") => new Response(JSON.stringify({ response: content, done_reason }), { status: 200 });
  const toneReply = (position: number) => ({ dimensions: [
    "funny_serious", "formal_casual", "respectful_irreverent", "enthusiastic_matter_of_fact",
  ].map((id) => ({ id, position, quote: "Enjoy free Wi-Fi throughout your stay.", rewrite: "Enjoy free Wi-Fi throughout your stay." })) });

  it("is selected by CLAIMCHECK_LLM=ollama, with its own default model, even without an API key", () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("CLAIMCHECK_OLLAMA_MODEL", "");
    expect(llmProvider()).toBe("ollama");
    expect(llmModel()).toBe(DEFAULT_OLLAMA_MODEL);
    vi.stubEnv("CLAIMCHECK_OLLAMA_MODEL", "some-model:7b");
    expect(llmModel()).toBe("some-model:7b");
  });

  it("sends a JSON-schema format request and validates the reply like the hosted path", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    vi.stubEnv("OLLAMA_URL", "http://ollama.test:1234/");
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      reply(JSON.stringify(toneReply(4))),
    );
    vi.stubGlobal("fetch", fetchMock);
    const r = await llmScoreVoice(draft, "w-hotels");
    expect(r.ok && r.value.dimensions.filter((d) => d.layer === "tone").every((d) => d.position === 4)).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://ollama.test:1234/api/generate");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ model: DEFAULT_OLLAMA_MODEL, stream: false, think: false });
    expect(body.format.type).toBe("object");
  });

  it("accepts JSON wrapped in a markdown fence in case the server ignores the format constraint", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    const json = JSON.stringify(toneReply(3));
    vi.stubGlobal("fetch", vi.fn(async () => reply("```json\n" + json + "\n```")));
    const r = await llmScoreVoice(draft, "w-hotels");
    expect(r.ok && r.value.dimensions.filter((d) => d.layer === "tone").every((d) => d.position === 3)).toBe(true);
  });

  it("drops LLM-labelled restricted language unless the quote actually contains restricted wording", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    const email = { subject: "Autumn, dialed up", preheader: "Weekends, for less", body: "Book direct for the lowest rate in town." };
    const claim = (part: string, quote: string, category: string) => ({
      part, quote, kind: "restricted_phrase", claimType: "offer", amount: null, currency: null, perNight: null, isTotal: null,
      number: null, featureName: null, complimentary: null, startDate: null, endDate: null, dateRole: null, category,
    });
    const claims = [
      claim("subject", "Autumn, dialed up", "superlative"),
      claim("preheader", "Weekends, for less", "comparison"),
      claim("body", "the lowest rate in town", "superlative"),
    ];
    vi.stubGlobal("fetch", vi.fn(async () => reply(JSON.stringify({ claims }))));
    const r = await llmExtractClaims(email, wHoliday, staticRegistry);
    expect(r.ok && r.value.map((c) => c.text)).toEqual(["the lowest rate in town"]);
  });

  it("reports invalid, truncated or unreachable output as a failure so callers fall back", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    vi.stubGlobal("fetch", vi.fn(async () => reply("not json")));
    expect(await llmScoreVoice(draft, "w-hotels")).toEqual({ ok: false, error: "unparseable output" });
    vi.stubGlobal("fetch", vi.fn(async () => reply(JSON.stringify({ dimensions: [{ id: "x", label: "x", score: 9, explanation: "" }] }))));
    expect(await llmScoreVoice(draft, "w-hotels")).toEqual({ ok: false, error: "output failed validation" });
    vi.stubGlobal("fetch", vi.fn(async () => reply("{", "length")));
    expect(await llmScoreVoice(draft, "w-hotels")).toEqual({ ok: false, error: "output truncated" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    expect(await llmExtractClaims(draft, wHoliday, staticRegistry)).toEqual({ ok: false, error: "local LLM unreachable" });
  });
});
