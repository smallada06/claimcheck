import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { brandPacks } from "@/data/brand-packs";
import { draftVoiceProfile, VOICE_LLM_REQUIRED } from "@/lib/llm/voice-profile";
import {
  assembleVoiceProfileProposal, sampleStyleStats, voiceProposalDiff, voiceProposalMarkdown, voiceProposalPaths,
  type VoiceProfileResponse, type VoiceSample,
} from "@/lib/voice/profile-proposal";

const brand = brandPacks[0];
const samples: VoiceSample[] = [{ source: "email.txt", text: "Bright stays. Meet the city! You have room to recharge." }];
const item = <T extends string | number>(value: T, quote = "Bright stays.") => ({ value, evidence: [quote] });
const response: VoiceProfileResponse = {
  positioning: item("Bright city stays"),
  voiceDescriptors: [item("bright")],
  voiceDo: [item("Speak to the reader", "You have room to recharge.")],
  voiceDont: [item("Avoid clutter")],
  bannedPhrases: [item("stuffy")],
  registerWords: [item("city", "Meet the city!")],
  style: { maxAvgSentenceWords: item(8), maxExclamationsPer100Words: item(2) },
  toneTargets: {
    funny_serious: item(8), formal_casual: item(2.6), respectful_irreverent: item(-2), enthusiastic_matter_of_fact: item(1.4),
  },
};

afterEach(() => vi.unstubAllEnvs());

describe("voice profile proposal", () => {
  it("refuses mock mode before calling the LLM", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const call = vi.fn(async () => ({ ok: true as const, value: response }));
    expect(await draftVoiceProfile(brand, samples, "2026-10-30", call)).toEqual({ ok: false, error: VOICE_LLM_REQUIRED });
    expect(call).not.toHaveBeenCalled();
  });

  it("drops values when any evidence quote cannot be found verbatim", () => {
    const changed: VoiceProfileResponse = {
      ...response,
      voiceDescriptors: [item("valid"), item("fabricated", "An invented sentence")],
      style: { ...response.style, maxAvgSentenceWords: item(9, "No such quote") },
    };
    const proposal = assembleVoiceProfileProposal(brand, samples, changed, "2026-10-30");
    expect(proposal.proposed.voiceDescriptors).toEqual(["valid"]);
    expect(proposal.proposed.style?.maxAvgSentenceWords).toBeUndefined();
    expect(proposal.dropped).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "voiceDescriptors", value: "fabricated", reason: expect.stringContaining("not found") }),
      expect.objectContaining({ field: "style.maxAvgSentenceWords", value: 9 }),
    ]));
    expect(proposal.evidence.voiceDescriptors?.[0]).toMatchObject({ source: "email.txt", quote: "Bright stays.", start: 0 });
  });

  it("generates a current-pack comparison with proposed values and located quotes", () => {
    const proposal = assembleVoiceProfileProposal(brand, samples, response, "2026-10-30");
    const rows = voiceProposalDiff(brand, proposal);
    expect(rows.find((row) => row.field === "positioning")).toMatchObject({
      current: brand.positioning, proposed: "Bright city stays", evidence: [{ quote: "Bright stays.", source: "email.txt", start: 0 }],
    });
    expect(rows.find((row) => row.field === "toneTargets.formal_casual")?.current).toBe(brand.toneTargets.formal_casual.target);
    expect(voiceProposalMarkdown(brand, proposal)).toContain("Current: " + brand.positioning);
    expect(voiceProposalMarkdown(brand, proposal)).toContain('"Bright stays." — email.txt (offset 0)');
  });

  it("rounds and clamps all tone targets to 1–5 integers", () => {
    const targets = assembleVoiceProfileProposal(brand, samples, response, "2026-10-30").proposed.toneTargets;
    expect(targets).toEqual({ funny_serious: 5, formal_casual: 3, respectful_irreverent: 1, enthusiastic_matter_of_fact: 1 });
  });

  it("measures style independently of the model", () => {
    expect(sampleStyleStats(samples)).toEqual({ avgSentenceWords: 3.3, exclamationsPer100Words: 10, sentenceCount: 3, wordCount: 10 });
  });

  it("restricts both CLI output paths to proposals/ and rejects path injection", () => {
    const targets = voiceProposalPaths(brand.id, "2026-10-30");
    expect(targets).toEqual({ json: `proposals/voice-${brand.id}-2026-10-30.json`, markdown: `proposals/voice-${brand.id}-2026-10-30.md` });
    for (const target of Object.values(targets)) expect(path.normalize(target).split(path.sep)[0]).toBe("proposals");
    expect(() => voiceProposalPaths("../data", "2026-10-30")).toThrow();
    const script = readFileSync(path.join(process.cwd(), "scripts/extract-voice.ts"), "utf8");
    expect(script.match(/writeFile\(/g)).toHaveLength(2);
    expect(script).toContain("writeFile(targets.json");
    expect(script).toContain("writeFile(targets.markdown");
    expect(script).not.toMatch(/writeFile\([^\n]*data\//);
  });

  it("assembles a proposal and readable diff from a mocked LLM response", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const call = vi.fn(async () => ({ ok: true as const, value: response }));
    const result = await draftVoiceProfile(brand, samples, "2026-10-30", call);
    expect(call).toHaveBeenCalledOnce();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.proposal).toMatchObject({
      kind: "brand-voice-proposal", status: "pending-brand-standards-review", brandId: brand.id,
      proposed: { positioning: "Bright city stays", voiceDo: ["Speak to the reader"], toneTargets: { funny_serious: 5 } },
      samples: [{ source: "email.txt", words: 10 }],
    });
    expect(result.value.proposal.evidence.positioning).toEqual([{ source: "email.txt", quote: "Bright stays.", start: 0 }]);
    expect(result.value.markdown).toContain("Brand Standards review required");
  });
});
