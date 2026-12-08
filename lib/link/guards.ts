import { clockTimeSpans, parseSchedule } from "@/lib/extract/details";
import { findDates } from "@/lib/extract/dates";
import { numbersWrittenIn } from "@/lib/extract/families";
import { formatDate } from "@/lib/dates";

/**
 * Deterministic guards for source linking (lib/link/decide.ts). The model proposes which record a sentence relies on;
 * these rules then insist that every figure the sentence states is in that record. Both sides are read with the same
 * parsers (numbers: `numbersWrittenIn`; times, days, around-the-clock wording: `parseSchedule`; dates: `findDates`), so a
 * figure counts the same way whether it is in the email or in the record. Generic English only; pure.
 */

/** The figures one text states. */
export interface Figures {
  /** Amounts, counts, percentages, multipliers, after times, dates and around-the-clock wording are removed. */
  numbers: number[];
  /** Clock times, in minutes after midnight. */
  times: number[];
  /** Days of the week named (0 = Sunday). */
  days: number[];
  /** Dates named: an exact date has start = end; "by Dec 15" has start null. */
  dates: Array<{ start: string | null; end: string }>;
  /** Around the clock ("24/7", "24-hour", "around the clock"). */
  allHours: boolean;
  /** Every day ("daily", "every night", "7 days a week"). */
  everyDay: boolean;
  /**
   * Words with a digit that none of the parsers above read ("200s", "3rd", "5k"). The guards cannot compare them with a
   * record, so each one counts as a figure the record lacks.
   */
  unread: string[];
}

/** What a catalog entry states, for the guards: its figures, plus whether it says the thing is free or charged. */
export interface GuardData extends Omit<Figures, "dates" | "unread"> {
  /** ISO dates the fact states (not the record's validity windows). */
  dates: string[];
  /** The fact says the thing is free, complimentary or included. */
  free: boolean;
  /** The fact says the thing carries a charge. */
  charged: boolean;
  /** False when the fact says the hotel does not offer the thing. */
  available: boolean;
}

/** Around-the-clock and every-day wording whose digits are not amounts ("24/7", "24-hour", "7 days a week"). */
const ALL_HOURS_WORDING = /\b24\s?\/\s?7\b|\b24[- ]hours?\b|\b24\s+hours(?:\s+a\s+day)?\b|\b(?:seven|7)\s+(?:days|nights)\s+a\s+week\b/gi;

/** "Free", "complimentary", "included", "at no charge", "on us" and the like. */
export const FREE_WORDING =
  /\b(?:free(?:\s+of\s+charge)?|complimentary|included|includes|inclusive|on\s+the\s+house|on\s+us|gratis|(?:at\s+)?no\s+(?:extra\s+|additional\s+)?(?:charge|cost|fee)s?|without\s+(?:charge|cost)|at\s+no\s+cost)\b/i;

/** Negation, once the free wording above is removed ("no pool", "not available", "isn't offered"). */
const NEGATION = /\b(?:no|not|never|none|without|cannot)\b|n't\b/i;

/** `text` with the spans' characters as spaces. Spans are UTF-16 offsets (from `matchAll`), so is the indexing. */
function blank(text: string, spans: Array<{ start: number; end: number }>): string {
  const chars = text.split("");
  for (const s of spans) for (let i = s.start; i < s.end && i < chars.length; i++) chars[i] = " ";
  return chars.join("");
}

const UNIT_WORDS = "zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety";
/** A hyphen joining two words ("one-night", "twenty-five"): read as a space, so a number word joined to a noun is read. */
const WORD_HYPHEN = /(?<=[a-z])-(?=[a-z])/gi;
/** "a"/"an" right before a number word is an article ("a one-night stay"), not the number one. */
const ARTICLE_BEFORE_NUMBER = new RegExp(`\\ban?(?=\\s+(?:${UNIT_WORDS})\\b)`, "gi");
/** Digit runs the shared number parser reads (lib/extract/families.ts `numbersWrittenIn`, steps 1 and 2). */
const READ_DIGITS = [/(?<![0-9a-zA-Z.])(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?![0-9a-zA-Z.])/g, /\b\d+(?:\.\d+)?\s*[x\u00d7]\b/gi];

/** A full stop right after a digit that ends the sentence or the text ("$23."), which the shared parser would not read. */
const STOP_AFTER_DIGIT = /(?<=\d)\.(?!\d)/g;

/** Prepare text for the number parser, keeping every character position (spans found on the original stay valid). */
function forNumbers(text: string): string {
  return text.replace(WORD_HYPHEN, " ").replace(STOP_AFTER_DIGIT, " ").replace(ARTICLE_BEFORE_NUMBER, (m) => " ".repeat(m.length));
}

/** Words with a digit left once dates, times, around-the-clock wording and every digit run the parser reads are removed. */
function unreadDigits(text: string): string[] {
  let rest = text;
  for (const re of READ_DIGITS) rest = rest.replace(re, (m) => " ".repeat(m.length));
  return [...rest.matchAll(/[^\s,;:!?()"“”]*\d[^\s,;:!?()"“”]*/g)].map((m) => m[0].replace(/[.]+$/, ""));
}

/** Every figure a text states. `reference` resolves dates without a year (the campaign's send date). */
export function figuresIn(text: string, reference: string): Figures {
  const schedule = parseSchedule(text);
  const dateHits = findDates(text, reference).filter((h) => !h.vague);
  const spans = [
    ...dateHits.map((h) => ({ start: h.start, end: h.end })),
    ...clockTimeSpans(text),
    ...[...text.matchAll(ALL_HOURS_WORDING)].map((m) => ({ start: m.index!, end: m.index! + m[0].length })),
  ];
  const rest = forNumbers(blank(text, spans));
  return {
    numbers: numbersWrittenIn(rest),
    unread: unreadDigits(rest),
    times: [...new Set(schedule.times)],
    days: [...schedule.days],
    dates: dateHits.map((h) => ({ start: h.invalid ? h.endDate : h.startDate, end: h.endDate })),
    allHours: schedule.allHours,
    everyDay: schedule.everyDay,
  };
}

export const saysFree = (text: string) => FREE_WORDING.test(text);
export const saysNegation = (text: string) => NEGATION.test(text.replace(new RegExp(FREE_WORDING.source, "gi"), " "));

/** Negative words in idioms that deny nothing ("no need to book", "without leaving the hotel", "don't miss"). */
const NON_DENIAL =
  /\bno\s+(?:need|wonder|matter|problem|better|more\s+than|less\s+than)\b|\bnot\s+(?:only|just|to\s+be\s+missed)\b|\bnever\s+(?:miss|been\s+easier)\b|\bwithout\s+(?:leaving|having\s+to|ever|the\s+(?:hassle|fuss|wait))\b|\b(?:don['’]t|do\s+not)\s+(?:miss|forget|wait)\b|\bcan['’]t\s+wait\b|\bwon['’]t\s+(?:need|have\s+to|find)\b/gi;
/** The sentence says the thing is not there or not offered: negation outside free wording and harmless idioms. */
const saysDenial = (text: string) => saysNegation(text.replace(NON_DENIAL, " ").replace(/['’]/g, "'"));

/** Combine several entries' guard data: a sentence may rely on up to three records together. */
export function unionGuard(all: GuardData[]): GuardData {
  return {
    numbers: [...new Set(all.flatMap((g) => g.numbers))],
    times: [...new Set(all.flatMap((g) => g.times))],
    days: [...new Set(all.flatMap((g) => g.days))],
    dates: [...new Set(all.flatMap((g) => g.dates))],
    allHours: all.some((g) => g.allHours),
    everyDay: all.some((g) => g.everyDay),
    free: all.some((g) => g.free),
    charged: all.some((g) => g.charged),
    available: all.every((g) => g.available),
  };
}

const DAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const clock = (m: number) => {
  const h = Math.floor(m / 60);
  const min = m % 60;
  if (m === 0) return "midnight";
  if (m === 720) return "noon";
  return `${h % 12 === 0 ? 12 : h % 12}${min ? `:${String(min).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
};

export interface GuardResult {
  /** (a) every number, time, day and date in the sentence is in the records. */
  figures: boolean;
  /** (b) "free" in the sentence is backed by a free fact, and no proposed fact carries a charge. */
  free: boolean;
  /** No proposed fact says the hotel does not offer the thing, or the sentence says it is not offered either. */
  available: boolean;
  /**
   * Plain-language mismatches. Each one is a deterministic difference between the sentence and the records: a figure the
   * records lack, free against charged, or a thing offered against one the records say is not offered.
   */
  mismatches: string[];
}

/** Check one sentence (claim text with its context) against the union of the proposed entries' guard data. */
export function checkGuards(text: string, reference: string, guard: GuardData): GuardResult {
  const f = figuresIn(text, reference);
  const mismatches: string[] = [];
  for (const n of f.numbers) if (!guard.numbers.some((x) => Math.abs(x - n) < 0.005)) mismatches.push(`the sentence states ${n}, which the record does not`);
  for (const w of f.unread) mismatches.push(`the sentence states "${w}", a figure the rules cannot read or find in the record`);
  if (!guard.allHours) for (const t of f.times) if (!guard.times.includes(t)) mismatches.push(`the sentence states ${clock(t)}, which the record does not`);
  if (f.allHours && !guard.allHours) mismatches.push("the sentence says around the clock, and the record does not");
  if (f.everyDay && !(guard.everyDay || guard.allHours)) mismatches.push("the sentence says every day, and the record does not");
  if (!(guard.everyDay || guard.allHours) && guard.days.length)
    for (const d of f.days) if (!guard.days.includes(d)) mismatches.push(`the sentence names ${DAY_NAME[d]}, which the record does not`);
  if (!(guard.everyDay || guard.allHours) && !guard.days.length && f.days.length) mismatches.push(`the sentence names ${f.days.map((d) => DAY_NAME[d]).join(", ")}, and the record names no days`);
  for (const d of f.dates) {
    const inside = guard.dates.some((x) => (d.start === null ? x === d.end : d.start <= x && x <= d.end));
    if (!inside) mismatches.push(`the sentence states ${d.start && d.start !== d.end ? `${formatDate(d.start)} to ${formatDate(d.end)}` : formatDate(d.end)}, which the record does not`);
  }
  const figures = mismatches.length === 0;
  let free = true;
  if (saysFree(text)) {
    if (guard.charged) {
      free = false;
      mismatches.push("the sentence says it is free or included, and the record says it is charged");
    } else if (!guard.free) {
      free = false;
      mismatches.push("the sentence says it is free or included, and the record does not");
    }
  }
  // A record saying the hotel does not offer the thing agrees with a sentence that says so too ("pets aren't permitted").
  let available = true;
  if (!guard.available && !saysNegation(text)) {
    available = false;
    mismatches.push("the sentence offers it, and the record says it is not offered");
  } else if (guard.available && saysDenial(text)) {
    // The converse: a sentence denying what the record offers ("guests cannot use the pool") is not backed by it.
    available = false;
    mismatches.push("the sentence says it is not offered, and the record says it is");
  }
  return { figures, free, available, mismatches };
}

/* ------------------------------------------------------------------ */
/* Distinctive terms                                                   */
/* ------------------------------------------------------------------ */

/**
 * A proposed record must share at least one distinctive term with the sentence (lib/link/catalog.ts computes each entry's
 * terms from its structured data and statement). Words are lower-cased and lightly stemmed; function words, numbers,
 * month and weekday names and currency words never count. Which words are distinctive is decided by how many catalog
 * entries use them (`DISTINCTIVE_SHARE`), not by a word list.
 */

/** Minimal English function words. */
const STOPWORDS = new Set(
  (
    "a an the and or but nor of to in on at by for from with without into onto upon over under than then as is are was were be been being am pm " +
    "it its this that these those there here you your yours we our ours us they their them he she his her i my me " +
    "do does did has have had will would can could may might shall should must also just so too very more most all any each every per " +
    "no not none only own same such what when where which who whom why how if up out off about after before while"
  ).split(" "),
);
const NUMBER_WORD = new RegExp(`^(?:${UNIT_WORDS}|hundred|thousand|million|once|twice|double|triple)$`);
const CALENDAR_WORD =
  /^(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/;
const CURRENCY_WORD = /^(?:dollar|dollars|euro|euros|usd|eur|gbp|pound|pounds|cent|cents)$/;

/** Light stemming: plural s / es / ies, -ing, -ed, a final e. Applied the same way to sentences and records. */
export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith("ies")) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && /(?:s|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !/(?:ss|us|is)$/.test(w)) w = w.slice(0, -1);
  const before = w;
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  if (w !== before && /([b-df-hj-np-tv-z])\1$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

const excludedWord = (w: string) => STOPWORDS.has(w) || NUMBER_WORD.test(w) || CALENDAR_WORD.test(w) || CURRENCY_WORD.test(w) || /\d/.test(w) || w.length < 2;
/** Checked on the word as written and on its plural-free form ("Sundays", "dollars"). */
const excluded = (raw: string) => excludedWord(raw) || excludedWord(raw.replace(/(?<=..)s$/, ""));

/**
 * The stemmed content words of a text, in order. A hyphenated word gives its parts and the parts joined ("wi-fi" gives
 * "wifi"; "self-parking" gives "self", "park" and "selfpark"); the joined form is kept out of the sequence used for phrases.
 */
function contentWords(text: string): { sequence: string[]; joined: string[] } {
  const sequence: string[] = [];
  const joined: string[] = [];
  const words = text.toLowerCase().replace(/[’‘`]/g, "'").replace(/'s\b/g, "").replace(/'/g, "").match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? [];
  for (const w of words) {
    const parts = w.split("-");
    for (const p of parts) if (!excluded(p)) sequence.push(stem(p));
    if (parts.length > 1) {
      const j = parts.join("");
      if (!excluded(j)) joined.push(stem(j));
    }
  }
  return { sequence, joined };
}

/** Longest phrase (in content words) matched as one term: feature synonyms such as "food and beverage credit". */
export const MAX_PHRASE_WORDS = 4;

/** Single terms of a text: its stemmed content words. */
export function wordTerms(text: string): string[] {
  const { sequence, joined } = contentWords(text);
  return [...new Set([...sequence, ...joined])];
}

/** A phrase as one term: its stemmed content words joined by spaces (a single word is a word term). */
export function phraseTerm(phrase: string): string | undefined {
  const { sequence } = contentWords(phrase);
  return sequence.length && sequence.length <= MAX_PHRASE_WORDS ? sequence.join(" ") : undefined;
}

/** Every term a sentence holds: its words, and every run of two to MAX_PHRASE_WORDS content words. */
export function sentenceTerms(text: string): Set<string> {
  const { sequence, joined } = contentWords(text);
  const out = new Set([...sequence, ...joined]);
  for (let n = 2; n <= MAX_PHRASE_WORDS; n++) for (let i = 0; i + n <= sequence.length; i++) out.add(sequence.slice(i, i + n).join(" "));
  return out;
}

/** The distinctive terms an entry shares with a sentence (empty: the record has nothing in common with it). */
export function sharedTerms(text: string | Set<string>, entryTerms: string[]): string[] {
  const terms = typeof text === "string" ? sentenceTerms(text) : text;
  return entryTerms.filter((t) => terms.has(t));
}
