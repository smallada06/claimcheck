import { describe, expect, it } from "vitest";
import { brandPacks } from "@/data/brand-packs";
import { scenarios } from "@/data/scenarios";
import { travelerProfiles } from "@/data/traveler-profiles";
import { voiceExamples } from "@/data/voice-examples";
import { getBrand, staticRegistry } from "@/lib/domain/registry";
import { Brand, Campaign, TravelerProfile, type EmailDraft } from "@/lib/domain/schemas";
import { generateDraft, RISKS, type RiskKind } from "@/lib/generate/template";
import { buildDrafterPrompt, travelerProfileSentence } from "@/lib/llm/drafter-prompt";
import { checkEmail } from "@/lib/pipeline";
import { VOICE_FLOOR } from "@/lib/voice/fidelity";
import { scoreVoice } from "@/lib/voice/heuristic";
import { exampleBrand, exampleCampaign, exampleRegistry } from "../fixtures/example-brand";

/**
 * Traveler profiles change wording and emphasis only. For every demo and voice-example campaign, and every profile the
 * brand writes copy for, the profile draft must state exactly the claims of the standard draft and get the same verdicts.
 */

const text = (d: EmailDraft) => `${d.subject}\n${d.preheader}\n${d.body}`;

/** A claim's identity: its type and value, without character offsets (they move when the wording moves). */
function claimKeys(draft: EmailDraft, campaign: Campaign): string[] {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => k !== "context").map(([k, x]) => [k, strip(x)]));
    return v;
  };
  return checkEmail(draft, campaign).claims.map((c) => `${c.claimType} ${JSON.stringify(strip(c.value))}`).sort();
}

function verdictPairs(draft: EmailDraft, campaign: Campaign) {
  const r = checkEmail(draft, campaign);
  return {
    verdicts: r.verdicts.map((v) => `${v.result} ${v.reasonCode}`).sort(),
    emailChecks: r.emailChecks.map((k) => `${k.id} ${k.status}`).sort(),
  };
}

const definedProfiles = (brand: Brand) => TravelerProfile.options.filter((p) => brand.copy.profiles?.[p]);

const campaigns: { id: string; campaign: Campaign }[] = [
  ...scenarios.map((s) => ({ id: s.id, campaign: s.campaign })),
  ...voiceExamples.map((v) => ({ id: v.id, campaign: v.campaign })),
];

const cases = campaigns.flatMap(({ id, campaign }) =>
  definedProfiles(getBrand(campaign.brandId, staticRegistry)).map((profile) => ({ id, campaign, profile })),
);

describe("traveler profiles — invariance", () => {
  it("covers both brands and both profiles", () => {
    expect(new Set(cases.map((c) => `${c.campaign.brandId}:${c.profile}`)).size).toBeGreaterThanOrEqual(4);
  });

  it.each(cases)("$id · $profile: wording changes, claims and verdicts do not", ({ campaign, profile }) => {
    const brand = getBrand(campaign.brandId, staticRegistry);
    const standard = generateDraft(campaign).draft;
    const profiled = generateDraft({ ...campaign, travelerProfile: profile }).draft;

    // (a) the wording changes
    expect(text(profiled)).not.toBe(text(standard));
    // (b) the same claims
    expect(claimKeys(profiled, campaign)).toEqual(claimKeys(standard, campaign));
    // (c) the same verdicts and email-level checks (also when the profile is on the checked campaign)
    expect(verdictPairs(profiled, campaign)).toEqual(verdictPairs(standard, campaign));
    expect(verdictPairs(profiled, { ...campaign, travelerProfile: profile })).toEqual(verdictPairs(standard, campaign));
    // (d) no banned phrase and no other brand's exclusive term the standard draft does not already contain
    const lower = text(profiled).toLowerCase();
    const standardLower = text(standard).toLowerCase();
    for (const phrase of brand.bannedPhrases) if (!standardLower.includes(phrase.toLowerCase())) expect(lower, phrase).not.toContain(phrase.toLowerCase());
    for (const other of brandPacks.filter((b) => b.id !== brand.id)) {
      for (const term of other.exclusiveTerms) if (!text(standard).includes(term)) expect(text(profiled), term).not.toContain(term);
    }
    // (e) still in the brand's voice
    expect(scoreVoice(profiled, campaign.brandId).overall).toBeGreaterThanOrEqual(VOICE_FLOOR);
  });
});

describe("traveler profiles — drafter behaviour", () => {
  const [wExample, cyExample] = [voiceExamples[0]!, voiceExamples[1]!];

  it("an undefined profile gives exactly the draft of a campaign without the key", () => {
    for (const { campaign } of campaigns) {
      expect(generateDraft({ ...campaign, travelerProfile: undefined })).toEqual(generateDraft(campaign));
    }
  });

  it("notes which reader the wording was written for, only when a profile was applied", () => {
    const g = generateDraft({ ...cyExample.campaign, travelerProfile: "business" });
    expect(g.notes).toContain(`Wording written for: ${travelerProfiles.business.label}. The facts are the same as in the standard draft.`);
    expect(generateDraft(cyExample.campaign).notes.some((n) => n.startsWith("Wording written for"))).toBe(false);
  });

  it("a brand that defines no profiles ignores the profile and writes its standard draft", () => {
    expect(exampleBrand.copy.profiles).toBeUndefined();
    for (const profile of TravelerProfile.options) {
      expect(generateDraft({ ...exampleCampaign, travelerProfile: profile }, { registry: exampleRegistry })).toEqual(
        generateDraft(exampleCampaign, { registry: exampleRegistry }),
      );
    }
  });

  it("amenityLead reorders the mentioned amenities without changing which ones are mentioned", () => {
    const amenityLine = (d: EmailDraft, prefix: RegExp) => d.body.split("\n\n").find((l) => prefix.test(l))!;
    const items = (line: string) => line.replace(/^[^:]*: /, "").replace(/\.( Need anything\?.*)?$/, "").split(/, | and /);
    const standard = items(amenityLine(generateDraft(wExample.campaign).draft, /^Your playground: /));
    const business = items(amenityLine(generateDraft({ ...wExample.campaign, travelerProfile: "business" }).draft, /^After hours: /));
    // The W lead amenity (the lounge) is not first in the standard order.
    expect(standard[0]).not.toBe("the lounge");
    expect(business[0]).toBe("the lounge");
    expect([...business].sort()).toEqual([...standard].sort());
  });

  it("the planted-error option still injects its error with a profile set", () => {
    for (const risk of Object.keys(RISKS) as RiskKind[]) {
      const standard = generateDraft(wExample.campaign, { risk });
      const profiled = generateDraft({ ...wExample.campaign, travelerProfile: "leisure" }, { risk });
      expect(profiled.injected).toBe(risk);
      expect(profiled.notes).toContain(`Demo mode: injected a planted error — ${RISKS[risk]}.`);
      expect(verdictPairs(profiled.draft, wExample.campaign)).toEqual(verdictPairs(standard.draft, wExample.campaign));
    }
  });

  it("the LLM drafter prompt names the reader only when a profile is set", () => {
    const campaign = cyExample.campaign;
    expect(travelerProfileSentence(campaign)).toBe("");
    expect(buildDrafterPrompt(campaign, staticRegistry)).not.toContain("The reader is");
    const sentence = travelerProfileSentence({ ...campaign, travelerProfile: "leisure" });
    expect(sentence).toContain(travelerProfiles.leisure.label.toLowerCase());
    expect(sentence).toContain("do not add, remove or change any fact");
    expect(buildDrafterPrompt({ ...campaign, travelerProfile: "leisure" }, staticRegistry)).toContain(sentence);
  });
});

describe("traveler profiles — schema", () => {
  it("brand packs with profile copy parse, and a campaign carries the profile through validation", () => {
    for (const b of brandPacks) expect(() => Brand.parse(b), b.id).not.toThrow();
    expect(brandPacks.filter((b) => b.copy.profiles).length).toBeGreaterThanOrEqual(2);
    expect(Brand.parse(brandPacks[0]).copy.profiles).toEqual(brandPacks[0]!.copy.profiles);
    const { campaign } = voiceExamples[0]!;
    expect(Campaign.parse({ ...campaign, travelerProfile: "business" }).travelerProfile).toBe("business");
    expect(Campaign.safeParse({ ...campaign, travelerProfile: "family" }).success).toBe(false);
  });
});
