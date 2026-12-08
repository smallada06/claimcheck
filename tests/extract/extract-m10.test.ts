import { describe, expect, it } from "vitest";
import { extractPart } from "@/lib/extract";
import { wordsToNumber } from "@/lib/extract/families";
import { verifyClaims } from "@/lib/verify/verify";
import type { Claim, NormalizedValue } from "@/lib/domain/schemas";
import { cyNov, wHoliday } from "../helpers";

const ex = (text: string, campaign = wHoliday) => extractPart(text, "body", { campaign });
const only = <K extends NormalizedValue["kind"]>(claims: Claim[], kind: K) =>
  claims.filter((c) => c.value.kind === kind).map((c) => ({ text: c.text, value: c.value as Extract<NormalizedValue, { kind: K }> }));

describe("M10 generic extractor improvements", () => {
  it("spelled-out percentages", () => {
    expect(wordsToNumber("twenty-five")).toBe(25);
    expect(wordsToNumber("fifteen")).toBe(15);
    const p = only(ex("Take fifteen percent off, or forty per cent for members. Ten people came."), "percent");
    expect(p.map((x) => x.value.value)).toEqual([15, 40]);
  });

  it("amounts written with the euro sign after the number", () => {
    const m = only(ex("Rooms from 99€ per night."), "money");
    expect(m[0].value).toMatchObject({ amount: 99, currency: "EUR", per: "night", qualifier: "from" });
  });

  it("hyphenated per-night fees", () => {
    expect(only(ex("A $20 per-night resort fee is added."), "money")[0].value).toMatchObject({ role: "fee", feeName: "resort fee" });
  });

  it("'no … charge' statements need a fee type (so 'at no charge' is not one)", () => {
    expect(only(ex("There are no nightly destination charges."), "no_fee")).toHaveLength(1);
    expect(only(ex("Parking is available at no charge."), "no_fee")).toHaveLength(0);
  });

  it("'between X and Y' date ranges", () => {
    expect(only(ex("Valid for stays between March 3 and March 9."), "date_range")[0].value).toMatchObject({ start: "2027-03-03", end: "2027-03-09", role: "stay" });
  });

  it("more mechanic phrasings", () => {
    const m = only(ex("Two drinks for the price of one. Your third night costs nothing."), "mechanic");
    expect(m.map((x) => x.value.value)).toEqual(["two_for_one", "third_night_free"]);
  });

  it("more superlative and comparison phrasings", () => {
    const r = only(ex("You won't find a lower rate. Rates are lower than at other sites."), "restricted_phrase");
    expect(r.map((x) => x.value.category)).toEqual(["superlative", "comparison"]);
  });

  it("'free' followed by an adverb is not a perk", () => {
    expect(only(ex("Wi-Fi is free throughout the property."), "feature").map((x) => x.value.featureId)).toEqual(["wifi"]);
  });

  it("'for every guest' complimentary claims need a universal source, not an offer", () => {
    const claims = extractPart("Self-parking is complimentary for every guest.", "body", { campaign: cyNov });
    const f = only(claims, "feature")[0];
    expect(f.value).toMatchObject({ featureId: "self_parking", complimentary: true, universal: true });
    const [v] = verifyClaims(claims.filter((c) => c.value.kind === "feature"), cyNov);
    expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
  });
});
