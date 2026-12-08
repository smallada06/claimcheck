import type { DateWindow } from "@/lib/domain/schemas";

/**
 * Date helpers. All dates are ISO "YYYY-MM-DD" strings compared lexically (valid for this format).
 * All windows are inclusive on both ends.
 */

/** How a source window relates to a campaign window (or a single date, as a 1-day window). */
export type Coverage =
  | "covers" // source window contains the whole campaign window
  | "partial" // overlaps, but some campaign days fall outside the source window
  | "ended" // source window ends before the campaign window starts
  | "not_started" // source window starts after the campaign window ends
  | "unbound"; // the source is not bound to this kind of date

export function coverage(source: DateWindow | undefined, campaign: DateWindow): Coverage {
  if (!source) return "unbound";
  if (source.end < campaign.start) return "ended";
  if (source.start > campaign.end) return "not_started";
  if (source.start <= campaign.start && source.end >= campaign.end) return "covers";
  return "partial";
}

export function pointCoverage(source: DateWindow | undefined, date: string): Coverage {
  return coverage(source, { start: date, end: date });
}

export function windowContains(outer: DateWindow, inner: DateWindow): boolean {
  if (inner.start > inner.end) return false;
  return outer.start <= inner.start && inner.end <= outer.end;
}

export function overlaps(a: DateWindow, b: DateWindow): boolean {
  return a.start <= b.end && b.start <= a.end;
}

export function isValidCoverage(c: Coverage): boolean {
  return c === "covers" || c === "unbound";
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-18" → "Dec 18, 2026". A full ISO timestamp is formatted by its date part. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${MONTHS_SHORT[m - 1]} ${d}, ${y}`;
}

/** "Dec 18, 2026 – Jan 3, 2027" (year shown once when both dates share it). */
export function formatWindow(w: DateWindow): string {
  const [ys] = w.start.split("-");
  const [ye] = w.end.split("-");
  if (ys === ye) {
    const s = formatDate(w.start).replace(`, ${ys}`, "");
    return `${s} – ${formatDate(w.end)}`;
  }
  return `${formatDate(w.start)} – ${formatDate(w.end)}`;
}

/** "2026-12-15" → "Dec 15" (used for suggested fixes on end dates). */
export function formatApprovedDate(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS_SHORT[m - 1]} ${d}`;
}

/** Format dates from a source window without years, e.g. "Dec 18 – Jan 3" (used for suggested fixes). */
export function formatApprovedWindow(w: DateWindow): string {
  const [, ms, ds] = w.start.split("-").map(Number);
  const [, me, de] = w.end.split("-").map(Number);
  return `${MONTHS_SHORT[ms - 1]} ${ds} – ${MONTHS_SHORT[me - 1]} ${de}`;
}

/** Number of days in a window (inclusive). */
export function windowDays(w: DateWindow): number {
  return Math.round((Date.parse(`${w.end}T00:00:00Z`) - Date.parse(`${w.start}T00:00:00Z`)) / 86_400_000) + 1;
}

export function addDays(iso: string, days: number): string {
  const t = Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Last day of a month, 1-based month. */
export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function nextWeekdayOnOrAfter(iso: string, targetDay: "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat"): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const dayIndexMap: Record<string, number> = {
    sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
  };
  const target = dayIndexMap[targetDay];
  const current = d.getUTCDay();
  const diff = (target - current + 7) % 7;
  return addDays(iso, diff);
}
