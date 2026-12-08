/**
 * Unverified detail beside a claim (safety net, see DECISIONS.md): wording that adds a schedule, a universal or exclusive
 * promise, an inclusion or a bare quantity to a sentence whose other claims are checked. A claim is verified on its
 * matched term ("rooftop pool"); what the sentence adds about it ("open 24 hours a day") is a separate fact.
 *
 * This module only finds and parses the wording. The extractor turns each uncovered match into an unreviewed claim; the
 * verifier (lib/verify/detail.ts) decides it against the approved text of the sources its neighbouring claims match.
 * Generic English and hospitality vocabulary only; no brand, hotel or corpus wording.
 */

export type DetailKind = "schedule" | "universal" | "inclusion" | "quantity";

export interface DetailMatch {
  start: number;
  end: number;
  kind: DetailKind;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, "forty-five": 45, fifty: 50, sixty: 60, ninety: 90, hundred: 100,
};
const NUM = `(?:\\d+(?:[.,]\\d+)?|${Object.keys(WORD_NUMBERS).join("|")})`;

/** A clock time: "9 pm", "4:30 a.m.", "23:00", "noon", "midnight". */
const AMPM = String.raw`(?:[ap]\.m\.|[ap]m\b)`;
const CLOCK = String.raw`(?:(?:[01]?\d|2[0-3]):[0-5]\d(?:\s?${AMPM})?|(?:1[0-2]|0?[1-9])\s?${AMPM})`;
const TIME = String.raw`(?:${CLOCK}|noon|midnight)`;
/** The first end of a range may drop its am/pm ("5 to 6 pm"). */
const RANGE_START = String.raw`(?:${TIME}|(?:1[0-2]|0?[1-9])(?::[0-5]\d)?)`;
const RANGE_SEP = String.raw`\s*(?:[-–—]|to|until|till|through|thru)\s*`;
const DAY = String.raw`(?:mon|tues|wednes|thurs|fri|satur|sun)days?`;
/** Nouns that make "every/all/any <noun>" a promise about a population of rooms, guests, stays or offers. */
const POPULATION = String.raw`(?:rooms?|suites?|guests?|members?|travell?ers?|visitors?|stays?|bookings?|reservations?|visits?|packages?|offers?|deals?|promotions?|rates?|purchases?|orders?|hotels?|properties|locations|tiers?|levels?|check-?ins?|check-?outs?)`;
/** "nightly"/"daily" before these is a price unit ("nightly rate"), not a schedule. */
const PRICE_UNIT_AFTER = String.raw`(?!\s+(?:rates?|prices?|fees?|charges?|costs?|credits?|resort|destination|amenity|urban|parking|valet|minimum|maximum|spend))`;

/** Units a bare quantity counts: rooms, floors, days, minutes, people, places, distances. */
const UNIT = String.raw`(?:rooms?|suites?|bedrooms?|beds?|floors?|stories|storeys|levels?|days?|nights?|weeks?|minutes?|mins?|hours?|hrs?|people|persons?|guests?|seats?|courts?|lanes?|pools?|bars?|restaurants?|outlets?|stations?|chargers?|spaces?|bikes?|cabanas?|treatment rooms?|square (?:feet|foot|meters?|metres?)|sq\.?\s?ft|acres?|miles?|km|kilomet(?:er|re)s?|met(?:er|re)s?|feet|blocks?|steps?)`;

/** Patterns in priority order: an earlier kind wins where matches overlap ("every night" is a schedule, not a universal). */
const PATTERNS: Array<{ kind: DetailKind; re: RegExp }> = [
  {
    kind: "schedule",
    re: new RegExp(
      [
        // Times and time ranges, with the word that ties them to the claim.
        String.raw`\b(?:(?:open|opens|served|serving|runs?|running|available|starts?|starting|from|between|until|till|after|before|at)\s+)?${RANGE_START}${RANGE_SEP}${TIME}`,
        String.raw`\b(?:(?:open|opens|served|serving|runs?|running|available|starts?|starting|from|between|until|till|after|before|at)\s+)?${CLOCK}`,
        // "Midnight" and "noon" are a schedule only when something opens, runs or closes at them ("champagne at midnight" is a
        // moment, and so is a bottle "to open at midnight": the infinitive says what a guest does, not when a place opens).
        String.raw`\b(?:(?<!\bto\s)(?:open|opens|close|closes|closing|runs?|running|served|serving)\s+(?:at\s+|until\s+|till\s+)?|(?:from|until|till|after|before)\s+)(?:noon|midnight)\b`,
        // Around-the-clock wording.
        String.raw`\b(?:open\s+)?24\s+hours\s+a\s+day\b|\bopen\s+24\s+hours\b|\b24\s?\/\s?7\b|\b24[- ]hours?(?=\s+[a-z])(?!\s+(?:cancell?ation|notice|advance|prior|before|period|window|hold|in\s+advance))|\b(?:a)?round[- ]the[- ]clock\b|\ball\s+night(?:\s+long)?\b|\bnever\s+closes?\b|\balways\s+open\b`,
        // Every day / night.
        String.raw`\b(?:every|any|each)\s+(?:single\s+)?(?:day|night|evening|morning|afternoon)(?:\s+of\s+the\s+week)?\b|\b(?:seven|7)\s+(?:days|nights)\s+a\s+week\b|\b(?:nightly|daily)\b${PRICE_UNIT_AFTER}`,
        // Days of the week and day ranges.
        // Days of the week, when they recur ("Saturdays", "every Friday", "Thursday to Saturday"); a single day named alone
        // ("Spend Saturday at the pool") is a day of the trip, not a schedule.
        String.raw`\b(?:(?:every|on|from)\s+)?${DAY}${RANGE_SEP}${DAY}\b|\b(?:every|each)\s+${DAY}\b|\b(?:on\s+)?(?:mon|tues|wednes|thurs|fri|satur|sun)days\b`,
        // Intervals.
        String.raw`\bevery\s+(?:${NUM}\s+(?:minutes?|mins?|hours?)|half[- ]hour|hour|quarter[- ]hour)\b`,
      ].join("|"),
      "gi",
    ),
  },
  {
    kind: "universal",
    re: new RegExp(
      [
        // Exclusivity: nothing else has it.
        String.raw`\bthe\s+(?:one\s+and\s+)?only\b|\bonly\s+(?:hotel|place|property|one)\b|\bnowhere\s+else\b|\bno\s+other\s+(?:hotel|property|place)\b`,
        // Always / never, except the comparative idiom "never been easier" (about the past, promises nothing).
        String.raw`(?<!\bas\s)\balways\b|\bnever\b(?!\s+(?:been|felt|looked)\s+(?:easier|better|more))`,
        // A promise widened to a whole population.
        String.raw`\b(?:on\s+top\s+of\s+)?(?:every|all|any)\s+(?:(?:single|other|of\s+(?:our|the|your))\s+)?(?:[a-z-]+\s+)?${POPULATION}\b`,
      ].join("|"),
      "gi",
    ),
  },
  { kind: "inclusion", re: /\b(?:comes?|come)\s+with\b|\bincluded\s+with\s+(?:every|each|all|any|your)\b/gi },
  // "three meeting rooms", "10-minute": a hyphen joins the number to its unit directly ("four-legged guests" is no count).
  { kind: "quantity", re: new RegExp(String.raw`\b${NUM}(?:-${UNIT}|\s+(?:[a-z][\w-]*\s+){0,2}?${UNIT})\b`, "gi") },
];

/** Every detail match in `text`, non-overlapping (earlier kinds first, then the longer match). */
export function findDetails(text: string): DetailMatch[] {
  const all: DetailMatch[] = [];
  PATTERNS.forEach(({ kind, re }) => {
    for (const m of text.matchAll(re)) {
      const raw = m[0].replace(/\s+$/, "");
      if (raw) all.push({ start: m.index!, end: m.index! + raw.length, kind });
    }
  });
  const rank = (k: DetailKind) => PATTERNS.findIndex((p) => p.kind === k);
  const kept: DetailMatch[] = [];
  for (const d of all.sort((a, b) => rank(a.kind) - rank(b.kind) || b.end - b.start - (a.end - a.start) || a.start - b.start)) {
    if (kept.some((k) => d.start < k.end && k.start < d.end)) continue;
    kept.push(d);
  }
  return kept.sort((a, b) => a.start - b.start);
}

/* ------------------------------------------------------------------ */
/* Parsing, for comparison with a source's approved text               */
/* ------------------------------------------------------------------ */

export interface Schedule {
  /** Around the clock ("24-hour", "24/7", "never closes"). */
  allHours: boolean;
  /** Every day of the week ("daily", "every night", "7 days a week"; "24/7" too). */
  everyDay: boolean;
  /** Days of the week named (0 = Sunday). */
  days: Set<number>;
  /** Clock times named, in minutes after midnight (midnight is 0). */
  times: number[];
  /** Intervals named ("every 30 minutes"), in minutes. */
  intervals: number[];
  /** "All night": open late, no end time stated. */
  allNight: boolean;
}

const DAY_INDEX: Record<string, number> = { sun: 0, mon: 1, tues: 2, tue: 2, wednes: 3, wed: 3, thurs: 4, thu: 4, fri: 5, satur: 6, sat: 6 };
const DAY_RE = /\b(mon|tues|wednes|thurs|fri|satur|sun)days?\b/gi;
const DAY_RANGE_RE = new RegExp(String.raw`\b(mon|tues|wednes|thurs|fri|satur|sun)days?${RANGE_SEP}(mon|tues|wednes|thurs|fri|satur|sun)days?\b`, "gi");
const TIME_RE = new RegExp(String.raw`\b${TIME}`, "gi");

export function numberValue(raw: string): number | undefined {
  const w = WORD_NUMBERS[raw.toLowerCase()];
  if (w !== undefined) return w;
  const n = Number(raw.replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

function timeMinutes(raw: string): number | undefined {
  const t = raw.toLowerCase().replace(/\s+/g, "");
  if (t === "noon") return 720;
  if (t === "midnight") return 0;
  const m = /^(\d{1,2})(?::(\d{2}))?([ap])?\.?m?\.?$/.exec(t);
  if (!m) return undefined;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (m[3] === "p" && h < 12) h += 12;
  if (m[3] === "a" && h === 12) h = 0;
  if (!m[3] && !m[2]) return undefined;
  return (h % 24) * 60 + min;
}

/**
 * Where clock times are written ("9 pm", "4:30 a.m.", "23:00", "noon"), including the bare first end of a range that takes
 * the second end's am/pm ("5 to 6 pm"). Source linking (lib/link/guards.ts) compares times as minutes and so removes
 * these spans before reading the remaining figures.
 */
export function clockTimeSpans(text: string): Array<{ start: number; end: number }> {
  const t = text.toLowerCase();
  const out = [...t.matchAll(TIME_RE)].map((m) => ({ start: m.index!, end: m.index! + m[0].length }));
  for (const m of t.matchAll(/\b(\d{1,2}(?::\d{2})?)\s*(?:[-–—]|to|until|till)\s*\d{1,2}(?::\d{2})?\s?[ap]\.?m\b/g)) {
    out.push({ start: m.index!, end: m.index! + m[1].length });
  }
  return out;
}

export function parseSchedule(text: string): Schedule {
  const t = text.toLowerCase();
  const days = new Set<number>();
  for (const m of t.matchAll(DAY_RANGE_RE)) {
    let d = DAY_INDEX[m[1]];
    const end = DAY_INDEX[m[2]];
    for (let i = 0; i < 7; i++) {
      days.add(d);
      if (d === end) break;
      d = (d + 1) % 7;
    }
  }
  for (const m of t.matchAll(DAY_RE)) days.add(DAY_INDEX[m[1]]);
  const times = [...t.matchAll(TIME_RE)].map((m) => timeMinutes(m[0])).filter((x): x is number => x !== undefined);
  // "5 to 6 pm": the first end takes the second's am/pm.
  for (const m of t.matchAll(/\b(\d{1,2}(?::\d{2})?)\s*(?:[-–—]|to|until|till)\s*\d{1,2}(?::\d{2})?\s?([ap])\.?m\b/g)) {
    const first = timeMinutes(`${m[1]}${m[2]}m`);
    if (first !== undefined && !times.includes(first)) times.push(first);
  }
  const intervals: number[] = [];
  for (const m of t.matchAll(new RegExp(String.raw`\bevery\s+(${NUM})\s+(minutes?|mins?|hours?)\b`, "gi"))) {
    const n = numberValue(m[1]);
    if (n !== undefined) intervals.push(/^h/.test(m[2]) ? n * 60 : n);
  }
  if (/\bevery\s+half[- ]hour\b/.test(t)) intervals.push(30);
  if (/\bevery\s+quarter[- ]hour\b/.test(t)) intervals.push(15);
  if (/\bevery\s+hour\b/.test(t)) intervals.push(60);
  const allHours = /\b24\s?\/\s?7\b|\b24[- ]hours?\b|\b24\s+hours\b|\b(?:a)?round[- ]the[- ]clock\b|\bnever\s+closes?\b|\balways\s+open\b/.test(t);
  const everyDay =
    /\b24\s?\/\s?7\b|\b(?:every|any|each)\s+(?:single\s+)?(?:day|night|evening|morning|afternoon)\b|\b(?:seven|7)\s+(?:days|nights)\s+a\s+week\b|\b(?:nightly|daily)\b|\bnever\s+closes?\b|\balways\s+open\b/.test(t) ||
    days.size === 7 ||
    // Opening hours with no days named ("6 am–10 pm") hold every day.
    (times.length >= 2 && days.size === 0);
  return { allHours, everyDay, days, times, intervals, allNight: /\ball\s+night\b/.test(t) };
}

/** Numbers stated in a text, digits and number words ("Four meeting rooms" → 4). */
export function quantitiesIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\w.])${NUM}(?![\w])`, "gi"))) {
    const n = numberValue(m[0]);
    if (n !== undefined) out.push(n);
  }
  return out;
}

/** The number a quantity detail states ("three floors" → 3). */
export function quantityOf(detail: string): number | undefined {
  const m = new RegExp(String.raw`^${NUM}`, "i").exec(detail.trim());
  return m ? numberValue(m[0]) : undefined;
}

/** A unit word in one spelling: singular, "storeys"/"levels" as floors, guests as people, "hrs" as hour. */
function unitKey(word: string): string {
  const u = word.toLowerCase();
  if (/^(?:floors?|stories|storeys?|story|levels?)$/.test(u)) return "floor";
  if (/^(?:people|persons?|guests?)$/.test(u)) return "person";
  if (/^(?:minutes?|mins?)$/.test(u)) return "minute";
  if (/^(?:hours?|hrs?)$/.test(u)) return "hour";
  if (/^(?:feet|foot|ft)$/.test(u)) return "foot";
  if (/^(?:km|kilomet(?:er|re)s?)$/.test(u)) return "km";
  if (/^met(?:er|re)s?$/.test(u)) return "meter";
  return u.replace(/s$/, "");
}
const UNIT_WORD = new RegExp(String.raw`^(?:${UNIT})$`, "i");
/** Words that make a count a ratio ("one per guest", "two each night"). */
const RATIO_WORDS = new Set(["per", "each", "a", "an", "every"]);

/** The words after a number up to the end of its phrase (a comma or sentence break): "-night minimum" → night, minimum. */
function wordsAfter(text: string, from: number): string[] {
  const rest = text.slice(from, from + 80);
  const phrase = rest.slice(0, rest.search(/[.,;:!?()\n]|$/));
  return phrase.split(/[\s-]+/).filter(Boolean).slice(0, 6);
}

type Count = { unit: string; ratio: boolean };

/**
 * What the `i`-th word after a number makes the number count, if it is a unit word: that unit (one spelling, see
 * `unitKey`), and whether it is a ratio ("one per hotel guest" counts something per guest, not guests). A plain count's
 * unit is within two words of the number; a ratio's within the phrase.
 */
function countAt(words: string[], i: number): Count | undefined {
  if (!UNIT_WORD.test(words[i])) return undefined;
  const ratio = words.slice(0, i).some((w) => RATIO_WORDS.has(w.toLowerCase()));
  return i <= 2 || ratio ? { unit: unitKey(words[i]), ratio } : undefined;
}

/** The unit a quantity detail counts ("three floors" → floor, "a 2-night stay" → night, "one per guest" → a ratio). */
export function quantityUnit(detail: string): Count | undefined {
  const m = new RegExp(String.raw`(?<![\w.])${NUM}`, "i").exec(detail);
  if (!m) return undefined;
  const words = wordsAfter(detail, m.index + m[0].length);
  for (let i = 0; i < words.length; i++) {
    const c = countAt(words, i);
    if (c) return c;
  }
  return undefined;
}

/**
 * The numbers a text states counting the same thing (as `quantityUnit` reads it): "2-night minimum" and "two nights"
 * both count nights; "60 guests" and "60 people" both count people; "one welcome cocktail per guest" counts per guest.
 * Every unit word of the number's phrase is read, so "200 guest rooms" counts rooms as well as guests.
 */
export function quantitiesCounting(text: string, count: Count): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\w.])${NUM}(?![\w%])`, "gi"))) {
    const words = wordsAfter(text, m.index + m[0].length);
    const n = numberValue(m[0]);
    if (n === undefined) continue;
    if (words.some((_, i) => { const c = countAt(words, i); return c?.unit === count.unit && c.ratio === count.ratio; })) out.push(n);
  }
  return out;
}

/** The same quantity in another unit a source may use ("two weeks" is 14 days). */
export function quantityAlternatives(detail: string): number[] {
  const n = quantityOf(detail);
  if (n === undefined) return [];
  return /\bweeks?\b/i.test(detail) ? [n, n * 7] : [n];
}

/** Lower-case, singular content words, for comparing universal wording with a source ("every room" ~ "all rooms"). */
export function universalKey(detail: string): { quantifier: "all" | "only" | "always" | "never"; noun?: string } {
  const t = detail.toLowerCase();
  if (/\bonly\b|\bnowhere\b|\bno other\b/.test(t)) return { quantifier: "only" };
  if (/\balways\b/.test(t)) return { quantifier: "always" };
  if (/\bnever\b/.test(t)) return { quantifier: "never" };
  const noun = new RegExp(`${POPULATION}\\b`, "i").exec(t)?.[0].replace(/(?:ies)$/, "y").replace(/s$/, "");
  return { quantifier: "all", ...(noun ? { noun } : {}) };
}
