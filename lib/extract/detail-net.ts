import type { ClaimType } from "@/lib/domain/schemas";
import type { RawClaim } from "./families";
import { findDetails } from "./details";
import { CLAUSE_BREAK, EDGE_WORDS, type Sentence } from "./text";

/** Name of the unreviewed claim the detail net produces; the verifier keys its wording on `value.detail`. */
export const UNVERIFIED_DETAIL = "unverified detail";

/** A sentence that only continues the one before it ("It leaves …", "They open …"). */
const CONTINUES = /^(?:it|they|this|these|both)\b/i;
/** What "X comes with" refers back to: the offer or stay already named, not a new inclusion. */
const INCLUDED_IN_REFERENT = /^\s*(?:it|this|that|them|the\s+(?:package|offer|deal|rate|stay|booking))\b/i;
const SUBJECT_TYPES = new Set<ClaimType>(["property_fact", "offer", "loyalty_perk", "rate"]);

const namePatterns = new Map<string, RegExp | null>();
/** One pattern for the names that start with a number, compiled once per name list. */
function namePattern(names: string[]): RegExp | null {
  const key = names.join("\u0000");
  if (!namePatterns.has(key)) {
    const numbered = names.filter((n) => /^(?:\d|one|two|three|four|five|six)\b/i.test(n)).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    namePatterns.set(key, numbered.length ? new RegExp(`(?<![\\w])(?:${numbered.join("|")})s?(?![\\w])`, "gi") : null);
  }
  return namePatterns.get(key)!;
}

/** The populations a feature claim's `universal` flag stands for (families.ts, UNIVERSAL_RE). */
const UNIVERSAL_PEOPLE = /\b(?:guests?|stays?|bookings?|visitors?|members?)\b/i;

const isNet = (c: RawClaim) => c.value.kind === "feature" && Boolean(c.value.unreviewed);

/**
 * Unverified detail beside a claim: in a sentence (or a clause) whose claims are checked, the schedule, universal or
 * exclusive wording, inclusion or bare quantity that no claim covers becomes an unreviewed claim carrying the span whose
 * claims it must be read against (`value.context`). Whether one of those claims' sources states the detail is the
 * verifier's question (lib/verify/detail.ts): only it knows which source a claim matched. Two decisions are taken
 * here because they need no source: "comes with X" is accounted for when X is itself a claim, and a sentence that
 * opens with a pronoun ("It stays open late.") is read against the claims of the sentence before it.
 *
 * `qualifier` and `footer` are the safety net's standard-qualifier and footer patterns (rules.ts), passed in so this
 * module does not import the extractor.
 */
export function unverifiedDetails(text: string, sentences: Sentence[], claims: RawClaim[], qualifier: RegExp, footer: RegExp, names: string[] = []): RawClaim[] {
  const out: RawClaim[] = [];
  const real = claims.filter((c) => !isNet(c));
  // Room-type names ("Two Queens") carry numbers that are names, not counts.
  const nameRe = namePattern(names);
  const nameSpans = nameRe ? [...text.matchAll(nameRe)].map((m) => ({ start: m.index!, end: m.index! + m[0].length })) : [];
  sentences.forEach((s, i) => {
    if (footer.test(s.text)) return;
    const inSentence = claims.filter((c) => c.start < s.end && s.start < c.end);
    if (inSentence.some((c) => isNet(c) && c.start <= s.start && c.end >= s.end)) return; // the whole sentence is already with a person
    let siblings = real.filter((c) => c.start < s.end && s.start < c.end);
    let sentenceContext = { start: s.start, end: s.end };
    if (!siblings.length) {
      // Walk back over sentences that themselves continue the one before ("It leaves … It even runs …"), within a paragraph.
      if (!CONTINUES.test(s.text)) return;
      for (let j = i - 1; j >= 0 && !siblings.length; j--) {
        const prev = sentences[j];
        if (text.slice(prev.end, sentences[j + 1].start).includes("\n")) return;
        siblings = real.filter((c) => c.start < prev.end && prev.start < c.end);
        sentenceContext = { start: prev.start, end: s.end };
        if (!siblings.length && !CONTINUES.test(prev.text)) return;
      }
      if (!siblings.length) return;
    }
    const blanked = s.text.replace(qualifier, (q) => " ".repeat(q.length));
    for (const d of findDetails(blanked)) {
      const from = s.start + d.start;
      let to = s.start + d.end;
      // "Our five meeting rooms": when a claim covers the counted thing, the number is still the detail.
      if (d.kind === "quantity" && inSentence.some((c) => c.start < to && from < c.end)) {
        const num = /^\S+?(?=[\s-])/.exec(text.slice(from, to));
        if (num) to = from + num[0].length;
      }
      if (inSentence.some((c) => c.start < to && from < c.end) || out.some((o) => o.start < to && from < o.end)) continue;
      if (d.kind === "quantity" && nameSpans.some((n) => n.start < to && from < n.end)) continue;
      // "Parking is complimentary for every guest": the feature claim's own value says it is for everyone, and the
      // verifier checks that (only a hotel-wide fact backs it), so the wording is covered by that claim.
      if (d.kind === "universal" && UNIVERSAL_PEOPLE.test(text.slice(from, to)) && inSentence.some((c) => c.value.kind === "feature" && c.value.universal && c.end <= from))
        continue;
      let [lo, hi] = [from, to];
      while (lo > s.start && !CLAUSE_BREAK.test(text[lo - 1])) lo--;
      while (hi < s.end && !CLAUSE_BREAK.test(text[hi])) hi++;
      // Dates and merge fields back no fact, so they don't make a clause the detail's context.
      const inClause = siblings.filter((c) => c.start < hi && lo < c.end && c.value.kind !== "date_range" && c.value.kind !== "merge_field" && c.value.kind !== "placeholder");
      if (d.kind === "inclusion" && inClause.some((c) => c.start >= to)) continue; // what "comes with" names is itself checked
      // "Late checkout comes with it": the included thing is the claim before the words, and "it" is the offer.
      if (d.kind === "inclusion" && INCLUDED_IN_REFERENT.test(text.slice(to, hi)) && inClause.some((c) => c.end <= from)) continue;
      const context = inClause.length ? { start: lo, end: hi } : sentenceContext;
      const start = from;
      let end = to;
      if (d.kind === "inclusion") {
        // The flag covers what is included, up to the next claim, trimmed of connecting words.
        for (const c of inSentence) if (c.start >= to) hi = Math.min(hi, c.start);
        const words = [...text.slice(to, hi).matchAll(/[^\s.,;:!?()|"“”–—]+/g)].map((w) => ({ end: to + w.index! + w[0].length, word: w[0].toLowerCase() }));
        while (words.length && EDGE_WORDS.has(words.at(-1)!.word)) words.pop();
        if (words.length) end = words.at(-1)!.end;
      }
      const near = [...(inClause.length ? inClause : siblings)].sort((a, b) => Math.abs(a.start - from) - Math.abs(b.start - from))[0];
      const claimType: ClaimType = SUBJECT_TYPES.has(near.claimType) ? near.claimType : d.kind === "universal" || d.kind === "inclusion" ? "offer" : "property_fact";
      out.push({
        start,
        end,
        claimType,
        value: {
          kind: "feature",
          featureId: null,
          name: UNVERIFIED_DETAIL,
          complimentary: false,
          unreviewed: true,
          detail: d.kind,
          context,
        },
        confidence: 0.4,
        priority: 0,
      });
    }
  });
  return out;
}
