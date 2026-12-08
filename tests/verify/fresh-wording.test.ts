import { describe, expect, it } from "vitest";
import type { Campaign } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";
import { findDates } from "@/lib/extract/dates";
import { extractMoney, extractMultipliers } from "@/lib/extract/families";
import { splitSentences } from "@/lib/extract/text";
import { cyNov, lisbonDec, wNov } from "../helpers";

/*
 * Copywriter wording the rules used to misread (false alarms on true claims, and passes on wrong ones), one block per
 * mechanism. Every sentence here is invented for the test; none comes from a corpus email.
 */

const wNovAll: Campaign = { ...wNov, audienceSegment: { kind: "all_guests" } };
const wJanGold: Campaign = {
  ...wNov,
  audienceSegment: { kind: "min_tier", minTier: "Gold" },
  sendDate: "2026-12-03",
  bookingWindow: { start: "2026-12-03", end: "2027-01-25" },
  stayWindow: { start: "2027-01-12", end: "2027-01-30" },
};
const wNye: Campaign = {
  ...wNovAll,
  sendDate: "2026-11-20",
  bookingWindow: { start: "2026-11-20", end: "2026-12-28" },
  stayWindow: { start: "2026-12-30", end: "2027-01-01" },
};
const cyNovAll: Campaign = { ...cyNov, audienceSegment: { kind: "all_guests" } };
const cyHoliday: Campaign = {
  ...cyNovAll,
  sendDate: "2026-11-24",
  bookingWindow: { start: "2026-11-24", end: "2026-12-14" },
  stayWindow: { start: "2026-12-18", end: "2026-12-20" },
};
const airport: Campaign = { ...cyNovAll, propertyId: "courtyard-riverton-airport" };
const airportWinter: Campaign = {
  ...airport,
  sendDate: "2026-11-18",
  bookingWindow: { start: "2026-11-18", end: "2026-11-28" },
  stayWindow: { start: "2026-11-21", end: "2026-12-30" },
};
const airportJan = (minTier: "Gold" | "Platinum"): Campaign => ({
  ...airport,
  audienceSegment: { kind: "min_tier", minTier },
  sendDate: "2026-11-26",
  bookingWindow: { start: "2026-11-26", end: "2027-01-14" },
  stayWindow: { start: "2027-01-05", end: "2027-01-30" },
});
const lisbonAll: Campaign = { ...lisbonDec, audienceSegment: { kind: "all_guests" } };

function check(body: string, campaign: Campaign) {
  const { claims, verdicts } = checkEmail({ subject: "Hello", preheader: "Your stay", body }, campaign);
  return claims
    .map((c, i) => ({ part: c.part, text: c.text, type: c.claimType, value: c.value, result: verdicts[i].result, reason: verdicts[i].reasonCode, sources: verdicts[i].matchedSourceIds }))
    .filter((r) => r.part === "body");
}
const find = (body: string, campaign: Campaign, piece: string) => check(body, campaign).find((r) => r.text.includes(piece));

describe("elite earning bonus wording", () => {
  it('"N% bonus on (your) base points" is the elite earning bonus, not a member discount', () => {
    expect(find("As a Gold Elite member you also earn a 25% bonus on your base points.", wJanGold, "25%")).toMatchObject({ result: "PASS", type: "loyalty_perk" });
    expect(find("Gold Elite members pick up a 40% bonus on base points.", wJanGold, "40%")).toMatchObject({ result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
  });

  it('the verb form "doubles / triples your points" is a multiplier', () => {
    const [m] = extractMultipliers("Register once and each stay quadruples your base points.");
    expect(m.value).toMatchObject({ kind: "multiplier", value: 4 });
    expect(find("Sign up for Winter Double Up and each stay triples the points you earn.", wJanGold, "triples")).toMatchObject({ result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
  });
});

describe("optional charges", () => {
  it("parking priced after a location or with costs/runs is a parking fee, not a room rate", () => {
    expect(find("Parking at the garage runs $18 a night.", cyNovAll, "$18")).toMatchObject({ type: "fee", result: "PASS" });
    const wrong = find("Self-parking in the garage costs $25 a night.", cyNovAll, "$25");
    expect(wrong).toMatchObject({ type: "fee", result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
    expect(wrong?.sources).toContain("SRC-FEE-CYR-PARK");
  });

  it("the hotel's fact sheet prices an optional charge that has no fee record", () => {
    expect(find("Parking costs €15 per night for guests with a car.", lisbonAll, "€15")).toMatchObject({ type: "fee", result: "PASS", sources: ["SRC-FACT-CYL"] });
    expect(find("Parking costs €22 per night.", lisbonAll, "€22")).toMatchObject({ type: "fee", result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
  });

  it("a bare fee takes what it is for from its sentence", () => {
    expect(find("Your dog is welcome too, for a $150 fee per stay.", wNovAll, "$150")).toMatchObject({ result: "PASS", sources: ["SRC-FEE-WRV-PET"] });
    expect(find("Your dog is welcome too, for a $90 fee per stay.", wNovAll, "$90")).toMatchObject({ result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
  });

  it("a per-night fee stated as the total over the stay's nights matches", () => {
    const r = check("New Year's Eve Rooftop Package: $869 for the two nights with the $70 in destination fees counted.", wNye);
    expect(r.find((x) => x.text.startsWith("$869"))).toMatchObject({ result: "PASS", value: { qualifier: "total" } });
    expect(r.find((x) => x.text.startsWith("$70"))).toMatchObject({ type: "fee", result: "PASS" });
  });
});

describe("partner copy, stay days and room types", () => {
  it("approved partner copy still matches with an article or a linking verb added", () => {
    expect(find("In every bathroom, the bath amenities are by Maison Verde.", wNovAll, "Maison Verde")).toMatchObject({ result: "PASS" });
  });

  it('"any night from X through Y" is bounded by the named days', () => {
    expect(find("Work Week Ready takes 15% off any night from Monday through Thursday.", cyNovAll, "any night")).toMatchObject({ value: { days: ["mon", "tue", "wed", "thu"] }, result: "PASS" });
    expect(find("Work Week Ready takes 15% off any night from Thursday to Saturday.", cyNovAll, "any night")).toMatchObject({ result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
  });

  it('a price "for" a room type named after it is that room type\'s price', () => {
    expect(find("This month: $159 a night for a King, $169 for Two Queens.", cyNovAll, "$169")).toMatchObject({ value: { roomType: "two queens" }, result: "PASS" });
  });

  it('"for both nights" is a two-night price', () => {
    const [m] = extractMoney("Two nights by the river cost €300 for both nights.", splitSentences("Two nights by the river cost €300 for both nights."));
    expect(m.value).toMatchObject({ per: "stay", nights: 2 });
  });
});

describe("details and eligibility", () => {
  it("a detail stated only by a tier-limited benefit is held to that benefit's audience", () => {
    expect(find("Late checkout until 4 pm, subject to availability.", wNovAll, "4 pm")).toMatchObject({ result: "ESCALATE", reason: "AUDIENCE_NOT_ELIGIBLE" });
    expect(find("Platinum Elite members can keep the room until 4 pm with late checkout, subject to availability.", wNovAll, "4 pm")).toMatchObject({ result: "PASS" });
  });

  it('"X covers breakfast" promises it free, so the benefit\'s tier is checked', () => {
    expect(find("Gold Elite status covers your breakfast every morning.", airportJan("Gold"), "breakfast")).toMatchObject({ result: "ESCALATE", reason: "AUDIENCE_NOT_ELIGIBLE" });
    expect(find("Platinum Elite status covers your breakfast every morning.", airportJan("Platinum"), "breakfast")).toMatchObject({ result: "PASS" });
  });

  it("a plural feature name is the feature, so its schedule is read against the fact sheet", () => {
    const r = check("DJs play the lounge on Fridays.", wNovAll);
    expect(r.find((x) => x.text === "DJs")).toMatchObject({ result: "PASS" });
    expect(r.find((x) => x.text === "on Fridays")).toMatchObject({ result: "PASS" });
  });

  it('"X comes with it" adds no inclusion beyond the checked X', () => {
    const r = check("Book the New Year's Eve Rooftop Package and the champagne comes with it.", wNye);
    expect(r.some((x) => x.text.includes("comes with"))).toBe(false);
    expect(r.find((x) => x.text.toLowerCase().includes("champagne"))).toMatchObject({ result: "PASS" });
  });
});

describe("names that are not claims", () => {
  it("the stay-three-pay-two mechanic in other word orders", () => {
    expect(find("Grab a complimentary third night with the Extended Stay Saver.", cyHoliday, "third night")).toMatchObject({ value: { kind: "mechanic" }, result: "PASS" });
    expect(find("With the Extended Stay Saver, book 3 nights and pay for 2.", cyHoliday, "pay for")).toMatchObject({ value: { kind: "mechanic" }, result: "PASS" });
  });

  it("the hotel's own amenity name is not a third-party mark", () => {
    const r = check("Skip the desk with Mobile Key on your phone.", cyNovAll);
    expect(r.some((x) => x.type === "partner_mark")).toBe(false);
    expect(r.find((x) => x.text === "Mobile Key")).toMatchObject({ result: "PASS" });
  });

  it('"free" meaning available after a pronoun promises nothing', () => {
    const r = check("Ask for a bigger room at check-in; if one is free, it's yours.", wNovAll);
    expect(r.filter((x) => x.result !== "PASS")).toEqual([]);
  });

  it("being steps from one of the hotel's own amenities is not a location claim", () => {
    const r = check("Order a cocktail steps from the heated rooftop pool.", wNovAll);
    expect(r.some((x) => x.value.kind === "location")).toBe(false);
  });
});

describe("locations", () => {
  it('"P is N minutes (away) on foot / by car" and "about a N-minute drive"', () => {
    expect(find("The convention center is about seven minutes on foot.", cyNovAll, "convention")).toMatchObject({ value: { kind: "location", mode: "walk", minutes: 7 }, result: "PASS" });
    expect(find("The convention center is just two minutes away on foot.", cyNovAll, "convention")).toMatchObject({ result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
    expect(find("The convention center is about a 22-minute drive.", airport, "convention")).toMatchObject({ result: "PASS" });
  });

  it('"centre" is "center", and the terminal is the airport', () => {
    expect(find("The city centre is twelve minutes on foot.", lisbonAll, "centre")).toMatchObject({ result: "PASS" });
    expect(find("The city centre is three minutes walking.", lisbonAll, "centre")).toMatchObject({ result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
    expect(find("The terminal is five minutes by car.", airport, "terminal")).toMatchObject({ result: "PASS" });
  });
});

describe("dates, prices and wording", () => {
  it("prices given month by month are each judged for their own month", () => {
    const both = "Kings are $134 a night in November. In December, Kings are $124 a night.";
    expect(find(both, airportWinter, "$124")).toMatchObject({ value: { stayMonth: 12 }, result: "PASS" });
    // A price that states its own month is judged for that month alone, even when no other month is priced; a price
    // with no stated period in the same campaign still leaves the later dates unpriced, so a person checks.
    expect(find("In December, Kings are $124 a night.", airportWinter, "$124")).toMatchObject({ value: { stayMonth: 12 }, result: "PASS" });
    expect(find("Kings are $124 a night.", airportWinter, "$124")).toMatchObject({ result: "CLARIFY", reason: "PARTIAL_COVERAGE" });
  });

  it('"available at no extra charge" makes the feature complimentary', () => {
    const r = check("Accessible rooms are available at no extra charge.", lisbonAll);
    expect(r.find((x) => x.text === "Accessible rooms")).toMatchObject({ value: { complimentary: true }, result: "PASS" });
    expect(r.filter((x) => x.result !== "PASS")).toEqual([]);
  });

  it('"X\'s on us" is "X is on us"', () => {
    expect(find("The valet's free for every hotel guest.", wNovAll, "valet")).toMatchObject({ value: { complimentary: true }, result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
  });

  it('"destination fee included" beside an all-in price restates that total', () => {
    const r = check("Wonderful King: $324 a night all in, destination fee included.", wNovAll);
    expect(r.filter((x) => x.result !== "PASS")).toEqual([]);
  });

  it("taxes said to be built into the price are an inclusive-tax claim", () => {
    expect(find("Taxes are built in, so the price you see is what you pay.", wNovAll, "built in")).toMatchObject({ value: { kind: "tax_statement", included: true }, result: "ESCALATE" });
  });

  it("a renovation dated last year or this year must match that year", () => {
    expect(find("Our guest rooms were renovated last year.", cyNovAll, "renovated")).toMatchObject({ value: { relativeYear: "last" }, result: "ESCALATE" });
    expect(find("Every suite was refurbished this year.", wNovAll, "refurbished")).toMatchObject({ result: "PASS" });
    // "Last spring" is the most recent spring: no year is implied.
    expect(find("Every suite was redone last spring.", wNovAll, "redone")).toMatchObject({ result: "PASS" });
  });

  it("an advance-purchase rule stated in weeks", () => {
    expect(find("With the Advance Purchase Saver, book two weeks ahead.", airportJan("Gold"), "weeks ahead")).toMatchObject({ value: { days: 14 }, result: "PASS" });
    expect(find("With the Advance Purchase Saver, book a week ahead.", airportJan("Gold"), "week ahead")).toMatchObject({ result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
  });

  it("a deadline followed by a colon is still a date; a clock time is not", () => {
    expect(findDates("Reserve by December 12: https://example.test/offer", "2026-11-01")).toMatchObject([{ endDate: "2026-12-12" }]);
    expect(findDates("Doors open by December 12:30", "2026-11-01")).toEqual([]);
  });
});
