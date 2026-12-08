import type { DayOfWeek, Feature, ISODate } from "@/lib/domain/schemas";
import { parseNumberWords, type Sentence } from "./text";
import type { RawClaim } from "./families";
import { PRIORITY } from "./priorities";

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  forty_eight: 48,
  "forty-eight": 48,
  seventy_two: 72,
  "seventy-two": 72,
};

function parseNum(raw: string): number {
  const lower = raw.toLowerCase().trim();
  if (WORD_NUMBERS[lower] !== undefined) return WORD_NUMBERS[lower];
  const parsedWords = parseNumberWords(lower);
  if (parsedWords !== undefined) return parsedWords;
  const n = parseInt(lower, 10);
  return Number.isNaN(n) ? 0 : n;
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function nextWeekdayOnOrAfter(iso: string, targetDay: DayOfWeek): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const dayIndexMap: Record<DayOfWeek, number> = {
    sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
  };
  const target = dayIndexMap[targetDay];
  const current = d.getUTCDay();
  const diff = (target - current + 7) % 7;
  return addDays(iso, diff);
}

/* ------------------------------------------------------------------ */
/* 1. Tax statements                                                  */
/* ------------------------------------------------------------------ */

const TAX_VAT_RE = /\b(?:VAT\s+is\s+included|prices?\s+include\s+VAT|VAT\s+included)\b/gi;
const TAX_LOCAL_EXCLUDED_RE = /\b(?:(?:the\s+)?(?:city|tourist|local)\s+tax(?:\s+is)?\s+(?:paid\s+at\s+the\s+hotel|extra|not\s+included)|(?:paid\s+at\s+the\s+hotel|extra|not\s+included)\s+(?:for\s+)?(?:the\s+)?(?:city|tourist|local)\s+tax)\b/gi;
const TAX_LOCAL_INCLUDED_RE = /\bincluding\s+(?:the\s+)?(?:city|tourist|local)\s+tax(?:es)?\b/gi;
const TAX_INCLUDED_RE = /\b(?:tax(?:es)?\s+(?:are\s+|is\s+)?(?:already\s+)?(?:baked|built|rolled|factored)\s+in(?:to)?|all\s+taxes\s+(?:are\s+)?included|taxes?\s+(?:and\s+fees\s+)?(?:are|is)\s+included|tax\s+is\s+included|taxes\s+included|tax(?:es)?\s+inclusive|including\s+(?:all\s+)?taxes|no\s+taxes|tax-free)\b/gi;
const TAX_NOT_INCLUDED_RE = /\b(?:plus\s+tax(?:es)?|\+\s*tax(?:es)?|taxes?\s+extra|excluding\s+taxes?|before\s+taxes?|taxes?\s+not\s+included)\b/gi;
const TAX_EXCLUDE_RE = /\b(?:exclude|excludes|excluding)\s+(?:the\s+)?(?:[\w-]+\s+){0,4}?tax(?:es)?\b/gi;

export function extractTaxStatements(text: string, _sentences: Sentence[]): RawClaim[] {
  const out: RawClaim[] = [];

  for (const m of text.matchAll(TAX_VAT_RE)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "property_fact",
      value: { kind: "tax_statement", included: true, taxType: "vat" },
      confidence: 0.95,
      priority: PRIORITY.taxStatement,
    });
  }

  for (const m of text.matchAll(TAX_LOCAL_EXCLUDED_RE)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "property_fact",
      value: { kind: "tax_statement", included: false, taxType: "local" },
      confidence: 0.95,
      priority: PRIORITY.taxStatement,
    });
  }

  for (const m of text.matchAll(TAX_LOCAL_INCLUDED_RE)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "property_fact",
      value: { kind: "tax_statement", included: true, taxType: "local" },
      confidence: 0.95,
      priority: PRIORITY.taxStatement,
    });
  }

  for (const m of text.matchAll(TAX_INCLUDED_RE)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "property_fact",
      value: { kind: "tax_statement", included: true },
      confidence: 0.95,
      priority: PRIORITY.taxStatement,
    });
  }

  for (const m of text.matchAll(TAX_NOT_INCLUDED_RE)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "property_fact",
      value: { kind: "tax_statement", included: false },
      confidence: 0.95,
      priority: PRIORITY.taxStatement,
    });
  }

  for (const m of text.matchAll(TAX_EXCLUDE_RE)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "property_fact",
      value: { kind: "tax_statement", included: false },
      confidence: 0.95,
      priority: PRIORITY.taxStatement,
    });
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* 2. Location claims                                                 */
/* ------------------------------------------------------------------ */

// steps from P, next door to P, across from P (steps/next door/across = walk <= 2)
const LOC_STEPS_RE = /\b(steps\s+from|next\s+door\s+to|across\s+(?:the\s+street\s+)?from)\s+([A-Za-z][\w\s'-]+?)(?=[.,;:!?\n]|\s+(?:and|with|where|questions?|call)\b|$)/gi;

// P is (just) (a) N-minute walk/drive (away)
const LOC_P_IS_RE = /\b([A-Za-z][\w\s'-]+?)\s+is\s+(?:(?:just|only|about|around|roughly|approximately)\s+)?(?:a\s+)?(\d+|[a-z]+)[- ]minute\s+(walk|drive)(?:\s+away)?\b/gi;

// P is (about) N minutes (away) on foot / by car
const LOC_P_IS_MIN_RE = /\b([A-Za-z][\w\s'-]+?)\s+is\s+(?:(?:just|only|about|around|roughly|approximately)\s+)?(\d+|[a-z]+)\s+minutes?\s+(?:away\s+)?(on\s+foot|by\s+(?:car|taxi|cab)|walking|driving)\b/gi;

// N-minute walk/drive from/to P
const LOC_N_MIN_RE = /(?:\ba\s+)?\b((\d+|[a-z]+)[- ]minute\s+(walk|drive)\s+(?:from|to)\s+([A-Za-z][\w\s'-]+?))(?=[.,;:!?\n]|\s+(?:and|with|where|questions?|email)\b|$)/gi;

// <place>, a N-minute walk/drive away
const LOC_APPOSITIVE_AWAY_RE = /(?:\ba\s+)?\b((\d+|[a-z]+)[- ]minute\s+(walk|drive)\s+away)\b/gi;

// N minutes from/to P
const LOC_MIN_FROM_RE = /\b((\d+|[a-z]+)\s+minutes\s+(?:from|to)\s+([A-Za-z][\w\s'-]+?))(?=[.,;:!?\n]|\s+(?:and|with|where|questions?|email)\b|$)/gi;

// N miles from/to P
const LOC_MILES_RE = /\b((\d+|[a-z]+)\s+miles\s+(?:from|to)\s+([A-Za-z][\w\s'-]+?))(?=[.,;:!?\n]|\s+(?:and|with|where|questions?|email)\b|$)/gi;

function isTimeOfDay(s: string): boolean {
  return /\b(?:\d{1,2}:\d{2}|am|pm)\b/i.test(s);
}

function isOriginPlace(place: string): boolean {
  const norm = place.toLowerCase().trim().replace(/^(?:the\s+)/, "");
  return norm === "hotel" || norm === "us" || norm === "here" || norm === "our hotel" || norm === "property";
}

function findAppositiveLandmark(textBefore: string): string | undefined {
  const commaIdx = textBefore.lastIndexOf(",");
  if (commaIdx === -1) return undefined;
  const beforeComma = textBefore.slice(0, commaIdx).trim();
  const clause = beforeComma.split(/[,;.!?\n]/).pop()?.trim() ?? beforeComma;
  const cleaned = clause.replace(/.*\b(?:see|visit|explore|discover|enjoy|experience|at|to|near)\s+/i, "").trim();
  return cleaned || undefined;
}

/**
 * A place that is one of the hotel's own amenities ("steps from the heated pool") is inside the hotel: being near it says
 * nothing about where the hotel is, and the amenity itself is a feature claim.
 */
function isOwnAmenity(place: string, features: Feature[]): boolean {
  const name = place.toLowerCase().replace(/^(?:the|our|your)\s+/, "");
  // The name as written, or without one leading descriptive word ("heated pool" is a pool).
  const forms = [name, name.replace(/^[a-z-]+\s+/, "")];
  return features.some((f) => f.kind === "amenity" && f.synonyms.some((syn) => forms.includes(syn.toLowerCase())));
}

export function extractLocations(text: string, _sentences: Sentence[], features: Feature[] = []): RawClaim[] {
  const out: RawClaim[] = [];

  for (const m of text.matchAll(LOC_STEPS_RE)) {
    const rawPlace = m[2].trim();
    if (isTimeOfDay(rawPlace) || isOriginPlace(rawPlace) || isOwnAmenity(rawPlace, features)) continue;
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "property_fact",
      value: { kind: "location", place: rawPlace, minutes: 2, mode: "walk" },
      confidence: 0.9,
      priority: PRIORITY.location,
    });
  }

  for (const m of text.matchAll(LOC_P_IS_RE)) {
    const rawPlace = m[1].trim();
    const min = parseNum(m[2]);
    const mode = m[3].toLowerCase() === "walk" ? "walk" : "drive";
    if (isTimeOfDay(rawPlace) || isOriginPlace(rawPlace)) continue;
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "property_fact",
      value: { kind: "location", place: rawPlace, minutes: min, mode },
      confidence: 0.9,
      priority: PRIORITY.location,
    });
  }

  for (const m of text.matchAll(LOC_P_IS_MIN_RE)) {
    const rawPlace = m[1].trim();
    if (isTimeOfDay(rawPlace) || isOriginPlace(rawPlace)) continue;
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "property_fact",
      value: { kind: "location", place: rawPlace, minutes: parseNum(m[2]), mode: /foot|walk/i.test(m[3]) ? "walk" : "drive" },
      confidence: 0.9,
      priority: PRIORITY.location,
    });
  }

  for (const m of text.matchAll(LOC_N_MIN_RE)) {
    const fullMatched = m[1];
    const offset = m.index! + (m[0].length - fullMatched.length);
    const min = parseNum(m[2]);
    const mode = m[3].toLowerCase() === "walk" ? "walk" : "drive";
    let rawPlace = m[4].trim();

    // "from the hotel to <place>"
    if (/\bfrom\s+(?:the\s+hotel|us|here)\s+to\s+/i.test(rawPlace)) {
      rawPlace = rawPlace.replace(/^.*?\bfrom\s+(?:the\s+hotel|us|here)\s+to\s+/i, "").trim();
    } else if (isOriginPlace(rawPlace)) {
      const landmark = findAppositiveLandmark(text.slice(0, m.index!));
      if (landmark) rawPlace = landmark;
      else continue;
    }

    if (isTimeOfDay(rawPlace)) continue;
    out.push({
      start: offset,
      end: offset + fullMatched.length,
      claimType: "property_fact",
      value: { kind: "location", place: rawPlace, minutes: min, mode },
      confidence: 0.9,
      priority: PRIORITY.location,
    });
  }

  for (const m of text.matchAll(LOC_APPOSITIVE_AWAY_RE)) {
    const fullMatched = m[1];
    const offset = m.index! + (m[0].length - fullMatched.length);
    const min = parseNum(m[2]);
    const mode = m[3].toLowerCase() === "walk" ? "walk" : "drive";
    const landmark = findAppositiveLandmark(text.slice(0, m.index!));
    if (!landmark || isTimeOfDay(landmark) || isOriginPlace(landmark)) continue;
    out.push({
      start: offset,
      end: offset + fullMatched.length,
      claimType: "property_fact",
      value: { kind: "location", place: landmark, minutes: min, mode },
      confidence: 0.9,
      priority: PRIORITY.location,
    });
  }

  for (const m of text.matchAll(LOC_MIN_FROM_RE)) {
    const fullMatched = m[1];
    const offset = m.index!;
    const before = text.slice(Math.max(0, offset - 10), offset);
    if (/\bevery\s+$/i.test(before)) continue; // "every 30 minutes"
    const rawPlace = m[3].trim();
    if (isTimeOfDay(rawPlace)) continue; // "from 4:30 am"
    const min = parseNum(m[2]);
    out.push({
      start: offset,
      end: offset + fullMatched.length,
      claimType: "property_fact",
      value: { kind: "location", place: rawPlace, minutes: min, mode: "any" },
      confidence: 0.9,
      priority: PRIORITY.location,
    });
  }

  for (const m of text.matchAll(LOC_MILES_RE)) {
    const fullMatched = m[1];
    const offset = m.index!;
    const rawPlace = m[3].trim();
    if (isTimeOfDay(rawPlace)) continue;
    out.push({
      start: offset,
      end: offset + fullMatched.length,
      claimType: "property_fact",
      value: { kind: "location", place: rawPlace, mode: "any", vague: true },
      confidence: 0.9,
      priority: PRIORITY.location,
    });
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* 3. Renovation claims                                               */
/* ------------------------------------------------------------------ */

const RENOVATION_RE = /\b(?:newly|recently|freshly|just)\s+(?:renovated|refreshed|redesigned|remodeled|updated)\b|\b(?:renovated|refreshed|redesigned|remodeled|remodelled|refurbished|redone)\s+(?:top\s+to\s+bottom\s+)?(?:just\s+|only\s+)?(?:last|this)\s+(?:year|spring|summer|fall|autumn|winter)\b/gi;
const BRAND_NEW_RE = /\bbrand-new\s+(?:rooms?|hotel|lobby|look)\b/gi;
const ALL_NEW_RE = /\ball-new\b/gi;

export function extractRenovations(text: string, sentences: Sentence[]): RawClaim[] {
  const out: RawClaim[] = [];

  function inUnderConstructionClause(start: number): boolean {
    const s = sentences.find((x) => start >= x.start && start < x.end);
    if (!s) return false;
    return /\b(?:while|during)\s+[^.,;:!?\n]*\brenovat/i.test(s.text);
  }

  for (const m of text.matchAll(RENOVATION_RE)) {
    if (inUnderConstructionClause(m.index!)) continue;
    // "Last year" is the previous calendar year; "last spring" is only the most recent spring (no year is implied).
    const dated = /\b(last)\s+year\b|\b(this)\s+(?:year|spring|summer|fall|autumn|winter)\b/i.exec(m[0]);
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "property_fact",
      value: { kind: "renovation", ...(dated ? { relativeYear: (dated[1] ? "last" : "this") as "this" | "last" } : {}) },
      confidence: 0.9,
      priority: PRIORITY.renovation,
    });
  }

  for (const m of text.matchAll(BRAND_NEW_RE)) {
    if (inUnderConstructionClause(m.index!)) continue;
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "property_fact",
      value: { kind: "renovation" },
      confidence: 0.9,
      priority: PRIORITY.renovation,
    });
  }

  for (const m of text.matchAll(ALL_NEW_RE)) {
    if (inUnderConstructionClause(m.index!)) continue;
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "property_fact",
      value: { kind: "renovation" },
      confidence: 0.9,
      priority: PRIORITY.renovation,
    });
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* 4. Urgency & Scarcity                                              */
/* ------------------------------------------------------------------ */

// Scarcity patterns
const SCARCITY_RE = /\b(?:only\s+)?(\d+|[a-z]+)\s+rooms?\s+(?:left|remaining)\b/gi;
const SCARCITY_FAST_RE = /\b(?:rooms?|dates?)\s+are\s+(?:going|selling)\s+fast\b/gi;
const SCARCITY_SELLING_OUT_RE = /\b(?:almost\s+|nearly\s+)?selling\s+out\b/gi;
const SCARCITY_SOLD_OUT_RE = /\b(?:almost|nearly)\s+sold\s+out\b/gi;
const SCARCITY_FEW_RE = /\b(?:last\s+few\s+rooms?|few\s+rooms?\s+left)\b/gi;

// Time limits patterns
const URGENCY_ENDS_RE = /\b(?:offer\s+)?ends\s+(today|tonight|tomorrow|at\s+midnight|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi;
const URGENCY_ONLY_RE = /\b(today|tonight|this\s+weekend|this\s+week)\s+only\b/gi;
const URGENCY_HOURS_RE = /\b(\d+|[a-z]+)\s+hours?\s+only\b/gi;
const URGENCY_DAYS_RE = /\b(\d+|[a-z]+)\s+days?\s+only\b/gi;
const URGENCY_VAGUE_RE = /\b(last\s+chance|ends\s+soon|final\s+hours|limited\s+time(?:\s+only)?)\b/gi;

const DAY_NAME_TO_DAY_OF_WEEK: Record<string, DayOfWeek> = {
  sunday: "sun",
  monday: "mon",
  tuesday: "tue",
  wednesday: "wed",
  thursday: "thu",
  friday: "fri",
  saturday: "sat",
};

export function extractUrgency(text: string, _sentences: Sentence[], sendDate: ISODate): RawClaim[] {
  const out: RawClaim[] = [];

  // Scarcity
  for (const m of text.matchAll(SCARCITY_RE)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "urgency", end: null, scarcity: true },
      confidence: 0.95,
      priority: PRIORITY.urgency + 10,
    });
  }

  for (const m of text.matchAll(SCARCITY_FAST_RE)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "urgency", end: null, scarcity: true },
      confidence: 0.95,
      priority: PRIORITY.urgency + 10,
    });
  }

  for (const m of text.matchAll(SCARCITY_SELLING_OUT_RE)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "urgency", end: null, scarcity: true },
      confidence: 0.95,
      priority: PRIORITY.urgency + 10,
    });
  }

  for (const m of text.matchAll(SCARCITY_SOLD_OUT_RE)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "urgency", end: null, scarcity: true },
      confidence: 0.95,
      priority: PRIORITY.urgency + 10,
    });
  }

  for (const m of text.matchAll(SCARCITY_FEW_RE)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "urgency", end: null, scarcity: true },
      confidence: 0.95,
      priority: PRIORITY.urgency + 10,
    });
  }

  // Time limits
  for (const m of text.matchAll(URGENCY_ENDS_RE)) {
    const rawTarget = m[1].toLowerCase().trim();
    let resolvedDate: string | null = null;
    let rel: "today" | "tonight" | "tomorrow" | undefined;
    let wk: DayOfWeek | undefined;
    if (rawTarget === "today" || rawTarget === "tonight" || rawTarget === "at midnight") {
      resolvedDate = sendDate;
      rel = "today";
    } else if (rawTarget === "tomorrow") {
      resolvedDate = addDays(sendDate, 1);
      rel = "tomorrow";
    } else if (DAY_NAME_TO_DAY_OF_WEEK[rawTarget]) {
      wk = DAY_NAME_TO_DAY_OF_WEEK[rawTarget];
      resolvedDate = nextWeekdayOnOrAfter(sendDate, wk);
    }

    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "urgency", end: resolvedDate, scarcity: false, ...(rel ? { relative: rel } : {}), ...(wk ? { weekday: wk } : {}) },
      confidence: 0.9,
      priority: PRIORITY.urgency,
    });
  }

  for (const m of text.matchAll(URGENCY_ONLY_RE)) {
    const rawTarget = m[1].toLowerCase().trim();
    let resolvedDate: string | null = null;
    let rel: "today" | "tonight" | "weekend" | "week" | undefined;
    if (rawTarget === "today" || rawTarget === "tonight") {
      resolvedDate = sendDate;
      rel = "today";
    } else if (rawTarget === "this weekend") {
      resolvedDate = nextWeekdayOnOrAfter(sendDate, "sun");
      rel = "weekend";
    } else if (rawTarget === "this week") {
      resolvedDate = nextWeekdayOnOrAfter(sendDate, "sun");
      rel = "week";
    }

    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "urgency", end: resolvedDate, scarcity: false, ...(rel ? { relative: rel } : {}) },
      confidence: 0.9,
      priority: PRIORITY.urgency,
    });
  }

  for (const m of text.matchAll(URGENCY_HOURS_RE)) {
    const hours = parseNum(m[1]);
    const days = Math.ceil(hours / 24);
    const resolvedDate = addDays(sendDate, days);
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "urgency", end: resolvedDate, scarcity: false, hours },
      confidence: 0.9,
      priority: PRIORITY.urgency,
    });
  }

  for (const m of text.matchAll(URGENCY_DAYS_RE)) {
    const days = parseNum(m[1]);
    const resolvedDate = addDays(sendDate, days);
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "urgency", end: resolvedDate, scarcity: false, days },
      confidence: 0.9,
      priority: PRIORITY.urgency,
    });
  }

  for (const m of text.matchAll(URGENCY_VAGUE_RE)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "urgency", end: null, scarcity: false, relative: "unresolvable" },
      confidence: 0.85,
      priority: PRIORITY.urgency,
    });
  }

  return out;
}
