import { afterEach, describe, expect, it, vi } from "vitest";
import { llmScoreVoice } from "@/lib/llm/client";
import { scoreVoice } from "@/lib/voice/heuristic";
import { TONE_DIMENSIONS } from "@/lib/voice/tone";

const draft = { subject: "Stay tonight", preheader: "Rooms available", body: "Stay for $149 per night. Terms and conditions apply." };
const response = (dimensions: unknown) => new Response(JSON.stringify({ response: JSON.stringify({ dimensions }), done_reason: "stop" }), { status: 200 });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("LLM tone path", () => {
  it("keeps mechanics deterministic, drops missing quotes and invented rewrites", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    vi.stubGlobal("fetch", vi.fn(async () => response(TONE_DIMENSIONS.map((d, i) => ({
      id: d.id, position: i + 1,
      quote: i === 0 ? "not in draft" : "Stay for $149 per night.",
      rewrite: i === 1 ? "Stay for $199 per night." : "Your stay is $149 per night.",
    })))));
    const result = await llmScoreVoice(draft, "w-hotels");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.scorer).toBe("llm");
    expect(result.value.dimensions.slice(0, 6)).toEqual(scoreVoice(draft, "w-hotels").dimensions.slice(0, 6));
    const tone = result.value.dimensions.slice(6);
    expect(tone[0].evidence).toEqual([]);
    expect(tone[0].suggestion).toBeUndefined();
    expect(tone[1].suggestion).toBeUndefined();
    expect(tone[2].suggestion).toBe("Your stay is $149 per night.");
    for (const dim of tone) for (const e of dim.evidence) expect(draft[e.part].slice(e.start, e.end)).toBe(e.text);
  });
  it("reports failure so the review caller retains its heuristic score", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    expect((await llmScoreVoice(draft, "w-hotels")).ok).toBe(false);
    expect(scoreVoice(draft, "w-hotels").dimensions.slice(6).every((d) => d.estimate === "heuristic")).toBe(true);
  });
});
