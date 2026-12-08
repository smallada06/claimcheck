import { describe, expect, it } from "vitest";
import { extractPart } from "@/lib/extract";
import { splitSentences } from "@/lib/extract/text";
import { findDates, inferYear } from "@/lib/extract/dates";
import type { Claim, NormalizedValue } from "@/lib/domain/schemas";
import { cyNov, wHoliday } from "../helpers";

const ex = (text: string) => extractPart(text, "body", { campaign: wHoliday });
const kinds = (claims: Claim[]) => claims.map((c) => c.value.kind);
const only = <K extends NormalizedValue["kind"]>(claims: Claim[], kind: K) =>
  claims.filter((c) => c.value.kind === kind).map((c) => ({ text: c.text, value: c.value as Extract<NormalizedValue, { kind: K }> }));

describe("sentences", () => {
  it("splits on sentence punctuation and newlines but not on abbreviations or decimals", () => {
    const s = splitSentences("Rooms are $12.50 incl. tax. Book now!\nSee you soon");
    expect(s.map((x) => x.text)).toEqual(["Rooms are $12.50 incl. tax.", "Book now!", "See you soon"]);
  });
});

describe("money family", () => {
  it("normalizes $, USD, € and word currencies", () => {
    const m = only(ex("Try $199, USD 210, €95, 175 dollars and 1,299 euros."), "money");
    expect(m.map((x) => [x.value.amount, x.value.currency])).toEqual([
      [199, "USD"], [210, "USD"], [95, "EUR"], [175, "USD"], [1299, "EUR"],
    ]);
  });

  it("detects per-night phrasing and extends the span", () => {
    const [a, b, c] = only(ex("Rooms at $199/night. Suites at $350 a night. Lofts at $420 nightly."), "money");
    expect(a.value.per).toBe("night");
    expect(a.text).toBe("$199/night");
    expect(b.text).toBe("$350 a night");
    expect(c.value.per).toBe("night");
  });

  it("detects 'from', 'total' and multi-night packages", () => {
    const m = only(ex("Rates from $180 per night. That's $215 per night all-in. The package is $640 for three nights."), "money");
    expect(m[0].value.qualifier).toBe("from");
    expect(m[1].value.qualifier).toBe("total");
    expect(m[2].value).toMatchObject({ role: "package", per: "stay", nights: 3 });
  });

  it("classifies fees and credits by the words after the amount", () => {
    const m = only(ex("A $40 resort fee applies. Enjoy a $30 daily dining credit. Valet parking is $60 per night."), "money");
    expect(m[0].value).toMatchObject({ role: "fee", amount: 40, feeName: "resort fee" });
    expect(m[0].text).toBe("$40 resort fee");
    expect(m[1].value).toMatchObject({ role: "credit", featureId: "dining_credit" });
    expect(m[2].value).toMatchObject({ role: "fee", feeName: "valet fee" });
  });

  it("does not treat times or counts as money", () => {
    expect(only(ex("Open 5–7 pm for up to 60 guests, 24 hours a day."), "money")).toHaveLength(0);
  });
});

describe("percent, multiplier, points, mechanic, no-fee families", () => {
  it("percentages with member detection", () => {
    const p = only(ex("Take 30% off weekends. Members save 12 percent."), "percent");
    expect(p.map((x) => [x.value.value, x.value.member])).toEqual([[30, false], [12, true]]);
  });

  it("skips comparisons like '20% cheaper than'", () => {
    expect(only(ex("It's 20% cheaper than other sites."), "percent")).toHaveLength(0);
  });

  it("points multipliers in digits and words", () => {
    const m = only(ex("Earn 2X points or even quadruple points; 4x Bonvoy points on suites."), "multiplier");
    expect(m.map((x) => x.value.value)).toEqual([2, 4, 4]);
  });

  it("bonus points with thousands separators", () => {
    expect(only(ex("Get 2,500 bonus points per stay."), "points")[0].value.value).toBe(2500);
  });

  it("offer mechanics", () => {
    const m = only(ex("Your 3rd night free. Cocktails are 2-for-1. Stay 3, pay 2."), "mechanic");
    expect(m.map((x) => x.value.value)).toEqual(["third_night_free", "two_for_one", "third_night_free"]);
  });

  it("'no fee' statements", () => {
    const n = only(ex("No destination fee and no hidden fees."), "no_fee");
    expect(n.map((x) => x.value.feeName)).toEqual(["destination fee", "hidden fee"]);
  });
});

describe("dates family", () => {
  it("infers years relative to the reference date and rolls ranges into the next year", () => {
    expect(inferYear(1, 5, "2026-11-10")).toBe(2027);
    expect(inferYear(12, 5, "2026-11-10")).toBe(2026);
    const [h] = findDates("Valid Dec 20 – Jan 4 only.", "2026-11-10");
    expect([h.startDate, h.endDate]).toEqual(["2026-12-20", "2027-01-04"]);
  });

  it("parses day-first EU ranges and explicit years", () => {
    expect(findDates("Stays 3–9 February", "2026-11-10")[0]).toMatchObject({ startDate: "2027-02-03", endDate: "2027-02-09" });
    expect(findDates("From March 2, 2027 to March 5, 2027", "2026-11-10")[0]).toMatchObject({ startDate: "2027-03-02", endDate: "2027-03-05" });
  });

  it("end-only dates carry a booking or stay role from nearby words", () => {
    const d = only(ex("Reserve by Nov 30 for stays through Dec 22."), "date_range");
    expect(d.map((x) => [x.value.role, x.value.start, x.value.end])).toEqual([
      ["booking", null, "2026-11-30"],
      ["stay", null, "2026-12-22"],
    ]);
  });

  it("month stays and 'through <month>'", () => {
    const d = only(ex("February stays are popular; offer runs through March."), "date_range");
    expect(d[0].value).toMatchObject({ start: "2027-02-01", end: "2027-02-28", role: "stay" });
    expect(d[1].value).toMatchObject({ start: null, end: "2027-03-31" });
  });
});

describe("registry names, brand terms, features, restricted phrases", () => {
  it("offer names from the registry become offer references", () => {
    const refs = only(ex("Ask about Park and Stay or the Extended Stay Saver."), "offer_ref");
    expect(refs.map((r) => r.text)).toEqual(["Park and Stay", "Extended Stay Saver"]);
  });

  it("links a percentage to the offer named in the same sentence", () => {
    const claims = ex("Book the Extended Stay Saver and save 10% more. Separately, 5% off spa.");
    const [first, second] = claims.filter((c) => c.value.kind === "percent");
    expect(first.subjectRefs).toEqual(["SRC-OFF-CYR-3RD"]);
    expect(second.subjectRefs).toEqual([]);
  });

  it("brand-exclusive terms from both brands", () => {
    const t = only(ex("Your W Insider can book The Bistro."), "brand_term");
    expect(t.map((x) => x.value.term)).toEqual(["W Insider", "The Bistro"]);
  });

  it("amenities and perks, with complimentary cues", () => {
    const f = only(ex("Relax at the gym, then enjoy complimentary breakfast. Wi-Fi is included. Room service available."), "feature");
    expect(f.map((x) => [x.value.featureId, x.value.complimentary])).toEqual([
      ["fitness_center", false],
      ["breakfast", true],
      ["wifi", true],
      ["room_service", false],
    ]);
  });

  it("generic 'free X' for things outside the lexicon", () => {
    const f = only(ex("Plus a free souvenir tote bag and complimentary umbrella loans."), "feature");
    expect(f.map((x) => [x.value.featureId, x.value.name])).toEqual([
      [null, "souvenir tote bag"],
      [null, "umbrella loans"],
    ]);
  });

  it("restricted phrases by category", () => {
    const r = only(ex("Guaranteed lowest rates, the cheapest rooms around, and we beat any price."), "restricted_phrase");
    expect(r.map((x) => x.value.category)).toEqual(["guarantee", "superlative", "comparison"]);
  });

  it("overlaps resolve to the more specific claim", () => {
    const claims = extractPart("Try the Winter WET Deck Sessions by the pool.", "body", { campaign: cyNov });
    expect(kinds(claims)).toEqual(["offer_ref", "feature"]);
  });

  it("every claim's text equals its slice of the source text", () => {
    const text = "Holiday Weekend Takeover: 20% off, $299 per night, double points, free Wi-Fi. Book by Dec 15.";
    for (const c of extractPart(text, "body", { campaign: wHoliday })) expect(text.slice(c.start, c.end)).toBe(c.text);
  });
});
