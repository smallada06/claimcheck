import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { liveEdits, liveEditsFor } from "@/data/live-edits";
import { generateDraft } from "@/lib/generate/template";
import { staticRegistry } from "@/lib/domain/registry";
import { checkEmail } from "@/lib/pipeline";
import { applyScenarioEdit } from "@/lib/review/staleness";

describe("live-run marketer edits (data/live-edits.ts)", () => {
  it("only name hotels in the registry", () => {
    for (const id of Object.keys(liveEdits)) expect(staticRegistry.properties.some((p) => p.id === id)).toBe(true);
  });

  it("apply once to the template draft of the default campaign and trip one control per line (rules only)", () => {
    const campaign = scenarios[0].campaign;
    const draft = generateDraft(campaign, { risk: null, registry: staticRegistry }).draft;
    expect(checkEmail(draft, campaign, staticRegistry).verdicts.every((v) => v.result === "PASS")).toBe(true);

    const edit = liveEditsFor(campaign.propertyId).find((e) => applyScenarioEdit(draft, e) !== draft);
    expect(edit).toBeDefined();
    const edited = applyScenarioEdit(draft, edit!);
    // A second application changes nothing: the edit is offered once.
    expect(applyScenarioEdit(edited, edit!)).toBe(edited);

    const { claims, verdicts } = checkEmail(edited, campaign, staticRegistry);
    const flagged = verdicts.flatMap((v) => (v.result === "PASS" ? [] : [`${v.result} ${v.reasonCode}`]));
    expect(flagged).toEqual(expect.arrayContaining(["ESCALATE AUDIENCE_NOT_ELIGIBLE", "ESCALATE CONTRADICTS_SOURCE", "CLARIFY NOT_YET_VALID"]));
    // What the draft already said still passes: only the added lines are flagged.
    const before = checkEmail(draft, campaign, staticRegistry).verdicts.length;
    expect(verdicts.filter((v) => v.result === "PASS").length).toBeGreaterThanOrEqual(before);
    expect(claims.filter((_, i) => verdicts[i].result !== "PASS").every((c) => edit!.insert.includes(c.text))).toBe(true);
  });

  it("offers nothing for a draft without an anchor sentence or for a hotel without edits", () => {
    const draft = { subject: "Hello", preheader: "", body: "A short note with no anchor." };
    for (const id of Object.keys(liveEdits)) {
      for (const e of liveEditsFor(id)) expect(applyScenarioEdit(draft, e)).toBe(draft);
    }
    expect(liveEditsFor("no-such-hotel")).toEqual([]);
  });

  it("covers every hotel in the registry and trips multiple controls on each hotel's template draft", () => {
    const campaigns = [
      scenarios.find((s) => s.id === "w-upgrade-wrong-audience")!.campaign,
      scenarios.find((s) => s.id === "cy-retired-name")!.campaign,
      scenarios.find((s) => s.id === "cy-airport-park-fly")!.campaign,
      scenarios.find((s) => s.id === "eu-guarantee")!.campaign,
    ];
    for (const campaign of campaigns) {
      const draft = generateDraft(campaign, { risk: null, registry: staticRegistry }).draft;
      const edit = liveEditsFor(campaign.propertyId).find((e) => applyScenarioEdit(draft, e) !== draft);
      expect(edit, `expected an edit for ${campaign.propertyId}`).toBeDefined();
      const edited = applyScenarioEdit(draft, edit!);
      expect(applyScenarioEdit(edited, edit!)).toBe(edited);
      const { verdicts } = checkEmail(edited, campaign, staticRegistry);
      expect(verdicts.filter((v) => v.result === "ESCALATE").length, `expected escalations for ${campaign.propertyId}`).toBeGreaterThanOrEqual(2);
    }
  });
});
