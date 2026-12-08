import { describe, expect, it } from "vitest";
import { wHotels } from "@/data/brand-packs/w-hotels";
import { courtyard } from "@/data/brand-packs/courtyard";
import { isAssessed, scoreVoice } from "@/lib/voice/heuristic";
import { toneScore, TONE_DIMENSIONS } from "@/lib/voice/tone";

const draft = {
  subject: "A cheap night? Turn it up!",
  preheader: "The Bistro is here.",
  body: "You can enjoy the scene! We have a very long sentence that continues with several extra words and keeps going for a while without stopping at all, so it should exceed the short sentence ceiling!\nTerms and conditions apply.\nUnsubscribe",
};
describe("voice rubric v2", () => {
  it("uses six stable mechanics and four tone dimensions, without required elements", () => {
    const result = scoreVoice(draft, wHotels.id);
    expect(result.dimensions).toHaveLength(10);
    expect(result.dimensions.filter((d) => d.layer === "mechanics")).toHaveLength(6);
    expect(result.dimensions.filter((d) => d.layer === "tone")).toHaveLength(4);
    expect(result.dimensions.map((d) => d.id)).not.toContain("required");
    const scored = result.dimensions.filter(isAssessed);
    expect(result.overall).toBe(Math.round(scored.reduce((n, d) => n + d.score, 0) / scored.length * 10) / 10);
    expect(result.dimensions.filter((d) => d.layer === "tone").every((d) => d.estimate === "heuristic")).toBe(true);
  });
  it("returns real part-relative spans and instructions for weak mechanics", () => {
    const result = scoreVoice(draft, wHotels.id);
    for (const dim of result.dimensions) {
      for (const e of dim.evidence) expect(draft[e.part].slice(e.start, e.end)).toBe(e.text);
      if (dim.layer === "mechanics" && dim.score < 5) expect(dim.suggestion).toBeTruthy();
    }
    const rhythm = result.dimensions.find((d) => d.id === "rhythm")!;
    const average = rhythm.explanation.match(/Average (\d+(?:\.\d+)?)/)?.[1];
    const allowedNumbers = new Set([...(draft.subject + draft.preheader + draft.body).match(/\d+(?:\.\d+)?/g) ?? [],
      String(wHotels.style.maxAvgSentenceWords), String(wHotels.style.maxExclamationsPer100Words), "100", average]);
    for (const d of result.dimensions.filter((x) => x.layer === "mechanics")) {
      for (const number of d.suggestion?.match(/\d+(?:\.\d+)?/g) ?? []) {
        expect(allowedNumbers.has(number)).toBe(true);
      }
    }
  });
  it("scores target distance and brand packs have distinct targets", () => {
    expect(toneScore(1, 5)).toBe(1);
    expect(toneScore(3, 3)).toBe(5);
    expect(TONE_DIMENSIONS.filter((d) => wHotels.toneTargets[d.id].target !== courtyard.toneTargets[d.id].target).length).toBeGreaterThanOrEqual(2);
    const tone = scoreVoice(draft, courtyard.id).dimensions.filter((x) => x.layer === "tone");
    expect(tone.some(isAssessed)).toBe(true);
    for (const d of tone.filter(isAssessed)) expect(d.score).toBe(toneScore(d.position!, d.target!));
  });
  it("does not score a tone scale the rules found no cue for, and ignores cue words in required boilerplate", () => {
    const plain = { subject: "Rooms in the city", preheader: "A stay for the weekend.", body: "The hotel has rooms.\n\nRates and offers subject to availability. Terms and conditions apply.\nUnsubscribe | Manage preferences" };
    for (const brand of [wHotels, courtyard]) {
      const result = scoreVoice(plain, brand.id);
      const tone = result.dimensions.filter((d) => d.layer === "tone");
      expect(tone).toHaveLength(4);
      expect(tone.every((d) => d.assessed === false && d.position === undefined && d.evidence.length === 0)).toBe(true);
      expect(result.tone).toBeNull();
      expect(result.overall).toBe(result.mechanics);
    }
  });
  it("does not count a brand's register words inside plain facts", () => {
    const priced = { subject: "Rooms", preheader: "Rates", body: "King rooms start at $159 per night, with late checkout on request." };
    expect(scoreVoice(priced, wHotels.id).dimensions.find((d) => d.id === "register")!.evidence).toHaveLength(0);
  });
});
