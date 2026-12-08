import { describe, expect, it } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { extractClaims } from "@/lib/extract";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { cyNov, wNov, lisbonDec } from "../helpers";

const draft = (body: string, subject = "Special Rates"): EmailDraft => ({
  subject,
  preheader: "",
  body,
});

const cyaNov: Campaign = {
  brandId: "courtyard",
  propertyId: "courtyard-riverton-airport",
  region: "US",
  audience: "Airport travelers",
  offerIntent: "November stays",
  sendDate: "2026-10-20",
  bookingWindow: { start: "2026-10-20", end: "2026-11-20" },
  stayWindow: { start: "2026-11-01", end: "2026-11-30" },
};

describe("R6.3 Money roles extraction", () => {
  it("extracts savings cues as role savings and claimType offer", () => {
    const text = "Save $25 per night when you book. Take $15 off your stay, or get a $20 discount. Also save up to $50 on suites.";
    const claims = extractClaims({ subject: "Test", preheader: "", body: text }, { referenceDate: "2026-11-10" });

    const s25 = claims.find((c) => c.text.includes("$25"));
    expect(s25).toBeDefined();
    expect(s25?.claimType).toBe("offer");
    expect(s25?.value).toMatchObject({ kind: "money", amount: 25, role: "savings" });

    const s15 = claims.find((c) => c.text.includes("$15"));
    expect(s15?.claimType).toBe("offer");
    expect(s15?.value).toMatchObject({ kind: "money", amount: 15, role: "savings" });

    const s20 = claims.find((c) => c.text.includes("$20"));
    expect(s20?.claimType).toBe("offer");
    expect(s20?.value).toMatchObject({ kind: "money", amount: 20, role: "savings" });

    const s50 = claims.find((c) => c.text.includes("$50"));
    expect(s50?.claimType).toBe("offer");
    expect(s50?.value).toMatchObject({ kind: "money", amount: 50, role: "savings", upTo: true });
  });

  it("extracts reference prices with span including the cue word", () => {
    const text = "King rooms were $199, regularly $154, was $399, or ~~ $179 ~~.";
    const claims = extractClaims({ subject: "Test", preheader: "", body: text }, { referenceDate: "2026-11-10" });

    const were199 = claims.find((c) => c.text.includes("199"));
    expect(were199).toBeDefined();
    expect(were199?.claimType).toBe("rate");
    expect(were199?.text).toMatch(/^were\s+\$199/i);
    expect(were199?.value).toMatchObject({ kind: "money", amount: 199, role: "reference" });

    const reg154 = claims.find((c) => c.text.includes("154"));
    expect(reg154?.claimType).toBe("rate");
    expect(reg154?.text).toMatch(/^regularly\s+\$154/i);
    expect(reg154?.value).toMatchObject({ kind: "money", amount: 154, role: "reference" });

    const was399 = claims.find((c) => c.text.includes("399"));
    expect(was399?.claimType).toBe("rate");
    expect(was399?.text).toMatch(/^was\s+\$399/i);
    expect(was399?.value).toMatchObject({ kind: "money", amount: 399, role: "reference" });
  });

  it("extracts per-person amounts as role per_person and claimType offer", () => {
    const text = "Dinner is $95 per person, brunch is $45 per guest, or drinks at $25 a head.";
    const claims = extractClaims({ subject: "Test", preheader: "", body: text }, { referenceDate: "2026-11-10" });

    const pp95 = claims.find((c) => c.text.includes("$95"));
    expect(pp95).toBeDefined();
    expect(pp95?.claimType).toBe("offer");
    expect(pp95?.value).toMatchObject({ kind: "money", amount: 95, role: "per_person" });

    const pp45 = claims.find((c) => c.text.includes("$45"));
    expect(pp45?.value).toMatchObject({ kind: "money", amount: 45, role: "per_person" });
  });
});

describe("R6.3 Savings verification", () => {
  it("verifies exact, floored and rounded savings matching named offer and rate", () => {
    // Courtyard Riverton Downtown: King is $159. Work Week Ready saves 15% -> 159 * 0.15 = 23.85.
    // Floored is $23, rounded is $24, exact is $23.85.
    const emailExact = draft("Work Week Ready saves $23.85 per night on King rooms.");
    const rExact = checkEmail(emailExact, cyNov);
    const vExact = rExact.verdicts[rExact.claims.findIndex((c) => c.text.includes("$23.85"))];
    expect(vExact.result).toBe("PASS");

    const emailFloor = draft("Work Week Ready saves $23 off per night on King rooms.");
    const rFloor = checkEmail(emailFloor, cyNov);
    const vFloor = rFloor.verdicts[rFloor.claims.findIndex((c) => c.text.includes("$23"))];
    expect(vFloor.result).toBe("PASS");

    const emailRound = draft("Work Week Ready saves $24 off per night on King rooms.");
    const rRound = checkEmail(emailRound, cyNov);
    const vRound = rRound.verdicts[rRound.claims.findIndex((c) => c.text.includes("$24"))];
    expect(vRound.result).toBe("PASS");
  });

  it("matches upTo against the largest saving across room rates", () => {
    // Courtyard Riverton Downtown rates: King $159 (15%=23.85), Two Queens $169 (15%=25.35), King Suite $219 (15%=32.85).
    // Max saving is $32.85 (floored $32, rounded $33).
    const email = draft("Book Work Week Ready and save up to $32 per night.");
    const r = checkEmail(email, cyNov);
    const v = r.verdicts[r.claims.findIndex((c) => c.text.includes("$32"))];
    expect(v.result).toBe("PASS");
  });

  it("escalates named deal mismatch with a floored whole-dollar fix when claim has no cents", () => {
    const email = draft("Get $20 off per night when you book Work Week Ready.");
    const r = checkEmail(email, cyNov);
    const i = r.claims.findIndex((c) => c.text.includes("$20"));
    expect(r.verdicts[i].result).toBe("ESCALATE");
    expect(r.verdicts[i].reasonCode).toBe("CONTRADICTS_SOURCE");
    expect(r.verdicts[i].fix).toMatchObject({
      kind: "replace",
      replacement: "$23 off per night",
    });
  });

  it("returns CLARIFY NO_SOURCE for savings when no deal is named and no deal matches", () => {
    const email = draft("Save $110 a night when you stay this November.");
    const r = checkEmail(email, wNov);
    const i = r.claims.findIndex((c) => c.text.includes("$110"));
    expect(r.verdicts[i].result).toBe("CLARIFY");
    expect(r.verdicts[i].reasonCode).toBe("NO_SOURCE");
  });

  it("never triggers fee disclosure for savings claims", () => {
    // W Riverton has $35 destination fee. Savings amount must never trigger fee disclosure.
    const email = draft("Members save $28 per night when booking directly.");
    const r = checkEmail(email, { ...wNov, audienceSegment: { kind: "members" } });
    const i = r.claims.findIndex((c) => c.text.includes("$28"));
    expect(r.verdicts[i].reasonCode).not.toBe("FEE_DISCLOSURE");
  });
});

describe("R6.3 Former price legal verification", () => {
  it("passes substantiated reference price in the US", () => {
    // Courtyard Riverton Airport has SRC-LEG-SUBST-CYA-REFPRICE: King, USD 154.
    const email = draft("King rooms were regularly $154, now available for less.");
    const r = checkEmail(email, cyaNov);
    const i = r.claims.findIndex((c) => c.text.includes("154"));
    expect(r.verdicts[i].result).toBe("PASS");
    expect(r.verdicts[i].matchedSourceIds).toContain("SRC-LEG-SUBST-CYA-REFPRICE");
    expect(r.verdicts[i].authority.category).toBe("legal");
  });

  it("escalates unsubstantiated reference price in the US to Legal with remove_sentence fix", () => {
    // W Riverton has no reference price substantiation for $399
    const email = draft("Was $399, now just $289 per night — $324 total including the $35 destination fee.");
    const r = checkEmail(email, wNov);
    const i = r.claims.findIndex((c) => c.text.includes("399"));
    expect(r.verdicts[i].result).toBe("ESCALATE");
    expect(r.verdicts[i].reasonCode).toBe("LEGAL_RULE");
    expect(r.verdicts[i].ownerId).toBe("own-legal");
    expect(r.verdicts[i].fix.kind).toBe("remove_sentence");
  });

  it("escalates reference price in the EU due to mandatory Legal review requirement", () => {
    const email = draft("Lisbon rooms were €159, book now for less.");
    const r = checkEmail(email, lisbonDec);
    const i = r.claims.findIndex((c) => c.text.includes("159"));
    expect(r.verdicts[i].result).toBe("ESCALATE");
    expect(r.verdicts[i].reasonCode).toBe("LEGAL_RULE");
    expect(r.verdicts[i].ownerId).toBe("own-legal");
    expect(r.verdicts[i].fix.kind).toBe("remove_sentence");
  });
});

describe("R6.3 Per-person amounts verification", () => {
  it("treats per-person amounts as NO_SOURCE and never triggers fee disclosure", () => {
    const email = draft("Dinner at our signature restaurant is $95 per person.");
    const r = checkEmail(email, wNov);
    const i = r.claims.findIndex((c) => c.text.includes("$95"));
    expect(r.verdicts[i].result).toBe("CLARIFY");
    expect(r.verdicts[i].reasonCode).toBe("NO_SOURCE");
    expect(r.verdicts[i].reasonCode).not.toBe("FEE_DISCLOSURE");
  });
});

describe("R6.3 Four Nov 4 audit fix cases (regression tests)", () => {
  it("audit case 1: 'Get $20 off per night' fixes to approved discount, not a room rate", () => {
    const email = draft("Get $20 off per night when you book Work Week Ready.");
    const r = checkEmail(email, cyNov);
    const i = r.claims.findIndex((c) => c.text.includes("$20"));
    expect(r.verdicts[i].fix).toMatchObject({
      kind: "replace",
      replacement: "$23 off per night",
    });
    expect(r.verdicts[i].fix.description).toContain("Work Week Ready");
    expect(r.verdicts[i].fix.description).not.toContain("King room");
  });

  it("audit case 2: W Riverton 'Save $110 a night' does not produce rate fix '$324 per night total...'", () => {
    const email = draft("Save $110 a night when you book directly.");
    const r = checkEmail(email, wNov);
    const i = r.claims.findIndex((c) => c.text.includes("$110"));
    expect(r.verdicts[i].result).toBe("CLARIFY");
    expect(r.verdicts[i].reasonCode).toBe("NO_SOURCE");
    expect(r.verdicts[i].fix.kind).not.toBe("replace");
  });

  it("audit case 3: 'Was $399, now just $289…' fixes to remove_sentence, never 'Was $374…'", () => {
    const email = draft("Was $399, now just $289 per night — $324 per night total, including the $35 nightly destination fee.");
    const r = checkEmail(email, wNov);
    const i = r.claims.findIndex((c) => c.text.includes("399"));
    expect(r.verdicts[i].fix).toMatchObject({
      kind: "remove_sentence",
    });
    expect(r.verdicts[i].fix.description).not.toContain("$374");
  });

  it("audit case 4: 'Work Week Ready saves 15%: King rooms $159, now $129' fixes to discounted price $135", () => {
    const email = draft("Work Week Ready saves 15%: King rooms $159, now $129 per night.");
    const r = checkEmail(email, cyNov);
    const i = r.claims.findIndex((c) => c.text.includes("$129"));
    expect(r.verdicts[i].result).toBe("ESCALATE");
    expect(r.verdicts[i].reasonCode).toBe("CONTRADICTS_SOURCE");
    expect(r.verdicts[i].fix).toMatchObject({
      kind: "replace",
      replacement: "$135 per night",
    });
    expect(r.verdicts[i].fix.description).toContain("King");
    expect(r.verdicts[i].fix.description).toContain("Work Week Ready");
  });
});

describe("R6.3 Three Nov 4 audit false positives (regression tests)", () => {
  it("false positive 1: '$324 per night, all-in, including the destination fee' does not escalate FEE_DISCLOSURE", () => {
    const email = draft("Wonderful King rooms are $324 per night, all-in, including the destination fee.");
    const r = checkEmail(email, wNov);
    const i = r.claims.findIndex((c) => c.text.includes("$324"));
    expect(r.verdicts[i].result).toBe("PASS");
  });

  it("false positive 2: spaced em dash does not join prices into a range, and both pass", () => {
    const email = draft("Two nights in a Wonderful King: $578 — $648 total including the $35 nightly destination fee.");
    const r = checkEmail(email, wNov);
    // $578 is 2 nights * $289
    // $648 is $578 + 2 nights * $35 destination fee
    const c578 = r.claims.find((c) => c.text.includes("$578"));
    const c648 = r.claims.find((c) => c.text.includes("$648"));
    expect(c578).toBeDefined();
    expect(c648).toBeDefined();
    expect(c578?.value.kind).toBe("money");
    expect(c648?.value.kind).toBe("money");
    if (c578?.value.kind === "money") {
      expect(c578.value.range).toBeUndefined();
    }
    if (c648?.value.kind === "money") {
      expect(c648.value.range).toBeUndefined();
    }

    const v578 = r.verdicts[r.claims.indexOf(c578!)];
    const v648 = r.verdicts[r.claims.indexOf(c648!)];
    expect(v578.result).toBe("PASS");
    expect(v648.result).toBe("PASS");
  });

  it("false positive 3: '$95 per person' dinner is NO_SOURCE instead of room rate FEE_DISCLOSURE", () => {
    const email = draft("Dinner at our signature restaurant is $95 per person.");
    const r = checkEmail(email, wNov);
    const i = r.claims.findIndex((c) => c.text.includes("$95"));
    expect(r.verdicts[i].result).toBe("CLARIFY");
    expect(r.verdicts[i].reasonCode).toBe("NO_SOURCE");
    expect(r.verdicts[i].reasonCode).not.toBe("FEE_DISCLOSURE");
  });
});

describe("money roles — review additions (R6.3)", () => {
  const footer = "\n\nCourtyard Riverton Downtown · 250 Market Avenue, Riverton\nOffers subject to availability; terms and conditions apply.\nUnsubscribe";
  const verdictFor = (body: string, text: string) => {
    const r = checkEmail(draft(body + footer), cyNov);
    const i = r.claims.findIndex((c) => c.text.includes(text));
    expect(i, `claim containing "${text}"`).toBeGreaterThanOrEqual(0);
    return r.verdicts[i];
  };
  it("a former price equal to the current approved rate for that room is the regular price (US) and passes", () => {
    expect(verdictFor("Regularly $159, now $135 per night for King rooms with Work Week Ready.", "Regularly $159").result).toBe("PASS");
  });
  it("a former price for another room type is still unsubstantiated", () => {
    expect(verdictFor("Regularly $219, now just $159 per night for King rooms.", "Regularly $219")).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE" });
  });
  it("'off-peak' is not a discount", () => {
    const r = checkEmail(draft("King rooms are $159 off-peak." + footer), cyNov);
    const c = r.claims.find((x) => x.text.includes("$159"));
    expect(c?.value).toMatchObject({ kind: "money", role: "rate" });
  });
});
