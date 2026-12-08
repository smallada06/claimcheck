import { describe, expect, it } from "vitest";
import { extractPart } from "@/lib/extract";
import { featureByHeadNoun } from "@/lib/extract/families";
import { verifyClaims } from "@/lib/verify/verify";
import { splitSentences } from "@/lib/extract/text";
import { features } from "@/data/features";
import type { Claim, NormalizedValue } from "@/lib/domain/schemas";
import { wHoliday } from "../helpers";

const ex = (text: string, campaign = wHoliday) => extractPart(text, "body", { campaign });
const only = <K extends NormalizedValue["kind"]>(claims: Claim[], kind: K) =>
  claims.filter((c) => c.value.kind === kind).map((c) => ({ text: c.text, value: c.value as Extract<NormalizedValue, { kind: K }> }));

describe("Holdout-B fixes: 'X is free' + head-noun feature matching", () => {
  it("'X is/are free' after a lexicon feature, with a qualified universal tail", () => {
    const f = only(ex("Need a lift? Our car service is free for all W guests."), "feature");
    expect(f[0].value).toMatchObject({ featureId: "airport_shuttle", complimentary: true, universal: true });
  });

  it("'X … is included' with modifiers between the feature and the cue", () => {
    const f = only(ex("A town car to and from the station is included."), "feature");
    expect(f[0].value).toMatchObject({ featureId: "airport_shuttle", complimentary: true });
  });

  it("'X is on us' for things outside the lexicon stays a generic (unsourced) free claim", () => {
    const f = only(ex("The minibar is on us."), "feature");
    expect(f).toHaveLength(1);
    expect(f[0].value).toMatchObject({ featureId: null, name: "minibar", complimentary: true });
  });

  it("does not treat taxes/fees 'included' as a perk", () => {
    expect(only(ex("Taxes are included."), "feature")).toHaveLength(0);
  });

  it("synonyms and head nouns map to the right feature", () => {
    expect(only(ex("Enjoy complimentary high-speed internet."), "feature")[0].value.featureId).toBe("wifi");
    expect(only(ex("Plus a complimentary drink on arrival."), "feature")[0].value.featureId).toBe("welcome_drink");
    expect(featureByHeadNoun("fiber internet", features)?.id).toBe("wifi");
    expect(featureByHeadNoun("craft cocktails", features)?.id).toBe("welcome_drink");
    expect(featureByHeadNoun("concierge service", features)).toBeUndefined();
  });
});

describe("Holdout-B fixes: superlative / comparison patterns and total-price cues", () => {
  const restricted = (t: string) => only(ex(t), "restricted_phrase").map((x) => x.value.category);
  it("price superlative + a few words + place", () => {
    expect(restricted("It's the cheapest suite package anywhere in Riverton.")).toContain("superlative");
    expect(restricted("The lowest-priced weekend escape in town.")).toContain("superlative");
  });
  it("-est adjective + venue + place", () => {
    expect(restricted("Dance on the coolest terrace bar in the city.")).toContain("superlative");
    expect(restricted("Every guest in the city loves it.")).toHaveLength(0);
  });
  it("beat / undercut / cheaper than + any|every|all + competitor", () => {
    expect(restricted("Our rooms undercut every booking website.")).toContain("comparison");
    expect(restricted("We beat all online travel agencies on price.")).toContain("comparison");
    expect(restricted("Rates run cheaper here than on Booking.com or any other travel site.")).toContain("comparison");
    expect(restricted("No other property downtown has better rates.")).toContain("comparison");
  });
  it("money-back guarantee phrasing", () => {
    expect(restricted("Love it or get your money back.")).toContain("guarantee");
  });
  it("'all-in at $X' / 'total for just $X' are totals; 'from just $X' is a from-price", () => {
    expect(only(ex("Two nights, all-in at $869."), "money")[0].value.qualifier).toBe("total");
    expect(only(ex("The total for just $499."), "money")[0].value.qualifier).toBe("total");
    expect(only(ex("Rooms from just $159 per night."), "money")[0].value.qualifier).toBe("from");
  });
});

describe("Holdout-B fixes: amenity synonyms and the unreviewed-sentence safety net", () => {
  it("hot tub / jacuzzi / whirlpool / sauna / steam room are amenities", () => {
    const ids = only(ex("Soak in the hot tub, the jacuzzi or the whirlpool, then hit the sauna and steam room."), "feature").map((x) => x.value.featureId);
    expect(ids).toEqual(["hot_tub", "hot_tub", "hot_tub", "sauna", "steam_room"]);
  });
  it("a claim-like sentence with no recognized claim becomes an unreviewed-sentence claim", () => {
    const f = only(ex("Our rooftop observatory is the talk of the town. Every stay is on us when it rains."), "feature");
    expect(f.filter((x) => x.value.unreviewed)).toHaveLength(1);
    expect(f.find((x) => x.value.unreviewed)!.text).toBe("Our rooftop observatory is the talk of the town.");
  });
  it("the safety net ignores plain sentences, sentences that already have a claim, and boilerplate", () => {
    const claims = ex("See you soon.\n\nRates and offers subject to availability. Terms apply.\n\nEnjoy complimentary Wi-Fi.");
    expect(only(claims, "feature").filter((x) => x.value.unreviewed)).toHaveLength(0);
  });
  it("unreviewed sentences are verified as CLARIFY / NO_SOURCE", () => {
    const claims = ex("Our observatory deck is open late.");
    const v = verifyClaims(claims, wHoliday);
    expect(v.map((x) => [x.result, x.reasonCode])).toEqual([["CLARIFY", "NO_SOURCE"]]);
    expect(v[0].explanation).toMatch(/^Unreviewed sentence/);
  });
  it("place-based superlatives need a real place phrase ('best seat in the house' is not one)", () => {
    expect(only(ex("Grab the best seat in the house."), "restricted_phrase")).toHaveLength(0);
  });
});

describe("Holdout-B fixes: abbreviated month names don't split sentences", () => {
  it("'Dec. 18 through Jan. 3' is one stay range", () => {
    const d = only(ex("Take one-fifth off your stay from Dec. 18 through Jan. 3.\n\nBook now."), "date_range");
    expect(d).toHaveLength(1);
    expect(d[0].value).toMatchObject({ start: "2026-12-18", end: "2027-01-03" });
  });
  it("a sentence that really ends after an abbreviation-like word still splits", () => {
    expect(splitSentences("We open in Dec. See you there.").length).toBe(2);
    expect(splitSentences("Suite No. 4 is ready. Enjoy.").length).toBe(2);
  });
});

describe("Holdout-B fixes: transport nouns", () => {
  it("a free shuttle is an airport shuttle only when it goes to/from an airport", () => {
    expect(only(ex("Ride our free shuttle to Metro City Airport."), "feature")[0].value.featureId).toBe("airport_shuttle");
    expect(only(ex("Ride our free shuttle to the stadium."), "feature")[0].value.featureId).toBeNull();
  });
});
