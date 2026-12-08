import { describe, expect, it } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { staticRegistry, type Registry } from "@/lib/domain/registry";
import type { Campaign, EmailDraft, Source } from "@/lib/domain/schemas";
import { cyDec, cyNov, lisbonDec, wNov } from "../helpers";

const draft = (body: string): EmailDraft => ({ subject: "A stay for you", preheader: "", body });

function price(body: string, campaign: Campaign, amount: string) {
  const { claims, verdicts } = checkEmail(draft(body), campaign);
  const index = claims.findIndex((claim) => claim.value.kind === "money" && claim.text.includes(amount));
  expect(index, `Money claim ${amount} missing: ${claims.map((claim) => claim.text).join(" | ")}`).toBeGreaterThanOrEqual(0);
  return verdicts[index];
}

describe("from price availability", () => {
  it("routes a Courtyard King price below the whole-stay minimum to Legal and fixes it", () => {
    const v = price("Book a King room from $149 per night.", cyNov, "$149");
    expect(v).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE", ownerId: "own-legal" });
    expect(v.explanation).toContain("Courtyard Riverton Downtown — King, November 2026");
    expect(v.fix).toMatchObject({ kind: "replace", replacement: "$159 per night", sourceIds: ["SRC-RATE-CYR-KING-2611"] });
  });

  it("includes W's mandatory destination fee in the suggested total", () => {
    const v = price("Reserve a Wonderful King from $279 per night.", wNov, "$279");
    expect(v).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE", ownerId: "own-legal" });
    expect(v.fix).toMatchObject({ kind: "replace", replacement: "$324 per night total, including the $35 nightly destination fee" });
    if (v.fix.kind !== "replace") throw new Error(`Expected a replacement, got ${v.fix.kind}`);
    expect(v.fix.sourceIds).toEqual(["SRC-RATE-WRV-STD-2611", "SRC-FEE-WRV-DEST"]);
  });

  it("fixes only the base price when the sentence also states a total", () => {
    const v = price("Reserve a Wonderful King from $279 per night, $324 total including the destination fee.", wNov, "$279");
    expect(v).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE" });
    expect(v.fix).toMatchObject({ kind: "replace", replacement: "$289 per night" });
  });

  it("passes a from price at the lowest approved rate", () => {
    expect(price("Book a King room from $159 per night.", cyNov, "$159")).toMatchObject({ result: "PASS", reasonCode: "VERIFIED" });
  });

  it("leaves a higher from price matching another room to normal matching", () => {
    const v = price("Rooms from $169 per night.", cyNov, "$169");
    expect(v.reasonCode).not.toBe("LEGAL_RULE");
    expect(v).toMatchObject({ result: "PASS", reasonCode: "VERIFIED" });
  });

  it("does not invoke Legal when no approved rate spans the stay", () => {
    const v = price("Book a King room from $149 per night.", cyDec, "$149");
    expect(v.reasonCode).not.toBe("LEGAL_RULE");
    expect(v).toMatchObject({ result: "CLARIFY", reasonCode: "NOT_YET_VALID" });
  });

  it("applies the from rule to an EU campaign", () => {
    const v = price("Book a King room from €119 per night.", lisbonDec, "€119");
    expect(v).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE", ownerId: "own-legal" });
    expect(v.explanation).toContain("Courtyard Lisbon Sample — King, Nov–Dec 2026");
    expect(v.fix).toMatchObject({ kind: "replace", replacement: "€129 per night" });
  });

  it("sends an exact low price through ordinary source matching", () => {
    const v = price("Book a King room for $149 per night.", cyNov, "$149");
    expect(v).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
  });

  it("routes a from price bookable for only part of the stay to Legal (test-only registry)", () => {
    const king = staticRegistry.sources.find((s) => s.id === "SRC-RATE-CYR-KING-2611")!;
    const earlyNov = { ...king, id: "TEST-RATE-KING-EARLY", subjectKey: "test:king-early", stayWindow: { start: "2026-11-01", end: "2026-11-10" }, value: { ...king.value, amount: 163 } } as Source;
    const registry: Registry = { ...staticRegistry, sources: [...staticRegistry.sources, earlyNov] };
    const { claims, verdicts } = checkEmail(draft("Book a King room from $163 per night."), cyNov, registry);
    const v = verdicts[claims.findIndex((c) => c.text.includes("$163"))];
    expect(v).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE", ownerId: "own-legal" });
    expect(v.explanation).toContain("covering part of the stay dates");
    expect(v.fix).toMatchObject({ kind: "replace", replacement: "$159 per night" });
  });

  it("checks a named two-night package against its approved package price", () => {
    const holiday: Campaign = {
      ...cyDec,
      stayWindow: { start: "2026-12-18", end: "2026-12-22" },
      bookingWindow: { start: "2026-11-05", end: "2026-12-20" },
    };
    const v = price("Holiday Family Getaway from $389 for two nights.", holiday, "$389");
    expect(v).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE", ownerId: "own-legal" });
    // Under Bug 5 post-condition, since Holiday Family Getaway has conflicting approved sources ($399 vs $429),
    // an auto-fix is dropped in favor of a manual rewrite quoting the lowest approved price.
    expect(v.fix).toMatchObject({
      kind: "none",
      description: expect.stringContaining('Needs a manual rewrite using the approved value/copy "$399 for two nights"'),
    });
  });
});
