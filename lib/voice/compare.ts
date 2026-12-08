import { CLAIM_TYPE_LABEL } from "@/lib/domain/labels";
import { getBrand, getSource, staticRegistry, type Registry } from "@/lib/domain/registry";
import type { Campaign, Claim, ClaimType, EmailDraft, EmailPart, Verdict, VerdictRecord } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";
import { diffSegments } from "@/lib/review/staleness";
import { VOICE_FLOOR } from "./fidelity";
import { isAssessed, scoreVoice } from "./heuristic";

/**
 * Same facts, different voice: pure helpers for the comparison page and its tests. They run the real checker and the
 * real voice scorer on a draft and cut the text into "voice" (free wording) and "locked fact" (a claim) segments, so a
 * view can show that wording changed while the claims did not. Nothing here is brand-specific.
 */

const PARTS: EmailPart[] = ["subject", "preheader", "body"];

/** The source a claim was checked against, as a view shows it. */
export interface SourceRef {
  id: string;
  title: string;
  ownerRole: string;
}

export type TextSegment =
  | { kind: "text"; text: string; changed?: boolean }
  | { kind: "claim"; text: string; claimId: string; claimType: ClaimType; typeLabel: string; result: Verdict; source?: SourceRef };

/** One distinct fact (claims with the same fact key are one fact mentioned more than once). */
export interface FactRow {
  key: string;
  text: string;
  typeLabel: string;
  result: Verdict;
  mentions: number;
  source?: SourceRef;
}

export interface DimensionNote {
  label: string;
  score: number;
  explanation: string;
}

export interface DraftAnalysis {
  draft: EmailDraft;
  parts: Record<EmailPart, TextSegment[]>;
  claimCount: number;
  passCount: number;
  emailChecks: Array<{ id: string; label: string; status: "pass" | "fail" }>;
  emailChecksPass: boolean;
  factKeys: string[];
  facts: FactRow[];
  voice: {
    brandShortName: string;
    overall: number;
    /** overall ≥ VOICE_FLOOR. */
    aboveFloor: boolean;
    /** Facts pass, email-level checks pass and the voice is at or above the floor (the /brand definition). */
    onBrand: boolean;
    /** The lowest-scoring assessed dimensions below 5, lowest first (at most three). */
    lowest: DimensionNote[];
  };
  /** The best overall score this draft gets on any other registered brand's profile. */
  bestOther: { brandShortName: string; overall: number } | null;
}

/** Drop every `context` key, at any depth: some claim values carry character offsets there. */
function stripContext(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripContext);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => k !== "context").map(([k, x]) => [k, stripContext(x)]));
  return v;
}

/** A claim's identity, independent of where it sits in the text: its type plus its value without offsets. */
export const factKey = (claim: Pick<Claim, "claimType" | "value">) => `${claim.claimType} ${JSON.stringify(stripContext(claim.value))}`;

/** The distinct fact keys of a set of claims, sorted. */
export function factKeys(claims: Array<Pick<Claim, "claimType" | "value">>): string[] {
  return [...new Set(claims.map(factKey))].sort();
}

export interface FactComparison {
  identical: boolean;
  shared: number;
  onlyInA: string[];
  onlyInB: string[];
}

export function sameFacts(a: string[], b: string[]): FactComparison {
  const setA = new Set(a), setB = new Set(b);
  const onlyInA = [...setA].filter((k) => !setB.has(k)).sort();
  const onlyInB = [...setB].filter((k) => !setA.has(k)).sort();
  const shared = [...setA].filter((k) => setB.has(k)).length;
  return { identical: !onlyInA.length && !onlyInB.length, shared, onlyInA, onlyInB };
}

function sourceRef(v: VerdictRecord | undefined, registry: Registry): SourceRef | undefined {
  const id = v?.matchedSourceIds[0];
  if (!id) return undefined;
  const source = getSource(id, registry);
  const ownerId = source?.ownerId ?? v.ownerId;
  return { id, title: source?.title ?? id, ownerRole: registry.owners.find((o) => o.id === ownerId)?.role ?? ownerId };
}

/**
 * Cut one part's text into plain and claim segments. Claims are taken in order of their start; a claim that starts
 * before the previous one ended is skipped (as the review preview does). Joining the segments' text gives the input.
 */
export function segmentText(
  text: string,
  claims: Claim[],
  verdicts: Map<string, VerdictRecord>,
  registry: Registry = staticRegistry,
): TextSegment[] {
  const out: TextSegment[] = [];
  let at = 0;
  for (const c of [...claims].sort((a, b) => a.start - b.start)) {
    if (c.start < at || c.end > text.length) continue;
    if (c.start > at) out.push({ kind: "text", text: text.slice(at, c.start) });
    const v = verdicts.get(c.id);
    out.push({
      kind: "claim",
      text: text.slice(c.start, c.end),
      claimId: c.id,
      claimType: c.claimType,
      typeLabel: CLAIM_TYPE_LABEL[c.claimType],
      result: v?.result ?? "CLARIFY",
      ...(sourceRef(v, registry) ? { source: sourceRef(v, registry) } : {}),
    });
    at = c.end;
  }
  if (at < text.length) out.push({ kind: "text", text: text.slice(at) });
  return out;
}

/** Character ranges of `after` that are new or reworded compared with `before` (word-level), trimmed of whitespace. */
export function changedRanges(before: string, after: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let at = 0;
  for (const seg of diffSegments(before, after)) {
    if (seg.op === "removed") continue;
    if (seg.op === "added") {
      const lead = seg.text.length - seg.text.trimStart().length;
      const trimmed = seg.text.trim();
      if (trimmed) {
        const [s, e] = [at + lead, at + lead + trimmed.length];
        const last = out.at(-1);
        // Words separated only by spaces read as one changed phrase (the diff matches the spaces between them).
        if (last && /^[ \t]*$/.test(after.slice(last[1], s))) last[1] = e;
        else out.push([s, e]);
      }
    }
    at += seg.text.length;
  }
  return out;
}

/** Split the plain segments at the given ranges and mark the parts inside them as changed. Claim segments stay whole. */
export function markChanged(segments: TextSegment[], ranges: Array<[number, number]>): TextSegment[] {
  const out: TextSegment[] = [];
  let at = 0;
  for (const seg of segments) {
    const start = at, end = at + seg.text.length;
    at = end;
    if (seg.kind === "claim") {
      out.push(seg);
      continue;
    }
    const cuts = new Set([start, end]);
    for (const [s, e] of ranges) for (const x of [s, e]) if (x > start && x < end) cuts.add(x);
    const points = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i < points.length - 1; i++) {
      const [s, e] = [points[i]!, points[i + 1]!];
      // Only words count as changed wording: a comma or space left between reordered facts is not marked.
      const changed = ranges.some(([rs, re]) => s >= rs && e <= re) && /[\p{L}\p{N}]/u.test(seg.text.slice(s - start, e - start));
      out.push({ kind: "text", text: seg.text.slice(s - start, e - start), ...(changed ? { changed: true } : {}) });
    }
  }
  return out;
}

/** Run the checker and the voice scorer on a draft and return everything a comparison view needs. */
export function analyseDraft(draft: EmailDraft, campaign: Campaign, registry: Registry = staticRegistry): DraftAnalysis {
  const result = checkEmail(draft, campaign, registry);
  const verdicts = new Map(result.verdicts.map((v) => [v.claimId, v]));
  const parts = Object.fromEntries(
    PARTS.map((p) => [p, segmentText(draft[p], result.claims.filter((c) => c.part === p), verdicts, registry)]),
  ) as Record<EmailPart, TextSegment[]>;

  const facts = new Map<string, FactRow>();
  for (const c of result.claims) {
    const key = factKey(c), v = verdicts.get(c.id), row = facts.get(key);
    if (row) {
      row.mentions++;
      if (v && v.result !== "PASS") row.result = v.result;
      continue;
    }
    const source = sourceRef(v, registry);
    facts.set(key, { key, text: c.text, typeLabel: CLAIM_TYPE_LABEL[c.claimType], result: v?.result ?? "CLARIFY", mentions: 1, ...(source ? { source } : {}) });
  }

  const passCount = result.verdicts.filter((v) => v.result === "PASS").length;
  const emailChecks = result.emailChecks.map((k) => ({ id: k.id, label: k.label, status: k.status }));
  const emailChecksPass = emailChecks.every((k) => k.status === "pass");

  const brand = getBrand(campaign.brandId, registry);
  const score = scoreVoice(draft, brand.id, registry);
  const aboveFloor = score.overall >= VOICE_FLOOR;
  const lowest = score.dimensions
    .filter((d) => isAssessed(d) && d.score < 5)
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((d) => ({ label: d.label, score: d.score, explanation: d.explanation }));
  const others = registry.brands
    .filter((b) => b.id !== brand.id)
    .map((b) => ({ brandShortName: b.shortName, overall: scoreVoice(draft, b.id, registry).overall }))
    .sort((a, b) => b.overall - a.overall);

  return {
    draft,
    parts,
    claimCount: result.claims.length,
    passCount,
    emailChecks,
    emailChecksPass,
    factKeys: factKeys(result.claims),
    facts: [...facts.values()],
    voice: {
      brandShortName: brand.shortName,
      overall: score.overall,
      aboveFloor,
      onBrand: aboveFloor && passCount === result.claims.length && emailChecksPass,
      lowest,
    },
    bestOther: others[0] ?? null,
  };
}

/** The same analysis with the words that differ from `standard` marked as changed (the before/after view). */
export function analyseAgainst(draft: EmailDraft, standard: EmailDraft, campaign: Campaign, registry: Registry = staticRegistry): DraftAnalysis {
  const a = analyseDraft(draft, campaign, registry);
  const parts = Object.fromEntries(PARTS.map((p) => [p, markChanged(a.parts[p], changedRanges(standard[p], draft[p]))])) as Record<EmailPart, TextSegment[]>;
  return { ...a, parts };
}

/**
 * The sentence of the body that holds the first claim of a type, exactly as drafted (for a comparison table). For a
 * claim type that is usually a phrase inside another sentence (a fee), pass `phrase: true` to get the claim text.
 */
export function claimSentence(a: DraftAnalysis, claimType: ClaimType, phrase = false): string | null {
  const body = a.draft.body;
  let at = 0;
  for (const seg of a.parts.body) {
    const start = at;
    at += seg.text.length;
    if (seg.kind !== "claim" || seg.claimType !== claimType) continue;
    if (phrase) return seg.text;
    const before = body.slice(0, start);
    const from = Math.max(before.lastIndexOf("\n") + 1, ...[...before.matchAll(/[.!?](?=\s)/g)].map((m) => m.index + 2));
    const rest = body.slice(start);
    const stop = rest.search(/[.!?](?=\s|$)|\n/);
    return body.slice(from, stop < 0 ? body.length : start + stop + (/[.!?]/.test(rest[stop] ?? "") ? 1 : 0)).trim();
  }
  return null;
}
