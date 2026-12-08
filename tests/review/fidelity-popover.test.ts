import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { brands } from "@/data/brands";
import { FidelityControl } from "@/components/review/check-step";
import { brandFidelity, VOICE_FLOOR } from "@/lib/voice/fidelity";
import { isAssessed, scoreVoice } from "@/lib/voice/heuristic";

/** The check screen's brand-fidelity popover with a rules-mode voice score whose tone scales found no cue words. */
describe("brand fidelity popover", () => {
  const brand = brands[0];
  const plain = { subject: "Rooms in the city", preheader: "A stay for the weekend.", body: "The hotel has rooms.\n\nRates and offers subject to availability. Terms and conditions apply.\nUnsubscribe | Manage preferences" };
  const voice = scoreVoice(plain, brand.id);
  const html = renderToStaticMarkup(createElement(FidelityControl, { fidelity: brandFidelity([], voice.overall), voice, stale: false }));

  it("uses a voice score with no assessed tone scale", () => {
    expect(voice.tone).toBeNull();
    expect(voice.dimensions.filter((d) => d.layer === "tone").some(isAssessed)).toBe(false);
    expect(Number.isFinite(voice.overall)).toBe(true);
  });

  it("shows each unassessed tone scale as one calm line with the brand's target, and no 0/5 score", () => {
    for (const d of voice.dimensions.filter((x) => x.layer === "tone")) {
      const row = html.match(new RegExp(`<li[^>]*data-testid="voice-dimension-${d.id}"[^>]*>([\\s\\S]*?)</li>`))?.[1] ?? "";
      const text = row.replace(/<[^>]+>/g, "");
      expect(text).toBe(`${d.label}: not assessed · brand target ${d.target}/5`);
    }
    expect(html).not.toContain("0/5 —");
    expect(html).toContain("Tone · not assessed");
  });

  it("states the advisory floor from VOICE_FLOOR", () => {
    expect(html).toContain(`The on-brand label needs ${VOICE_FLOOR.toFixed(1)}/5 or more. Advisory only.`);
    for (const id of ["voice-scorecard", "voice-mechanics", "voice-tone"]) expect(html).toContain(`data-testid="${id}"`);
  });
});
