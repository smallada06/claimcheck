import { describe, expect, it } from "vitest";
import { staticRegistry } from "@/lib/domain/registry";
import { FRESHNESS_META, freshnessReport, freshnessState, monthWindow, monthsFrom } from "@/lib/sme/freshness";

const w = (start: string, end: string) => ({ start, end });

describe("registry freshness as of a date", () => {
  it("classifies a record by status and publish window", () => {
    const asOf = "2026-10-23";
    expect(freshnessState({ status: "retired", publishWindow: w("2026-01-01", "2027-12-31") }, asOf, 30)).toBe("retired");
    expect(freshnessState({ status: "draft", publishWindow: w("2026-11-01", "2026-12-31") }, asOf, 30)).toBe("draft");
    expect(freshnessState({ status: "approved", publishWindow: w("2026-01-01", "2026-10-22") }, asOf, 30)).toBe("lapsed");
    expect(freshnessState({ status: "approved", publishWindow: w("2026-11-01", "2026-12-31") }, asOf, 30)).toBe("scheduled");
    expect(freshnessState({ status: "approved", publishWindow: w("2026-10-01", "2026-11-22") }, asOf, 30)).toBe("expiring");
    expect(freshnessState({ status: "approved", publishWindow: w("2026-10-01", "2026-11-23") }, asOf, 30)).toBe("live");
    // Windows are inclusive: the last day is still live.
    expect(freshnessState({ status: "approved", publishWindow: w("2026-10-01", asOf) }, asOf, 0)).toBe("expiring");
  });

  it("builds month windows across year ends and leap years", () => {
    expect(monthsFrom("2026-11-15", 4)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(monthsFrom("2026-11-15", 2, 1)).toEqual(["2026-12", "2027-01"]);
    expect(monthWindow("2028-02")).toEqual(w("2028-02-01", "2028-02-29"));
    expect(monthWindow("2026-12")).toEqual(w("2026-12-01", "2026-12-31"));
  });

  it("accounts for every source and sorts the attention list most urgent first", () => {
    const r = freshnessReport(staticRegistry, "2026-10-23");
    const { counts } = r;
    expect(counts.lapsed + counts.stale + counts.expiring + counts.draft + counts.scheduled + counts.live + counts.retired).toBe(counts.total);
    expect(counts.total).toBe(staticRegistry.sources.length);
    const ranks = r.attention.map((a) => FRESHNESS_META[a.state].rank);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
    expect(r.attention.every((a) => a.state === "lapsed" || a.state === "stale" || a.state === "expiring" || a.state === "draft")).toBe(true);
    expect(r.coverage).toHaveLength(staticRegistry.properties.length);
    expect(r.coverageMonths).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });

  it("moving the date forward turns expiring records into lapsed ones", () => {
    const now = freshnessReport(staticRegistry, "2026-10-23");
    const later = freshnessReport(staticRegistry, "2027-03-01");
    expect(later.counts.lapsed).toBeGreaterThan(now.counts.lapsed);
  });

  it("approving every draft removes every draft-only month from rate coverage", () => {
    const before = freshnessReport(staticRegistry, "2026-10-23");
    expect(before.coverage.some((row) => row.cells.some((c) => c.state === "draft_only"))).toBe(true);
    const approved = { ...staticRegistry, sources: staticRegistry.sources.map((s) => (s.status === "draft" ? { ...s, status: "approved" as const } : s)) };
    const after = freshnessReport(approved, "2026-10-23");
    expect(after.counts.draft).toBe(0);
    expect(after.coverage.some((row) => row.cells.some((c) => c.state === "draft_only"))).toBe(false);
  });
});
