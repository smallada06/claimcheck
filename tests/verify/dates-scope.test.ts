import { describe, expect, it } from "vitest";
import { coverage, formatWindow, pointCoverage, windowContains } from "@/lib/dates";
import { assessSource, selectSources } from "@/lib/scope/assess";
import { sources } from "@/data/sources";
import { cyDec, cyNov, lisbonDec, wHoliday, wNov } from "../helpers";

const W = (start: string, end: string) => ({ start, end });

describe("date windows (inclusive)", () => {
  it("covers when boundaries are equal", () => {
    expect(coverage(W("2026-11-01", "2026-11-30"), W("2026-11-01", "2026-11-30"))).toBe("covers");
  });
  it("a single-day window on the boundary is covered", () => {
    expect(pointCoverage(W("2026-11-01", "2026-11-30"), "2026-11-01")).toBe("covers");
    expect(pointCoverage(W("2026-11-01", "2026-11-30"), "2026-11-30")).toBe("covers");
  });
  it("one day past the end has ended; one day before the start has not started", () => {
    expect(pointCoverage(W("2026-11-01", "2026-11-30"), "2026-12-01")).toBe("ended");
    expect(pointCoverage(W("2026-11-01", "2026-11-30"), "2026-10-31")).toBe("not_started");
  });
  it("partial overlap at either end", () => {
    expect(coverage(W("2026-11-01", "2026-11-30"), W("2026-11-20", "2026-12-05"))).toBe("partial");
    expect(coverage(W("2026-11-01", "2026-11-30"), W("2026-10-25", "2026-11-05"))).toBe("partial");
  });
  it("campaign window wider than source on both sides is partial", () => {
    expect(coverage(W("2026-11-10", "2026-11-20"), W("2026-11-01", "2026-11-30"))).toBe("partial");
  });
  it("touching windows overlap by exactly one day", () => {
    expect(coverage(W("2026-11-01", "2026-11-30"), W("2026-11-30", "2026-12-10"))).toBe("partial");
  });
  it("absent source window is unbound", () => {
    expect(coverage(undefined, W("2026-11-01", "2026-11-30"))).toBe("unbound");
  });
  it("windowContains and formatting", () => {
    expect(windowContains(W("2026-12-18", "2027-01-03"), W("2026-12-18", "2027-01-03"))).toBe(true);
    expect(windowContains(W("2026-12-18", "2027-01-03"), W("2026-12-17", "2027-01-03"))).toBe(false);
    expect(formatWindow(W("2026-12-18", "2027-01-03"))).toBe("Dec 18, 2026 – Jan 3, 2027");
    expect(formatWindow(W("2026-11-01", "2026-11-30"))).toBe("Nov 1 – Nov 30, 2026");
  });
});

describe("source selection (step 2)", () => {
  const byId = (id: string) => sources.find((s) => s.id === id)!;

  it("includes the approved November rate for a W November campaign and excludes Courtyard rates", () => {
    const { included, excluded } = selectSources(wNov, sources);
    const ids = included.map((x) => x.source.id);
    expect(ids).toContain("SRC-RATE-WRV-STD-2611");
    expect(ids).not.toContain("SRC-RATE-CYR-KING-2611");
    expect(excluded.find((x) => x.source.id === "SRC-RATE-CYR-KING-2611")?.reasons).toContain("out_of_scope");
  });

  it("December draft rates are excluded as draft for a December campaign", () => {
    const { excluded } = selectSources(cyDec, sources);
    expect(excluded.find((x) => x.source.id === "SRC-RATE-CYR-KING-2612")?.reasons).toEqual(["draft"]);
  });

  it("November rates have ended for a December stay", () => {
    const a = assessSource(byId("SRC-RATE-CYR-KING-2611"), cyDec);
    expect(a.stay).toBe("ended");
    expect(a.expired).toBe(true);
    expect(a.valid).toBe(false);
  });

  it("retired sources are never included", () => {
    const { included } = selectSources(cyNov, sources);
    expect(included.some((x) => x.source.status !== "approved")).toBe(false);
    expect(included.map((x) => x.source.id)).not.toContain("SRC-OFF-CYR-FALL");
  });

  it("a future publish window makes an approved offer not yet valid", () => {
    const a = assessSource(byId("SRC-OFF-WRV-VALENTINE"), wHoliday);
    expect(a.approved).toBe(true);
    expect(a.publish).toBe("not_started");
    expect(a.notYetValid).toBe(true);
  });

  it("holiday offer covers the holiday campaign exactly (inclusive boundaries)", () => {
    expect(assessSource(byId("SRC-OFF-WRV-HOLIDAY"), wHoliday).valid).toBe(true);
  });

  it("region scoping: EU property gets EU rules, not US ones", () => {
    const ids = selectSources(lisbonDec, sources).included.map((x) => x.source.id);
    expect(ids).toContain("SRC-LEG-EU-UCPD");
    expect(ids).not.toContain("SRC-LEG-US-FTC-FEES");
    expect(ids).not.toContain("SRC-LEG-SUBST-BRG");
  });

  it("global loyalty perks apply to every brand and region", () => {
    for (const c of [wNov, cyNov, lisbonDec]) {
      expect(selectSources(c, sources).included.map((x) => x.source.id)).toContain("SRC-LOY-MEMBER-RATE");
    }
  });

  it("partial coverage is reported when the campaign stay window extends beyond the source", () => {
    const a = assessSource(byId("SRC-LOY-2X-HOLIDAY"), cyNov); // 2X starts Nov 15, campaign stays start Nov 2
    expect(a.stay).toBe("partial");
    expect(a.partial).toBe(true);
  });
});
