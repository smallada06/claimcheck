import type { Claim, EmailPart } from "@/lib/domain/schemas";

/**
 * Lookups over one email's claims, built once per claims array instead of rescanning every claim for every claim that
 * asks (that rescan made one verification quadratic in the number of claims). Each bucket keeps the array's order, so
 * filtering a bucket gives exactly what filtering the whole array gives. Claim arrays are never changed once extracted;
 * the lists are frozen so a caller cannot change them either.
 */
interface ClaimIndex {
  /** Offers / loyalty perks referenced anywhere in the email by a rules claim. */
  refs: readonly string[];
  bySentence: Map<string, readonly Claim[]>;
  byPart: Map<EmailPart, readonly Claim[]>;
}

const memo = new WeakMap<readonly Claim[], ClaimIndex>();
const NONE: readonly Claim[] = Object.freeze([]);

function indexOf(claims: readonly Claim[]): ClaimIndex {
  let idx = memo.get(claims);
  if (idx) return idx;
  const bySentence = new Map<string, Claim[]>();
  const byPart = new Map<EmailPart, Claim[]>();
  for (const c of claims) {
    (bySentence.get(c.sentenceId) ?? bySentence.set(c.sentenceId, []).get(c.sentenceId)!).push(c);
    (byPart.get(c.part) ?? byPart.set(c.part, []).get(c.part)!).push(c);
  }
  for (const list of [...bySentence.values(), ...byPart.values()]) Object.freeze(list);
  const refs = Object.freeze([...new Set(claims.filter((c) => c.extractor !== "llm").flatMap((c) => c.subjectRefs))]);
  idx = { refs, bySentence, byPart };
  memo.set(claims, idx);
  return idx;
}

/** Offer and loyalty-perk ids named anywhere in the email (rules claims only). */
export function referencedIds(claims: readonly Claim[]): readonly string[] {
  return indexOf(claims).refs;
}

/** The claims whose `sentenceId` is `sentenceId`, in array order. */
export function claimsInSentence(claims: readonly Claim[], sentenceId: string): readonly Claim[] {
  return indexOf(claims).bySentence.get(sentenceId) ?? NONE;
}

/** The claims of one email part, in array order. */
export function claimsInPart(claims: readonly Claim[], part: EmailPart): readonly Claim[] {
  return indexOf(claims).byPart.get(part) ?? NONE;
}

/**
 * Overlap queries over one part's claims that pass `keep`: the claims sorted by start, with the running maximum of
 * their ends, so a query looks only at claims that start before the span ends and stops as soon as no earlier claim can
 * reach the span's start. Built once per (claims array, part, filter).
 */
interface SpanIndex {
  /** Indices into the part's claim list, sorted by start (ties keep list order). */
  order: number[];
  starts: number[];
  /** `maxEnd[i]`: the largest end among `order[0..i]`. */
  maxEnd: number[];
  list: readonly Claim[];
}

const spanMemo = new WeakMap<readonly Claim[], Map<string, Map<(c: Claim) => boolean, SpanIndex>>>();

function spanIndex(claims: readonly Claim[], part: EmailPart, keep: (c: Claim) => boolean): SpanIndex {
  let byPart = spanMemo.get(claims);
  if (!byPart) spanMemo.set(claims, (byPart = new Map()));
  let byKeep = byPart.get(part);
  if (!byKeep) byPart.set(part, (byKeep = new Map()));
  let idx = byKeep.get(keep);
  if (idx) return idx;
  const list = claimsInPart(claims, part).filter(keep);
  const order = list.map((_, i) => i).sort((a, b) => list[a].start - list[b].start || a - b);
  const starts = order.map((i) => list[i].start);
  const maxEnd: number[] = [];
  order.forEach((i, k) => maxEnd.push(Math.max(k ? maxEnd[k - 1] : -Infinity, list[i].end)));
  idx = { order, starts, maxEnd, list };
  byKeep.set(keep, idx);
  return idx;
}

/**
 * The claims of one part that pass `keep` and overlap [start, end) (`c.start < end && start < c.end`), in array order:
 * the same list as filtering the part's claims, without scanning all of them.
 */
export function claimsOverlapping(claims: readonly Claim[], part: EmailPart, start: number, end: number, keep: (c: Claim) => boolean): Claim[] {
  const { order, starts, maxEnd, list } = spanIndex(claims, part, keep);
  // First position whose claim starts at or after `end`.
  let lo = 0;
  let hi = starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] < end) lo = mid + 1;
    else hi = mid;
  }
  const hits: number[] = [];
  for (let k = lo - 1; k >= 0 && maxEnd[k] > start; k--) if (list[order[k]].end > start) hits.push(order[k]);
  return hits.sort((a, b) => a - b).map((i) => list[i]);
}
