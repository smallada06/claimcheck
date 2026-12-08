import { MEMBER_MENTION, TIER_MENTION } from "@/data/lexicon";
import { staticRegistry, type Registry } from "@/lib/domain/registry";
import type { Campaign, Claim, EmailDraft, EmailPart, Source } from "@/lib/domain/schemas";
import {
  extractBrandTerms,
  extractDates,
  extractFeatures,
  extractGenericFree,
  extractLinks,
  extractMechanics,
  extractMoney,
  extractMultipliers,
  extractNoFee,
  extractOfferRefs,
  extractOfferConditions,
  extractOtherNames,
  extractPartnerMarks,
  extractPercent,
  extractPlaceholders,
  extractPoints,
  extractRestricted,
  extractRetiredTerms,
  type RawClaim,
} from "./families";
import { extractContacts } from "./contacts";
import { extractMergeFields } from "./merge-fields";
import {
  extractLocations,
  extractRenovations,
  extractTaxStatements,
  extractUrgency,
} from "./new-families";
import { unverifiedDetails } from "./detail-net";
import { ANY_PRICE_SOURCE, CLAUSE_BREAK, EDGE_WORDS, escapeRegExp, findPhrase, normalizeTextWithOffsets, splitSentences, type Sentence } from "./text";

interface ExtractOptionsBase {
  registry?: Registry;
  /** The unreviewed-sentence safety net (default on). Off only for the ablation study (lib/eval/ablation.ts). */
  safetyNet?: boolean;
  /** Offer IDs named anywhere in the email draft, used for fallback linking (R6.5). */
  emailOfferIds?: string[];
}

/**
 * Extraction needs a reference date for inferring years in "Dec 18 – Jan 3": `referenceDate`, else the campaign's send
 * date. One of the two is required, so extraction never depends on the real clock.
 */
export type ExtractOptions = ExtractOptionsBase &
  ({ campaign: Campaign; referenceDate?: string } | { campaign?: Campaign; referenceDate: string });

export const PARTS: EmailPart[] = ["subject", "preheader", "body"];

/** Keep the higher-priority (then longer) claim when spans overlap. */
export function resolveOverlaps<T extends { start: number; end: number; priority: number }>(claims: T[]): T[] {
  const sorted = [...claims].sort((a, b) => b.priority - a.priority || b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept: T[] = [];
  for (const c of sorted) {
    if (kept.some((k) => c.start < k.end && k.start < c.end)) continue;
    kept.push(c);
  }
  return kept.sort((a, b) => a.start - b.start);
}

/*
 * Safety net: claim-like wording that no claim accounts for goes to a person instead of passing silently — a whole
 * sentence when it produced no claim at all, the uncovered wording when it did (E8).
 */
/** "Feel free to…" and "free time" promise nothing (E8c: added after the held-out control showed "feel free"). */
// "Free" as in available ("an upgrade when one is free") promises no price.
const NET_FREE = /\b(?:(?<!\bfeel\s+|\b(?:when|if|once|whenever)\s+(?:one|it|they|some)\s+(?:is|are|becomes?)\s+)free(?!\s+time\b)|complimentary|included|on us|on the house|at no (?:extra )?(?:charge|cost))\b/i;
const NET_SUPERLATIVE = /\b(?:best|lowest|cheapest|finest|greatest|hottest|biggest|largest|most (?:affordable|popular|luxurious|exclusive)|#1|number one|unbeatable|unmatched|unrivall?ed|world[- ]class)\b/i;
const NET_GUARANTEE = /\bguarantee[ds]?\b|\bmoney back\b/i;
const NET_PRICE = new RegExp(ANY_PRICE_SOURCE, "iu");
/** A percentage or "half off" (C4): a discount or other figure no extractor read goes to a person. */
const NET_PERCENT = /\d\s?(?:%|percent\b|per cent\b)|\bhalf[-\s]?(?:off|price[ds]?)\b/i;
const NET_FACILITY = /\bour\s+(?:[\w-]+\s+){0,2}?(?:pool|spa|gym|sauna|tub|lounge|bar|rooftop|restaurant|terrace|garden|beach|marina|golf course|tennis courts?|club|cinema|library|concierge|butler|chef|deck|garage|shuttle|valet|hammam)s?\b/i;
/**
 * The noun list above is closed, so "access to our helipad" passed silently. A sentence that offers guests access to
 * "our <anything>" promises a facility whatever it is called (people, channels and the hotel itself excepted).
 * Release 4, from a mutation-test survivor; measured on held-out words and sentence frames (DECISIONS.md).
 */
const NET_OUR_ACCESS =
  /\b(?:access to|use of|enjoy|relax (?:in|at|by)|unwind (?:in|at|by)|visit|explore|try)\s+our\s+(?!(?:team|staff|crew|people|guests?|members?|website|site|app|newsletter|emails?|hotels?|city|town|neighbou?rhood|hospitality|welcome)\b)[a-z][\w-]*/i;
/** A footer line (opt-out, preferences, why you got this email): skipped whole. */
export const NET_FOOTER = /unsubscribe|manage preferences|you are receiving/i;
/**
 * Standard qualifiers. Until E8 any of these exempted its whole sentence, so "kids eat free, subject to availability"
 * was never looked at; now only the qualifier's own words are ignored.
 */
export const NET_QUALIFIER = /\b(?:taxes|fees|taxes and fees)\s+(?:are\s+)?(?:included|extra)\b|subject to availability|terms (?:and conditions )?apply/gi;

const NET_RATING = /\b(?:rated\b|\d+(?:\.\d+)?\s*stars?\b|★★★+|top[- ]rated\b|highly\s+rated\b|guest\s+favorite\b|travelers['’]?\s+choice\b)/i;
const NET_AWARD = /\b(?:award[- ]winning\b|voted\b|winner\s+of\b|#1\s+hotel\b)/i;
const NET_LOCATION = /\b(?:\d+\s+minutes?\s+(?:from|to|walk|drive|away)\b|steps\s+from\b|next\s+door\s+to\b|across\s+from\b)/i;
const NET_NEWNESS = /\b(?:newly|recently|freshly|just)\s+(?:renovated|refreshed|redesigned|remodeled|updated)\b|\bbrand-new\b|\ball-new\b/i;
const NET_TAX = /\b(?:taxes?\s+(?:included|inclusive|extra)\b|plus\s+taxes?\b|tax-free\b|prices?\s+exclude\s+[^.,;:!?\n]*?tax)/i;
const NET_OFFER_CONDITIONS = /\b(?:cancellation\b|refundable\b|non-refundable\b|blackout\s+dates?\b|advance\s+purchase\b|minimum\s+(?:stay|night))/i;
const NET_URGENCY = /\b(?:rooms?\s+left\b|selling\s+out\b|sold\s+out\b|\d+\s+hours?\s+only\b|\d+\s+days?\s+only\b|ends\s+(?:today|tonight|tomorrow|at\s+midnight|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b|last\s+chance\b|ends\s+soon\b|final\s+hours\b|limited\s+time\b)/i;

/**
 * Promise wording checked inside a sentence that has claims (E8), with positions. Superlatives are left to the legal
 * rule detector there, which decides which ones make a comparison (an idiom such as "the best part of the trip"
 * doesn't), and "our <facility>" to the claim-free check: next to a checked claim it usually says where that claim
 * applies ("breakfast is served on our terrace").
 */
const RISK_WORDING = [
  { re: new RegExp(NET_FREE.source, "gi"), kind: "free" },
  { re: new RegExp(NET_GUARANTEE.source, "gi"), kind: "guarantee" },
  { re: new RegExp(NET_PRICE.source, "giu"), kind: "price" },
] as const;

/**
 * Which claims account for promise wording in their clause: for free wording, a claim that already says what is free
 * (a complimentary feature, "no resort fee", a free-night mechanic, or an offer whose approved terms include something);
 * for a guarantee, a legal-rule claim (the comparison or guarantee is already with a person).
 */
function accounts(registry: Registry): Record<(typeof RISK_WORDING)[number]["kind"], (c: RawClaim) => boolean> {
  const offersWithExtras = new Set(registry.sources.flatMap((s) => (s.claimType === "offer" && (s.value.includes.length || s.value.mechanic) ? [s.id] : [])));
  return {
    free: ({ value: v, refs }) =>
      (v.kind === "feature" && v.complimentary && !v.unreviewed) ||
      v.kind === "no_fee" ||
      v.kind === "mechanic" ||
      (v.kind === "refund" && v.refundable) ||
      Boolean(refs?.some((id) => offersWithExtras.has(id))),
    guarantee: ({ value: v }) => v.kind === "restricted_phrase",
    price: () => false,
  };
}

export const UNREVIEWED_LLM_VALUE = "value not written in the text";
/**
 * Name of the unreviewed claim the optional AI sentence pass (lib/llm/triage.ts) emits for a whole sentence it judged
 * fact-bearing when no other claim covers it. Defined here so the verifier can word its card without importing lib/llm.
 */
export const LLM_SENTENCE_VALUE = "sentence states a fact no claim covers";

const unreviewed = (start: number, end: number, free: boolean, facility: boolean, name: string): RawClaim => ({
  start,
  end,
  claimType: facility ? "property_fact" : "offer",
  value: { kind: "feature", featureId: null, name, complimentary: free, unreviewed: true },
  confidence: 0.4,
  priority: 0,
});

const FEE_INCLUDED = /\b(?:destination|resort|amenity|facility|urban|service)\s+fees?\s+(?:is\s+|are\s+)?included\b/i;

const DIRECTLY_NEGATED_PRICE = /\b(?:not|isn't|is not|aren't|are not|won't be|will not be)\s*(?:(?:only|just)\s*)?$/i;

/**
 * Promise wording in a sentence that has claims, which none of them accounts for (E8). Before, a sentence was trusted
 * to its claims: "Kids eat free at the rooftop bar." passed on the rooftop bar, and "Late checkout is guaranteed for
 * every guest." on the late-checkout benefit. Wording is accounted for when a claim covers it, or when a claim in the
 * same clause accounts for it (see `accounts`). The flag covers the rest of its clause up to the neighbouring claims,
 * trimmed of connecting words. Offsets are relative to `s`; `text` is the sentence with qualifiers blanked out.
 */
function unaccountedWording(s: Sentence, text: string, claims: RawClaim[], accounted: ReturnType<typeof accounts>): RawClaim[] {
  const out: RawClaim[] = [];
  const inside = claims.map((c) => ({ ...c, start: c.start - s.start, end: c.end - s.start }));
  for (const { re, kind } of RISK_WORDING) {
    for (const m of text.matchAll(re)) {
      if (kind === "price") {
        const beforeMatch = text.slice(Math.max(0, m.index! - 30), m.index!);
        if (DIRECTLY_NEGATED_PRICE.test(beforeMatch)) continue;
      }
      const [from, to] = [m.index!, m.index! + m[0].length];
      if (inside.some((c) => c.start < to && from < c.end)) continue;
      let [lo, hi] = [from, to];
      while (lo > 0 && !CLAUSE_BREAK.test(text[lo - 1])) lo--;
      while (hi < text.length && !CLAUSE_BREAK.test(text[hi])) hi++;
      if (inside.some((c) => c.start < hi && lo < c.end && accounted[kind](c))) continue;
      // "$410 per night all in, resort fee included": the fee wording restates the total that price claim checks.
      if (kind === "free" && FEE_INCLUDED.test(text.slice(lo, hi)) && inside.some((c) => c.value.kind === "money" && c.value.qualifier === "total")) continue;
      for (const c of inside) {
        if (c.end <= from) lo = Math.max(lo, c.end);
        if (c.start >= to) hi = Math.min(hi, c.start);
      }
      const words = [...text.slice(lo, hi).matchAll(/[^\s.,;:!?()|"“”–—]+/g)].map((w) => ({ start: lo + w.index!, end: lo + w.index! + w[0].length, word: w[0].toLowerCase() }));
      let [i, j] = [0, words.length - 1];
      while (i < j && words[i].end <= from && EDGE_WORDS.has(words[i].word)) i++;
      while (j > i && words[j].start >= to && EDGE_WORDS.has(words[j].word)) j--;
      const start = s.start + Math.min(words[i]?.start ?? from, from);
      const end = s.start + Math.max(words[j]?.end ?? to, to);
      if (out.some((o) => o.start < end && start < o.end)) continue;
      out.push(unreviewed(start, end, kind === "free", false, "unreviewed wording"));
    }
  }
  return out;
}

export function unreviewedSentences(sentences: Sentence[], claims: RawClaim[], registry: Registry = staticRegistry): RawClaim[] {
  const out: RawClaim[] = [];
  const accounted = accounts(registry);
  for (const s of sentences) {
    if (NET_FOOTER.test(s.text)) continue;
    const text = s.text.replace(NET_QUALIFIER, (q) => " ".repeat(q.length));
    const inside = claims.filter((c) => c.start < s.end && s.start < c.end);
    if (inside.length) {
      out.push(...unaccountedWording(s, text, inside, accounted));
      continue;
    }
    const free = NET_FREE.test(text);
    const facility = NET_FACILITY.test(text) || NET_OUR_ACCESS.test(text);
    const priceMatch = NET_PRICE.exec(text);
    const hasAffirmativePrice = priceMatch && !DIRECTLY_NEGATED_PRICE.test(text.slice(Math.max(0, priceMatch.index - 30), priceMatch.index));
    const isNewFamilyNet =
      NET_RATING.test(text) ||
      NET_AWARD.test(text) ||
      NET_LOCATION.test(text) ||
      NET_NEWNESS.test(text) ||
      NET_TAX.test(text) ||
      NET_OFFER_CONDITIONS.test(text) ||
      NET_URGENCY.test(text);
    if (!(free || facility || NET_SUPERLATIVE.test(text) || NET_GUARANTEE.test(text) || hasAffirmativePrice || isNewFamilyNet || NET_PERCENT.test(text))) continue;
    const isPropFact = facility || NET_LOCATION.test(text) || NET_NEWNESS.test(text) || NET_TAX.test(text);
    out.push(unreviewed(s.start, s.end, free, isPropFact, "unreviewed sentence"));
  }
  return out;
}

/** Room type names compare without qualifiers: "King (weekday)" is a King. */
export function roomTypeKey(roomType: string): string {
  return roomType.replace(/\s*\(.*?\)\s*/g, " ").trim().toLowerCase();
}

/**
 * The registry room type named closest before `offset` in the sentence (else the first one after it); the longest name
 * wins where names overlap ("Wonderful King" over "King"). Plural forms count ("Spectacular Suites").
 */
function roomTypeHits(text: string, sentence: Sentence | undefined, roomTypes: string[]): Array<{ start: number; end: number; name: string }> {
  if (!sentence) return [];
  const hits: Array<{ start: number; end: number; name: string }> = [];
  for (const name of roomTypes) {
    const re = new RegExp(`(?<![\\w])${escapeRegExp(name)}s?(?![\\w])`, "gi");
    for (const m of text.slice(sentence.start, sentence.end).matchAll(re)) hits.push({ start: sentence.start + m.index!, end: sentence.start + m.index! + m[0].length, name });
  }
  return hits
    .sort((a, b) => b.end - b.start - (a.end - a.start))
    .filter((h, i, all) => !all.slice(0, i).some((k) => h.start < k.end && k.start < h.end));
}

function nearestRoomType(text: string, sentence: Sentence | undefined, offset: number, roomTypes: string[], end = offset): string | undefined {
  const kept = roomTypeHits(text, sentence, roomTypes);
  // "$145 for Two Queens": a room type the price is said to be for, right after it, wins over one named earlier.
  const forAfter = kept.find((h) => h.start >= end && PRICE_FOR_ROOM.test(text.slice(end, h.start)));
  if (forAfter) return forAfter.name;
  const before = kept.filter((h) => h.end <= offset).sort((a, b) => b.end - a.end)[0];
  return (before ?? kept.filter((h) => h.start >= offset).sort((a, b) => a.start - b.start)[0])?.name;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_NAMES = "January|February|March|April|May|June|July|August|September|October|November|December";
/**
 * A month named as a month, not inside a date ("29 December", "the 10th of January", "December 18" are dates) and not as the end or start of
 * a longer period ("through December", "from January"); "this month" is the send date's month.
 */
const MONTH_RE = new RegExp(
  `(?<!\\d\\s?)(?<!\\d(?:st|nd|rd|th)?\\s+(?:of\\s+)?)(?<!\\b(?:through|thru|until|till|to|by|before|after|from|since)\\s+)\\b(${MONTH_NAMES}|this\\s+month)\\b(?!\\s?\\d)`,
  "gi",
);
/** A date range inside the text ("December 10–15"): the price is tied to those dates, not to a month. */
const DATE_RANGE_IN = /\d{1,2}\s*(?:st|nd|rd|th)?\s*(?:[–-]|to|through)\s*\d/;
/** A price in the text, so a clause can tell whether it holds one price or several. */
const PRICE_IN = new RegExp(ANY_PRICE_SOURCE, "iu");
const PRICES_IN = new RegExp(ANY_PRICE_SOURCE, "giu");
/** Where a clause splits into conjuncts ("$124 in December and $114 in January"). */
const CONJUNCT = /\s(?:and|but|while|whereas)\s|\s?&\s|\//i;

/** The months a stretch of text names (1–12), "this month" read as the send date's month; null if it can't be read. */
function monthsIn(text: string, sendDate: string | undefined): number[] | null {
  const out = new Set<number>();
  for (const m of text.matchAll(MONTH_RE)) {
    const word = m[1].toLowerCase();
    if (word.startsWith("this")) {
      if (!sendDate) return null;
      out.add(Number(sendDate.slice(5, 7)));
    } else out.add(MONTHS.indexOf(word) + 1);
  }
  return [...out];
}

/** The single month a stretch of text names, when it names exactly one and no date range. */
function singleMonth(text: string, sendDate: string | undefined): number | undefined {
  if (DATE_RANGE_IN.test(text)) return undefined;
  const months = monthsIn(text, sendDate);
  return months?.length === 1 ? months[0] : undefined;
}

/**
 * The month a price's clause (the stretch of its sentence between commas, semicolons and colons) names, when it names
 * exactly one and no date range ("December Kings come in at $124", "A King in January is $139 a night", "Kings are
 * $134 this November", "Rates this month"); when the clause holds several prices and several months, the one in the
 * price's own conjunct ("$124 a night in December and $114 in January"); else a month the sentence opens with ("In
 * December, …") or a lead-in before a colon that introduces the prices ("November rates: King $159"); else, for a line
 * of a list, the lead-in line ending in a colon that opens the list (`leadIn`). Undefined when in doubt.
 */
function monthOfClause(sentence: string, start: number, end: number, sendDate?: string, leadIn?: string): number | undefined {
  let lo = start;
  let hi = end;
  while (lo > 0 && !/[,;:]/.test(sentence[lo - 1])) lo--;
  while (hi < sentence.length && !/[,;:]/.test(sentence[hi])) hi++;
  const clause = sentence.slice(lo, hi);
  if (DATE_RANGE_IN.test(clause)) return undefined;
  const months = monthsIn(clause, sendDate);
  if (months === null) return undefined;
  if (months.length === 1) return months[0];
  if (months.length > 1) return conjunctMonth(clause, start - lo, end - lo, sendDate);
  // A month fronted for the whole sentence: "In December, Kings are $124 a night."
  const lead = new RegExp(`^\\s*(?:in|for|during|throughout)\\s+(${MONTH_NAMES}|this\\s+month)\\s*,`, "i").exec(sentence);
  if (lead) return singleMonth(lead[1], sendDate);
  // A lead-in before a colon that introduces the prices: "Rates this month: Kings at $159 and Two Queens at $169."
  const colon = sentence.lastIndexOf(":", start);
  if (colon > 0) {
    const before = sentence.slice(0, colon);
    // Only the stretch right before the colon (after the last sentence-like break) is the lead-in.
    const intro = before.slice(Math.max(before.lastIndexOf(";"), before.lastIndexOf(":")) + 1);
    if (PRICE_IN.test(intro)) return undefined;
    const month = singleMonth(intro, sendDate);
    if (month) return month;
  }
  return leadIn !== undefined ? singleMonth(leadIn, sendDate) : undefined;
}

/**
 * Several prices and several months in one clause: each price takes the month of its own conjunct, but only when every
 * conjunct that holds a price names exactly one month and no conjunct names a month without a price.
 */
function conjunctMonth(clause: string, start: number, end: number, sendDate: string | undefined): number | undefined {
  const parts: Array<{ lo: number; hi: number; text: string }> = [];
  let at = 0;
  const re = new RegExp(CONJUNCT.source, "gi");
  for (const m of clause.matchAll(re)) {
    parts.push({ lo: at, hi: m.index!, text: clause.slice(at, m.index!) });
    at = m.index! + m[0].length;
  }
  parts.push({ lo: at, hi: clause.length, text: clause.slice(at) });
  if (parts.length < 2) return undefined;
  let own: number | undefined;
  for (const p of parts) {
    const prices = (p.text.match(PRICES_IN) ?? []).length;
    const months = monthsIn(p.text, sendDate);
    if (months === null) return undefined;
    if (prices === 0 && months.length) return undefined;
    if (prices === 0) continue;
    if (prices !== 1 || months.length !== 1) return undefined;
    if (start >= p.lo && end <= p.hi) own = months[0];
  }
  return own;
}

/**
 * For a price on a line of a list ("King: $159"), the line ending in a colon that opens the list ("November rates,
 * before taxes:"): the lines in between must follow one another with no blank line and each be a list line itself.
 */
function listLeadIn(text: string, sentences: Sentence[], si: number): string | undefined {
  const isLine = (k: number) => k === 0 || text[sentences[k].start - 1] === "\n";
  const follows = (k: number) => /^[ \t]*\n[ \t]*$/.test(text.slice(sentences[k - 1].end, sentences[k].start));
  if (si <= 0 || !isLine(si) || !/:/.test(sentences[si].text)) return undefined;
  for (let k = si; k > 0 && si - k < 12; k--) {
    if (!isLine(k) || !follows(k)) return undefined;
    const prev = sentences[k - 1].text;
    if (/:\s*$/.test(prev)) return prev.replace(/:\s*$/, "");
    if (!/^\s*(?:[-•*·✔]\s*)?[^:]{1,40}:\s*\S/.test(prev)) return undefined;
  }
  return undefined;
}

/**
 * Generic lodging nouns a price's sentence may use instead of a room type's name ("our suites", "the penthouse"); not a
 * studio for fitness or the arts.
 */
const LODGING_NOUN = /(?<!\b(?:fitness|yoga|pilates|spin|cycling|dance|art|design|recording|photo|wellness)\s)\b(suite|penthouse|villa|studio|loft|apartment|cabana|bungalow|cottage|chalet)s?\b(?![-\u2010-\u2014]\w)/gi;
/** Words that make a sentence about rooms in general ("rooms and suites from $159"). */
const ANY_ROOM = /\b(?:rooms?|accommodations?|room types?)\b/i;

/** The one lodging noun a price's sentence uses in place of a room type, when it names one kind only and no rooms in general. */
function lodgingNoun(sentence: Sentence | undefined): string | undefined {
  if (!sentence || ANY_ROOM.test(sentence.text)) return undefined;
  const nouns = new Set([...sentence.text.matchAll(LODGING_NOUN)].map((m) => m[1].toLowerCase()));
  return nouns.size === 1 ? [...nouns][0] : undefined;
}

const PRICE_FOR_ROOM = /^\s*(?:(?:a|per|each)\s+night\s+|nightly\s+)?for\s+(?:a|an|the|our|one|each|every)?\s*$/i;

function allRoomTypes(text: string, sentence: Sentence | undefined, roomTypes: string[]): string[] {
  return [...new Set(roomTypeHits(text, sentence, roomTypes).map((h) => h.name))];
}

/**
 * The room type a price whose own sentence names none takes from just above it: the sentence immediately before, in
 * the same paragraph (no blank line between; a heading line holding only "Spectacular Suites" is such a sentence), when
 * that sentence names exactly one room type and states no price of its own (else it speaks for its own price).
 */
function roomTypeAbove(text: string, sentences: Sentence[], si: number, roomTypes: string[]): string | undefined {
  if (si <= 0 || !sentences[si]) return undefined;
  const prev = sentences[si - 1];
  if (/\n[ \t]*\n/.test(text.slice(prev.end, sentences[si].start)) || PRICE_IN.test(prev.text)) return undefined;
  const names = allRoomTypes(text, prev, roomTypes);
  return names.length === 1 ? names[0] : undefined;
}

function sentenceIndex(sentences: Sentence[], offset: number): number {
  const s = sentences.find((x) => offset >= x.start && offset < x.end);
  return s ? s.index : sentences.length - 1;
}

/** Rule-based claim extraction for one email part. */
export function extractPart(text: string, part: EmailPart, opts: ExtractOptions): Claim[] {
  const registry = opts.registry ?? staticRegistry;
  const reference = opts.referenceDate ?? opts.campaign!.sendDate;
  const { normalized, toOriginalSpan } = normalizeTextWithOffsets(text);
  const sentences = splitSentences(normalized);

  const raw: RawClaim[] = [
    ...extractPlaceholders(normalized),
    ...extractMergeFields(normalized),
    ...extractLinks(normalized),
    ...extractContacts(normalized),
    ...extractRestricted(normalized, sentences),
    ...extractOfferRefs(normalized, registry.sources),
    ...extractPartnerMarks(normalized, registry),
    ...extractMoney(normalized, sentences),
    ...extractMechanics(normalized),
    ...extractMultipliers(normalized),
    ...extractPoints(normalized),
    ...extractPercent(normalized, sentences),
    ...extractNoFee(normalized),
    ...extractDates(normalized, sentences, reference, { region: opts.campaign?.region, sources: registry.sources }),
    ...extractBrandTerms(normalized, registry.brands),
    ...(opts.campaign ? extractOtherNames(normalized, registry.brands, registry.properties, opts.campaign) : []),
    ...extractRetiredTerms(normalized, registry.sources),
    ...extractFeatures(normalized, sentences, registry.features),
    ...extractGenericFree(normalized, registry.features),
    ...extractOfferConditions(normalized, sentences, registry.sources),
    ...extractTaxStatements(normalized, sentences),
    ...extractLocations(normalized, sentences, registry.features),
    ...extractRenovations(normalized, sentences),
    ...extractUrgency(normalized, sentences, reference),
  ];
  const kept = resolveOverlaps(raw);

  const emailOfferIds = opts.emailOfferIds ?? findEmailOfferIds(text, registry.sources);

  // Link claims to registry sources named in the same sentence (e.g., "Holiday Weekend Takeover … 20% off").
  const refsBySentence = new Map<number, string[]>();
  for (const c of kept) {
    if (!c.refs?.length) continue;
    const i = sentenceIndex(sentences, c.start);
    refsBySentence.set(i, [...new Set([...(refsBySentence.get(i) ?? []), ...c.refs])]);
  }
  const sourceById = new Map(registry.sources.map((s) => [s.id, s]));

  // Offer conditions filtering (R6.5 item 3)
  const validKept = kept.filter((c) => {
    const isOfferCond =
      c.value.kind === "stay_days" ||
      c.value.kind === "min_stay" ||
      c.value.kind === "blackout" ||
      c.value.kind === "refund" ||
      c.value.kind === "advance_purchase";
    if (!isOfferCond) return true;

    const si = sentenceIndex(sentences, c.start);
    const sentenceRefs = refsBySentence.get(si) ?? [];
    const sentenceOfferIds = sentenceRefs.filter((id) => sourceById.get(id)?.claimType === "offer");
    const linkedOfferId = sentenceOfferIds[0] ?? (emailOfferIds.length === 1 ? emailOfferIds[0] : undefined);

    if (c.value.kind === "stay_days") {
      if (!linkedOfferId) return false;
      const s = sourceById.get(linkedOfferId);
      return Boolean(s && s.claimType === "offer" && (s.value.conditions?.stayNights || s.value.conditions?.arrivalDays));
    }
    if (c.value.kind === "min_stay" || c.value.kind === "blackout" || c.value.kind === "advance_purchase") {
      return Boolean(linkedOfferId);
    }
    return true; // refund is kept even with no linked offer
  });

  if (opts.safetyNet !== false) validKept.push(...unreviewedSentences(sentences, validKept, registry));
  if (opts.safetyNet !== false) {
    const roomTypeNames = [...new Set(registry.sources.flatMap((s) => (s.claimType === "rate" ? [roomTypeKey(s.value.roomType)] : [])))];
    validKept.push(...unverifiedDetails(normalized, sentences, validKept, NET_QUALIFIER, NET_FOOTER, roomTypeNames));
  }
  validKept.sort((a, b) => a.start - b.start);

  const roomTypes = [...new Set(registry.sources.flatMap((s) => (s.claimType === "rate" ? [roomTypeKey(s.value.roomType)] : [])))];

  return validKept.map((c) => {
    const si = sentenceIndex(sentences, c.start);
    const sentenceRefs = refsBySentence.get(si) ?? [];
    let subjectRefs = c.refs?.length ? c.refs : sentenceRefs;
    let value = c.value;
    let claimType = c.claimType;

    const isOfferCond =
      value.kind === "stay_days" ||
      value.kind === "min_stay" ||
      value.kind === "blackout" ||
      value.kind === "refund" ||
      value.kind === "advance_purchase";

    if (isOfferCond) {
      const sentenceOfferIds = sentenceRefs.filter((id) => sourceById.get(id)?.claimType === "offer");
      const linkedOfferId = sentenceOfferIds[0] ?? (emailOfferIds.length === 1 ? emailOfferIds[0] : undefined);
      subjectRefs = linkedOfferId ? [linkedOfferId] : [];
    }

    if (value.kind === "urgency" && !value.scarcity) {
      const sentenceOfferIds = sentenceRefs.filter((id) => sourceById.get(id)?.claimType === "offer");
      const linkedOfferId = sentenceOfferIds[0] ?? (emailOfferIds.length === 1 ? emailOfferIds[0] : undefined);
      if (linkedOfferId) {
        subjectRefs = [linkedOfferId];
      } else {
        const sentenceRateIds = sentenceRefs.filter((id) => sourceById.get(id)?.claimType === "rate");
        subjectRefs = sentenceRateIds.length > 0 ? [sentenceRateIds[0]] : [];
      }
    }

    if (value.kind === "money" && value.role === "rate" && value.per !== "night") {
      // A non-nightly price in a sentence that names a package is the package price.
      const pkg = subjectRefs.some((id) => {
        const s = sourceById.get(id);
        return s?.claimType === "offer" && s.value.packagePrice;
      });
      if (pkg) {
        value = { ...value, role: "package" };
        claimType = "offer";
      }
    }
    // "Wonderful King rooms are $289": a price is checked against the room type the sentence names.
    if (value.kind === "money" && (value.role === "rate" || value.role === "package" || value.role === "reference" || value.role === "savings")) {
      const sentence = sentences.find((s) => s.index === si);
      if (value.range) {
        const namedTypes = allRoomTypes(normalized, sentence, roomTypes);
        if (namedTypes.length) value = { ...value, roomTypes: namedTypes };
      }
      const roomType = nearestRoomType(normalized, sentence, c.start, roomTypes, c.end) ?? (value.range ? undefined : roomTypeAbove(normalized, sentences, si, roomTypes));
      if (roomType) value = { ...value, roomType };
      else if (!value.range) {
        const roomNoun = lodgingNoun(sentence);
        if (roomNoun) value = { ...value, roomNoun };
      }
      if (value.role === "rate" && sentence) {
        const sendDate = opts.campaign?.sendDate ?? opts.referenceDate;
        const stayMonth = monthOfClause(sentence.text, c.start - sentence.start, c.end - sentence.start, sendDate, listLeadIn(normalized, sentences, si));
        if (stayMonth) value = { ...value, stayMonth };
      }
    }
    // "Platinum Elite members get …": tier-limited benefits and exception substitutes need the tier the copy names.
    if ((value.kind === "feature" || (value.kind === "money" && value.role === "credit") || (value.kind === "percent" && value.bonusPoints)) && !value.tier) {
      const tier = TIER_MENTION.exec(sentences.find((s) => s.index === si)?.text ?? "")?.[1];
      if (tier) value = { ...value, tier };
    }
    if (value.kind === "percent" && value.member) {
      // A named offer in the sentence wins over a generic "member" mention.
      const namesOffer = subjectRefs.some((id) => sourceById.get(id)?.claimType === "offer");
      if (namesOffer) {
        value = { ...value, member: false };
        claimType = "offer";
      }
    }
    if (value.kind === "feature" && value.context) value = { ...value, context: toOriginalSpan(value.context.start, value.context.end) };
    const origSpan = toOriginalSpan(c.start, c.end);
    const textSlice = text.slice(origSpan.start, origSpan.end);
    // Who the sentence addresses (E10): a named elite tier, and whether it limits the promise to members at all.
    const sentenceText = sentences.find((s) => s.index === si)?.text ?? "";
    const mentionedTier = TIER_MENTION.exec(sentenceText)?.[1];
    const audienceMention = { ...(mentionedTier ? { tier: mentionedTier } : {}), members: Boolean(mentionedTier) || MEMBER_MENTION.test(sentenceText) };
    return {
      id: `${part}-${origSpan.start}-${origSpan.end}`,
      part,
      start: origSpan.start,
      end: origSpan.end,
      text: textSlice,
      sentenceId: `${part}:${si}`,
      claimType,
      value,
      subjectRefs,
      audienceMention,
      confidence: c.confidence,
      extractor: "rules" as const,
    };
  });
}

function findEmailOfferIds(draftOrText: EmailDraft | string, sources: Source[]): string[] {
  const fullText = typeof draftOrText === "string" ? draftOrText : `${draftOrText.subject}\n${draftOrText.preheader}\n${draftOrText.body}`;
  const offerIds = new Set<string>();
  for (const src of sources) {
    if (src.claimType !== "offer") continue;
    for (const term of src.matchTerms) {
      if (findPhrase(fullText, term).length > 0) {
        offerIds.add(src.id);
        break;
      }
    }
  }
  return [...offerIds];
}

/** Extract every claim from subject, preheader and body. Deterministic. */
export function extractClaims(draft: EmailDraft, opts: ExtractOptions): Claim[] {
  const registry = opts.registry ?? staticRegistry;
  const emailOfferIds = opts.emailOfferIds ?? findEmailOfferIds(draft, registry.sources);
  const partOpts = { ...opts, emailOfferIds };
  return PARTS.flatMap((part) => extractPart(draft[part], part, partOpts));
}
