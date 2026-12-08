import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { addDays } from "@/lib/dates";
import { staticRegistry } from "@/lib/domain/registry";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { extractClaims } from "@/lib/extract";
import { checkEmail } from "@/lib/pipeline";
import { SEND_HORIZON, sendDateBreakpoints, sendWindowReport } from "@/lib/temporal/send-window";
import { verifyClaims } from "@/lib/verify/verify";

const byId = (id: string) => scenarios.find((s) => s.id === id)!;
const report = (draft: EmailDraft, campaign: Campaign) => {
  const claims = extractClaims(draft, { registry: staticRegistry, campaign });
  return { claims, r: sendWindowReport(claims, campaign, staticRegistry) };
};

/** Every day in [start, end]. */
function days(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

describe("send-window analysis (verdicts across send dates)", () => {
  it("is exact: evaluating only publish-window breakpoints gives the same verdicts as a day-by-day sweep", () => {
    // Full daily sweep on three scenarios with different shapes (clean; opt-out; scheduled too early)…
    for (const id of ["w-holiday-clean", "cy-double-points-optout", "w-black-friday-early"]) {
      const s = byId(id);
      const { claims, r } = report(s.draft, s.campaign);
      for (const d of days(r.range.start, r.range.end)) {
        const seg = r.segments.find((x) => x.start <= d && d <= x.end)!;
        const vs = verifyClaims(claims, { ...s.campaign, sendDate: d }, staticRegistry);
        expect(vs.map((v) => `${v.result}/${v.reasonCode}`), `${id} on ${d}`).toEqual(seg.results.map((x, i) => `${x}/${seg.reasons[i]}`));
      }
    }
    // …and an invented email whose own deadline falls well before the booking window closes: on the day after "Book by
    // November 16" the deadline has passed, so the report must not call the email sendable after that day.
    const s = byId("w-holiday-clean");
    const early = { ...s.draft, body: s.draft.body.replace("Book by December 15.", "Book by November 16.") };
    expect(early.body).not.toBe(s.draft.body);
    const { claims, r } = report(early, s.campaign);
    expect(claims.some((c) => c.value.kind === "date_range" && c.value.end === "2026-11-16")).toBe(true);
    for (const d of days(r.range.start, r.range.end)) {
      const seg = r.segments.find((x) => x.start <= d && d <= x.end)!;
      const vs = verifyClaims(claims, { ...s.campaign, sendDate: d }, staticRegistry);
      expect(vs.map((v) => `${v.result}/${v.reasonCode}`), `early deadline on ${d}`).toEqual(seg.results.map((x, i) => `${x}/${seg.reasons[i]}`));
    }
    expect(r.window?.end).toBe("2026-11-16");
    expect(r.closes.some((c) => c.date === "2026-11-17" && c.to.reasonCode === "CONTRADICTS_SOURCE")).toBe(true);
  }, 60_000);

  it("is exact around every breakpoint of every demo scenario (the day before and the day of each change)", () => {
    for (const s of scenarios) {
      const { claims, r } = report(s.draft, s.campaign);
      const probes = sendDateBreakpoints(staticRegistry, r.range.start, r.range.end, claims).flatMap((d) => [addDays(d, -1), d]).filter((d) => d >= r.range.start);
      for (const d of probes) {
        const seg = r.segments.find((x) => x.start <= d && d <= x.end)!;
        const vs = verifyClaims(claims, { ...s.campaign, sendDate: d }, staticRegistry);
        expect(vs.map((v) => v.reasonCode), `${s.id} on ${d}`).toEqual(seg.reasons);
      }
    }
  }, 60_000);

  it("segments tile the range with no gaps or overlaps, and never run past the booking window", () => {
    for (const s of scenarios) {
      const { r } = report(s.draft, s.campaign);
      expect(r.segments[0].start).toBe(r.range.start);
      expect(r.segments.at(-1)!.end).toBe(r.range.end);
      r.segments.slice(1).forEach((seg, i) => expect(seg.start).toBe(addDays(r.segments[i].end, 1)));
      expect(r.range.end <= s.campaign.bookingWindow.end).toBe(true);
      expect(r.range.start).toBe(addDays(s.campaign.sendDate, -SEND_HORIZON.before));
      // The planned date's verdicts are exactly what a normal check returns.
      const planned = r.segments.find((x) => x.start <= r.planned && r.planned <= x.end)!;
      expect(planned.reasons).toEqual(checkEmail(s.draft, s.campaign).verdicts.map((v) => v.reasonCode));
    }
  });

  it("a clean email reports the window around its planned date, opened by the source whose publish window starts it", () => {
    const s = byId("w-holiday-clean");
    const { r } = report(s.draft, s.campaign);
    expect(r.cleanOnPlanned).toBe(true);
    expect(r.persistent).toEqual([]);
    expect(r.window).not.toBeNull();
    expect(r.window!.start <= r.planned && r.planned <= r.window!.end).toBe(true);
    // It runs to the end of the booking window: nothing closes it earlier.
    expect(r.window!.end).toBe(s.campaign.bookingWindow.end);
    expect(r.rangeEnd).toBe("booking_window");
    expect(r.closes).toEqual([]);
    // The opening date is the publish start of a source the opening claims cite.
    expect(r.opens.length).toBeGreaterThan(0);
    for (const c of r.opens) {
      expect(c.date).toBe(r.window!.start);
      expect(c.to.result).toBe("PASS");
      expect(c.source?.edge).toBe("opens");
      expect(staticRegistry.sources.find((x) => x.id === c.source!.id)!.publishWindow.start).toBe(r.window!.start);
    }
  });

  it("an email scheduled before its offer may be published: not sendable on the planned date, sendable in the offer's publish window", () => {
    const s = byId("w-black-friday-early");
    const { r } = report(s.draft, s.campaign);
    expect(r.cleanOnPlanned).toBe(false);
    expect(r.window).toBeNull();
    expect(r.persistent).toEqual([]);
    const offer = staticRegistry.sources.find((x) => x.claimType === "offer" && s.draft.body.includes(x.matchTerms[0] ?? "\u0000"))!;
    expect(r.nearest).toEqual({ start: offer.publishWindow.start, end: s.campaign.bookingWindow.end });
    // Moving the send date into that window makes every claim pass.
    const moved = { ...s.campaign, sendDate: r.nearest!.start };
    expect(checkEmail(s.draft, moved).verdicts.filter((v) => v.result !== "PASS")).toEqual([]);
  });

  it("problems that no send date fixes are reported as persistent, and the window is computed over the time-sensitive claims", () => {
    const s = byId("w-destination-fee");
    const { r } = report(s.draft, s.campaign);
    expect(r.persistent.length).toBeGreaterThan(0);
    expect(r.persistent.every((p) => p.reasonCode === "FEE_DISCLOSURE")).toBe(true);
    expect(r.window).not.toBeNull();
    // A draft source can't be fixed by timing either: the December rate stays NOT_YET_VALID on every date.
    const dec = byId("cy-december-rates");
    expect(report(dec.draft, dec.campaign).r.persistent.map((p) => p.reasonCode)).toEqual(["NOT_YET_VALID", "NOT_YET_VALID"]);
  });

  it("with no claims there is nothing time-bound: the whole range works", () => {
    const s = byId("w-holiday-clean");
    const r = sendWindowReport([], s.campaign, staticRegistry);
    expect(r.window).toEqual(r.range);
    expect(r.segments).toHaveLength(1);
    expect(r.persistent).toEqual([]);
  });

  it("the horizon caps the range when the booking window runs longer", () => {
    const s = byId("w-holiday-clean");
    const long = { ...s.campaign, bookingWindow: { start: s.campaign.bookingWindow.start, end: "2027-12-31" } };
    const r = sendWindowReport([], long, staticRegistry);
    expect(r.range.end).toBe(addDays(s.campaign.sendDate, SEND_HORIZON.after));
    expect(r.rangeEnd).toBe("horizon");
  });
});
