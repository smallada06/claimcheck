import { describe, expect, it } from "vitest";
import { features } from "@/data/features";
import { tierCovers } from "@/data/lexicon";
import { staticRegistry } from "@/lib/domain/registry";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";

const campaign = (brandId: Campaign["brandId"], propertyId: string): Campaign => ({
  brandId,
  propertyId,
  region: "US",
  audience: "Members",
  offerIntent: "fall stay",
  sendDate: "2026-10-20",
  bookingWindow: { start: "2026-10-20", end: "2026-11-20" },
  stayWindow: { start: "2026-11-05", end: "2026-11-20" },
});

const airport = campaign("courtyard", "courtyard-riverton-airport");
const downtown = campaign("courtyard", "courtyard-riverton-downtown");
const w = campaign("w-hotels", "w-riverton");
const draft = (body: string): EmailDraft => ({ subject: "Your stay", preheader: "", body });

/** The verdict of the claim whose text contains `needle`. */
function verdictFor(body: string, context: Campaign, needle: string) {
  const { claims, verdicts } = checkEmail(draft(body), context);
  const i = claims.findIndex((claim) => claim.text.toLowerCase().includes(needle.toLowerCase()));
  expect(i, `no claim containing "${needle}" in: ${claims.map((claim) => claim.text).join(" | ")}`).toBeGreaterThanOrEqual(0);
  return verdicts[i];
}

describe("E9 pool fact sheets", () => {
  it("airport verifies indoor and generic pools, but contradicts rooftop pools", () => {
    expect(verdictFor("Enjoy the rooftop pool.", airport, "rooftop pool")).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    expect(verdictFor("Enjoy the indoor pool.", airport, "indoor pool")).toMatchObject({ result: "PASS", reasonCode: "VERIFIED" });
    expect(verdictFor("Take a swim in the pool.", airport, "pool")).toMatchObject({ result: "PASS" });
  });

  it("W Riverton verifies rooftop and generic pools, but contradicts indoor pools", () => {
    expect(verdictFor("Enjoy the rooftop pool.", w, "rooftop pool")).toMatchObject({ result: "PASS" });
    expect(verdictFor("Enjoy the indoor pool.", w, "indoor pool")).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    expect(verdictFor("Take a swim in the pool.", w, "pool")).toMatchObject({ result: "PASS" });
  });

  it("downtown contradicts every pool claim", () => {
    for (const phrase of ["pool", "rooftop pool", "indoor pool"]) {
      expect(verdictFor(`Enjoy the ${phrase}.`, downtown, phrase)).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    }
  });

  it("keeps pool kinds distinct in the lexicon", () => {
    const rooftop = features.find((feature) => feature.id === "rooftop_pool");
    const indoor = features.find((feature) => feature.id === "indoor_pool");
    expect(rooftop?.parent).toBe("pool");
    expect(indoor?.parent).toBe("pool");
    expect(rooftop?.synonyms.every((synonym) => !synonym.toLowerCase().includes("indoor"))).toBe(true);
  });
});

describe("E9 Ambassador bonus", () => {
  it("orders Ambassador above Titanium and Gold", () => {
    expect(tierCovers("Ambassador", "Titanium")).toBe(true);
    expect(tierCovers("Ambassador", "Gold")).toBe(true);
    expect(tierCovers("Titanium", "Ambassador")).toBe(false);
  });

  it("registers the approved sample 75% bonus", () => {
    const source = staticRegistry.sources.find((entry) => entry.id === "SRC-LOY-ELITE-BONUS-AMBASSADOR");
    expect(source).toBeDefined();
    expect(source?.provenance.kind).toBe("SAMPLE");
    expect(source?.value).toMatchObject({ kind: "elite_bonus", tier: "Ambassador", percent: 75 });
  });

  it("verifies the 75% claim and contradicts 60%", () => {
    expect(verdictFor("Ambassador Elite members earn 75% bonus points.", w, "75%")).toMatchObject({ result: "PASS" });
    expect(verdictFor("Ambassador Elite members earn 60% bonus points.", w, "60%")).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
  });
});
