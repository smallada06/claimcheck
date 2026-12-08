import { describe, expect, it } from "vitest";
import { extractPart } from "@/lib/extract";
import type { Claim } from "@/lib/domain/schemas";
import { verifyClaims } from "@/lib/verify/verify";
import { wHoliday } from "../helpers";

const ex = (text: string, safetyNet = true) => extractPart(text, "body", { campaign: wHoliday, safetyNet });
// Unverified-detail claims are proposals the verifier decides against matched sources (tests/verify/unverified-detail.test.ts).
const unreviewed = (claims: Claim[]) => claims.filter((c) => c.value.kind === "feature" && c.value.unreviewed && !c.value.detail);
const flagged = (text: string) => unreviewed(ex(text)).map((c) => c.text);

describe("safety net inside sentences that have claims (E8)", () => {
  it("free wording next to a checked claim is flagged on its own, and the checked claim stays", () => {
    const claims = ex("Kids eat free at the rooftop bar.");
    expect(unreviewed(claims).map((c) => c.text)).toEqual(["Kids eat free"]);
    expect(claims.map((c) => c.text)).toContain("rooftop bar");
  });

  it("a guarantee next to a checked perk is flagged", () => {
    expect(flagged("Late checkout is guaranteed for every guest.")).toEqual(["guaranteed for every guest"]);
  });

  it("a standard qualifier no longer shields the rest of its sentence", () => {
    expect(flagged("Rooms are $289 per night, and kids eat free, subject to availability.")).toEqual(["kids eat free"]);
    expect(flagged("Kids eat free this weekend, subject to availability.")).toEqual(["Kids eat free this weekend, subject to availability."]);
    expect(flagged("Rates and offers subject to availability. Terms apply.")).toEqual([]);
  });

  it("free wording is accounted for by a claim in its clause that already says what is free", () => {
    expect(flagged("With Park & Stay, parking is free when you stay two nights or more.")).toEqual([]);
    // A named offer whose approved terms include something (Park & Stay includes self-parking)…
    expect(flagged("Park & Stay guests park free on stays of 2+ nights.")).toEqual([]);
    // …but not one that only discounts (Work Week Ready includes nothing).
    expect(flagged("Work Week Ready guests eat free on weeknights.")).toEqual(["guests eat free on weeknights"]);
  });

  it("a guarantee in a clause the legal-rule detector already flagged is not flagged twice", () => {
    expect(flagged("Book with us and we guarantee nobody beats this rate.")).toEqual([]);
  });

  it("leaves superlatives to the legal-rule detector and 'our <facility>' to the claim-free check", () => {
    expect(flagged("Rooms are $289 per night, the best part of the trip.")).toEqual([]);
    expect(flagged("Breakfast is served on our terrace.")).toEqual([]);
  });

  it("'feel free' and 'free time' are not free wording, with or without a claim in the sentence (E8c)", () => {
    expect(flagged("Rooms are $289 per night, so feel free to bring friends.")).toEqual([]);
    expect(flagged("Feel free to reply with any questions.")).toEqual([]);
    expect(flagged("Spend your free time downtown.")).toEqual([]);
    expect(flagged("Rooms are $289 per night, so feel free to bring friends, and kids eat free.")).toEqual(["kids eat free"]);
  });

  it("still skips footer lines whole", () => {
    expect(flagged("Unsubscribe from these emails at any time, it's free.")).toEqual([]);
  });

  it("never overlaps another claim, and is off when the safety net is off (ablation)", () => {
    const text = "Rooms are $289 per night, and kids eat free. Late checkout is guaranteed for every guest. Kids eat free at the rooftop bar.";
    const claims = ex(text);
    for (const a of claims) for (const b of claims) if (a !== b) expect(a.start < b.end && b.start < a.end, `${a.text} / ${b.text}`).toBe(false);
    expect(unreviewed(ex(text, false))).toEqual([]);
  });

  it("is verified as CLARIFY / NO_SOURCE with its own explanation", () => {
    const claims = ex("Kids eat free at the rooftop bar.");
    const v = verifyClaims(claims, wHoliday);
    const i = claims.findIndex((c) => c.text === "Kids eat free");
    expect([v[i].result, v[i].reasonCode]).toEqual(["CLARIFY", "NO_SOURCE"]);
    expect(v[i].explanation).toMatch(/^Unreviewed wording: "Kids eat free"/);
  });
});
