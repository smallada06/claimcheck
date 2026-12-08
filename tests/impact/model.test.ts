import { describe, expect, it } from "vitest";
import type { EvalReport } from "@/lib/eval/harness";
import { computeImpact, DEFAULT_ASSUMPTIONS, measuredFromReport, type Assumptions, type MeasuredRouting } from "@/lib/impact/model";

// Invented counts, unrelated to any holdout.
const measured: MeasuredRouting = { emails: 10, claims: 200, flagged: 50, planted: 40, caught: 30, correct: 160, falseAlarms: 20 };
const assumptions: Assumptions = { emailsPerMonth: 200, manualMinutesPerClaim: 2, flaggedMinutesPerClaim: 1.5, passedMinutesPerClaim: 0.25, hourlyCost: 55 };

describe("computeImpact", () => {
  it("matches a hand-computed example", () => {
    const r = computeImpact(measured, assumptions);
    expect(r.claimsPerEmail).toBe(20);
    expect(r.flaggedShare.point).toBe(0.25);
    expect(r.manualMinutesPerEmail).toBe(40);
    // 20 × (0.25 × 1.5 + 0.75 × 0.25) = 11.25
    expect(r.assistedMinutesPerEmail.point).toBeCloseTo(11.25, 10);
    expect(r.savedMinutesPerEmail.point).toBeCloseTo(28.75, 10);
    // 28.75 × 200 / 60 hours, × 55 dollars
    expect(r.savedHoursPerMonth.point).toBeCloseTo(95.8333333, 6);
    expect(r.savedCostPerMonth.point).toBeCloseTo(5270.8333333, 5);
    expect(r.manualHoursPerMonth).toBeCloseTo(133.3333333, 6);
    expect(r.assistedCostPerMonth).toBeCloseTo((11.25 * 200 * 55) / 60, 6);
    // (2 − 0.75 × 0.25) / 0.25 = 7.25
    expect(r.breakEvenFlaggedMinutes).toBeCloseTo(7.25, 10);
    expect(r.catchRate.point).toBe(0.75);
    expect(r.missedPer100.point).toBeCloseTo(25, 10);
    expect(r.falseAlarmRate.point).toBe(0.125);
  });

  it("break-even flagged minutes give zero saving", () => {
    const be = computeImpact(measured, assumptions).breakEvenFlaggedMinutes!;
    const r = computeImpact(measured, { ...assumptions, flaggedMinutesPerClaim: be });
    expect(r.savedMinutesPerEmail.point).toBeCloseTo(0, 10);
    expect(r.savedCostPerMonth.point).toBeCloseTo(0, 8);
  });

  it("reports a negative saving when flagged claims take long", () => {
    const r = computeImpact(measured, { ...assumptions, flaggedMinutesPerClaim: 10 });
    expect(r.savedMinutesPerEmail.point).toBeLessThan(0);
    expect(r.savedHoursPerMonth.point).toBeLessThan(0);
  });

  it("orders interval ends: low ≤ point ≤ high", () => {
    for (const flaggedMinutesPerClaim of [0.1, 1.5, 10]) {
      const r = computeImpact(measured, { ...assumptions, flaggedMinutesPerClaim });
      for (const range of [r.flaggedShare, r.assistedMinutesPerEmail, r.savedMinutesPerEmail, r.savedHoursPerMonth, r.savedCostPerMonth, r.catchRate, r.missedPer100, r.falseAlarmRate]) {
        expect(range.low).toBeLessThanOrEqual(range.point + 1e-12);
        expect(range.point).toBeLessThanOrEqual(range.high + 1e-12);
      }
      expect(r.savedMinutesPerEmail.low).toBeLessThan(r.savedMinutesPerEmail.high);
    }
  });

  it("returns zeros, not NaN, for an empty report", () => {
    const empty: MeasuredRouting = { emails: 0, claims: 0, flagged: 0, planted: 0, caught: 0, correct: 0, falseAlarms: 0 };
    const r = computeImpact(empty, DEFAULT_ASSUMPTIONS);
    expect(r.claimsPerEmail).toBe(0);
    expect(r.flaggedShare).toEqual({ point: 0, low: 0, high: 0 });
    expect(r.savedMinutesPerEmail).toEqual({ point: 0, low: 0, high: 0 });
    expect(r.savedCostPerMonth.point).toBe(0);
    expect(r.breakEvenFlaggedMinutes).toBeNull();
    expect(r.missedPer100).toEqual({ point: 0, low: 0, high: 0 });
    expect(r.falseAlarmRate.point).toBe(0);
  });

  it("clamps negative and non-finite inputs to zero", () => {
    const r = computeImpact(measured, { emailsPerMonth: -5, manualMinutesPerClaim: Number.NaN, flaggedMinutesPerClaim: Infinity, passedMinutesPerClaim: -1, hourlyCost: 55 });
    expect(r.manualMinutesPerEmail).toBe(0);
    expect(r.assistedMinutesPerEmail.point).toBe(0);
    expect(r.savedHoursPerMonth.point).toBe(0);
    for (const v of [r.savedMinutesPerEmail.low, r.savedMinutesPerEmail.high, r.savedCostPerMonth.point, r.breakEvenFlaggedMinutes ?? 0]) expect(Number.isFinite(v)).toBe(true);
  });

  it("gives no break-even when nothing is flagged", () => {
    expect(computeImpact({ ...measured, flagged: 0 }, assumptions).breakEvenFlaggedMinutes).toBeNull();
  });
});

describe("measuredFromReport", () => {
  it("reads metrics and sums CLARIFY and ESCALATE across emails", () => {
    const report = {
      set: "main",
      mode: "mock",
      generatedAt: "2026-01-01T00:00:00Z",
      metrics: { emails: 3, verdictsTotal: 21, plantedTotal: 7, caught: 5, correctTotal: 14, falsePositives: 2 },
      emails: [
        { verdictCounts: { PASS: 5, CLARIFY: 1, ESCALATE: 1 } },
        { verdictCounts: { PASS: 6, CLARIFY: 0, ESCALATE: 2 } },
        { verdictCounts: { PASS: 3, CLARIFY: 3, ESCALATE: 0 } },
      ],
    } as unknown as EvalReport;
    expect(measuredFromReport(report)).toEqual({ emails: 3, claims: 21, flagged: 7, planted: 7, caught: 5, correct: 14, falseAlarms: 2 });
  });
});
