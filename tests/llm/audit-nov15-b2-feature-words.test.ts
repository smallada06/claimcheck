import { afterEach, describe, expect, it, vi } from "vitest";
import { llmExtractClaims } from "@/lib/llm/client";
import type { EmailDraft } from "@/lib/domain/schemas";
import { wNov } from "../helpers";

/**
 * Audit Nov 15, B2: the model path maps a feature name to a lexicon feature on word boundaries, as the rule extractor
 * does, never by substring (lib/llm/client.ts `featureIdFor`): "spacious suites" is not the spa. The model is stubbed;
 * sentences are invented.
 */
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function stubFeature(quote: string, featureName: string) {
  vi.stubEnv("CLAIMCHECK_LLM", "ollama");
  const claim = {
    part: "body", quote, kind: "feature", claimType: "property_fact", amount: null, currency: null, perNight: null, isTotal: null,
    number: null, featureName, complimentary: null, startDate: null, endDate: null, dateRole: null, category: null,
  };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ response: JSON.stringify({ claims: [claim] }), done_reason: "stop" }), { status: 200 })));
}

async function featureOf(sentence: string, quote: string, featureName = quote): Promise<string | null | undefined> {
  stubFeature(quote, featureName);
  const draft: EmailDraft = { subject: "Harbor nights", preheader: "", body: sentence };
  const r = await llmExtractClaims(draft, wNov);
  if (!r.ok) throw new Error(r.error);
  const c = r.value.find((x) => x.value.kind === "feature" && x.text.toLowerCase() === quote.toLowerCase());
  return c && c.value.kind === "feature" ? c.value.featureId : undefined;
}

describe("feature names from the model", () => {
  it("a word that only contains a synonym maps to no feature", async () => {
    expect(await featureOf("Our spacious suites are ready for your next stay.", "spacious suites")).toBeNull();
    expect(await featureOf("Ask the barista for an oat flat white.", "barista")).toBeNull();
    expect(await featureOf("Skip the carpool lane and take the ferry.", "carpool lane")).toBeNull();
  });

  it("a synonym written as a word, or as its plural, still maps, longest first", async () => {
    expect(await featureOf("Swim laps in the rooftop pool before breakfast.", "rooftop pool")).toBe("rooftop_pool");
    expect(await featureOf("Unwind at the spa after a long day.", "spa")).toBe("spa");
    expect(await featureOf("Two bars pour local gin until late.", "bars")).not.toBeNull();
  });
});
