import { describe, expect, it } from "vitest";
import { staticRegistry, getSource } from "@/lib/domain/registry";
import { assessSource } from "@/lib/scope/assess";
import { verifyClaims } from "@/lib/verify/verify";
import type { Campaign, DateWindow, Source } from "@/lib/domain/schemas";
import { claim, money } from "../helpers";

/**
 * Audit item 2: all three dates are checked independently — publish window vs send date, booking window vs the
 * campaign booking window, stay window vs the campaign stay window — with inclusive boundaries and partial overlaps.
 */
const W = (start: string, end: string): DateWindow => ({ start, end });
const campaign: Campaign = {
  brandId: "courtyard",
  propertyId: "courtyard-riverton-downtown",
  region: "US",
  audience: "test",
  offerIntent: "test",
  sendDate: "2026-11-10",
  bookingWindow: W("2026-11-10", "2026-11-20"),
  stayWindow: W("2026-12-01", "2026-12-10"),
};
const base = getSource("SRC-RATE-CYR-KING-2611")!;
const exact: Source = {
  ...base,
  publishWindow: W("2026-11-10", "2026-11-10"),
  bookingWindow: W("2026-11-10", "2026-11-20"),
  stayWindow: W("2026-12-01", "2026-12-10"),
};
const verdictWith = (s: Source) => verifyClaims([claim("$159 per night", "rate", money(159))], campaign, { ...staticRegistry, sources: [s] })[0];

describe("temporal authority — each date dimension on its own", () => {
  it("windows equal to the campaign dates (inclusive on both ends) are valid and PASS", () => {
    const a = assessSource(exact, campaign);
    expect([a.publish, a.booking, a.stay]).toEqual(["covers", "covers", "covers"]);
    expect(a.valid).toBe(true);
    expect(verdictWith(exact).result).toBe("PASS");
  });

  it("publish window: ending the day before the send date has ended → CLARIFY / EXPIRED", () => {
    const s = { ...exact, publishWindow: W("2026-10-01", "2026-11-09") };
    expect(assessSource(s, campaign).publish).toBe("ended");
    expect(verdictWith(s)).toMatchObject({ result: "CLARIFY", reasonCode: "EXPIRED" });
  });

  it("publish window: starting the day after the send date is not yet valid → CLARIFY / NOT_YET_VALID", () => {
    const s = { ...exact, publishWindow: W("2026-11-11", "2026-12-31") };
    expect(assessSource(s, campaign).publish).toBe("not_started");
    expect(verdictWith(s)).toMatchObject({ result: "CLARIFY", reasonCode: "NOT_YET_VALID" });
  });

  it("booking window: ending one day before the campaign booking window ends is partial → PARTIAL_COVERAGE", () => {
    const s = { ...exact, bookingWindow: W("2026-11-01", "2026-11-19") };
    const a = assessSource(s, campaign);
    expect(a.booking).toBe("partial");
    expect([a.publish, a.stay]).toEqual(["covers", "covers"]);
    expect(verdictWith(s)).toMatchObject({ result: "CLARIFY", reasonCode: "PARTIAL_COVERAGE" });
  });

  it("booking window: starting one day after the campaign booking window starts is partial", () => {
    const s = { ...exact, bookingWindow: W("2026-11-11", "2026-11-30") };
    expect(assessSource(s, campaign).booking).toBe("partial");
    expect(verdictWith(s).reasonCode).toBe("PARTIAL_COVERAGE");
  });

  it("stay window: starting one day after the campaign stays begin is partial → PARTIAL_COVERAGE", () => {
    const s = { ...exact, stayWindow: W("2026-12-02", "2026-12-31") };
    const a = assessSource(s, campaign);
    expect(a.stay).toBe("partial");
    expect([a.publish, a.booking]).toEqual(["covers", "covers"]);
    expect(verdictWith(s)).toMatchObject({ result: "CLARIFY", reasonCode: "PARTIAL_COVERAGE" });
  });

  it("stay window: ending before the campaign stays begin has ended → EXPIRED", () => {
    const s = { ...exact, stayWindow: W("2026-11-01", "2026-11-30") };
    expect(assessSource(s, campaign).stay).toBe("ended");
    expect(verdictWith(s).reasonCode).toBe("EXPIRED");
  });

  it("a source not bound to booking or stay dates is checked on the send date only", () => {
    const s = { ...exact, bookingWindow: undefined, stayWindow: undefined };
    const a = assessSource(s, campaign);
    expect([a.booking, a.stay]).toEqual(["unbound", "unbound"]);
    expect(a.valid).toBe(true);
  });

  it("the verdict's checks list one line per date dimension, each against the right campaign date", () => {
    const v = verdictWith({ ...exact, bookingWindow: W("2026-11-01", "2026-11-19") });
    const byId = Object.fromEntries(v.checks.map((c) => [c.id, c]));
    expect(byId.publish_window.status).toBe("pass");
    expect(byId.publish_window.detail).toContain("send Nov 10, 2026");
    expect(byId.booking_window.status).toBe("fail");
    expect(byId.booking_window.detail).toContain("booking Nov 10 – Nov 20, 2026");
    expect(byId.stay_window.status).toBe("pass");
    expect(byId.stay_window.detail).toContain("stay Dec 1 – Dec 10, 2026");
  });
});
