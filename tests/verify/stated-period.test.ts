import { describe, expect, it } from "vitest";
import type { Registry } from "@/lib/domain/registry";
import type { Campaign, EmailDraft, Property, Source } from "@/lib/domain/schemas";
import { extractClaims } from "@/lib/extract";
import { checkEmail } from "@/lib/pipeline";
import { exampleProperty, exampleRegistry } from "../fixtures/example-brand";

/**
 * A period stated in a claim's own sentence replaces the wider campaign window for that claim's date check
 * (lib/verify/candidates.ts `claimCampaign`, lib/extract/rules.ts `monthOfClause`), on an invented hotel of the test-only
 * Example Stays brand. The stated period itself is still checked against the record.
 * Invented values: Studio 193 (December), 177 (January); Loft 246 (December); "Lantern Weeks" 15% off, booking to
 * 1 Dec, stays to 8 Jan. Every sentence is invented for the test.
 */
const GROUNDED = "Test-only invented facts for the stated-period rule; not modeled on any real hotel.";
const ALWAYS = { start: "2026-01-01", end: "2027-12-31" };
const sample = { kind: "SAMPLE" as const, note: "Test-only stub.", groundedIn: GROUNDED };
const common = { status: "approved" as const, version: "v1", provenance: sample, lastVerified: "2026-10-01", publishWindow: ALWAYS };

const quay: Property = { ...exampleProperty, id: "lantern-quay-studios", name: "Lantern Quay Studios", addressLine: "9 Lantern Quay, Riverton (fictional)", mandatoryFee: null };
const scope = { brandIds: ["example-stays"], propertyIds: [quay.id], regions: ["US" as const] };

/** A monthly rate record: bookable from 1 Nov until the day before the month ends, for stays in that month. */
const rate = (id: string, roomType: string, amount: number, month: { start: string; end: string; bookBy: string }): Source => ({
  ...common,
  id,
  claimType: "rate",
  inventoryId: "INV-RATES",
  title: `Lantern Quay Studios — ${roomType}, ${month.start.slice(0, 7)}`,
  ownerId: "own-revenue-fr",
  scope,
  bookingWindow: { start: "2026-11-01", end: month.bookBy },
  stayWindow: { start: month.start, end: month.end },
  subjectKey: `rate:lantern-quay-studios:${roomType.toLowerCase()}:${month.start.slice(0, 7)}`,
  matchTerms: [],
  value: { roomType, amount, currency: "USD", per: "night" },
});
const DEC = { start: "2026-12-01", end: "2026-12-31", bookBy: "2026-12-30" };
const JAN = { start: "2027-01-01", end: "2027-01-31", bookBy: "2027-01-30" };

const sources: Source[] = [
  rate("SRC-RATE-LQS-STUDIO-DEC", "Studio", 193, DEC),
  rate("SRC-RATE-LQS-STUDIO-JAN", "Studio", 177, JAN),
  rate("SRC-RATE-LQS-LOFT-DEC", "Loft", 246, DEC),
  {
    ...common,
    id: "SRC-FEE-LQS-NONE",
    claimType: "fee",
    inventoryId: "INV-RATES",
    title: "Lantern Quay Studios — no mandatory fee",
    ownerId: "own-revenue-fr",
    scope,
    stayWindow: ALWAYS,
    subjectKey: "fee:lantern-quay-studios:mandatory",
    matchTerms: [],
    value: { feeName: "resort fee", kind: "none", amount: 0, currency: "USD", per: "night" },
  },
  {
    ...common,
    id: "SRC-OFF-LQS-LANTERN",
    claimType: "offer",
    inventoryId: "INV-PROMOS",
    title: "Lantern Weeks — 15% off",
    ownerId: "own-marketing-fr",
    scope,
    bookingWindow: { start: "2026-11-01", end: "2026-12-01" },
    stayWindow: { start: "2026-11-15", end: "2027-01-08" },
    subjectKey: "offer:lantern-quay-studios:lantern-weeks",
    matchTerms: ["Lantern Weeks"],
    value: { offerName: "Lantern Weeks", discountPercent: 15, includes: [], terms: "15% off any stay." },
  },
];
const registry: Registry = { ...exampleRegistry, properties: [...exampleRegistry.properties, quay], sources: [...exampleRegistry.sources, ...sources] };

/** A winter campaign priced month by month: it books and stays well past any single month. */
const winter: Campaign = {
  brandId: "example-stays",
  propertyId: quay.id,
  region: "US",
  audience: "Winter guests",
  offerIntent: "Winter at the quay",
  sendDate: "2026-11-12",
  bookingWindow: { start: "2026-11-12", end: "2027-01-15" },
  stayWindow: { start: "2026-12-01", end: "2027-01-20" },
};
/** The same campaign sent in December, so "this month" is December. */
const winterDec: Campaign = { ...winter, sendDate: "2026-12-02", bookingWindow: { start: "2026-12-02", end: "2027-01-15" } };
/** A campaign that books later than the offer's own deadline. */
const lanterns: Campaign = { ...winter, offerIntent: "Lantern Weeks", bookingWindow: { start: "2026-11-12", end: "2026-12-20" }, stayWindow: { start: "2026-11-20", end: "2027-01-05" } };

function run(body: string, campaign: Campaign) {
  const draft: EmailDraft = { subject: "Winter at the quay", preheader: "", body: `${body}\n\nUnsubscribe. Lantern Quay Studios, 9 Lantern Quay, Riverton` };
  const r = checkEmail(draft, campaign, registry);
  return r.claims.map((claim, i) => ({ claim, verdict: r.verdicts[i] }));
}
const at = (body: string, campaign: Campaign, piece: string) => {
  const hit = run(body, campaign).find((x) => x.claim.text.includes(piece));
  if (!hit) throw new Error(`no claim "${piece}" in: ${body}`);
  return hit;
};
const monthOf = (body: string, piece: string, sendDate = winter.sendDate) => {
  const claims = extractClaims({ subject: "", preheader: "", body }, { registry, campaign: { ...winter, sendDate } });
  const c = claims.find((x) => x.text.includes(piece) && x.value.kind === "money");
  if (!c || c.value.kind !== "money") throw new Error(`no price "${piece}" in: ${body}`);
  return c.value.stayMonth;
};

describe("a price whose sentence names its month", () => {
  it("passes in a campaign that runs past that month", () => {
    expect(at("December Studios are $193 a night.", winter, "$193").verdict).toMatchObject({ result: "PASS", reasonCode: "VERIFIED" });
    expect(at("A Studio is $177 a night in January.", winter, "$177").verdict).toMatchObject({ result: "PASS", reasonCode: "VERIFIED" });
  });

  it("judges the booking window for that month too, and the checks list says so", () => {
    const { verdict } = at("December Studios are $193 a night.", winter, "$193");
    const booking = verdict.checks.find((c) => c.id === "booking_window");
    expect(booking?.status).toBe("pass");
    expect(verdict.checks.find((c) => c.id === "stay_window")?.status).toBe("pass");
  });

  it("still fails when the record for the month it names says otherwise", () => {
    expect(at("January Studios are $193 a night.", winter, "$193").verdict).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
  });

  it("still fails when it names a month no record covers", () => {
    expect(at("Studios are $193 a night in March.", winter, "$193").verdict.result).not.toBe("PASS");
  });

  it("with no stated period keeps the partial-coverage check", () => {
    expect(at("Studios are $193 a night.", winter, "$193").verdict).toMatchObject({ result: "CLARIFY", reasonCode: "PARTIAL_COVERAGE" });
  });
});

describe("finding the stated month", () => {
  it("reads a month from a lead-in line that opens a price list", () => {
    const body = "December rates, before taxes:\nStudio: $193\nLoft: $246";
    expect(monthOf(body, "$193")).toBe(12);
    expect(monthOf(body, "$246")).toBe(12);
    expect(at(body, winter, "$193").verdict).toMatchObject({ result: "PASS" });
    expect(at(body, winter, "$246").verdict).toMatchObject({ result: "PASS" });
  });

  it("reads a month from a lead-in before a colon in the same sentence", () => {
    expect(monthOf("Our December prices: Studios at $193 and Lofts at $246 a night.", "$246")).toBe(12);
    // A lead-in with no month leaves the price without one.
    expect(monthOf("Our quayside prices: Studios at $193 a night.", "$193")).toBeUndefined();
  });

  it('reads "this month" as the send date\'s month', () => {
    expect(monthOf("Prices this month: Studios at $193 a night.", "$193", "2026-12-02")).toBe(12);
    expect(at("Prices this month: Studios at $193 a night.", winterDec, "$193").verdict).toMatchObject({ result: "PASS" });
    expect(at("Prices this month: Studios at $177 a night.", winterDec, "$177").verdict).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
  });

  it("gives each of two prices the month of its own conjunct", () => {
    const body = "Studios run $193 a night in December and $177 a night in January.";
    expect(monthOf(body, "$193")).toBe(12);
    expect(monthOf(body, "$177")).toBe(1);
    expect(at(body, winter, "$193").verdict).toMatchObject({ result: "PASS" });
    expect(at(body, winter, "$177").verdict).toMatchObject({ result: "PASS" });
    // The months swapped: each price is wrong for its own month.
    const swapped = "Studios run $177 a night in December and $193 a night in January.";
    expect(at(swapped, winter, "$177").verdict).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    expect(at(swapped, winter, "$193").verdict).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
  });

  it("yields no month when the months and prices don't pair up one to one", () => {
    expect(monthOf("Studios are $193 and Lofts $246 in December and January.", "$193")).toBeUndefined();
  });

  it("yields no month for a date range in the clause", () => {
    expect(monthOf("Studios are $193 a night for December 10–15.", "$193")).toBeUndefined();
  });

  it('yields no month for a period that ends with a month ("through December")', () => {
    expect(monthOf("Studios are $193 a night through December.", "$193")).toBeUndefined();
  });
});

describe("a benefit whose sentence states its own booking deadline or stay end", () => {
  it("passes when the stated deadline is inside the record's window, in a campaign that books later", () => {
    const body = "Lantern Weeks takes 15% off on stays through 5 Jan when you book by 1 Dec.";
    expect(at(body, lanterns, "15%").verdict).toMatchObject({ result: "PASS", reasonCode: "VERIFIED" });
    expect(at(body, lanterns, "Lantern Weeks").verdict).toMatchObject({ result: "PASS", reasonCode: "VERIFIED" });
    expect(at(body, lanterns, "by 1 Dec").verdict.result).toBe("PASS");
  });

  it("still fails when the stated deadline is after the record's", () => {
    const body = "Lantern Weeks takes 15% off on stays through 5 Jan when you book by 18 Dec.";
    expect(at(body, lanterns, "15%").verdict.result).not.toBe("PASS");
    expect(at(body, lanterns, "by 18 Dec").verdict.result).not.toBe("PASS");
  });

  it("with no stated deadline keeps the partial-coverage check", () => {
    expect(at("Lantern Weeks takes 15% off your winter stay.", lanterns, "15%").verdict).toMatchObject({ result: "CLARIFY", reasonCode: "PARTIAL_COVERAGE" });
  });
});
