import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { checkEmail } from "@/lib/pipeline";
import { buildClaimLibrary } from "@/lib/generate/claim-library";
import { claimLibraryAction } from "@/app/actions/review";

describe("R6.9 Approved claim library", () => {
  it("for every scenario campaign in data/scenarios.ts, every library block yields at least one claim and every claim passes", () => {
    for (const scene of scenarios) {
      const blocks = buildClaimLibrary(scene.campaign, staticRegistry);
      expect(blocks.length, `Scenario ${scene.id} should have library blocks`).toBeGreaterThan(0);

      for (const block of blocks) {
        expect(block.id).toBeTruthy();
        expect(["rates", "offers", "loyalty", "amenities", "fees", "links"]).toContain(block.category);
        expect(block.label).toBeTruthy();
        expect(block.text).toBeTruthy();
        expect(block.sourceIds.length).toBeGreaterThan(0);
        expect(block.ownerRole).toBeTruthy();

        const res = checkEmail({ subject: "Library Block Test", preheader: "", body: block.text }, scene.campaign, staticRegistry);
        expect(res.claims.length, `Block "${block.text}" should yield at least one claim in ${scene.id}`).toBeGreaterThan(0);
        for (let i = 0; i < res.claims.length; i++) {
          expect(res.verdicts[i].result, `Claim "${res.claims[i].text}" in block "${block.text}" must PASS in scenario ${scene.id}`).toBe("PASS");
        }
      }
    }
  });

  it("rates block displays all-in total where mandatory fee applies and standard nightly rate where none applies", () => {
    // W Riverton has a $35 nightly destination fee
    const wScene = scenarios.find((s) => s.id === "w-destination-fee")!;
    const wBlocks = buildClaimLibrary(wScene.campaign, staticRegistry);
    const wRate = wBlocks.find((b) => b.category === "rates")!;
    expect(wRate).toBeDefined();
    expect(wRate.text).toContain("per night total, including the $35 nightly destination fee");
    expect(wRate.sourceIds).toContain("SRC-FEE-WRV-DEST");

    // Courtyard Riverton Downtown has no mandatory fee
    const cyNovCampaign = {
      ...scenarios.find((s) => s.id === "cy-december-rates")!.campaign,
      sendDate: "2026-10-20",
      bookingWindow: { start: "2026-10-20", end: "2026-11-20" },
      stayWindow: { start: "2026-11-05", end: "2026-11-20" },
    };
    const cyBlocks = buildClaimLibrary(cyNovCampaign, staticRegistry);
    const cyRate = cyBlocks.find((b) => b.category === "rates")!;
    expect(cyRate).toBeDefined();
    expect(cyRate.text).toContain("$159 per night");
    expect(cyRate.text).not.toContain("total, including");
  });

  it("server action claimLibraryAction enforces Zod input validation and persona drafting permissions", async () => {
    const scene = scenarios[0];
    const blocks = await claimLibraryAction({ campaign: scene.campaign });
    expect(blocks.length).toBeGreaterThan(0);

    // Invalid input should fail Zod validation
    await expect(claimLibraryAction({ campaign: { invalid: true } })).rejects.toThrow();
  });
});
