import { describe, expect, it } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { approvalGate } from "@/lib/review/gate";
import { brandFidelity } from "@/lib/voice/fidelity";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { cyDec, cyNov, lisbonDec, wNov } from "../helpers";

/**
 * The Marriott-scale registry expansion: a managed airport Courtyard, the full rate grid, elite benefits, retired
 * program names, environmental-claim rules, commercial-email requirements and the claim substantiation file.
 */

const US_FOOTER = "Courtyard Riverton Airport · 8 Runway Drive, Riverton\nTerms and conditions apply.\nUnsubscribe";
const body = (text: string, footer = US_FOOTER): EmailDraft => ({ subject: "Test", preheader: "", body: `${text}\n\n${footer}` });

/** The verdict of the claim whose text contains `needle`. */
function verdictFor(draft: EmailDraft, campaign: Campaign, needle: string) {
  const { claims, verdicts } = checkEmail(draft, campaign);
  const i = claims.findIndex((c) => c.text.toLowerCase().includes(needle.toLowerCase()));
  expect(i, `no claim containing "${needle}" in: ${claims.map((c) => c.text).join(" | ")}`).toBeGreaterThanOrEqual(0);
  return verdicts[i];
}

const airportNov: Campaign = { ...cyNov, propertyId: "courtyard-riverton-airport" };
const airportDec: Campaign = { ...cyDec, propertyId: "courtyard-riverton-airport" };

describe("second Courtyard (managed, airport)", () => {
  it("the airport hotel's free shuttle passes there and escalates downtown", () => {
    expect(verdictFor(body("Ride the free airport shuttle to your flight."), airportNov, "airport shuttle")).toMatchObject({ result: "PASS" });
    expect(verdictFor(body("Ride the free airport shuttle to your flight."), cyNov, "airport shuttle")).toMatchObject({
      result: "ESCALATE",
      reasonCode: "CONTRADICTS_SOURCE",
    });
  });

  it("same brand, different operating model: rate questions route to Marriott at the airport, to the franchisee downtown", () => {
    const draft = body("King rooms are $199 per night.");
    expect(verdictFor(draft, airportNov, "$199").ownerId).toBe("own-revenue");
    expect(verdictFor(draft, cyNov, "$199").ownerId).toBe("own-revenue-fr");
  });

  it("December rates: approved at the airport, still a draft downtown", () => {
    expect(verdictFor(body("King rooms are $124 per night in December."), airportDec, "$124")).toMatchObject({ result: "PASS" });
    expect(verdictFor(body("King rooms are $149 per night in December."), cyDec, "$149")).toMatchObject({ result: "CLARIFY", reasonCode: "NOT_YET_VALID" });
  });

  it("another hotel's fact sheet is never cited for an amenity claim", () => {
    // The airport has a whirlpool; downtown's sheet doesn't mention one, so downtown gets NO_SOURCE (not OUT_OF_SCOPE).
    expect(verdictFor(body("Unwind in the hot tub after your meeting."), cyNov, "hot tub")).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE" });
  });

  it("an enterprise campaign the airport declined is not advertisable there", () => {
    const spring: Campaign = { ...airportNov, sendDate: "2027-02-20", bookingWindow: { start: "2027-02-20", end: "2027-04-20" }, stayWindow: { start: "2027-03-05", end: "2027-04-25" } };
    expect(verdictFor(body("Register for the Spring Getaway Bonus."), spring, "Spring Getaway Bonus")).toMatchObject({ result: "CLARIFY", reasonCode: "NOT_PARTICIPATING" });
    // Downtown opted in, so the only gap left is age: the quarterly-attested calendar record is too old by February (E12).
    expect(verdictFor(body("Register for the Spring Getaway Bonus."), { ...spring, propertyId: "courtyard-riverton-downtown" }, "Spring Getaway Bonus")).toMatchObject({
      result: "CLARIFY",
      reasonCode: "STALE_SOURCE",
    });
  });
});

describe("room-type-aware rates", () => {
  it("a price is checked against the room type its sentence names", () => {
    expect(verdictFor(body("King rooms are $159 per night."), cyNov, "$159")).toMatchObject({ result: "PASS" });
    const wrong = verdictFor(body("Two Queens rooms are $159 per night."), cyNov, "$159");
    expect(wrong).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    expect(wrong.fix).toMatchObject({ kind: "replace", replacement: "$169 per night" });
  });

  it("the nearest room type before the price wins when a sentence names two", () => {
    const { claims, verdicts } = checkEmail(body("King Suites are $219 per night and Two Queens rooms are $169 per night."), cyNov);
    const by = (t: string) => verdicts[claims.findIndex((c) => c.text.startsWith(t))];
    expect(by("$219").result).toBe("PASS");
    expect(by("$169").result).toBe("PASS");
  });
});

describe("elite bonus points", () => {
  it("a tier's bonus passes; the wrong tier escalates with the approved figure", () => {
    expect(verdictFor(body("Platinum Elite members earn 50% bonus points on every stay."), cyNov, "50%")).toMatchObject({ result: "PASS" });
    const wrong = verdictFor(body("Gold Elite members earn 50% bonus points on every stay."), cyNov, "50%");
    expect(wrong).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    expect(wrong.fix).toMatchObject({ kind: "replace", replacement: "25% bonus points" });
  });

  it("a points bonus is never read as a price discount", () => {
    const v = verdictFor(body("Titanium Elite members earn 75% more points."), cyNov, "75%");
    expect(v.result).toBe("PASS");
    expect(v.matchedSourceIds).toContain("SRC-LOY-ELITE-BONUS-TITANIUM");
  });
});

describe("retired program names", () => {
  it("an old program name escalates to Brand Standards with the current name as the fix", () => {
    const v = verdictFor(body("Earn Marriott Rewards points on every stay."), cyNov, "Marriott Rewards");
    expect(v).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE", ownerId: "own-brand" });
    expect(v.fix).toMatchObject({ kind: "replace", replacement: "Marriott Bonvoy", sourceIds: ["SRC-BR-RETIRED-NAMES"] });
  });
});

describe("environmental claims (FTC Green Guides, EU Directive 2024/825)", () => {
  it("a generic green claim needs substantiation in the US", () => {
    expect(verdictFor(body("Book an eco-friendly stay downtown."), cyNov, "eco-friendly")).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE", ownerId: "own-legal" });
  });

  it("a certification on file substantiates its own wording, at its own hotel", () => {
    expect(verdictFor(body("Our building is LEED Silver certified."), airportNov, "LEED")).toMatchObject({ result: "PASS" });
    expect(verdictFor(body("Our building is LEED Silver certified."), cyNov, "LEED")).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE" });
  });

  it("substantiation is dated: the renewable-electricity contract lapses at year end", () => {
    const wFooter = "W Riverton · 100 Harbor Street, Riverton\nTerms apply.\nUnsubscribe";
    const draft = body("The hotel runs on 100% renewable electricity.", wFooter);
    expect(verdictFor(draft, wNov, "renewable")).toMatchObject({ result: "PASS" });
    const jan: Campaign = { ...wNov, sendDate: "2027-01-05", bookingWindow: { start: "2027-01-05", end: "2027-01-25" }, stayWindow: { start: "2027-01-08", end: "2027-01-31" } };
    expect(verdictFor(draft, jan, "renewable")).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE" });
  });

  it("in the EU every environmental claim goes to Legal", () => {
    const eu = body("An eco-friendly city break.", "Courtyard Lisbon Sample · 12 Rua Exemplo, Lisbon\nTerms and conditions apply.\nUnsubscribe");
    expect(verdictFor(eu, lisbonDec, "eco-friendly")).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE" });
  });
});

describe("email-level checks (CAN-SPAM, ePrivacy, brand standard)", () => {
  it("a complete footer passes every email-level check", () => {
    const { emailChecks } = checkEmail(body("King rooms are $159 per night."), cyNov);
    expect(emailChecks.map((c) => [c.id, c.status, c.basis])).toEqual([
      ["unsubscribe", "pass", "legal"],
      ["footer", "pass", "legal"],
      ["terms", "pass", "brand"],
    ]);
    expect(emailChecks[0].sourceIds).toEqual(["SRC-LEG-US-CANSPAM"]);
  });

  it("no opt-out link fails the region's legal rule and blocks approval; no override can waive it", () => {
    const { verdicts, emailChecks } = checkEmail(body("King rooms are $159 per night.", "Courtyard Riverton Downtown · 250 Market Avenue, Riverton\nTerms apply."), cyNov);
    const optOut = emailChecks.find((c) => c.id === "unsubscribe")!;
    expect(optOut).toMatchObject({ status: "fail", basis: "legal", ownerId: "own-legal" });
    expect(verdicts.every((v) => v.result === "PASS")).toBe(true);
    const gate = approvalGate(verdicts, null, emailChecks);
    expect(gate).toMatchObject({ ok: false, unresolved: 1 });
    expect(!gate.ok && gate.error).toMatch(/required email element/);
    // Override policy: a legally required element is fixed in the copy, never approved around (DECISIONS.md).
    const overridden = approvalGate(verdicts, "Footer is added by the email platform on send.", emailChecks);
    expect(overridden).toMatchObject({ ok: false, unresolved: 1 });
    expect(!overridden.ok && overridden.error).toMatch(/can't be overridden/);
    expect(brandFidelity(verdicts, 4, 1)).toMatchObject({ factual: { ok: true, unverified: 0 }, compliance: { ok: false, issues: 1 }, onBrand: false });
  });

  it("the EU rule set cites the ePrivacy Directive", () => {
    const { emailChecks } = checkEmail(body("Rooms from €129 per night.", "Courtyard Lisbon Sample · 12 Rua Exemplo, Lisbon\nTerms and conditions apply."), lisbonDec);
    expect(emailChecks.find((c) => c.id === "unsubscribe")).toMatchObject({ status: "fail", sourceIds: ["SRC-LEG-EU-EPRIVACY"] });
  });
});

describe("optional fees", () => {
  it("a short fee name (pet fee) still finds its source", () => {
    const wFooter = "W Riverton · 100 Harbor Street, Riverton\nTerms apply.\nUnsubscribe";
    expect(verdictFor(body("Bring your dog: a $150 pet fee applies per stay.", wFooter), wNov, "$150")).toMatchObject({ result: "PASS" });
  });
});
