/**
 * Impact model: what measured routing figures would mean for review time and cost, under assumptions the viewer sets.
 *
 * Only the routing counts (claims checked, claims sent to a person, planted mistakes caught, false alarms) come from a
 * measured evaluation. Every time and cost input is an assumption; no reviewer was timed. Pure: no I/O, no React.
 */
import type { EvalReport } from "@/lib/eval/harness";
import { wilson } from "@/lib/eval/stats";

/** Counts read from one evaluation report. */
export interface MeasuredRouting {
  emails: number;
  /** Claims the checker gave a verdict to. */
  claims: number;
  /** Claims sent to a person (CLARIFY or ESCALATE). */
  flagged: number;
  planted: number;
  caught: number;
  /** Correct claims in the corpus (the base for false alarms). */
  correct: number;
  falseAlarms: number;
}

export interface Assumptions {
  emailsPerMonth: number;
  /** Minutes to check one claim by hand, with no tool. */
  manualMinutesPerClaim: number;
  /** Minutes to resolve one flagged claim when its source is shown. */
  flaggedMinutesPerClaim: number;
  /** Minutes to glance at one passed claim. */
  passedMinutesPerClaim: number;
  /** Reviewer cost per hour, US dollars. */
  hourlyCost: number;
}

/**
 * Placeholder defaults, NOT measurements: nobody was timed (a reviewer study was out of scope). They exist so the page
 * shows a worked example; the team should replace them with its own figures.
 */
export const DEFAULT_ASSUMPTIONS: Assumptions = {
  emailsPerMonth: 200,
  manualMinutesPerClaim: 2,
  flaggedMinutesPerClaim: 1.5,
  passedMinutesPerClaim: 0.25,
  hourlyCost: 55,
};

export interface Range {
  point: number;
  low: number;
  high: number;
}

export interface ImpactResult {
  claimsPerEmail: number;
  flaggedShare: Range;
  manualMinutesPerEmail: number;
  manualHoursPerMonth: number;
  manualCostPerMonth: number;
  assistedMinutesPerEmail: Range;
  assistedHoursPerMonth: number;
  assistedCostPerMonth: number;
  /** Manual minus assisted; negative when the tool costs time. */
  savedMinutesPerEmail: Range;
  savedHoursPerMonth: Range;
  savedCostPerMonth: Range;
  /** Minutes per flagged claim at which nothing is saved; null when no claim is flagged. */
  breakEvenFlaggedMinutes: number | null;
  catchRate: Range;
  /** Planted mistakes not flagged, per 100. */
  missedPer100: Range;
  falseAlarmRate: Range;
}

/** Finite and non-negative, else 0. */
const clean = (x: number): number => (Number.isFinite(x) && x > 0 ? x : 0);
const ratio = (a: number, b: number): number => (b > 0 ? a / b : 0);

function proportion(k: number, n: number): Range {
  const kk = Math.min(clean(k), clean(n));
  const nn = clean(n);
  if (nn === 0) return { point: 0, low: 0, high: 0 };
  const w = wilson(kk, nn);
  return { point: w.p, low: w.low, high: w.high };
}

/** Builds the measured counts from an evaluation report. */
export function measuredFromReport(report: EvalReport): MeasuredRouting {
  const m = report.metrics;
  const flagged = report.emails.reduce((s, e) => s + (e.verdictCounts.CLARIFY ?? 0) + (e.verdictCounts.ESCALATE ?? 0), 0);
  return {
    emails: m.emails,
    claims: m.verdictsTotal,
    flagged,
    planted: m.plantedTotal,
    caught: m.caught,
    correct: m.correctTotal,
    falseAlarms: m.falsePositives,
  };
}

export function computeImpact(measured: MeasuredRouting, assumptions: Assumptions): ImpactResult {
  const emails = clean(measured.emails);
  const claims = clean(measured.claims);
  const a: Assumptions = {
    emailsPerMonth: clean(assumptions.emailsPerMonth),
    manualMinutesPerClaim: clean(assumptions.manualMinutesPerClaim),
    flaggedMinutesPerClaim: clean(assumptions.flaggedMinutesPerClaim),
    passedMinutesPerClaim: clean(assumptions.passedMinutesPerClaim),
    hourlyCost: clean(assumptions.hourlyCost),
  };

  const claimsPerEmail = ratio(claims, emails);
  const flaggedShare = proportion(measured.flagged, claims);

  const assistedAt = (share: number) =>
    claimsPerEmail * (share * a.flaggedMinutesPerClaim + (1 - share) * a.passedMinutesPerClaim);
  const toHours = (minutesPerEmail: number) => (minutesPerEmail * a.emailsPerMonth) / 60;
  const toCost = (minutesPerEmail: number) => toHours(minutesPerEmail) * a.hourlyCost;

  const manualMinutesPerEmail = claimsPerEmail * a.manualMinutesPerClaim;
  const assistedPoint = assistedAt(flaggedShare.point);
  const assistedEnds = [assistedAt(flaggedShare.low), assistedAt(flaggedShare.high)];
  const assistedMinutesPerEmail: Range = {
    point: assistedPoint,
    low: Math.min(...assistedEnds),
    high: Math.max(...assistedEnds),
  };
  // Saving falls as assisted time rises, so the low end of saving pairs with the high end of assisted time.
  const savedMinutesPerEmail: Range = {
    point: manualMinutesPerEmail - assistedMinutesPerEmail.point,
    low: manualMinutesPerEmail - assistedMinutesPerEmail.high,
    high: manualMinutesPerEmail - assistedMinutesPerEmail.low,
  };
  const scale = (r: Range, f: (x: number) => number): Range => ({ point: f(r.point), low: f(r.low), high: f(r.high) });

  const breakEvenFlaggedMinutes =
    flaggedShare.point > 0 ? (a.manualMinutesPerClaim - (1 - flaggedShare.point) * a.passedMinutesPerClaim) / flaggedShare.point : null;

  const catchRate = proportion(measured.caught, measured.planted);
  const missedPer100: Range =
    clean(measured.planted) > 0
      ? { point: 100 * (1 - catchRate.point), low: 100 * (1 - catchRate.high), high: 100 * (1 - catchRate.low) }
      : { point: 0, low: 0, high: 0 };

  return {
    claimsPerEmail,
    flaggedShare,
    manualMinutesPerEmail,
    manualHoursPerMonth: toHours(manualMinutesPerEmail),
    manualCostPerMonth: toCost(manualMinutesPerEmail),
    assistedMinutesPerEmail,
    assistedHoursPerMonth: toHours(assistedPoint),
    assistedCostPerMonth: toCost(assistedPoint),
    savedMinutesPerEmail,
    savedHoursPerMonth: scale(savedMinutesPerEmail, toHours),
    savedCostPerMonth: scale(savedMinutesPerEmail, toCost),
    breakEvenFlaggedMinutes,
    catchRate,
    missedPer100,
    falseAlarmRate: proportion(measured.falseAlarms, measured.correct),
  };
}
