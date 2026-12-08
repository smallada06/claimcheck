import { addDays, isoDate, lastDayOfMonth } from "@/lib/dates";
import type { Region, Source } from "@/lib/domain/schemas";
import { PROMOTION_CUE, VAGUE_PERIOD_PATTERNS } from "@/data/lexicon";
import { escapeRegExp, findPhrase } from "./text";

/** Date-expression parsing for the rule-based extractor. Month names are matched capitalized (as written in copy). */

const MONTHS: Array<[RegExp, number]> = [
  [/^Jan/, 1], [/^Feb/, 2], [/^Mar/, 3], [/^Apr/, 4], [/^May/, 5], [/^Jun/, 6],
  [/^Jul/, 7], [/^Aug/, 8], [/^Sep/, 9], [/^Oct/, 10], [/^Nov/, 11], [/^Dec/, 12],
];
export const MONTH_RE =
  "(?:Jan(?:uary|\\.)?|Feb(?:ruary|\\.)?|Mar(?:ch|\\.)?|Apr(?:il|\\.)?|May|June?|July?|Aug(?:ust|\\.)?|Sep(?:t(?:ember|\\.)?|\\.)?|Oct(?:ober|\\.)?|Nov(?:ember|\\.)?|Dec(?:ember|\\.)?)";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
/** A day written before its month, optionally as "the 10th of": the day group, then the words up to the month. */
const DAY_FIRST = "(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?";
const OF = "\\s+(?:of\\s+)?";
const YEAR = "(?:,?\\s+(\\d{4}))?";
const DASH = "\\s*(?:–|—|-|to|through|thru|until|till)\\s*";
const BOUND_CUE = "(?:valid\\s+(?:until|through|thru|till|by|to)|by|before|through|thru|until|till|ends?|ending)";

const ISO_RE = "(\\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])";

function parseIso(yearStr: string, monthStr: string, dayStr: string): string | null {
  const y = Number(yearStr);
  const m = Number(monthStr);
  const d = Number(dayStr);
  if (m < 1 || m > 12 || d < 1 || d > lastDayOfMonth(y, m)) return null;
  return isoDate(y, m, d);
}

function thanksgivingDay(year: number): number {
  const dow = new Date(Date.UTC(year, 10, 1)).getUTCDay(); // Nov 1
  const firstThu = 1 + ((4 - dow + 7) % 7);
  return firstThu + 21;
}

function laborDayDay(year: number): number {
  const dow = new Date(Date.UTC(year, 8, 1)).getUTCDay(); // Sep 1
  const firstMon = 1 + ((1 - dow + 7) % 7);
  return firstMon;
}

function memorialDayDay(year: number): number {
  const dow = new Date(Date.UTC(year, 4, 31)).getUTCDay(); // May 31
  const lastMon = 31 - ((dow - 1 + 7) % 7);
  return lastMon;
}

interface HolidayDef {
  nameRe: string;
  calc: (year: number) => { month: number; day: number };
}

const HOLIDAY_DEFS: HolidayDef[] = [
  // Christmas Eve (Dec 24)
  { nameRe: "Christmas\\s+Eve", calc: () => ({ month: 12, day: 24 }) },
  // Christmas / Christmas Day (Dec 25)
  { nameRe: "Christmas(?:\\s+Day)?", calc: () => ({ month: 12, day: 25 }) },
  // New Year's Eve (Dec 31)
  { nameRe: "New\\s+Year(?:'s|’s)?\\s+Eve", calc: () => ({ month: 12, day: 31 }) },
  // New Year's Day / New Year's (Jan 1)
  { nameRe: "New\\s+Year(?:'s|’s)(?:\\s+Day)?", calc: () => ({ month: 1, day: 1 }) },
  // Thanksgiving (4th Thursday of November)
  { nameRe: "Thanksgiving(?:\\s+Day)?", calc: (y) => ({ month: 11, day: thanksgivingDay(y) }) },
  // Black Friday (the day after Thanksgiving)
  { nameRe: "Black\\s+Friday", calc: (y) => ({ month: 11, day: thanksgivingDay(y) + 1 }) },
  // Valentine's Day (Feb 14)
  { nameRe: "Valentine(?:'s|’s)(?:\\s+Day)?", calc: () => ({ month: 2, day: 14 }) },
  // Labor Day (1st Monday of September)
  { nameRe: "Labor\\s+Day", calc: (y) => ({ month: 9, day: laborDayDay(y) }) },
  // Memorial Day (last Monday of May)
  { nameRe: "Memorial\\s+Day", calc: (y) => ({ month: 5, day: memorialDayDay(y) }) },
  // July 4th / Independence Day (July 4)
  { nameRe: "(?:July\\s+4(?:th)?|Independence\\s+Day)", calc: () => ({ month: 7, day: 4 }) },
];

function resolveHoliday(calc: (year: number) => { month: number; day: number }, reference: string): string {
  const refYear = Number(reference.slice(0, 4));
  const candInRefYear = calc(refYear);
  const iso1 = isoDate(refYear, candInRefYear.month, candInRefYear.day);
  if (iso1 >= reference) return iso1;
  const candNext = calc(refYear + 1);
  return isoDate(refYear + 1, candNext.month, candNext.day);
}

export function monthNumber(name: string): number {
  for (const [re, n] of MONTHS) if (re.test(name)) return n;
  throw new Error(`Not a month: ${name}`);
}

export interface DateHit {
  start: number;
  end: number;
  /** Null when only an end date is stated ("book by Dec 15"). */
  startDate: string | null;
  endDate: string;
  /** Words inside the hit that imply a role ("January stays"). */
  inlineRole?: "stay" | "booking";
  /** True for vague validity periods ("all winter", "this weekend"). */
  vague?: boolean;
  /** A date-shaped bound whose calendar day is impossible; the endDate placeholder is never verified. */
  invalid?: boolean;
}

/**
 * Pick a year for a month/day so the date lands on or after (reference − 60 days).
 * Copy rarely states years; campaigns are about upcoming dates.
 */
export function inferYear(month: number, day: number, reference: string): number {
  const refYear = Number(reference.slice(0, 4));
  const floor = addDays(reference, -60);
  const candidate = isoDate(refYear, month, Math.min(day, lastDayOfMonth(refYear, month)));
  return candidate < floor ? refYear + 1 : refYear;
}

function mk(year: number | undefined, month: number, day: number, reference: string): string | null {
  let y = year ?? inferYear(month, day, reference);
  if (!year && month === 2 && day === 29) {
    while (lastDayOfMonth(y, month) < day) y++;
  }
  if (day < 1 || day > lastDayOfMonth(y, month)) return null;
  return isoDate(y, month, day);
}

function rollEnd(start: string, end: string): string {
  // "Dec 18 – Jan 3" without years: the end belongs to the following year.
  if (end >= start) return end;
  return `${Number(end.slice(0, 4)) + 1}${end.slice(4)}`;
}

/**
 * The end of a range whose second month is not written and so is the first's ("Dec 18–20"): an end earlier than the
 * start ("Dec 18 – 3") is not a date next year but a broken range, so null.
 */
function sameMonthEnd(start: string, end: string): string | null {
  return end >= start ? end : null;
}

function parseNumeric(
  num1: string,
  num2: string,
  yearStr: string | undefined,
  reg: Region,
  ref: string,
): string | null {
  const n1 = Number(num1);
  const n2 = Number(num2);
  let month: number;
  let day: number;
  if (reg === "EU") {
    day = n1;
    month = n2;
  } else {
    month = n1;
    day = n2;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  let year = yearStr ? Number(yearStr) : inferYear(month, day, ref);
  // Numeric dates are explicit calendar dates. Never silently turn 2/31 into 2/28.
  if (!yearStr && month === 2 && day === 29) {
    while (lastDayOfMonth(year, month) < day) year++;
  }
  if (day > lastDayOfMonth(year, month)) return null;
  return isoDate(year, month, day);
}

/** Each offer / loyalty-perk match term as a whole-word pattern, in registry order; compiled once per sources array. */
const OFFER_TERM_RES = new WeakMap<Source[], RegExp[]>();
function offerTermPatterns(sources: Source[]): RegExp[] {
  let res = OFFER_TERM_RES.get(sources);
  if (!res) {
    res = sources
      .filter((src) => src.claimType === "offer" || src.claimType === "loyalty_perk")
      .flatMap((src) => src.matchTerms.map((term) => new RegExp(`(?<![\\w])${escapeRegExp(term)}(?![\\w])`, "i")));
    OFFER_TERM_RES.set(sources, res);
  }
  return res;
}

function hasOfferMention(text: string, sources?: Source[]): boolean {
  // Non-global patterns: `test` keeps no state, so sharing them across calls is safe.
  if (sources && offerTermPatterns(sources).some((re) => re.test(text))) return true;
  return PROMOTION_CUE.test(text);
}

/*
 * findDates' patterns, compiled once. They are built from the constants above and used only through `matchAll`, which
 * copies the regex, so no `lastIndex` state is shared between calls.
 */
const HOLIDAY_PREP = "(?:through|thru|until|till|by|before|ends?|ending)";
const ELIGIBLE_STAYS = "\\s+stays?\\s+(?:are|is)\\s+(?:eligible|included|covered)\\b";
/** "December 18 through 3 January": a month-first start with a day-first end. */
const RE_RANGE_M_DM = new RegExp(`\\b(${MONTH_RE})\\s+${DAY}${YEAR}${DASH}${DAY_FIRST}${OF}(${MONTH_RE})${YEAR}(?!\\d|:\\d)`, "g");
const RE_RANGE_M_D = new RegExp(`\\b(${MONTH_RE})\\s+${DAY}${YEAR}${DASH}(?:(${MONTH_RE})\\s+)?${DAY}${YEAR}(?!\\d|:\\d)`, "g");
const RE_BETWEEN = new RegExp(`\\bbetween\\s+(${MONTH_RE})\\s+${DAY}${YEAR}\\s+and\\s+(?:(${MONTH_RE})\\s+)?${DAY}${YEAR}(?!\\d|:\\d)`, "g");
const RE_NUM_RANGE = new RegExp(`\\b(\\d{1,2})[/.-](\\d{1,2})(?:[/.-](\\d{4}))?\\s*(?:–|—|-|to|through|thru|until|till)\\s*(\\d{1,2})[/.-](\\d{1,2})(?:[/.-](\\d{4}))?(?!\\d|:\\d)`, "g");
const RE_BETWEEN_NUM = new RegExp(`\\bbetween\\s+(\\d{1,2})[/.-](\\d{1,2})(?:[/.-](\\d{4}))?\\s+and\\s+(\\d{1,2})[/.-](\\d{1,2})(?:[/.-](\\d{4}))?(?!\\d|:\\d)`, "gi");
const RE_ISO_RANGE = new RegExp(`\\b${ISO_RE}${DASH}${ISO_RE}(?!\\d|:\\d)`, "g");
const RE_ISO_BETWEEN = new RegExp(`\\bbetween\\s+${ISO_RE}\\s+and\\s+${ISO_RE}(?!\\d|:\\d)`, "gi");
const RE_RANGE_D_M = new RegExp(`\\b${DAY_FIRST}(?:${OF}(${MONTH_RE}))?${DASH}${DAY_FIRST}${OF}(${MONTH_RE})${YEAR}`, "g");
const RE_END_ONLY = new RegExp(`\\b${BOUND_CUE}\\s+(${MONTH_RE})\\s+${DAY}${YEAR}(?!\\d|:\\d)`, "gi");
const RE_END_ONLY_D_M = new RegExp(`\\b${BOUND_CUE}\\s+${DAY_FIRST}${OF}(${MONTH_RE})${YEAR}`, "gi");
const RE_END_ONLY_NUM = new RegExp(`\\b${BOUND_CUE}\\s+(\\d{1,2})[/.-](\\d{1,2})(?:[/.-](\\d{4}))?(?!\\d|:\\d)`, "gi");
const RE_ISO_END_ONLY = new RegExp(`\\b${BOUND_CUE}\\s+${ISO_RE}(?!\\d|:\\d)`, "gi");
const RE_SINGLE_STAY_M_D = new RegExp(`\\b(${MONTH_RE})\\s+${DAY}${YEAR}${ELIGIBLE_STAYS}`, "gi");
const RE_SINGLE_STAY_D_M = new RegExp(`\\b${DAY_FIRST}${OF}(${MONTH_RE})${YEAR}${ELIGIBLE_STAYS}`, "gi");
const RE_RANGE_STAY = new RegExp(`\\b(${MONTH_RE})\\s+${DAY}${YEAR}${DASH}(?:(${MONTH_RE})\\s+)?${DAY}${YEAR}${ELIGIBLE_STAYS}`, "gi");
const RE_MONTH_STAYS = new RegExp(`\\b(${MONTH_RE})\\s+(?:stays|getaways|nights|visits|trips)\\b`, "g");
const RE_STAYS_IN = new RegExp(`\\b(?:stays?|staying|visits?)\\s+(?:in|during|throughout)\\s+(${MONTH_RE})(?!\\s*\\d)\\b`, "g");
const RE_THROUGH_MONTH = new RegExp(`\\b(?:valid\\s+(?:until|through|thru|till|by|to)|through|thru|until|till)(?: the end of)?\\s+(${MONTH_RE})(?!\\s*\\d)\\b`, "gi");
/** "early / mid / late <Month>", optionally after a bound word ("through mid-January"): a vague part of a month. */
const RE_MONTH_PART = new RegExp(`\\b(?:(${BOUND_CUE})\\s+)?(early|mid|late)[-\\s]+(${MONTH_RE})(?!\\s*\\d)\\b`, "gi");
const RE_HOLIDAYS = HOLIDAY_DEFS.map((hDef) => new RegExp(`\\b(${HOLIDAY_PREP})\\s+(?:the\\s+)?(${hDef.nameRe})(?![\\w])`, "gi"));

/** Find date expressions in one sentence. Offsets are relative to `text`. */
export function findDates(
  text: string,
  reference: string,
  options?: { region?: Region; sources?: Source[] },
): DateHit[] {
  const hits: DateHit[] = [];
  const taken: Array<[number, number]> = [];
  const free = (s: number, e: number) => !taken.some(([a, b]) => s < b && a < e);
  const add = (h: DateHit) => {
    if (!free(h.start, h.end)) return;
    taken.push([h.start, h.end]);
    hits.push(h);
  };

  const region: Region = options?.region ?? "US";

  // 1. "December 18 through 3 January" (a day-first end), read before the month-first form takes "December 18 through 3".
  for (const m of text.matchAll(RE_RANGE_M_DM)) {
    const [, m1, d1, y1, d2, m2, y2] = m;
    const s = mk(y1 ? Number(y1) : undefined, monthNumber(m1), Number(d1), reference);
    const endCand = mk(y2 ? Number(y2) : y1 ? Number(y1) : undefined, monthNumber(m2), Number(d2), reference);
    if (s && endCand) add({ start: m.index!, end: m.index! + m[0].length, startDate: s, endDate: rollEnd(s, endCand) });
    else add({ start: m.index!, end: m.index! + m[0].length, startDate: null, endDate: reference, invalid: true });
  }

  // 1a. "December 18 – January 3", "Dec 18-20", "December 18, 2026 to January 3, 2027"
  const rangeMD = RE_RANGE_M_D;
  for (const m of text.matchAll(rangeMD)) {
    const [, m1, d1, y1, m2, d2, y2] = m;
    const mo1 = monthNumber(m1);
    const mo2 = m2 ? monthNumber(m2) : mo1;
    const s = mk(y1 ? Number(y1) : undefined, mo1, Number(d1), reference);
    const endCand = mk(y2 ? Number(y2) : y1 ? Number(y1) : undefined, mo2, Number(d2), reference);
    const e = s && endCand ? (m2 ? rollEnd(s, endCand) : sameMonthEnd(s, endCand)) : null;
    if (s && e) {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: s, endDate: e });
    } else {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: null, endDate: reference, invalid: true });
    }
  }

  // 1b. "between December 18 and January 3"
  const between = RE_BETWEEN;
  for (const m of text.matchAll(between)) {
    const [, m1, d1, y1, m2, d2, y2] = m;
    const s = mk(y1 ? Number(y1) : undefined, monthNumber(m1), Number(d1), reference);
    const endCand = mk(y2 ? Number(y2) : undefined, m2 ? monthNumber(m2) : monthNumber(m1), Number(d2), reference);
    const e = s && endCand ? (m2 ? rollEnd(s, endCand) : sameMonthEnd(s, endCand)) : null;
    if (s && e) {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: s, endDate: e });
    } else {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: null, endDate: reference, invalid: true });
    }
  }

  // 1c. Numeric ranges: "12/18–1/3", "12/18 - 12/20"
  const numRange = RE_NUM_RANGE;
  for (const m of text.matchAll(numRange)) {
    const [, n1a, n2a, ya, n1b, n2b, yb] = m;
    const s = parseNumeric(n1a, n2a, ya, region, reference);
    const endCand = parseNumeric(n1b, n2b, yb, region, reference);
    if (s && endCand) {
      const e = rollEnd(s, endCand);
      add({ start: m.index!, end: m.index! + m[0].length, startDate: s, endDate: e });
    } else add({ start: m.index!, end: m.index! + m[0].length, startDate: null, endDate: reference, invalid: true });
  }

  // 1d. "between 12/18 and 1/3"
  const betweenNum = RE_BETWEEN_NUM;
  for (const m of text.matchAll(betweenNum)) {
    const [, n1a, n2a, ya, n1b, n2b, yb] = m;
    const s = parseNumeric(n1a, n2a, ya, region, reference);
    const endCand = parseNumeric(n1b, n2b, yb, region, reference);
    if (s && endCand) {
      const e = rollEnd(s, endCand);
      add({ start: m.index!, end: m.index! + m[0].length, startDate: s, endDate: e });
    } else add({ start: m.index!, end: m.index! + m[0].length, startDate: null, endDate: reference, invalid: true });
  }

  // 1e. ISO date range: "2026-12-18 to 2027-01-03", "2026-12-18 – 2027-01-03"
  const isoRange = RE_ISO_RANGE;
  for (const m of text.matchAll(isoRange)) {
    const [, y1, mo1, d1, y2, mo2, d2] = m;
    const s = parseIso(y1, mo1, d1);
    const endCand = parseIso(y2, mo2, d2);
    if (s && endCand && s <= endCand) {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: s, endDate: endCand });
    } else {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: null, endDate: reference, invalid: true });
    }
  }

  // 1f. ISO between: "between 2026-12-18 and 2027-01-03"
  const isoBetween = RE_ISO_BETWEEN;
  for (const m of text.matchAll(isoBetween)) {
    const [, y1, mo1, d1, y2, mo2, d2] = m;
    const s = parseIso(y1, mo1, d1);
    const endCand = parseIso(y2, mo2, d2);
    if (s && endCand && s <= endCand) {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: s, endDate: endCand });
    } else {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: null, endDate: reference, invalid: true });
    }
  }

  // 2. "18–20 December", "18 December – 3 January"
  const rangeDM = RE_RANGE_D_M;
  for (const m of text.matchAll(rangeDM)) {
    const [, d1, m1, d2, m2, y] = m;
    const mo2 = monthNumber(m2);
    const mo1 = m1 ? monthNumber(m1) : mo2;
    const s = mk(y ? Number(y) : undefined, mo1, Number(d1), reference);
    const endCand = mk(y ? Number(y) : undefined, mo2, Number(d2), reference);
    const e = s && endCand ? (m1 ? rollEnd(s, endCand) : sameMonthEnd(s, endCand)) : null;
    if (s && e) {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: s, endDate: e });
    } else {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: null, endDate: reference, invalid: true });
    }
  }

  // 3. Bound phrases with month names: "by December 15", "valid until January 3", "ends Dec 1"
  const endOnly = RE_END_ONLY;
  for (const m of text.matchAll(endOnly)) {
    const [, mo, d, y] = m;
    const end = mk(y ? Number(y) : undefined, monthNumber(mo), Number(d), reference);
    add({
      start: m.index!,
      end: m.index! + m[0].length,
      startDate: null,
      endDate: end ?? reference,
      ...(!end ? { invalid: true } : {}),
    });
  }

  // 3b. EU order: "by 15 December", "valid until 15 December"
  const endOnlyDM = RE_END_ONLY_D_M;
  for (const m of text.matchAll(endOnlyDM)) {
    const [, d, mo, y] = m;
    const end = mk(y ? Number(y) : undefined, monthNumber(mo), Number(d), reference);
    add({
      start: m.index!,
      end: m.index! + m[0].length,
      startDate: null,
      endDate: end ?? reference,
      ...(!end ? { invalid: true } : {}),
    });
  }

  // 3c. Bound phrases with numeric dates: "valid until 12/31", "ends 12/31", "by 12/1"
  const endOnlyNum = RE_END_ONLY_NUM;
  for (const m of text.matchAll(endOnlyNum)) {
    const [, n1, n2, y] = m;
    const endDate = parseNumeric(n1, n2, y, region, reference);
    add({ start: m.index!, end: m.index! + m[0].length, startDate: null, endDate: endDate ?? reference, ...(!endDate ? { invalid: true } : {}) });
  }

  // 3d. ISO bound: "by 2026-11-25", "through 2026-11-25", "valid until 2026-12-28"
  const isoEndOnly = RE_ISO_END_ONLY;
  for (const m of text.matchAll(isoEndOnly)) {
    const [, y, mo, d] = m;
    const end = parseIso(y, mo, d);
    add({
      start: m.index!,
      end: m.index! + m[0].length,
      startDate: null,
      endDate: end ?? reference,
      ...(!end ? { invalid: true } : {}),
    });
  }

  // 3e. Holiday bounds: "through Christmas", "by Black Friday"
  // Must only match after date prepositions: (through, until, till, by, before, ends)
  // Must never be read inside offer names (matching registry terms)
  const offerTerms =
    options?.sources?.flatMap((s) =>
      s.claimType === "offer" || s.claimType === "loyalty_perk" ? s.matchTerms : [],
    ) ?? [];

  for (const [holidayIdx, hDef] of HOLIDAY_DEFS.entries()) {
    const holidayRegex = RE_HOLIDAYS[holidayIdx];
    for (const m of text.matchAll(holidayRegex)) {
      const matchStart = m.index!;
      const matchEnd = matchStart + m[0].length;

      // Reject if overlapping an offer/perk match term from registry
      const inOfferTerm = offerTerms.some((term) => {
        for (const hit of findPhrase(text, term)) {
          if (matchStart < hit.end && hit.start < matchEnd) return true;
        }
        return false;
      });
      if (inOfferTerm) continue;

      // Reject if immediately followed by offer/package words
      const after = text.slice(matchEnd);
      // An unregistered offer name built on a holiday (e.g. a "Christmas Sale" or a holiday party package) is not a date.
      if (/^\s*(?:[A-Za-z][\w'’-]*\s+)?(?:sale|package|escape|getaway|takeover|special|deal|offer|promotion|party|celebration)\b/i.test(after)) {
        continue;
      }

      const resolved = resolveHoliday(hDef.calc, reference);
      const isBooking =
        m[1].toLowerCase().startsWith("by") ||
        m[1].toLowerCase().startsWith("before") ||
        /\b(?:book|reserve)\s*$/i.test(text.slice(0, matchStart));
      add({
        start: matchStart,
        end: matchEnd,
        startDate: null,
        endDate: resolved,
        ...(isBooking ? { inlineRole: "booking" } : {}),
      });
    }
  }

  // 3f. Date-based stay eligibility: "<date> stays are eligible / included / covered"
  const singleStayMD = RE_SINGLE_STAY_M_D;
  for (const m of text.matchAll(singleStayMD)) {
    const [, mo, d, y] = m;
    const date = mk(y ? Number(y) : undefined, monthNumber(mo), Number(d), reference);
    if (date) {
      add({
        start: m.index!,
        end: m.index! + m[0].length,
        startDate: date,
        endDate: date,
        inlineRole: "stay",
      });
    }
  }

  const singleStayDM = RE_SINGLE_STAY_D_M;
  for (const m of text.matchAll(singleStayDM)) {
    const [, d, mo, y] = m;
    const date = mk(y ? Number(y) : undefined, monthNumber(mo), Number(d), reference);
    if (date) {
      add({
        start: m.index!,
        end: m.index! + m[0].length,
        startDate: date,
        endDate: date,
        inlineRole: "stay",
      });
    }
  }

  const rangeStay = RE_RANGE_STAY;
  for (const m of text.matchAll(rangeStay)) {
    const [, m1, d1, y1, m2, d2, y2] = m;
    const mo1 = monthNumber(m1);
    const mo2 = m2 ? monthNumber(m2) : mo1;
    const s = mk(y1 ? Number(y1) : undefined, mo1, Number(d1), reference);
    const endCand = mk(y2 ? Number(y2) : y1 ? Number(y1) : undefined, mo2, Number(d2), reference);
    const e = s && endCand ? (m2 ? rollEnd(s, endCand) : sameMonthEnd(s, endCand)) : null;
    if (s && e) {
      add({
        start: m.index!,
        end: m.index! + m[0].length,
        startDate: s,
        endDate: e,
        inlineRole: "stay",
      });
    }
  }

  // 4. Month-only expressions tied to stays: "January stays", "stays in December", "through December"
  const monthWindow = (mo: number): [string, string] => {
    const s = mk(undefined, mo, 1, reference)!;
    const y = Number(s.slice(0, 4));
    return [s, isoDate(y, mo, lastDayOfMonth(y, mo))];
  };
  const monthStays = RE_MONTH_STAYS;
  for (const m of text.matchAll(monthStays)) {
    const [s, e] = monthWindow(monthNumber(m[1]));
    add({ start: m.index!, end: m.index! + m[0].length, startDate: s, endDate: e, inlineRole: "stay" });
  }
  const staysIn = RE_STAYS_IN;
  for (const m of text.matchAll(staysIn)) {
    const [s, e] = monthWindow(monthNumber(m[1]));
    add({ start: m.index!, end: m.index! + m[0].length, startDate: s, endDate: e, inlineRole: "stay" });
  }
  const throughMonth = RE_THROUGH_MONTH;
  for (const m of text.matchAll(throughMonth)) {
    const [, e] = monthWindow(monthNumber(m[1]));
    add({ start: m.index!, end: m.index! + m[0].length, startDate: null, endDate: e });
  }

  // 5. Vague validity periods tied to an offer: "all winter", "this weekend", "all season", "through the holidays"
  if (hasOfferMention(text, options?.sources)) {
    const refYear = Number(reference.slice(0, 4));
    const refMonth = Number(reference.slice(5, 7));

    // 5a. "all winter"
    for (const m of text.matchAll(VAGUE_PERIOD_PATTERNS.winter)) {
      const y = refMonth <= 3 ? refYear - 1 : refYear;
      const s = isoDate(y, 12, 1);
      const e = isoDate(y + 1, 2, lastDayOfMonth(y + 1, 2));
      add({ start: m.index!, end: m.index! + m[0].length, startDate: s, endDate: e, inlineRole: "stay", vague: true });
    }

    // 5b. "all season"
    for (const m of text.matchAll(VAGUE_PERIOD_PATTERNS.season)) {
      let s: string, e: string;
      if (refMonth >= 12 || refMonth <= 2) {
        const y = refMonth === 12 ? refYear : refYear - 1;
        s = isoDate(y, 12, 1);
        e = isoDate(y + 1, 2, lastDayOfMonth(y + 1, 2));
      } else if (refMonth >= 3 && refMonth <= 5) {
        s = isoDate(refYear, 3, 1);
        e = isoDate(refYear, 5, 31);
      } else if (refMonth >= 6 && refMonth <= 8) {
        s = isoDate(refYear, 6, 1);
        e = isoDate(refYear, 8, 31);
      } else {
        s = isoDate(refYear, 9, 1);
        e = isoDate(refYear, 11, 30);
      }
      add({ start: m.index!, end: m.index! + m[0].length, startDate: s, endDate: e, inlineRole: "stay", vague: true });
    }

    // 5c. "all year"
    for (const m of text.matchAll(VAGUE_PERIOD_PATTERNS.year)) {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: isoDate(refYear, 1, 1), endDate: isoDate(refYear, 12, 31), vague: true });
    }

    // 5d. "through the holidays"
    for (const m of text.matchAll(VAGUE_PERIOD_PATTERNS.holidays)) {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: isoDate(refYear, 12, 15), endDate: isoDate(refYear + 1, 1, 5), inlineRole: "stay", vague: true });
    }

    // 5e. "mid-January", "through late December": the month's first, middle or last third.
    for (const m of text.matchAll(RE_MONTH_PART)) {
      const [, bound, part, mo] = m;
      const month = monthNumber(mo.charAt(0).toUpperCase() + mo.slice(1));
      const [first] = monthWindow(month);
      const y = Number(first.slice(0, 4));
      const lo = part.toLowerCase() === "early" ? 1 : part.toLowerCase() === "mid" ? 11 : 21;
      const hi = part.toLowerCase() === "early" ? 10 : part.toLowerCase() === "mid" ? 20 : lastDayOfMonth(y, month);
      add({ start: m.index!, end: m.index! + m[0].length, startDate: bound ? null : isoDate(y, month, lo), endDate: isoDate(y, month, hi), vague: true });
    }

    // 5f. Weekend calculations
    const refDate = new Date(`${reference}T00:00:00Z`);
    const dow = refDate.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 5 = Fri, 6 = Sat
    let sat: string;
    let sun: string;
    if (dow === 6) {
      sat = reference;
      sun = addDays(reference, 1);
    } else if (dow === 0) {
      sat = addDays(reference, -1);
      sun = reference;
    } else {
      sat = addDays(reference, 6 - dow);
      sun = addDays(reference, 7 - dow);
    }

    // "stay this weekend" / "stays this weekend" (explicit stay role)
    for (const m of text.matchAll(VAGUE_PERIOD_PATTERNS.stayWeekend)) {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: sat, endDate: sun, inlineRole: "stay", vague: false });
    }

    // "this weekend" (vague validity period)
    for (const m of text.matchAll(VAGUE_PERIOD_PATTERNS.weekend)) {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: sat, endDate: sun, vague: true });
    }

    // "every weekend"
    for (const m of text.matchAll(VAGUE_PERIOD_PATTERNS.everyWeekend)) {
      add({ start: m.index!, end: m.index! + m[0].length, startDate: isoDate(refYear, 1, 1), endDate: isoDate(refYear, 12, 31), inlineRole: "stay", vague: true });
    }
  }

  return hits.sort((a, b) => a.start - b.start);
}

/** Booking vs. stay, from the closest cue word before the date (within the sentence). */
export function dateRole(before: string, inline?: "stay" | "booking"): "stay" | "booking" | "unknown" {
  if (inline) return inline;
  const window = before.slice(-45);
  const booking = [...window.matchAll(/\b(book|books|booked|booking|reserve|reserved|reservations?|purchase|valid|ends?|ending|expires?|expiring)\b/gi)].at(-1);
  const stay = [...window.matchAll(/\b(stay|stays|stayed|staying|nights?|check-?ins?|travel|arrive|arrivals?|visit)\b/gi)].at(-1);
  if (booking && (!stay || booking.index! > stay.index!)) return "booking";
  if (stay) return "stay";
  return "unknown";
}
