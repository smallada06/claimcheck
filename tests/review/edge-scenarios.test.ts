import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { checkEmail } from "@/lib/pipeline";

const edge = scenarios.filter((s) => s.group === "edge");
const recorded = (id: string) => {
  const scenario = edge.find((s) => s.id === id)!;
  const result = checkEmail(scenario.draft, scenario.campaign);
  return result.claims.map((claim, index) => [claim.text, result.verdicts[index].result, result.verdicts[index].reasonCode]);
};

describe("edge scenarios: observed pipeline behavior", () => {
  it("keeps edge cases outside the core demo path", () => {
    expect(edge).toHaveLength(5);
    expect(edge.every((s) => s.group === "edge")).toBe(true);
  });

  const expected: Record<string, string[][]> = {
    "edge-two-rate-months": [["$159 per night", "CLARIFY", "PARTIAL_COVERAGE"]],
    "edge-two-hotels": [
      ["$289 per night", "PASS", "VERIFIED"],
      ["$324 per night total", "PASS", "VERIFIED"],
      ["$35 nightly destination fee", "PASS", "VERIFIED"],
      // Nov 18 audit: the other hotel's full name is itself a claim (a campaign covers one hotel).
      ["Courtyard Riverton Downtown", "CLARIFY", "OUT_OF_SCOPE"],
      ["$159 per night", "ESCALATE", "FEE_DISCLOSURE"],
    ],
    "edge-cross-brand": [
      ["breakfast", "PASS", "VERIFIED"],
      ["The Bistro", "ESCALATE", "CONTRADICTS_SOURCE"],
      ["Self-parking", "ESCALATE", "CONTRADICTS_SOURCE"],
    ],
    "edge-publish-bounds": [
      ["Black Friday Flash Sale", "PASS", "VERIFIED"],
      ["30% off", "PASS", "VERIFIED"],
      ["Five days only", "PASS", "VERIFIED"],
      ["November 27 – December 1", "PASS", "VERIFIED"],
      ["Black Friday Flash Sale", "PASS", "VERIFIED"],
      ["30% off", "PASS", "VERIFIED"],
      ["December 4 through February 28", "PASS", "VERIFIED"],
      ["November 27 – December 1", "PASS", "VERIFIED"],
      ["rooftop pool", "PASS", "VERIFIED"],
      ["Whatever/Whenever", "PASS", "VERIFIED"],
      ["https://w-hotels.example/riverton/offers/black-friday", "PASS", "VERIFIED"],
    ],
    "edge-ambassador-only": [
      ["room upgrade", "PASS", "VERIFIED"],
      // Unverified-detail check: the hour is stated in the Ambassador benefit's own terms.
      ["4 pm", "PASS", "VERIFIED"],
      ["late checkout", "PASS", "VERIFIED"],
    ],
  };

  it.each(edge.map((s) => s.id))("records %s", (id) => {
    expect(recorded(id)).toEqual(expected[id]);
  });

  it("records the Black Friday publish-window boundaries", () => {
    const scenario = edge.find((s) => s.id === "edge-publish-bounds")!;
    for (const [sendDate, verdict, reason] of [
      ["2026-11-26", "CLARIFY", "NOT_YET_VALID"],
      ["2026-11-27", "PASS", "VERIFIED"],
      ["2026-12-01", "PASS", "VERIFIED"],
      ["2026-12-02", "CLARIFY", "EXPIRED"],
    ]) {
      const campaign = { ...scenario.campaign, sendDate, bookingWindow: { ...scenario.campaign.bookingWindow, start: sendDate } };
      const result = checkEmail(scenario.draft, campaign);
      const saleClaims = result.claims.map((claim, index) => [claim.text, result.verdicts[index].result, result.verdicts[index].reasonCode])
        .filter(([text]) => text !== "rooftop pool" && text !== "Whatever/Whenever");
      expect(saleClaims).toEqual(expected["edge-publish-bounds"].filter(([text]) => text !== "rooftop pool" && text !== "Whatever/Whenever")
        .map(([text]) => [text, verdict, reason]));
    }
  });
});
