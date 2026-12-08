import { describe, expect, it } from "vitest";
import { placeExampleCampaigns, profileExampleCampaigns, voiceExamples } from "@/data/voice-examples";
import { getBrand, staticRegistry } from "@/lib/domain/registry";
import { TravelerProfile, type Campaign, type EmailDraft } from "@/lib/domain/schemas";
import { generateDraft } from "@/lib/generate/template";
import { checkEmail } from "@/lib/pipeline";
import { factKeys, sameFacts } from "@/lib/voice/compare";
import { VOICE_FLOOR } from "@/lib/voice/fidelity";
import { scoreVoice } from "@/lib/voice/heuristic";

/**
 * The claims the /voice page makes about its sample emails, asserted from the real checker and voice scorer: both
 * versions of each email carry the same facts and pass, and the voice score follows the wording, not the hotel.
 */

const text = (d: EmailDraft) => `${d.subject}\n${d.preheader}\n${d.body}`;

function expectAllPass(draft: EmailDraft, campaign: Campaign) {
  const r = checkEmail(draft, campaign);
  expect(r.claims.length).toBeGreaterThan(0);
  expect(r.verdicts.filter((v) => v.result !== "PASS").map((v) => `${v.claimId} ${v.result} ${v.reasonCode}`)).toEqual([]);
  expect(r.emailChecks.filter((k) => k.status !== "pass").map((k) => k.id)).toEqual([]);
  return r;
}

const voice = (d: EmailDraft, brandId: string) => scoreVoice(d, brandId as never).overall;
const otherBrandIds = (brandId: string) => staticRegistry.brands.filter((b) => b.id !== brandId).map((b) => b.id);

describe.each(voiceExamples)("voice example $id", (ex) => {
  const own = ex.campaign.brandId;

  it("both versions: every claim and every email-level check passes, with exactly the same facts", () => {
    const a = expectAllPass(ex.ownVoice, ex.campaign);
    const b = expectAllPass(ex.otherVoice, ex.campaign);
    expect(sameFacts(factKeys(a.claims), factKeys(b.claims)).identical).toBe(true);
  });

  it("own voice scores at or above the floor on its brand, and higher there than on any other brand", () => {
    const score = voice(ex.ownVoice, own);
    expect(score).toBeGreaterThanOrEqual(VOICE_FLOOR);
    for (const other of otherBrandIds(own)) expect(score, other).toBeGreaterThan(voice(ex.ownVoice, other));
  });

  it("the other brand's voice scores below the floor on the hotel's brand, and higher on the brand it imitates", () => {
    expect(ex.otherVoice.voiceOf).not.toBe(own);
    expect(voice(ex.otherVoice, own)).toBeLessThan(VOICE_FLOOR);
    expect(voice(ex.otherVoice, ex.otherVoice.voiceOf)).toBeGreaterThan(voice(ex.otherVoice, own));
  });
});

const profileCases = profileExampleCampaigns.flatMap((campaign) =>
  TravelerProfile.options
    .filter((p) => getBrand(campaign.brandId).copy.profiles?.[p])
    .map((profile) => ({ name: `${campaign.propertyId} · ${profile}`, campaign, profile })),
);

describe("profile examples", () => {
  it("every profile campaign's brand defines at least one profile", () => {
    for (const c of profileExampleCampaigns) expect(profileCases.some((p) => p.campaign === c), c.propertyId).toBe(true);
  });

  it.each(profileCases)("$name: all claims pass, facts identical to the standard draft, wording differs", ({ campaign, profile }) => {
    const standard = generateDraft(campaign).draft;
    const profiled = generateDraft({ ...campaign, travelerProfile: profile }).draft;
    const a = expectAllPass(standard, campaign);
    const b = expectAllPass(profiled, campaign);
    expect(sameFacts(factKeys(a.claims), factKeys(b.claims)).identical).toBe(true);
    expect(b.claims.length).toBe(a.claims.length);
    expect(text(profiled)).not.toBe(text(standard));
  });
});

describe.each(placeExampleCampaigns.map((campaign) => ({ id: campaign.propertyId, campaign })))("place example $id", ({ campaign }) => {
  it("the standard draft passes every claim and its voice is at or above the floor", () => {
    const draft = generateDraft(campaign).draft;
    expectAllPass(draft, campaign);
    expect(voice(draft, campaign.brandId)).toBeGreaterThanOrEqual(VOICE_FLOOR);
  });
});
