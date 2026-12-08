import { getBrand, staticRegistry, type Registry } from "@/lib/domain/registry";
import { plural } from "@/lib/format";
import type { Brand, BrandId, EmailDraft, EmailPart } from "@/lib/domain/schemas";
import { TONE_DIMENSIONS, toneScore, type ToneDimensionId } from "./tone";

export interface VoiceEvidence { part: EmailPart; start: number; end: number; text: string }
export interface VoiceDimension {
  id: string; label: string; layer: "mechanics" | "tone"; score: number; explanation: string;
  evidence: VoiceEvidence[]; suggestion?: string; estimate?: "heuristic" | "llm"; position?: number; target?: number;
  /** False when the rules found no tone cue on this scale: the row is shown, but it has no position and no score counts. */
  assessed?: boolean;
}
export interface VoiceScore {
  /** `tone` is null when no tone scale could be assessed; `overall` is the mean of the assessed dimensions. */
  brandId: BrandId; overall: number; mechanics: number; tone: number | null;
  dimensions: VoiceDimension[]; scorer: "heuristic" | "llm";
}
/** A dimension counts toward the score unless the scorer says it could not assess it. */
export const isAssessed = (d: VoiceDimension) => d.assessed !== false;
const clamp = (n: number) => Math.max(1, Math.min(5, Math.round(n)));
const round = (n: number) => Math.round(n * 10) / 10;
const mean = (ds: VoiceDimension[]) => ds.reduce((n, d) => n + d.score, 0) / ds.length;
/** Below this many words of prose, rhythm, exclamation density and second person have too little text to measure. */
export const MIN_PROSE_WORDS = 15;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function phraseMatches(draft: EmailDraft, phrase: string): VoiceEvidence[] {
  const re = new RegExp(`(?<![\\w])${escape(phrase)}(?![\\w])`, "gi");
  return (["subject", "preheader", "body"] as const).flatMap((part) =>
    [...draft[part].matchAll(re)].map((m) => ({ part, start: m.index, end: m.index + m[0].length, text: m[0] })));
}
const countPhrase = (text: string, phrase: string) => (text.match(new RegExp(`(?<![\\w])${escape(phrase)}(?![\\w])`, "gi")) ?? []).length;
const wordCount = (s: string) => (s.match(/[A-Za-z0-9'’-]+/g) ?? []).length;
function sentences(draft: EmailDraft): VoiceEvidence[] {
  return [...draft.body.matchAll(/[^.!?\n]+[.!?]?/g)].map((m) => {
    const raw = m[0], leading = raw.length - raw.trimStart().length, text = raw.trim();
    return { part: "body" as const, start: m.index + leading, end: m.index + leading + text.length, text };
  }).filter((s) => /[A-Za-z]/.test(s.text));
}
function regexMatches(draft: EmailDraft, re: RegExp): VoiceEvidence[] {
  return (["subject", "preheader", "body"] as const).flatMap((part) =>
    [...draft[part].matchAll(re)].map((m) => ({ part, start: m.index, end: m.index + m[0].length, text: m[0] })));
}
/** Replaces each range with spaces (newlines kept), so the text keeps its length and line structure. */
function blankRanges(text: string, ranges: Array<[number, number]>): string {
  const chars = text.split("");
  for (const [start, end] of ranges) for (let i = start; i < end; i++) if (chars[i] !== "\n") chars[i] = " ";
  return chars.join("");
}
export function scoreMechanics(draft: EmailDraft, brand: Brand, registry: Registry = staticRegistry): VoiceDimension[] {
  const others = registry.brands.filter((b) => b.id !== brand.id);
  const text = `${draft.subject}\n${draft.preheader}\n${draft.body}`;
  // Prose is the body minus the boilerplate tone also ignores (required-element lines, links, missing-source placeholders), so
  // mechanics and tone agree on what the footer is (B9). Excluded characters are blanked, not removed, so offsets still
  // point into the real body; a body that is nothing but boilerplate is measured whole, as before.
  const excluded = toneExclusions(draft, brand).body;
  const blanked = blankRanges(draft.body, excluded);
  const prose = wordCount(blanked) ? blanked : draft.body;
  const words = Math.max(1, wordCount(prose));
  const sentenceTexts = prose.split(/(?<=[.!?])\s+|\n+/).filter((s) => /[A-Za-z]/.test(s));
  const avg = words / Math.max(1, sentenceTexts.length);
  const body = sentences(draft).filter((s) => prose === draft.body || !excluded.some(([start, end]) => s.start < end && s.end > start));
  const longest = [...body].sort((a, b) => wordCount(b.text) - wordCount(a.text))[0];
  const dims: VoiceDimension[] = [];
  const push = (d: Omit<VoiceDimension, "layer">) => dims.push({ ...d, layer: "mechanics" });
  // With almost no prose these three scales would read an empty email as perfect (B10), so they are not assessed. Counted
  // on the whole body, so a short email whose last lines are its footer is still measured as before.
  const tooShort = wordCount(draft.body) < MIN_PROSE_WORDS;
  const pushProse = (d: Omit<VoiceDimension, "layer">) =>
    tooShort
      ? push({ id: d.id, label: d.label, score: 0, assessed: false, evidence: [], explanation: `Not assessed: fewer than ${MIN_PROSE_WORDS} words of prose to measure.` })
      : push(d);
  const otherTerms = others.flatMap((o) => o.exclusiveTerms).filter((t) => countPhrase(text, t) > 0);
  const otherNames = others.filter((o) => o.exclusiveTerms.some((t) => otherTerms.includes(t))).map((o) => o.shortName);
  const ownTerms = brand.exclusiveTerms.filter((t) => countPhrase(text, t) > 0);
  push({ id: "vocabulary", label: "Brand vocabulary", score: otherTerms.length ? 1 : ownTerms.length ? 5 : 4,
    explanation: otherTerms.length ? `Uses ${otherNames.join("/")} vocabulary: ${otherTerms.join(", ")}.`
      : ownTerms.length ? `Uses ${brand.shortName} vocabulary: ${ownTerms.join(", ")}.` : "No brand-specific vocabulary (neutral).",
    evidence: [...otherTerms, ...ownTerms].flatMap((t) => phraseMatches(draft, t)),
    ...(otherTerms.length ? { suggestion: `Remove ${otherTerms.map((t) => '"' + t + '"').join(", ")}; those terms belong to another brand.` }
      : !ownTerms.length ? { suggestion: `Use an approved ${brand.shortName} term where it fits the message.` } : {}) });
  const banned = brand.bannedPhrases.filter((p) => countPhrase(text, p) > 0);
  push({ id: "banned", label: "Avoids off-brand phrases", score: clamp(5 - banned.length * 2),
    explanation: banned.length ? `Contains off-brand phrasing: ${banned.map((b) => '"' + b + '"').join(", ")}.` : "No banned phrases found.",
    evidence: banned.flatMap((p) => phraseMatches(draft, p)),
    ...(banned.length ? { suggestion: `Replace ${banned.map((b) => '"' + b + '"').join(", ")}; ${banned.length === 1 ? "it is" : "they are"} on ${brand.shortName}'s banned list.` } : {}) });
  const ratio = avg / brand.style.maxAvgSentenceWords;
  const rhythmScore = ratio <= 1 ? 5 : ratio <= 1.3 ? 4 : ratio <= 1.6 ? 3 : 2;
  pushProse({ id: "rhythm", label: "Sentence rhythm", score: rhythmScore,
    explanation: `Average ${avg.toFixed(1)} words per sentence (target ≤ ${brand.style.maxAvgSentenceWords} for ${brand.shortName}).`,
    evidence: longest ? [longest] : [],
    ...(rhythmScore < 5 ? { suggestion: `Sentences average ${avg.toFixed(1)} words; ${brand.shortName}'s ceiling is ${brand.style.maxAvgSentenceWords} — split the longest sentence.` } : {}) });
  const exclaims = (prose.match(/!/g) ?? []).length, per100 = exclaims / words * 100;
  const energyScore = per100 <= brand.style.maxExclamationsPer100Words ? 5 : per100 <= brand.style.maxExclamationsPer100Words * 2 ? 3 : 1;
  pushProse({ id: "energy", label: "Exclamation density", score: energyScore,
    explanation: `${plural(exclaims, "exclamation mark")}, ${per100.toFixed(1)} per 100 words (max ${brand.style.maxExclamationsPer100Words}).`,
    evidence: body.filter((s) => s.text.includes("!")),
    ...(energyScore < 5 ? { suggestion: `Reduce exclamation marks to ${brand.shortName}'s ceiling of ${brand.style.maxExclamationsPer100Words} per 100 words.` } : {}) });
  const you = (prose.match(/\byou(r|rs|'re|'ll)?\b/gi) ?? []).length, youPer100 = you / words * 100;
  const secondScore = youPer100 >= 2 ? 5 : youPer100 >= 1 ? 4 : you > 0 ? 3 : 2;
  pushProse({ id: "second_person", label: "Talks to the reader", score: secondScore,
    explanation: `${plural(you, "second-person reference")} ("you/your").`,
    evidence: regexMatches(draft, /\byou(?:r|rs|'re|'ll)?\b/gi),
    ...(secondScore < 5 ? { suggestion: "Address the reader directly where natural, without adding a new claim." } : {}) });
  const cues = (b: Brand) => b.registerWords.reduce((n, w) => n + countPhrase(text, w), 0);
  const own = cues(brand), rival = others.map((o) => ({ o, n: cues(o) })).sort((a, b) => b.n - a.n)[0];
  const theirs = rival?.n ?? 0, fit = own - theirs, registerScore = fit >= 4 ? 5 : fit >= 2 ? 4 : fit >= 0 ? 3 : fit >= -2 ? 2 : 1;
  push({ id: "register", label: "Register fits the brand", score: registerScore,
    explanation: `${plural(own, `${brand.shortName}-register cue`)} vs ${plural(theirs, `${rival?.o.shortName ?? "other-brand"}-register cue`)}.`,
    evidence: [...brand.registerWords, ...(rival?.o.registerWords ?? [])].flatMap((w) => phraseMatches(draft, w)),
    ...(registerScore < 5 ? { suggestion: `Favor ${brand.shortName}'s approved register while preserving factual claims.` } : {}) });
  return dims;
}
const A = "['’]";
/** Cue words for the two poles of each tone scale. They are general English, the same for every brand. */
const CUES: Record<ToneDimensionId, { first: RegExp; second: RegExp }> = {
  funny_serious: { first: /\b(?:wink|plot twist|surprise|playful|cheeky|who knew|haha|spoiler|guess what)\b/gi, second: /\b(?:important|details|information|please note|subject to)\b/gi },
  formal_casual: { first: /\b(?:therefore|accordingly|pursuant|regarding|sincerely|please be advised|we are pleased|should you require|do not hesitate)\b/gi,
    second: new RegExp(`\\b(?:you${A}re|you${A}ll|we${A}re|we${A}ve|we${A}ll|it${A}s|that${A}s|here${A}s|what${A}s|let${A}s|can${A}t|don${A}t|won${A}t|gonna|hey|yeah)\\b`, "gi") },
  respectful_irreverent: { first: new RegExp(`\\b(?:please|thank you|kindly|we appreciate|welcome (?:to|you|back)|welcoming you|we look forward|we invite you|we${A}re happy to)\\b`, "gi"),
    second: /\b(?:dare|ditch|forget the rules|break the rules|go ahead|turn it up|zero apologies|no apologies|sorry not sorry|misbehave|who needs)\b/gi },
  enthusiastic_matter_of_fact: { first: new RegExp(`!|\\b(?:amazing|exciting|wow|epic|love|can${A}t wait|turn it up|thrilled|unforgettable|incredible)\\b`, "gi"), second: /\b(?:available|includes|located|details|terms|information)\b/gi },
};
/**
 * Text that carries no tone: required boilerplate lines (opt-out, terms, sender address: the brand's required elements),
 * links, and the drafter's missing-source placeholders. Cue words inside these are not evidence.
 */
function toneExclusions(draft: EmailDraft, brand: Brand): Record<EmailPart, Array<[number, number]>> {
  const boilerplate = brand.requiredElements.flatMap((e) => e.patterns.map((p) => new RegExp(p, "i")));
  const out = { subject: [], preheader: [], body: [] } as Record<EmailPart, Array<[number, number]>>;
  for (const part of ["subject", "preheader", "body"] as const) {
    for (const m of draft[part].matchAll(/[^\n]+/g)) if (boilerplate.some((re) => re.test(m[0]))) out[part].push([m.index, m.index + m[0].length]);
    for (const m of draft[part].matchAll(/https?:\/\/\S+|\b(?:mailto|tel):\S+|\[NEEDS SOURCE:[^\]]*\]/g)) out[part].push([m.index, m.index + m[0].length]);
  }
  return out;
}
/**
 * Rules-mode tone estimate. A scale is placed only when the draft contains cue words for it; with no cue the scale is
 * reported as not assessed and does not count toward the score. (Assuming a default position would score every draft
 * against the same fixed point, which favors whichever brand's targets sit nearest to it.)
 */
export function scoreToneHeuristic(draft: EmailDraft, brand: Brand): VoiceDimension[] {
  const skip = toneExclusions(draft, brand);
  const kept = (e: VoiceEvidence) => !skip[e.part].some(([start, end]) => e.start >= start && e.end <= end);
  return TONE_DIMENSIONS.map((dim) => {
    const cues = CUES[dim.id], first = regexMatches(draft, cues.first).filter(kept), second = regexMatches(draft, cues.second).filter(kept);
    const target = brand.toneTargets[dim.id].target;
    if (!first.length && !second.length) {
      return { id: dim.id, label: dim.label, layer: "tone", target, score: 0, assessed: false, estimate: "heuristic", evidence: [],
        explanation: `Not assessed: the rules found no ${dim.first} or ${dim.second} cue words. ${brand.shortName}'s target is ${target}/5.` };
    }
    const balance = second.length - first.length;
    const position = clamp(3 + Math.sign(balance) * Math.min(2, Math.abs(balance)));
    return { id: dim.id, label: dim.label, layer: "tone", position, target, score: toneScore(position, target),
      estimate: "heuristic", explanation: `Lexical cues place the draft at ${position}/5; ${brand.shortName}'s target is ${target}/5.`,
      evidence: [...first, ...second].slice(0, 5),
      ...(position === target ? {} : { suggestion: `Move the phrasing toward ${target < position ? dim.first : dim.second} while preserving every factual claim.` }) };
  });
}
export function assembleVoice(brandId: BrandId, mechanics: VoiceDimension[], tone: VoiceDimension[], scorer: "heuristic" | "llm"): VoiceScore {
  const dimensions = [...mechanics, ...tone], scoredTone = tone.filter(isAssessed);
  return { brandId, mechanics: round(mean(mechanics.filter(isAssessed))), tone: scoredTone.length ? round(mean(scoredTone)) : null,
    overall: round(mean(dimensions.filter(isAssessed))), dimensions, scorer };
}
export function scoreVoice(draft: EmailDraft, brandId: BrandId, registry: Registry = staticRegistry): VoiceScore {
  const brand = getBrand(brandId, registry);
  return assembleVoice(brandId, scoreMechanics(draft, brand, registry), scoreToneHeuristic(draft, brand), "heuristic");
}
