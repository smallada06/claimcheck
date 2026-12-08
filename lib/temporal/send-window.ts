import { addDays } from "@/lib/dates";
import type { Registry } from "@/lib/domain/registry";
import type { Campaign, Claim, DateWindow, EmailDraft, EmailPart, LinkProposal, ReasonCode, Verdict, VerdictRecord } from "@/lib/domain/schemas";
import { verifyClaims } from "@/lib/verify/verify";
import { applyLinks } from "@/lib/link/apply";
import { freshnessPolicy, staleFrom } from "./staleness";

/**
 * Send-date sensitivity: temporal authority across send dates.
 *
 * A check judges an email on one planned send date. A marketer also needs to know how long the email stays sendable
 * and, when it isn't sendable yet, from when it will be: an offer's publish window may open later, a rate may stop
 * being publishable, a substantiation may lapse. Holding the campaign's booking and stay windows fixed, this re-runs
 * the deterministic verifier for every candidate send date and reports the runs of dates with identical verdicts.
 *
 * Breakpoints: the send date reaches a verdict through a source's publish window (`assessSource`), the age of a
 * person-attested record (`lastVerified + maxAgeDays`, E12), and a deadline stated in the copy (a date claim whose end
 * is before the send date has passed, `isPastDeadline` in lib/verify/verify.ts). So the report evaluates the start of
 * the range plus every date where a publish window opens (its start) or has just closed (its end + 1), a record first
 * becomes too old, or the day after a stated date range ends. These are the send-date dependencies known today; a
 * test compares the result with a day-by-day sweep on several scenarios and an email with an early deadline, but a new
 * send-date rule in the verifier must add its own breakpoint here. Claims are extracted once: the text doesn't change
 * with the send date, only the date it is judged on.
 *
 * Some problems don't depend on the send date at all (a missing fee disclosure, restricted wording, a contradicted
 * price): a claim that fails on every date in the range is reported as `persistent`, and the send window is computed
 * over the time-sensitive claims, so the report can say "fix this one issue; the rest works from Oct 15 to Nov 20".
 */

/** Days swept before and after the planned send date. The sweep never runs past the end of the booking window. */
export const SEND_HORIZON = { before: 60, after: 90 } as const;

export interface SendWindowSegment {
  start: string;
  end: string;
  /** Verdict per claim, in the order of `SendWindowReport.claims`. */
  results: Verdict[];
  reasons: ReasonCode[];
}

export interface SendWindowChange {
  /** First send date with the new verdict. */
  date: string;
  claimId: string;
  text: string;
  from: { result: Verdict; reasonCode: ReasonCode };
  to: { result: Verdict; reasonCode: ReasonCode };
  /** A source cited by either verdict whose publish window opens on `date`, or closed the day before. */
  source?: { id: string; title: string; edge: "opens" | "closes"; publishWindow: DateWindow };
}

export interface SendWindowReport {
  /** The campaign's planned send date. */
  planned: string;
  /** Send dates analysed (inclusive). */
  range: DateWindow;
  /** Why the range ends where it does: the booking window closes (no later send makes sense), or the horizon. */
  rangeEnd: "booking_window" | "horizon";
  claims: Array<{ id: string; text: string; part: EmailPart }>;
  segments: SendWindowSegment[];
  /** Verifier runs used (the range start plus every breakpoint inside it). */
  evaluations: number;
  /** Every claim passes on the planned send date. */
  cleanOnPlanned: boolean;
  /** Claims that fail on every send date in the range: no timing change fixes them. */
  persistent: Array<{ claimId: string; text: string; reasonCode: ReasonCode }>;
  /** Claims whose verdict changes somewhere in the range. */
  timeSensitive: string[];
  /** The run of send dates containing the planned date on which every claim except the persistent ones passes. */
  window: DateWindow | null;
  /** When `window` is null: the first such run after the planned date (else the last one before it); null if none. */
  nearest: DateWindow | null;
  /** What changes on the first day of the window (or the nearest one): why earlier send dates don't work. */
  opens: SendWindowChange[];
  /** What changes on the day after it ends: why later send dates don't work. Empty when it runs to the range end. */
  closes: SendWindowChange[];
}

export { worstOf } from "@/lib/domain/severity";

/**
 * Dates on which verdicts can change, inside (start, end]: a publish window opening, the day after one closes, the
 * first day a person-attested record is too old to rely on (`lastVerified + maxAgeDays + 1`, E12), or the day after a
 * date range stated in the copy ends (its deadline has passed).
 */
export function sendDateBreakpoints(registry: Registry, start: string, end: string, claims: readonly Claim[] = []): string[] {
  const points = new Set<string>([start]);
  const add = (d: string) => {
    if (d > start && d <= end) points.add(d);
  };
  for (const s of registry.sources) {
    const stale = freshnessPolicy(s)?.maintainedBy === "person" ? staleFrom(s) : null;
    for (const d of [s.publishWindow.start, addDays(s.publishWindow.end, 1), ...(stale ? [stale] : [])]) add(d);
  }
  for (const c of claims) if (c.value.kind === "date_range" && !c.value.invalid) add(addDays(c.value.end, 1));
  return [...points].sort();
}

const sameVerdicts = (a: VerdictRecord[], b: VerdictRecord[]) => a.every((v, i) => v.result === b[i].result && v.reasonCode === b[i].reasonCode);

function changesBetween(claims: Claim[], before: VerdictRecord[], after: VerdictRecord[], date: string, registry: Registry, skip: Set<string>): SendWindowChange[] {
  const out: SendWindowChange[] = [];
  claims.forEach((c, i) => {
    const a = before[i];
    const b = after[i];
    if (skip.has(c.id) || (a.result === b.result && a.reasonCode === b.reasonCode)) return;
    let source: SendWindowChange["source"];
    for (const id of [...b.matchedSourceIds, ...a.matchedSourceIds]) {
      const s = registry.sources.find((x) => x.id === id);
      const edge = !s ? null : s.publishWindow.start === date ? "opens" : addDays(s.publishWindow.end, 1) === date ? "closes" : null;
      if (s && edge) {
        source = { id: s.id, title: s.title, edge, publishWindow: s.publishWindow };
        break;
      }
    }
    out.push({ date, claimId: c.id, text: c.text, from: { result: a.result, reasonCode: a.reasonCode }, to: { result: b.result, reasonCode: b.reasonCode }, ...(source ? { source } : {}) });
  });
  return out;
}

export function sendWindowReport(
  claims: Claim[],
  campaign: Campaign,
  registry: Registry,
  /** `draft` and `links`: an LLM-mode check's source-linking answers, replayed on every candidate send date (lib/link). */
  opts: { horizon?: { before: number; after: number }; draft?: EmailDraft; links?: LinkProposal[] } = {},
): SendWindowReport {
  const horizon = opts.horizon ?? SEND_HORIZON;
  const { draft, links } = opts;
  const start = addDays(campaign.sendDate, -horizon.before);
  const horizonEnd = addDays(campaign.sendDate, horizon.after);
  const bookingEnd = campaign.bookingWindow.end;
  const end = bookingEnd <= horizonEnd ? bookingEnd : horizonEnd;
  const dates = sendDateBreakpoints(registry, start, end, claims);
  const runs = dates.map((sendDate) => {
    const dated = { ...campaign, sendDate };
    const verdicts = verifyClaims(claims, dated, registry);
    return draft && links?.length ? applyLinks(draft, dated, registry, claims, verdicts, links).verdicts : verdicts;
  });

  // Merge consecutive evaluations with identical verdicts; keep each run's first and last verdicts for its edges.
  const segs: Array<SendWindowSegment & { first: VerdictRecord[]; last: VerdictRecord[] }> = [];
  dates.forEach((d, i) => {
    const segEnd = i + 1 < dates.length ? addDays(dates[i + 1], -1) : end;
    const prev = segs.at(-1);
    if (prev && sameVerdicts(prev.last, runs[i])) {
      prev.end = segEnd;
      prev.last = runs[i];
    } else {
      segs.push({ start: d, end: segEnd, results: runs[i].map((v) => v.result), reasons: runs[i].map((v) => v.reasonCode), first: runs[i], last: runs[i] });
    }
  });

  const persistentIdx = claims.map((_, i) => i).filter((i) => segs.every((s) => s.results[i] !== "PASS"));
  const persistentIds = new Set(persistentIdx.map((i) => claims[i].id));
  const timeSensitive = claims.filter((_, i) => segs.some((s) => s.results[i] !== segs[0].results[i] || s.reasons[i] !== segs[0].reasons[i])).map((c) => c.id);
  // A segment "works" when every claim that can pass on some date passes on it.
  const works = segs.map((s) => s.results.every((r, i) => r === "PASS" || persistentIds.has(claims[i].id)));

  // Runs of consecutive working segments, as [firstIdx, lastIdx].
  const runsOfWorking: Array<[number, number]> = [];
  works.forEach((ok, i) => {
    if (!ok) return;
    const prev = runsOfWorking.at(-1);
    if (prev && prev[1] === i - 1) prev[1] = i;
    else runsOfWorking.push([i, i]);
  });
  const plannedIdx = segs.findIndex((s) => s.start <= campaign.sendDate && campaign.sendDate <= s.end);
  const containing = runsOfWorking.find(([a, b]) => a <= plannedIdx && plannedIdx <= b);
  const nearestRun = containing ? undefined : (runsOfWorking.find(([a]) => a > plannedIdx) ?? runsOfWorking.filter(([, b]) => b < plannedIdx).at(-1));
  const chosen = containing ?? nearestRun;
  const asWindow = (r: [number, number] | undefined): DateWindow | null => (r ? { start: segs[r[0]].start, end: segs[r[1]].end } : null);
  const opens = chosen && chosen[0] > 0 ? changesBetween(claims, segs[chosen[0] - 1].last, segs[chosen[0]].first, segs[chosen[0]].start, registry, persistentIds) : [];
  const closes = chosen && chosen[1] < segs.length - 1 ? changesBetween(claims, segs[chosen[1]].last, segs[chosen[1] + 1].first, segs[chosen[1] + 1].start, registry, persistentIds) : [];

  return {
    planned: campaign.sendDate,
    range: { start, end },
    rangeEnd: bookingEnd <= horizonEnd ? "booking_window" : "horizon",
    claims: claims.map((c) => ({ id: c.id, text: c.text, part: c.part })),
    segments: segs.map(({ start: s, end: e, results, reasons }) => ({ start: s, end: e, results, reasons })),
    evaluations: dates.length,
    cleanOnPlanned: plannedIdx >= 0 && segs[plannedIdx].results.every((r) => r === "PASS"),
    persistent: persistentIdx.map((i) => ({ claimId: claims[i].id, text: claims[i].text, reasonCode: segs[plannedIdx]?.reasons[i] ?? segs[0].reasons[i] })),
    timeSensitive,
    window: asWindow(containing),
    nearest: asWindow(nearestRun),
    opens,
    closes,
  };
}

/** Compact form for the audit record: the planned date, the range analysed and the window of workable send dates. */
export function sendWindowSummary(r: SendWindowReport): { planned: string; range: DateWindow; window: DateWindow | null; nearest: DateWindow | null; persistent: number } {
  return { planned: r.planned, range: r.range, window: r.window, nearest: r.nearest, persistent: r.persistent.length };
}
