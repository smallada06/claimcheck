/** Text utilities shared by the extractor's pattern families. */

export interface Sentence {
  index: number;
  start: number;
  end: number;
  text: string;
}

/**
 * Split text into sentences with offsets. Breaks on newlines and on . ! ? followed by whitespace and an
 * upper-case letter, digit, quote or currency symbol (so "incl. the fee" and "$12.50" don't split).
 */
const ABBREV_BEFORE_NUMBER = /(?:^|[^A-Za-z])(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|No|St|Rm|Ste)$/;
/** The first character after the whitespace at the sticky position (none: only whitespace remains). */
const NEXT_AFTER_SPACE = /\s*(\S?)/y;

/** Clause breaks inside a sentence. */
export const CLAUSE_BREAK = /[,;:()|–—]/;
/** Words trimmed from the ends of a flagged phrase (never from the risk wording itself). */
export const EDGE_WORDS: ReadonlySet<string> = new Set(["and", "or", "but", "plus", "so", "also", "then", "with", "at", "the", "a", "an", "of", "for", "to", "in", "on", "is", "are", "be", "it", "that", "which"]);

export function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  let start = 0;
  const push = (end: number) => {
    const raw = text.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (trimmed) out.push({ index: out.length, start: start + lead, end: start + lead + trimmed.length, text: trimmed });
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n") {
      push(i);
      start = i + 1;
    } else if ((ch === "." || ch === "!" || ch === "?") && /\s/.test(text[i + 1] ?? "")) {
      // The first character of the rest of the text after its leading whitespace (no copy of the rest: that made this
      // quadratic in the text length).
      NEXT_AFTER_SPACE.lastIndex = i + 1;
      const next = NEXT_AFTER_SPACE.exec(text)![1];
      // "Dec. 18", "Sept. 3", "No. 1": an abbreviation followed by a number is not a sentence end.
      const abbrevBeforeNumber = ch === "." && /^\d/.test(next) && ABBREV_BEFORE_NUMBER.test(text.slice(Math.max(0, i - 5), i));
      if (next === "" || (/^[A-Z0-9"“'$€(]/.test(next) && !abbrevBeforeNumber)) {
        push(i + 1);
        start = i + 1;
      }
    }
  }
  push(text.length);
  return out;
}

export function sentenceAt(sentences: Sentence[], offset: number): Sentence | undefined {
  return sentences.find((s) => offset >= s.start && offset < s.end) ?? sentences.at(-1);
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/** Case-insensitive whole-phrase matches of `phrase` in `text`. */
export function findPhrase(text: string, phrase: string): Array<{ start: number; end: number }> {
  const re = new RegExp(`(?<![\\w&])${escapeRegExp(phrase)}(?![\\w&])`, "gi");
  const out: Array<{ start: number; end: number }> = [];
  for (const m of text.matchAll(re)) out.push({ start: m.index!, end: m.index! + m[0].length });
  return out;
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

export function parseCount(word: string): number | undefined {
  const w = word.toLowerCase();
  if (/^\d+$/.test(w)) return Number(w);
  return NUMBER_WORDS[w];
}

/**
 * Invisible characters dropped before extraction: every Unicode format character (`\p{Cf}`: zero-width space and
 * joiners, U+2060, U+FEFF, soft hyphen, invisible operators, bidi controls, Mongolian vowel separator, tags) plus the
 * combining grapheme joiner U+034F. Left in, one of them inside "$289" splits the number in two.
 */
const INVISIBLE_CHARS = /^[\p{Cf}\u034F]$/u;
const SPACES_TO_NORMALIZE = /[\u00A0\u202F\u2007]/;

export interface NormalizedText {
  normalized: string;
  toOriginalOffset: (normOffset: number) => number;
  toOriginalSpan: (normStart: number, normEnd: number) => { start: number; end: number };
}

/**
 * Normalize compatibility characters (NFKC), strip invisible format characters (`INVISIBLE_CHARS`), and map
 * NBSP/narrow NBSP/figure space to a regular space.
 * Builds an offset map that maps any span in the normalized string back to original character offsets.
 */
export function normalizeTextWithOffsets(original: string): NormalizedText {
  let normalized = "";
  const normToOrigStart: number[] = [];
  const normToOrigEnd: number[] = [];

  let origIdx = 0;
  while (origIdx < original.length) {
    const code = original.charCodeAt(origIdx);
    // ASCII is unchanged by NFKC and holds no invisible or special space character: copy it as is.
    if (code < 0x80) {
      normToOrigStart.push(origIdx);
      normToOrigEnd.push(origIdx + 1);
      normalized += original[origIdx];
      origIdx++;
      continue;
    }
    let charLen = 1;
    if (code >= 0xd800 && code <= 0xdbff && origIdx + 1 < original.length) {
      charLen = 2;
    }
    const rawChar = original.slice(origIdx, origIdx + charLen);
    const startOfChar = origIdx;
    origIdx += charLen;

    if (INVISIBLE_CHARS.test(rawChar)) {
      continue;
    }

    let n = rawChar.normalize("NFKC");
    if (SPACES_TO_NORMALIZE.test(n)) {
      n = " ";
    }

    for (let k = 0; k < n.length; k++) {
      normToOrigStart.push(startOfChar);
      normToOrigEnd.push(origIdx);
      normalized += n[k];
    }
  }

  const toOriginalOffset = (normOffset: number): number => {
    if (normOffset >= normalized.length) return original.length;
    return normToOrigStart[Math.max(0, normOffset)] ?? original.length;
  };

  const toOriginalSpan = (normStart: number, normEnd: number): { start: number; end: number } => {
    const start = toOriginalOffset(normStart);
    const end = normEnd > normStart
      ? normToOrigEnd[Math.min(normalized.length, normEnd) - 1] ?? start
      : start;
    return { start, end };
  };

  return {
    normalized,
    toOriginalOffset,
    toOriginalSpan,
  };
}

const SMALL_NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  a: 1, an: 1,
};

/**
 * Small generic number-word parser up to the thousands.
 * Handles "one hundred twenty-nine", "a hundred and twenty-nine", "two hundred", "ninety-nine", etc.
 */
export function parseNumberWords(text: string): number | undefined {
  const clean = text.toLowerCase().replace(/[^a-z\s-]/g, "");
  const tokens = clean.split(/[\s-]+/).filter((t) => t && t !== "and");
  if (!tokens.length) return undefined;
  if (tokens.length === 1 && (tokens[0] === "a" || tokens[0] === "an")) return undefined;

  let total = 0;
  let current = 0;

  for (const token of tokens) {
    if (SMALL_NUMBER_WORDS[token] !== undefined) {
      current += SMALL_NUMBER_WORDS[token];
    } else if (token === "hundred") {
      if (current === 0) current = 1;
      current *= 100;
    } else if (token === "thousand") {
      if (current === 0) current = 1;
      total += current * 1000;
      current = 0;
    } else {
      return undefined;
    }
  }
  return total + current;
}

/**
 * Currency codes copy may write beside an amount. Only USD and EUR are modelled (`Currency`); the rest must never be
 * read as either, so the safety net sends them to a person.
 */
const CURRENCY_CODES = "USD|EUR|GBP|CAD|AUD|NZD|JPY|CNY|RMB|HKD|SGD|CHF|MXN|INR|AED|SEK|NOK|DKK|ZAR|BRL";
/**
 * An amount of money in any currency: a currency symbol before or after the digits ("$289", "£240", "240 €", "240 US$",
 * "HK$240"), a currency code before or after them, or "dollars"/"euros" after them. The one pattern for "is there a price
 * here", shared by the claim-free safety net and the price-counting rules in lib/extract/rules.ts.
 */
export const ANY_PRICE_SOURCE = String.raw`\p{Sc}\s?\d|\b\d+(?:[.,]\d+)?\s?(?:[A-Z]{0,3}\p{Sc}|(?:${CURRENCY_CODES}|dollars|euros)\b)|\b(?:${CURRENCY_CODES})\s?\d`;
