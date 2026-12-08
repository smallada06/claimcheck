import { describe, expect, it } from "vitest";
import type { Campaign } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";
import { findDetails, parseSchedule } from "@/lib/extract/details";
import { cyNov, lisbonDec, wNov } from "../helpers";

/*
 * Unverified detail beside a claim: schedules, universal and exclusive wording, inclusions and bare quantities that sit
 * next to a checked claim are judged against the sources that claim matched. Fresh sentences, none from the corpus.
 */

const airportNov: Campaign = { ...cyNov, propertyId: "courtyard-riverton-airport" };

function check(body: string, campaign: Campaign) {
  const { claims, verdicts } = checkEmail({ subject: "Hello", preheader: "Your stay", body }, campaign);
  return claims
    .map((c, i) => ({ text: c.text, detail: c.value.kind === "feature" ? c.value.detail : undefined, result: verdicts[i].result, reason: verdicts[i].reasonCode, fix: verdicts[i].fix.kind, explanation: verdicts[i].explanation }))
    .filter((_, i) => claims[i].part === "body");
}
const details = (body: string, campaign: Campaign) => check(body, campaign).filter((r) => r.detail);
const verdictOf = (body: string, campaign: Campaign, text: string) => check(body, campaign).find((r) => r.text === text);

describe("schedules and hours", () => {
  it("hours the fact sheet does not state go to a person", () => {
    const r = check("Our heated rooftop pool stays open until 2 am.", wNov);
    expect(r.find((x) => x.text.includes("rooftop pool"))?.result).toBe("PASS");
    expect(r.find((x) => x.detail === "schedule")).toMatchObject({ text: "until 2 am", result: "CLARIFY", reason: "NO_SOURCE" });
    expect(r.find((x) => x.detail)?.explanation).toMatch(/no approved source behind it states this detail/);
  });

  it("days and times the source states stay PASS", () => {
    const r = details("Catch the live DJ in the lounge from 9 pm on Fridays.", wNov);
    expect(r.map((x) => [x.text, x.result])).toEqual([
      ["from 9 pm", "PASS"],
      ["on Fridays", "PASS"],
    ]);
  });

  it("days outside the source's schedule contradict it", () => {
    expect(details("Live DJ sets on Mondays and Tuesdays.", wNov).map((x) => x.reason)).toEqual(["CONTRADICTS_SOURCE", "CONTRADICTS_SOURCE"]);
    expect(details("Enjoy a live DJ set seven days a week.", wNov)[0]).toMatchObject({ result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
  });

  it("around-the-clock wording against stated opening hours is a contradiction; matching hours pass", () => {
    expect(details("The indoor pool is open around the clock.", airportNov)[0]).toMatchObject({ result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
    expect(details("The indoor pool is open 6 am to 10 pm.", airportNov)[0]).toMatchObject({ result: "PASS" });
    expect(details("Our fitness center is open 24/7.", lisbonDec)[0]).toMatchObject({ result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
    // Daily hours with no days named hold every day.
    expect(details("The indoor pool is open daily.", airportNov)[0]).toMatchObject({ result: "PASS" });
  });

  it("an interval is compared with the source's interval", () => {
    expect(details("The airport shuttle departs every 15 minutes.", airportNov)[0]).toMatchObject({ result: "ESCALATE", reason: "CONTRADICTS_SOURCE" });
    expect(details("The airport shuttle departs every half hour.", airportNov)[0]).toMatchObject({ result: "PASS" });
  });

  it("the fact sheet's own wording accounts for the detail", () => {
    expect(details("Work out any time at our 24-hour fitness center.", cyNov).find((x) => x.text === "24-hour")).toMatchObject({ result: "PASS" });
  });

  it("a sentence that continues the one before it is read against that sentence's claims", () => {
    const body = "Our complimentary shuttle runs to the terminal. It leaves every 30 minutes. It even runs all night.";
    expect(details(body, airportNov).map((x) => [x.text, x.result])).toEqual([
      ["every 30 minutes", "PASS"],
      ["all night", "ESCALATE"],
    ]);
  });

  it("a moment and a single day of the trip are not schedules", () => {
    expect(findDetails("Toast with champagne at midnight, then spend Sunday at the spa.")).toEqual([]);
    expect(findDetails("We close at midnight.").map((d) => d.kind)).toEqual(["schedule"]);
  });

  it("parses ranges, 24-hour clocks and implied am/pm", () => {
    const s = parseSchedule("Open Tuesday–Thursday, 5 to 7 pm; gym 06:30–22:00");
    expect([...s.days].sort()).toEqual([2, 3, 4]);
    expect(s.times).toEqual(expect.arrayContaining([17 * 60, 19 * 60, 6 * 60 + 30, 22 * 60]));
  });
});

describe("universal and exclusive wording", () => {
  it("exclusivity next to a passing amenity is flagged", () => {
    const r = check("Ours is the only full-service spa downtown.", wNov);
    expect(r.find((x) => x.text === "spa")?.result).toBe("PASS");
    expect(r.find((x) => x.detail === "universal")).toMatchObject({ text: "the only", result: "CLARIFY", reason: "NO_SOURCE" });
  });

  it("always and never next to a passing claim are flagged", () => {
    expect(details("Wi-Fi here is always complimentary.", cyNov).map((x) => x.text)).toEqual(["always"]);
    expect(details("You never pay for Wi-Fi at our hotel.", cyNov).map((x) => [x.text, x.result])).toEqual([["never", "CLARIFY"]]);
    expect(findDetails("Booking has never been easier.")).toEqual([]);
  });

  it("widening an offer to every booking is flagged", () => {
    expect(details("Holiday Weekend Takeover: 20% off, and it applies on top of all other promotions.", wHolidayLike()).map((x) => [x.text, x.result])).toEqual([
      ["on top of all other promotions", "CLARIFY"],
    ]);
  });

  it("a hotel-wide fact holds for every room and guest", () => {
    expect(details("Complimentary Wi-Fi reaches every guest room.", cyNov)).toMatchObject([{ text: "every guest room", result: "PASS" }]);
  });
});

describe("inclusions", () => {
  it("what comes with a claim is flagged unless it is a claim itself", () => {
    expect(details("Your spa visit comes with a silk robe to keep.", wNov)).toMatchObject([{ text: "comes with a silk robe to keep", detail: "inclusion", result: "CLARIFY" }]);
    expect(details("Your room comes with complimentary Wi-Fi.", cyNov)).toEqual([]);
  });
});

describe("bare quantities", () => {
  it("a count the source states passes; another count is flagged", () => {
    expect(details("Our three meeting rooms seat up to 60 guests.", cyNov).map((x) => [x.text, x.result])).toEqual([
      ["three", "PASS"],
      ["60 guests", "PASS"],
    ]);
    expect(details("Our five meeting rooms seat up to 200 guests.", cyNov).map((x) => [x.text, x.result])).toEqual([
      ["five", "CLARIFY"],
      ["200 guests", "CLARIFY"],
    ]);
  });

  it("a number in a room-type name is not a count, and a compound adjective is not one either", () => {
    expect(details("Two Queens rooms are $169 per night.", cyNov)).toEqual([]);
    expect(findDetails("Four-legged friends are welcome.")).toEqual([]);
  });
});

describe("what stays ignored, and fixes", () => {
  it("footer lines and standard qualifiers are not examined", () => {
    expect(details("Our rooftop pool is open 24 hours a day. You are receiving this email because you joined.", wNov)).toHaveLength(1);
    expect(details("You are receiving this because our rooftop pool is open 24 hours a day.", wNov)).toEqual([]);
  });

  it("no fallback copy is offered over a sentence whose claims pass", () => {
    for (const r of details("Our heated rooftop pool stays open until 2 am.", wNov)) expect(r.fix).not.toBe("replace_sentence");
  });
});

describe("prices that state the mandatory fee themselves", () => {
  it("a price written as the room rate plus the fee is disclosed", () => {
    expect(verdictOf("Wonderful King: $324 per night, that is the $289 room plus the $35 destination fee.", wNov, "$289")?.reason).toBe("VERIFIED");
    expect(verdictOf("Wonderful King: $324 per night, that is the $289 room plus the $35 destination fee.", wNov, "$324 per night")?.reason).toBe("VERIFIED");
  });

  it("a total that includes the named fee amount is disclosed", () => {
    expect(verdictOf("Wonderful King rooms run $324 nightly including the $35 destination fee.", wNov, "$324 nightly")?.reason).toBe("VERIFIED");
  });

  it("a bare price is still escalated", () => {
    expect(verdictOf("Wonderful King rooms are $289 a night.", wNov, "$289 a night")?.reason).toBe("FEE_DISCLOSURE");
  });
});

function wHolidayLike(): Campaign {
  return { ...wNov, sendDate: "2026-11-10", bookingWindow: { start: "2026-11-10", end: "2026-12-15" }, stayWindow: { start: "2026-12-18", end: "2027-01-03" } };
}
