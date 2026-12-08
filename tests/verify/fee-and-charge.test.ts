import { describe, expect, it } from "vitest";
import type { Registry } from "@/lib/domain/registry";
import type { Campaign, EmailDraft, Property, Source } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";
import { exampleProperty, exampleRegistry } from "../fixtures/example-brand";

/**
 * Two rate rules (lib/verify/verify.ts, lib/verify/candidates.ts), on an invented hotel of the test-only Example Stays brand:
 * - a price backed only as "approved room rate plus the mandatory fee" is already the total, so it raises no fee-disclosure
 *   problem, while an amount that is also an approved rate on its own keeps the check;
 * - a nightly amount with no room type that no room rate here carries (alone or with the fee) and that is exactly an
 *   optional charge here is that charge.
 * Invented values: Studio 188, Loft 211, mandatory fee 23 (Studio + fee = 211 = Loft), garage 31, private mooring 188.
 */
const GROUNDED = "Test-only invented facts for the fee and charge rules; not modeled on any real hotel.";
const ALWAYS = { start: "2026-01-01", end: "2027-12-31" };
const sample = { kind: "SAMPLE" as const, note: "Test-only stub.", groundedIn: GROUNDED };
const common = { status: "approved" as const, version: "v1", provenance: sample, lastVerified: "2026-10-01", publishWindow: ALWAYS, stayWindow: ALWAYS };

const wharf: Property = {
  ...exampleProperty,
  id: "cedar-wharf-suites",
  name: "Cedar Wharf Suites",
  addressLine: "2 Cedar Wharf, Riverton (fictional)",
  mandatoryFee: { name: "wharf fee", amount: 23, currency: "USD", per: "night" },
};
const scope = { brandIds: ["example-stays"], propertyIds: [wharf.id], regions: ["US" as const] };

const rate = (id: string, roomType: string, amount: number): Source => ({
  ...common,
  id,
  claimType: "rate",
  inventoryId: "INV-RATES",
  title: `Cedar Wharf Suites — ${roomType}`,
  ownerId: "own-revenue-fr",
  scope,
  bookingWindow: ALWAYS,
  subjectKey: `rate:cedar-wharf-suites:${roomType.toLowerCase()}`,
  matchTerms: [],
  value: { roomType, amount, currency: "USD", per: "night" },
});
const fee = (id: string, feeName: string, kind: "mandatory" | "optional", amount: number): Source => ({
  ...common,
  id,
  claimType: "fee",
  inventoryId: "INV-RATES",
  title: `Cedar Wharf Suites — ${feeName}`,
  ownerId: "own-revenue-fr",
  scope,
  subjectKey: `fee:cedar-wharf-suites:${feeName.replace(/\s+/g, "-")}`,
  matchTerms: [],
  value: { feeName, kind, amount, currency: "USD", per: "night" },
});

const sources: Source[] = [
  rate("SRC-RATE-CWS-STUDIO", "Studio", 188),
  rate("SRC-RATE-CWS-LOFT", "Loft", 211),
  fee("SRC-FEE-CWS-WHARF", "wharf fee", "mandatory", 23),
  fee("SRC-FEE-CWS-GARAGE", "garage parking", "optional", 31),
  fee("SRC-FEE-CWS-MOORING", "private mooring", "optional", 188),
];
const registry: Registry = { ...exampleRegistry, properties: [...exampleRegistry.properties, wharf], sources: [...exampleRegistry.sources, ...sources] };
const campaign: Campaign = {
  brandId: "example-stays",
  propertyId: wharf.id,
  region: "US",
  audience: "Weekend guests",
  offerIntent: "Winter stays",
  sendDate: "2026-11-12",
  bookingWindow: { start: "2026-11-12", end: "2026-11-30" },
  stayWindow: { start: "2026-11-20", end: "2026-12-10" },
};

/** The verdict for the money claim in a one-sentence body. */
function verdictFor(sentence: string) {
  const draft: EmailDraft = { subject: "Your wharf weekend", preheader: "", body: `${sentence}\n\nUnsubscribe. Cedar Wharf Suites, 2 Cedar Wharf, Riverton` };
  const r = checkEmail(draft, campaign, registry);
  const i = r.claims.findIndex((c) => c.value.kind === "money");
  if (i < 0) throw new Error(`no money claim in: ${sentence}`);
  return { claim: r.claims[i], verdict: r.verdicts[i] };
}

describe("rate plus the mandatory fee", () => {
  it("an all-in price (an approved rate plus the mandatory fee) passes without a fee-disclosure problem", () => {
    const { verdict } = verdictFor("Lofts are $234 a night.");
    expect(verdict).toMatchObject({ result: "PASS", reasonCode: "VERIFIED" });
    expect(verdict.matchedSourceIds).toEqual(expect.arrayContaining(["SRC-RATE-CWS-LOFT", "SRC-FEE-CWS-WHARF"]));
  });

  it("a base rate with no fee wording still escalates FEE_DISCLOSURE", () => {
    expect(verdictFor("Studios are $188 a night.").verdict).toMatchObject({ result: "ESCALATE", reasonCode: "FEE_DISCLOSURE" });
  });

  it("an amount that is an approved base rate and also another room's rate plus the fee keeps the disclosure check", () => {
    expect(verdictFor("Rooms are $211 a night.").verdict).toMatchObject({ result: "ESCALATE", reasonCode: "FEE_DISCLOSURE" });
  });
});

describe("an optional charge named only by its amount", () => {
  it("a nightly amount with no room type that is exactly an optional charge is matched to that charge", () => {
    const { verdict } = verdictFor("Leave the car in the garage for $31 a night.");
    expect(verdict.matchedSourceIds).toContain("SRC-FEE-CWS-GARAGE");
    expect(verdict.matchedSourceIds).not.toContain("SRC-RATE-CWS-STUDIO");
    expect(verdict.matchedSourceIds).not.toContain("SRC-RATE-CWS-LOFT");
    // An optional charge is not a room price, so the total-price rule does not apply to it.
    expect(verdict).toMatchObject({ result: "PASS", reasonCode: "VERIFIED" });
  });

  it("an amount that is both a room rate and an optional charge stays a room-price claim", () => {
    const { verdict } = verdictFor("Settle in from just $188 a night.");
    expect(verdict.matchedSourceIds).not.toContain("SRC-FEE-CWS-MOORING");
    expect(verdict.matchedSourceIds).toContain("SRC-RATE-CWS-STUDIO");
  });

  it("an amount with a room type is never matched to a charge", () => {
    const { claim, verdict } = verdictFor("Lofts are $31 a night.");
    expect(claim.value).toMatchObject({ kind: "money", roomType: expect.stringMatching(/loft/i) });
    expect(verdict.matchedSourceIds).not.toContain("SRC-FEE-CWS-GARAGE");
    expect(verdict.result).not.toBe("PASS");
  });
});
