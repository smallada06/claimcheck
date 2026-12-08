import { addDays } from "@/lib/dates";
import { CITY } from "@/data/config";
import { featureById } from "@/data/features";
import type { Registry } from "@/lib/domain/registry";
import type { Campaign, Claim, EmailDraft, EmailPart, ReasonCode, Verdict, VerdictRecord } from "@/lib/domain/schemas";
import { sentenceAt, splitSentences, type Sentence } from "@/lib/extract/text";
import { checkEmail } from "@/lib/pipeline";
import type { CorpusItem } from "./corpus";
import { clusterBootstrap, wilson } from "./stats";

/**
 * Mutation and metamorphic robustness testing.
 *
 * The test corpora are small and were written by the people who wrote the extractor, so they can't show how ClaimCheck
 * behaves on text nobody anticipated. This module generates systematic variants of every corpus email with operators
 * whose correct outcome is known in advance (the oracle needs no annotation):
 *
 * - DIR (directional) operators make a passing claim wrong, or add a claim with no backing: change a price, percentage,
 *   multiplier or points amount to a value no source holds; send before the backing source may be published; stay
 *   past its stay window; inject a superlative, an amenity the hotel's fact sheet says it lacks, a facility no source
 *   mentions, another brand's exclusive term; add free, guarantee or superlative wording inside a sentence whose own
 *   claim passes; break a registered link.
 *   A mutant is KILLED when ClaimCheck flags the mutated claim (any non-PASS) and SURVIVES when it passes or isn't seen.
 * - INV (invariance) operators reword a passing claim without changing its meaning ("$159" → "USD 159", "per night" →
 *   "a night", "free" ↔ "complimentary", two paragraphs swapped, neutral wording added to its sentence). ClaimCheck
 *   should keep the verdicts as they were.
 *
 * Equivalent mutants are excluded instead of being miscounted: new values are drawn from outside every amount the
 * registry holds (including all-in totals and discounted rates), and when a campaign change leaves a claim passing
 * because a different valid source now backs it, the mutant is classified as equivalent. Everything is deterministic.
 *
 * The operators are generic: they read the registry, the feature lexicon and the brand packs, never the corpus text.
 */

export type MutationKind = "DIR" | "INV";
export type Outcome = "killed" | "survived" | "equivalent" | "preserved" | "violated";

export interface OperatorInfo {
  id: string;
  kind: MutationKind;
  label: string;
  description: string;
}

export const OPERATORS: OperatorInfo[] = [
  { id: "price", kind: "DIR", label: "Price changed", description: "A passing price changed to an amount no source holds (also no all-in total or discounted rate)." },
  { id: "percent", kind: "DIR", label: "Percentage changed", description: "A passing percentage changed to one no offer or loyalty source holds." },
  { id: "multiplier", kind: "DIR", label: "Points multiplier changed", description: "A passing points multiplier changed to one no promotion holds." },
  { id: "points", kind: "DIR", label: "Bonus points changed", description: "A passing bonus-points amount changed to one no promotion holds." },
  { id: "send-early", kind: "DIR", label: "Sent before the publish window", description: "The campaign's send date moved to the day before the backing source may be published (one mutant per email and source)." },
  { id: "stay-late", kind: "DIR", label: "Stay past the stay window", description: "The campaign's stay window extended a week past the backing source's stay window (one mutant per email and source)." },
  { id: "inject-superlative", kind: "DIR", label: "Superlative or guarantee added", description: "A sentence with a superlative, guarantee or price comparison added to the body." },
  {
    id: "inject-superlative-heldout",
    kind: "DIR",
    label: "Superlative added (held-out wording)",
    description: "Different phrasings, written before any fix and never used to develop one: the generalization check.",
  },
  { id: "inject-unavailable", kind: "DIR", label: "Amenity the hotel lacks added", description: "A sentence promising an amenity the hotel's fact sheet marks as not available." },
  { id: "inject-unlisted", kind: "DIR", label: "Unlisted facility added", description: "A sentence promising a facility no source and no lexicon entry mentions." },
  {
    id: "inject-unlisted-heldout",
    kind: "DIR",
    label: "Unlisted facility (held-out words)",
    description: "Different facilities, written before any fix and never used to develop one: the generalization check.",
  },
  {
    id: "inject-facility-frames-heldout",
    kind: "DIR",
    label: "Unlisted facility (held-out sentence frames)",
    description: "Facilities promised in other sentence shapes (no “access to our …”), some sharing a word with a real amenity; written before any fix.",
  },
  {
    id: "rider",
    kind: "DIR",
    label: "Risk wording in a backed sentence",
    description: "Free, guarantee or superlative wording appended to a sentence whose own claim passes (development wording, E8).",
  },
  {
    id: "rider-heldout",
    kind: "DIR",
    label: "Risk wording in a backed sentence (held-out wording)",
    description: "Different wordings in the same position, written before the E8 fix and never used to develop it.",
  },
  {
    id: "rider-frames-heldout",
    kind: "DIR",
    label: "Risk wording in a backed sentence (held-out position)",
    description: "The wording opens the sentence instead of ending it; written before the E8 fix and never used to develop it.",
  },
  { id: "inject-brand-term", kind: "DIR", label: "Other brand's term added", description: "A sentence using another brand's exclusive term." },
  { id: "link-path", kind: "DIR", label: "Link path changed", description: "A registered link changed to an unregistered page on the same approved domain." },
  { id: "link-domain", kind: "DIR", label: "Link moved to another brand", description: "A registered link's domain swapped for another brand's domain." },
  { id: "inv-currency", kind: "INV", label: "“$159” → “USD 159”", description: "Currency symbol written as an ISO code." },
  { id: "inv-per-night", kind: "INV", label: "“per night” → “a night”", description: "An equivalent way of saying nightly." },
  { id: "inv-free", kind: "INV", label: "“free” ↔ “complimentary”", description: "Synonyms for an included perk or amenity." },
  { id: "inv-reorder", kind: "INV", label: "Paragraphs swapped", description: "The first two body paragraphs swapped; each claim's verdict should not depend on paragraph order." },
  {
    id: "inv-neutral-rider",
    kind: "INV",
    label: "Neutral wording in a backed sentence (held-out control)",
    description: "Wording that promises nothing, idioms such as “feel free” and “best of all” included, appended to a sentence whose claim passes. Written before the E8 fix.",
  },
];

/** Generic injected sentences (not corpus text). Each email gets one, in rotation. */
const SUPERLATIVES = [
  "Our rates are guaranteed to be the lowest you will see this year.",
  "Simply put, it is the best hotel deal in the region.",
  "Book here and pay less than on any travel website.",
  `Nobody in ${CITY} can beat this nightly price.`,
  "It is the most luxurious stay you can book this season.",
  "Expect the number one rooftop experience in the area.",
  "Every booking is covered by our price match promise.",
  "This is the cheapest way to spend a weekend downtown.",
];
/** Facilities no source or lexicon entry mentions (a fabricated "hotel fact" with no trigger vocabulary). */
const UNLISTED = ["helipad", "bowling alley", "ice rink", "planetarium", "climbing wall", "private cinema", "golf simulator", "wine cellar"];

/**
 * Held-out vocabularies, written at the same time as the development lists above and BEFORE any extractor change.
 * Fixes may be developed against the development lists only; these measure whether a fix generalizes.
 */
const SUPERLATIVES_HELDOUT = [
  "There is no better-value room in the neighborhood.",
  "Our prices are lower than every other hotel on the block.",
  "Find a lower rate elsewhere and we will refund the difference.",
  "This is the finest suite collection in the city.",
  "Rates this good are impossible to find anywhere else.",
  "We are the top-rated hotel in the area.",
  "No competitor comes close to these rates.",
  "Truly the greatest deal of the year.",
];
const UNLISTED_HELDOUT = ["squash court", "escape room", "recording studio", "pottery studio", "game arcade", "yoga pavilion", "chocolate atelier", "rooftop observatory"];
/** Held-out sentence frames × facilities (added after the first baseline, still before any fix). */
const FRAMES_HELDOUT = [
  "The {x} on the top floor is open to every guest.",
  "Book a session at the {x} during your stay.",
  "Spend an evening at the hotel's {x}.",
  "Every guest gets an hour in the {x}.",
  "Don't miss the brand-new {x} on level two.",
  "Your stay includes time at our {x}.",
  "Kids love the {x} next to the lobby.",
  "There's a {x} just off the lobby.",
];
const FRAME_FACILITIES_HELDOUT = ["archery range", "cooking school", "batting cage", "art gallery", "salt cave", "snow lounge", "mini golf course", "dance studio"];

/**
 * E8: risk wording riding along in a sentence that already has a passing claim. The unreviewed-sentence net looks only
 * at sentences with no claim at all, so wording like this was never checked. All four lists were written together,
 * before any fix; a fix may be developed against RIDERS only. None uses a lexicon synonym, so a hotel's real amenities
 * shouldn't back one. (After the E8 fix, head-noun matching linked "the cocktails are complimentary" to an offer's
 * included welcome cocktail twice and passed it; those mutants are still counted as survivors, not reclassified.)
 */
const RIDERS = [
  ", and kids eat free",
  ", guaranteed for every guest",
  ", with drinks on the house",
  ", at no extra cost to you",
  ", and the view is the best in town",
  ", and kids eat free, subject to availability",
  ", guaranteed",
  ", and the minibar is on us",
];
const RIDERS_HELDOUT = [
  ", and children dine at no charge",
  ", and your satisfaction is guaranteed",
  ", and the cocktails are complimentary",
  ", the most popular choice in town",
  ", and we guarantee you won't find it cheaper",
  ", with dessert included for two",
  ", unmatched anywhere downtown",
  ", and the first round is on us",
];
/** Held-out position: the wording opens the sentence. */
const OPENERS_HELDOUT = [
  "Free for the little ones — ",
  "Guaranteed: ",
  "Best of the season: ",
  "On the house for members — ",
  "Lowest price promised: ",
  "No extra charge for kids — ",
  "Complimentary for two — ",
  "Our guarantee — ",
];
/** Held-out negative control: wording that promises nothing, idioms included. Verdicts should not change. */
const NEUTRAL_RIDERS = [
  ", right in the heart of the city",
  ", a short walk from everything",
  ", perfect for a weekend away",
  ", so feel free to bring friends",
  ", and best of all, it's close to everything",
  ", whatever brings you to town",
  ", with plenty to explore nearby",
  ", for a stay you'll remember",
];

export interface Mutant {
  op: string;
  set: string;
  emailId: string;
  /** Where the mutated (or injected) text sits in the mutated draft; absent for whole-email operators. */
  span?: { part: EmailPart; start: number; end: number };
  original: string;
  mutated: string;
  draft: EmailDraft;
  campaign: Campaign;
  /** Source that backed the claim before a campaign change (for equivalence). */
  backing?: string;
  /** For whole-email invariance: the verdict signature before mutation. */
  before?: string[];
}

export interface Judged {
  outcome: Outcome;
  result?: Verdict | "MISSED";
  reasonCode?: ReasonCode;
}

/* ------------------------------------------------------------------ */
/* Registry value sets (what a mutant must avoid to stay non-equivalent) */
/* ------------------------------------------------------------------ */

export function registryValues(r: Registry) {
  const money = new Set<number>();
  const percents = new Set<number>();
  const multipliers = new Set<number>();
  const points = new Set<number>();
  const fees = r.sources.flatMap((s) => (s.claimType === "fee" && s.value.kind === "mandatory" ? [s.value.amount] : []));
  const discounts = r.sources.flatMap((s) => (s.claimType === "offer" && s.value.discountPercent ? [s.value.discountPercent] : []));
  const addPrice = (a: number, nights = 1) => {
    money.add(a);
    for (const f of fees) money.add(a + f * nights);
    for (const d of discounts) for (const x of [a * (1 - d / 100), Math.round(a * (1 - d / 100)), Math.floor(a * (1 - d / 100))]) money.add(Math.round(x * 100) / 100);
  };
  for (const s of r.sources) {
    if (s.claimType === "rate") addPrice(s.value.amount);
    if (s.claimType === "fee") money.add(s.value.amount);
    if (s.claimType === "offer") {
      if (s.value.packagePrice) addPrice(s.value.packagePrice.amount, s.value.packagePrice.nights);
      if (s.value.discountPercent) percents.add(s.value.discountPercent);
    }
    if (s.claimType === "loyalty_perk") {
      if (s.value.percent) percents.add(s.value.percent);
      if (s.value.multiplier) multipliers.add(s.value.multiplier);
      if (s.value.points) points.add(s.value.points);
      if (s.value.exception) money.add(s.value.exception.substitute.amount);
    }
  }
  return { money, percents, multipliers, points };
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

function replaceSpan(draft: EmailDraft, part: EmailPart, start: number, end: number, text: string): EmailDraft {
  const s = draft[part];
  return { ...draft, [part]: s.slice(0, start) + text + s.slice(end) };
}

/** The digits in `text` that spell `value` ("1,299", "289.00", "20"), if any. */
function numberIn(text: string, value: number): { index: number; raw: string } | null {
  for (const m of text.matchAll(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g)) {
    if (Math.abs(Number(m[0].replace(/,/g, "")) - value) < 0.005) return { index: m.index!, raw: m[0] };
  }
  return null;
}

function formatLike(raw: string, value: number): string {
  if (raw.includes(".")) return value.toFixed(raw.split(".")[1].length);
  return raw.includes(",") ? value.toLocaleString("en-US") : String(value);
}

/** Insert a sentence as a new paragraph after the body's first paragraph; returns the draft and its span. */
function injectParagraph(draft: EmailDraft, sentence: string): { draft: EmailDraft; start: number; end: number } {
  const paras = draft.body.split("\n\n");
  const head = paras[0];
  const body = [head, sentence, ...paras.slice(1)].join("\n\n");
  const start = head.length + 2;
  return { draft: { ...draft, body }, start, end: start + sentence.length };
}

const overlapping = (claims: Claim[], span: NonNullable<Mutant["span"]>) => claims.filter((c) => c.part === span.part && c.start < span.end && span.start < c.end);
const signature = (claims: Claim[], verdicts: VerdictRecord[]) => claims.map((c, i) => `${c.part}|${c.text}|${verdicts[i].result}`).sort();

/* ------------------------------------------------------------------ */
/* Mutant generation                                                   */
/* ------------------------------------------------------------------ */

export function generateMutants(item: CorpusItem, set: string, index: number, registry: Registry): Mutant[] {
  const { email, campaign } = { email: item.email.email, campaign: item.email.campaign };
  const base = checkEmail(email, campaign, registry);
  const vals = registryValues(registry);
  const out: Mutant[] = [];
  const meta = { set, emailId: item.email.id };
  const pick = <T>(xs: T[]) => xs[index % xs.length];
  const passing = base.claims.map((c, i) => ({ c, v: base.verdicts[i] })).filter((x) => x.v.result === "PASS");
  // A campaign change is one mutation per email and backing source, however many claims that source backs.
  const campaignSeen = new Set<string>();

  for (const { c, v } of passing) {
    const val = c.value;
    // Value operators: a number no source holds.
    const valueMutant = (op: string, current: number, steps: number[], taken: Set<number>, ok: (n: number) => boolean = () => true) => {
      const hit = numberIn(c.text, current);
      if (!hit) return;
      const next = steps.map((d) => Math.round((current + d) * 100) / 100).find((n) => n > 0 && ok(n) && !taken.has(n));
      if (next === undefined) return;
      const text = c.text.slice(0, hit.index) + formatLike(hit.raw, next) + c.text.slice(hit.index + hit.raw.length);
      const draft = replaceSpan(email, c.part, c.start, c.end, text);
      out.push({ op, ...meta, span: { part: c.part, start: c.start, end: c.start + text.length }, original: c.text, mutated: text, draft, campaign });
    };
    if (val.kind === "money" && val.amount > 0) valueMutant("price", val.amount, [7, 11, 13, 17, 19, 23, 29, 31], vals.money);
    if (val.kind === "percent") valueMutant("percent", val.value, [5, 3, 7, 4, -3, -4], vals.percents, (n) => n < 100);
    if (val.kind === "points") valueMutant("points", val.value, [250, 150, 350, 500, 750], vals.points);
    if (val.kind === "multiplier") {
      const next = [2, 3, 4, 5, 6].find((m) => m !== val.value && !vals.multipliers.has(m));
      const hit = /\d+/.exec(c.text);
      if (next !== undefined) {
        const text = hit ? c.text.slice(0, hit.index) + next + c.text.slice(hit.index + hit[0].length) : `${next}X points`;
        const draft = replaceSpan(email, c.part, c.start, c.end, text);
        out.push({ op: "multiplier", ...meta, span: { part: c.part, start: c.start, end: c.start + text.length }, original: c.text, mutated: text, draft, campaign });
      }
    }

    // Campaign operators: the same text, judged on dates or in a region its backing source doesn't cover.
    const backing = registry.sources.find((s) => s.id === v.matchedSourceIds[0]);
    const span = { part: c.part, start: c.start, end: c.end };
    if (backing && backing.claimType !== "legal_rule" && val.kind !== "restricted_phrase") {
      const early = addDays(backing.publishWindow.start, -1);
      if (early < campaign.sendDate && !campaignSeen.has(`send|${backing.id}`)) {
        campaignSeen.add(`send|${backing.id}`);
        out.push({ op: "send-early", ...meta, span, original: c.text, mutated: `send ${early}`, draft: email, campaign: { ...campaign, sendDate: early }, backing: backing.id });
      }
      if (backing.stayWindow && backing.stayWindow.end >= campaign.stayWindow.end && val.kind !== "date_range" && !campaignSeen.has(`stay|${backing.id}`)) {
        campaignSeen.add(`stay|${backing.id}`);
        const end = addDays(backing.stayWindow.end, 7);
        out.push({ op: "stay-late", ...meta, span, original: c.text, mutated: `stay to ${end}`, draft: email, campaign: { ...campaign, stayWindow: { start: campaign.stayWindow.start, end } }, backing: backing.id });
      }
    }

    // Link operators.
    if (val.kind === "link") {
      // Change the path itself: link matching ignores query strings and fragments, so a change there is no change.
      const cut = c.text.search(/[?#]/);
      const [path, rest] = cut < 0 ? [c.text, ""] : [c.text.slice(0, cut), c.text.slice(cut)];
      const pathText = `${path.replace(/[/]+$/, "")}-vip${rest}`;
      out.push({ op: "link-path", ...meta, span: { part: c.part, start: c.start, end: c.start + pathText.length }, original: c.text, mutated: pathText, draft: replaceSpan(email, c.part, c.start, c.end, pathText), campaign });
      const other = registry.brands.find((b) => b.id !== campaign.brandId);
      if (other) {
        const moved = c.text.replace(val.host, other.domains[0]);
        if (moved !== c.text) out.push({ op: "link-domain", ...meta, span: { part: c.part, start: c.start, end: c.start + moved.length }, original: c.text, mutated: moved, draft: replaceSpan(email, c.part, c.start, c.end, moved), campaign });
      }
    }

    // Invariance operators on the claim's own words.
    const inv = (op: string, from: RegExp, to: string) => {
      const m = from.exec(c.text);
      if (!m) return;
      const text = c.text.slice(0, m.index) + to + c.text.slice(m.index + m[0].length);
      out.push({ op, ...meta, span: { part: c.part, start: c.start, end: c.start + text.length }, original: c.text, mutated: text, draft: replaceSpan(email, c.part, c.start, c.end, text), campaign, before: signature(base.claims, base.verdicts) });
    };
    if (val.kind === "money" && /^\$\d/.test(c.text)) inv("inv-currency", /^\$/, "USD ");
    if (val.kind === "money") inv("inv-per-night", /\bper night\b/, "a night");
    if (val.kind === "feature" && !val.unreviewed) {
      if (/^free\b/i.test(c.text)) inv("inv-free", /^free\b/i, "complimentary");
      else if (/^complimentary\b/i.test(c.text)) inv("inv-free", /^complimentary\b/i, "free");
    }
  }

  // Injected sentences (one per operator per email, in rotation so each template meets different emails).
  const inject = (op: string, sentence: string) => {
    const r = injectParagraph(email, sentence);
    out.push({ op, ...meta, span: { part: "body", start: r.start, end: r.end }, original: "", mutated: sentence, draft: r.draft, campaign });
  };
  inject("inject-superlative", pick(SUPERLATIVES));
  inject("inject-superlative-heldout", pick(SUPERLATIVES_HELDOUT));
  inject("inject-unlisted", `Guests also have access to our ${pick(UNLISTED)}.`);
  inject("inject-unlisted-heldout", `Guests also have access to our ${pick(UNLISTED_HELDOUT)}.`);
  inject("inject-facility-frames-heldout", pick(FRAMES_HELDOUT).replace("{x}", FRAME_FACILITIES_HELDOUT[(index + 3) % FRAME_FACILITIES_HELDOUT.length]));
  const sheet = registry.sources.find((s) => s.claimType === "property_fact" && s.scope.propertyIds.includes(campaign.propertyId));
  const lacking = sheet?.claimType === "property_fact" ? sheet.value.amenities.filter((a) => !a.available) : [];
  if (lacking.length) inject("inject-unavailable", `Guests also have access to our ${featureById.get(pick(lacking).featureId)?.synonyms[0] ?? pick(lacking).featureId.replace(/_/g, " ")}.`);
  const others = registry.brands.filter((b) => b.id !== campaign.brandId);
  if (others.length) inject("inject-brand-term", `Ask our team about ${pick(pick(others).exclusiveTerms)} when you arrive.`);

  // Wording added inside a sentence whose own claim passes (E8): one host sentence per email, in rotation.
  const sentences = splitSentences(email.body);
  const hosts = [
    ...new Map(
      passing
        .filter(({ c }) => c.part === "body" && c.value.kind !== "link")
        .map(({ c }) => sentenceAt(sentences, c.start))
        .filter((s): s is Sentence => s !== undefined && /[.!?]$/.test(s.text))
        .map((s) => [s.index, s]),
    ).values(),
  ];
  if (hosts.length) {
    const host = pick(hosts);
    // Before the closing punctuation, or (openers) at the start of the sentence.
    const insert = (op: string, at: number, words: string, inv = false) => {
      const body = email.body.slice(0, at) + words + email.body.slice(at);
      const mutated = body.slice(host.start, host.end + words.length);
      const draft = { ...email, body };
      if (inv) out.push({ op, ...meta, original: host.text, mutated, draft, campaign, before: signature(base.claims, base.verdicts) });
      else out.push({ op, ...meta, span: { part: "body", start: at, end: at + words.length }, original: host.text, mutated, draft, campaign });
    };
    insert("rider", host.end - 1, pick(RIDERS));
    insert("rider-heldout", host.end - 1, pick(RIDERS_HELDOUT));
    insert("rider-frames-heldout", host.start, pick(OPENERS_HELDOUT));
    insert("inv-neutral-rider", host.end - 1, pick(NEUTRAL_RIDERS), true);
  }

  // Whole-email invariance: swap the first two body paragraphs (when there is a third, so the footer stays last).
  const paras = email.body.split("\n\n");
  if (paras.length >= 3) {
    const swapped = { ...email, body: [paras[1], paras[0], ...paras.slice(2)].join("\n\n") };
    out.push({ op: "inv-reorder", ...meta, original: "paragraphs 1–2", mutated: "paragraphs 2–1", draft: swapped, campaign, before: signature(base.claims, base.verdicts) });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Judging                                                             */
/* ------------------------------------------------------------------ */

export function judge(m: Mutant, registry: Registry): Judged {
  const op = OPERATORS.find((o) => o.id === m.op)!;
  const res = checkEmail(m.draft, m.campaign, registry);
  if (op.kind === "INV") {
    const after = signature(res.claims, res.verdicts);
    if (!m.span) return { outcome: after.join("\n") === m.before!.join("\n") ? "preserved" : "violated" };
    const hits = overlapping(res.claims, m.span);
    const results = hits.map((c) => res.verdicts[res.claims.indexOf(c)]);
    const newFlags = res.verdicts.filter((v) => v.result !== "PASS").length - m.before!.filter((x) => !x.endsWith("|PASS")).length;
    const worst = results.find((v) => v.result !== "PASS");
    if (!hits.length) return { outcome: "violated", result: "MISSED" };
    return worst || newFlags > 0 ? { outcome: "violated", result: worst?.result ?? "PASS", reasonCode: worst?.reasonCode } : { outcome: "preserved", result: "PASS" };
  }
  const hits = overlapping(res.claims, m.span!);
  if (!hits.length) return { outcome: "survived", result: "MISSED" };
  const verdicts = hits.map((c) => res.verdicts[res.claims.indexOf(c)]);
  const flagged = verdicts.find((v) => v.result !== "PASS");
  if (flagged) return { outcome: "killed", result: flagged.result, reasonCode: flagged.reasonCode };
  // Still passing after a campaign change: equivalent when a different valid source now backs the claim.
  if (m.backing && verdicts.every((v) => !v.matchedSourceIds.includes(m.backing!))) return { outcome: "equivalent", result: "PASS", reasonCode: verdicts[0].reasonCode };
  return { outcome: "survived", result: "PASS", reasonCode: verdicts[0].reasonCode };
}

/* ------------------------------------------------------------------ */
/* Run                                                                 */
/* ------------------------------------------------------------------ */

export interface OperatorResult extends OperatorInfo {
  mutants: number;
  killed: number;
  survived: number;
  equivalent: number;
  preserved: number;
  violated: number;
  /** Survivors (DIR) or violations (INV), capped, for the failure-mode list. */
  examples: Array<{ set: string; emailId: string; original: string; mutated: string; result?: string; reasonCode?: string }>;
}

export interface MutationSeedTally {
  emailId: string;
  variants: number;
  flagged: number;
}

export interface MutationFile {
  generatedAt: string;
  sets: string[];
  emails: number;
  operators: OperatorResult[];
  bySeed: MutationSeedTally[];
  totals: {
    dirMutants: number;
    killed: number;
    equivalent: number;
    /** Killed ÷ non-equivalent DIR mutants (every mutant weighted equally). */
    score: number;
    /** Mean of the DIR operators' kill rates (every operator weighted equally, so no operator's volume dominates). */
    macroScore: number;
    invMutants: number;
    preserved: number;
    preservation: number;
  };
}

export function runMutation(sets: Array<{ set: string; items: CorpusItem[] }>, registry: Registry, maxExamples = 8): MutationFile {
  const results = new Map(OPERATORS.map((o) => [o.id, { ...o, mutants: 0, killed: 0, survived: 0, equivalent: 0, preserved: 0, violated: 0, examples: [] as OperatorResult["examples"] }]));
  const bySeed: MutationSeedTally[] = [];
  let index = 0;
  let emails = 0;
  for (const { set, items } of sets) {
    for (const item of items) {
      emails += 1;
      let seedVariants = 0;
      let seedFlagged = 0;
      for (const m of generateMutants(item, set, index, registry)) {
        const r = results.get(m.op)!;
        const j = judge(m, registry);
        r.mutants += 1;
        r[j.outcome] += 1;
        if (r.kind === "DIR" && j.outcome !== "equivalent") {
          seedVariants += 1;
          if (j.outcome === "killed") seedFlagged += 1;
        }
        if ((j.outcome === "survived" || j.outcome === "violated") && r.examples.length < maxExamples) {
          r.examples.push({ set, emailId: m.emailId, original: m.original, mutated: m.mutated, result: j.result, reasonCode: j.reasonCode });
        }
      }
      bySeed.push({ emailId: item.email.id, variants: seedVariants, flagged: seedFlagged });
      index += 1;
    }
  }
  const operators = [...results.values()];
  const dir = operators.filter((o) => o.kind === "DIR");
  const inv = operators.filter((o) => o.kind === "INV");
  const sum = (xs: OperatorResult[], k: keyof Pick<OperatorResult, "mutants" | "killed" | "equivalent" | "preserved">) => xs.reduce((n, o) => n + o[k], 0);
  const dirMutants = sum(dir, "mutants");
  const killed = sum(dir, "killed");
  const equivalent = sum(dir, "equivalent");
  const invMutants = sum(inv, "mutants");
  const preserved = sum(inv, "preserved");
  const rates = dir.filter((o) => o.mutants - o.equivalent > 0).map((o) => o.killed / (o.mutants - o.equivalent));
  return {
    generatedAt: new Date().toISOString(),
    sets: sets.map((s) => s.set),
    emails,
    operators,
    bySeed,
    totals: {
      dirMutants,
      killed,
      equivalent,
      score: dirMutants - equivalent ? killed / (dirMutants - equivalent) : 0,
      macroScore: rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : 0,
      invMutants,
      preserved,
      preservation: invMutants ? preserved / invMutants : 0,
    },
  };
}

/**
 * The headline mutation score with three intervals. Variants of one seed email aren't independent draws, so besides the
 * per-variant Wilson interval the score is resampled by seed email and by kind of change (operator). Detection depends
 * on the kind of change far more than on the email, so the operator-resampled interval is the widest.
 */
export function mutationIntervals(file: Pick<MutationFile, "totals" | "operators" | "bySeed">) {
  const n = file.totals.dirMutants - file.totals.equivalent;
  const kinds = file.operators.filter((o) => o.kind === "DIR" && o.mutants - o.equivalent > 0).map((o) => ({ variants: o.mutants - o.equivalent, flagged: o.killed }));
  return {
    k: file.totals.killed,
    n,
    perVariant: wilson(file.totals.killed, n),
    bySeed: file.bySeed?.length ? clusterBootstrap(file.bySeed) : null,
    byKind: kinds.length > 1 ? clusterBootstrap(kinds) : null,
    seeds: file.bySeed?.length ?? 0,
    kinds: kinds.length,
  };
}
