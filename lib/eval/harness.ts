import { staticRegistry, type Registry } from "@/lib/domain/registry";
import type { Claim, EmailPart, LinkProposal, Verdict, VerdictRecord } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";
import { ERROR_TYPE_LABEL, locateSpan, type CorpusItem, type CorpusSet, type ErrorType, type SpanRef } from "./corpus";

/** Scoring rules (BUILD_BRIEF §2): a planted mistake is caught if a claim overlapping any of its spans gets a non-PASS verdict. */

export type Actual = Verdict | "MISSED";

export interface PlantedResult {
  id: string;
  errorType: ErrorType;
  expectedVerdict: Verdict;
  expectedReason: string;
  note: string;
  spans: SpanRef[];
  extracted: boolean;
  caught: boolean;
  correctVerdict: boolean;
  /** Most severe verdict among overlapping claims, or MISSED when nothing overlapped. */
  actual: Actual;
  actualReasons: string[];
}

export interface CorrectResult {
  text: string;
  part: EmailPart;
  claimType: string;
  extracted: boolean;
  actual: Actual;
  reason?: string;
  falsePositive: boolean;
}

export interface EmailResult {
  id: string;
  kind: string;
  brandId: string;
  subject: string;
  planted: PlantedResult[];
  correct: CorrectResult[];
  claims: number;
  verdictCounts: Record<Verdict, number>;
  /** Non-PASS claims that overlap no ground-truth span (neither planted nor correct). */
  unlabeledFlags: Array<{ text: string; part: EmailPart; result: Verdict; reasonCode: string }>;
  provenanceComplete: number;
  provenanceWithSource: number;
  provenanceNoSourceExplicit: number;
  sourcedClaims: number;
}

export interface Metrics {
  emails: number;
  plantedTotal: number;
  caught: number;
  catchRate: number;
  caughtCorrectVerdict: number;
  strictRate: number;
  correctTotal: number;
  correctExtracted: number;
  falsePositives: number;
  falsePositiveRate: number;
  verdictsTotal: number;
  provenanceComplete: number;
  provenanceWithSource: number;
  provenanceNoSourceExplicit: number;
  provenanceCoverage: number;
  sourcedClaims: number;
  sourcedClaimShare: number;
  unlabeledFlags: number;
  byErrorType: Array<{ errorType: ErrorType; label: string; total: number; caught: number; correctVerdict: number }>;
  /** expected → actual → count. Planted mistakes and correct claims (expected PASS). */
  confusion: Record<"PASS" | "CLARIFY" | "ESCALATE", Record<Actual, number>>;
}

/** A corpus folder, or "combined" (the original corpus plus corpus v2, scored together). */
export type ReportSet = CorpusSet | "combined";

export interface EvalReport {
  set: ReportSet;
  mode: "mock" | "llm";
  generatedAt: string;
  metrics: Metrics;
  emails: EmailResult[];
}

const SEVERITY: Record<Verdict, number> = { PASS: 0, CLARIFY: 1, ESCALATE: 2 };

function overlapping(claims: Claim[], part: EmailPart, start: number, end: number): Claim[] {
  return claims.filter((c) => c.part === part && c.start < end && start < c.end);
}

/** A verdict shows provenance when it names an owner and either cites sources that exist or says "no source found". */
export function hasProvenance(v: VerdictRecord, registry: Registry): boolean {
  if (!v.ownerId || !registry.owners.some((o) => o.id === v.ownerId)) return false;
  // "No source found" is explicit for these: no source exists, and saying so is the provenance.
  if (v.reasonCode === "NO_SOURCE" || v.reasonCode === "UNRESOLVED_PLACEHOLDER") return true;
  return v.matchedSourceIds.length > 0 && v.matchedSourceIds.every((id) => registry.sources.some((s) => s.id === id));
}

/** Verdict cites at least one registry source, every cited source exists in the registry, and has an owner. */
export function hasProvenanceWithSource(v: VerdictRecord, registry: Registry): boolean {
  if (!v.ownerId || !registry.owners.some((o) => o.id === v.ownerId)) return false;
  return v.matchedSourceIds.length > 0 && v.matchedSourceIds.every((id) => registry.sources.some((s) => s.id === id));
}

/** Verdict has zero sources, reason NO_SOURCE or UNRESOLVED_PLACEHOLDER, and has an owner. */
export function hasProvenanceNoSourceExplicit(v: VerdictRecord, registry: Registry): boolean {
  if (!v.ownerId || !registry.owners.some((o) => o.id === v.ownerId)) return false;
  return v.matchedSourceIds.length === 0 && (v.reasonCode === "NO_SOURCE" || v.reasonCode === "UNRESOLVED_PLACEHOLDER");
}

/** Pipeline switches for the ablation study; the defaults are ClaimCheck as built. */
export interface PipelineOptions {
  safetyNet?: boolean;
  /** Source-linking answers of an LLM-mode run (lib/link), applied as the review check applies them. */
  links?: LinkProposal[];
}

export function scoreEmail(item: CorpusItem, registry: Registry = staticRegistry, extraClaims: Claim[] = [], opts: PipelineOptions = {}): EmailResult {
  const { email, truth } = item;
  const { claims, verdicts } = checkEmail(email.email, email.campaign, registry, extraClaims, opts);
  const byClaim = new Map(verdicts.map((v) => [v.claimId, v]));
  const covered = new Set<string>();

  const planted: PlantedResult[] = truth.planted.map((m) => {
    const hits: Claim[] = [];
    for (const span of m.spans) {
      const loc = locateSpan(email.email, span);
      if (!loc) continue;
      hits.push(...overlapping(claims, span.part, loc.start, loc.end));
    }
    hits.forEach((h) => covered.add(h.id));
    const results = hits.map((h) => byClaim.get(h.id)!);
    const worst = results.reduce<VerdictRecord | undefined>((w, r) => (!w || SEVERITY[r.result] > SEVERITY[w.result] ? r : w), undefined);
    return {
      id: m.id,
      errorType: m.errorType,
      expectedVerdict: m.expectedVerdict,
      expectedReason: m.expectedReason,
      note: m.note,
      spans: m.spans,
      extracted: hits.length > 0,
      caught: results.some((r) => r.result !== "PASS"),
      correctVerdict: results.some((r) => r.result === m.expectedVerdict),
      actual: worst ? worst.result : "MISSED",
      actualReasons: [...new Set(results.filter((r) => r.result !== "PASS").map((r) => r.reasonCode))],
    };
  });

  const correct: CorrectResult[] = truth.correct.map((c) => {
    const loc = locateSpan(email.email, c);
    const hits = loc ? overlapping(claims, c.part, loc.start, loc.end) : [];
    hits.forEach((h) => covered.add(h.id));
    const results = hits.map((h) => byClaim.get(h.id)!);
    const worst = results.reduce<VerdictRecord | undefined>((w, r) => (!w || SEVERITY[r.result] > SEVERITY[w.result] ? r : w), undefined);
    return {
      text: c.text,
      part: c.part,
      claimType: c.claimType,
      extracted: hits.length > 0,
      actual: worst ? worst.result : "MISSED",
      reason: worst?.reasonCode,
      falsePositive: results.some((r) => r.result !== "PASS"),
    };
  });

  const verdictCounts: Record<Verdict, number> = { PASS: 0, CLARIFY: 0, ESCALATE: 0 };
  for (const v of verdicts) verdictCounts[v.result] += 1;

  const provenanceComplete = verdicts.filter((v) => hasProvenance(v, registry)).length;
  const provenanceWithSource = verdicts.filter((v) => hasProvenanceWithSource(v, registry)).length;
  const provenanceNoSourceExplicit = verdicts.filter((v) => hasProvenanceNoSourceExplicit(v, registry)).length;
  const sourcedClaims = verdicts.filter(
    (v) => v.result === "PASS" && v.matchedSourceIds.length > 0 && v.matchedSourceIds.some((id) => registry.sources.some((s) => s.id === id && s.status === "approved")),
  ).length;

  return {
    id: email.id,
    kind: email.kind,
    brandId: email.brandId,
    subject: email.email.subject,
    planted,
    correct,
    claims: claims.length,
    verdictCounts,
    unlabeledFlags: claims
      .filter((c) => !covered.has(c.id) && byClaim.get(c.id)!.result !== "PASS")
      .map((c) => ({ text: c.text, part: c.part, result: byClaim.get(c.id)!.result, reasonCode: byClaim.get(c.id)!.reasonCode })),
    provenanceComplete,
    provenanceWithSource,
    provenanceNoSourceExplicit,
    sourcedClaims,
  };
}

const ratio = (a: number, b: number) => (b === 0 ? 0 : a / b);

/**
 * The stricter of the two exact-verdict definitions: planted mistakes whose *most severe* overlapping verdict is the
 * expected one. `caughtCorrectVerdict` counts a match when *any* overlapping claim has the expected verdict, so an email
 * flagged ESCALATE where CLARIFY was expected can still count there. Both are reported; neither changes the catch rate.
 * Derived from per-email results, so it applies to committed result files written before it existed.
 */
export function mostSevereVerdictMatches(emails: Pick<EmailResult, "planted">[]): number {
  return emails.reduce((n, e) => n + e.planted.filter((p) => p.actual === p.expectedVerdict).length, 0);
}

/** A caught issue can have the right severity but the wrong policy reason and owner route. Count that separately. */
export function expectedReasonMatches(emails: Array<{ planted: Array<Pick<PlantedResult, "expectedReason" | "actualReasons">> }>): number {
  return emails.reduce((n, e) => n + e.planted.filter((p) => p.actualReasons.includes(p.expectedReason)).length, 0);
}

export function summarize(emails: EmailResult[]): Metrics {
  const planted = emails.flatMap((e) => e.planted);
  const correct = emails.flatMap((e) => e.correct);
  const verdictsTotal = emails.reduce((n, e) => n + e.claims, 0);
  const provenanceComplete = emails.reduce((n, e) => n + e.provenanceComplete, 0);
  const provenanceWithSource = emails.reduce((n, e) => n + e.provenanceWithSource, 0);
  const provenanceNoSourceExplicit = emails.reduce((n, e) => n + e.provenanceNoSourceExplicit, 0);
  const sourcedClaims = emails.reduce((n, e) => n + e.sourcedClaims, 0);
  const types = [...new Set(planted.map((p) => p.errorType))].sort();
  const blank = (): Record<Actual, number> => ({ PASS: 0, CLARIFY: 0, ESCALATE: 0, MISSED: 0 });
  const confusion = { PASS: blank(), CLARIFY: blank(), ESCALATE: blank() };
  for (const p of planted) confusion[p.expectedVerdict][p.actual] += 1;
  for (const c of correct) confusion.PASS[c.actual] += 1;
  const caught = planted.filter((p) => p.caught).length;
  const strict = planted.filter((p) => p.correctVerdict).length;
  const fps = correct.filter((c) => c.falsePositive).length;
  return {
    emails: emails.length,
    plantedTotal: planted.length,
    caught,
    catchRate: ratio(caught, planted.length),
    caughtCorrectVerdict: strict,
    strictRate: ratio(strict, planted.length),
    correctTotal: correct.length,
    correctExtracted: correct.filter((c) => c.extracted).length,
    falsePositives: fps,
    falsePositiveRate: ratio(fps, correct.length),
    verdictsTotal,
    provenanceComplete,
    provenanceWithSource,
    provenanceNoSourceExplicit,
    provenanceCoverage: ratio(provenanceComplete, verdictsTotal),
    sourcedClaims,
    sourcedClaimShare: ratio(sourcedClaims, verdictsTotal),
    unlabeledFlags: emails.reduce((n, e) => n + e.unlabeledFlags.length, 0),
    byErrorType: types.map((t) => {
      const ps = planted.filter((p) => p.errorType === t);
      return {
        errorType: t,
        label: ERROR_TYPE_LABEL[t],
        total: ps.length,
        caught: ps.filter((p) => p.caught).length,
        correctVerdict: ps.filter((p) => p.correctVerdict).length,
      };
    }),
    confusion,
  };
}

export function runEvaluation(
  items: CorpusItem[],
  set: ReportSet,
  registry: Registry = staticRegistry,
  mode: "mock" | "llm" = "mock",
  opts: PipelineOptions = {},
): EvalReport {
  const emails = items.map((i) => scoreEmail(i, registry, [], opts));
  return { set, mode, generatedAt: new Date().toISOString(), metrics: summarize(emails), emails };
}

/**
 * LLM-assisted evaluation: an extra LLM extraction pass per email, merged with rule-based claims; verification stays
 * deterministic. `extract` may also return the email's source-linking answers, which are then applied exactly as the
 * review check applies them. Emails whose LLM call fails are scored rules-only (counted in `llmFailures`).
 */
export async function runEvaluationWithExtra(
  items: CorpusItem[],
  set: ReportSet,
  extract: (item: CorpusItem) => Promise<Claim[] | { claims: Claim[]; links?: LinkProposal[] } | null>,
  registry: Registry = staticRegistry,
): Promise<EvalReport & { llmFailures: number }> {
  const emails: EmailResult[] = [];
  let llmFailures = 0;
  for (const item of items) {
    const extra = await extract(item);
    if (extra === null) llmFailures += 1;
    const claims = Array.isArray(extra) ? extra : (extra?.claims ?? []);
    const links = Array.isArray(extra) ? undefined : extra?.links;
    emails.push(scoreEmail(item, registry, claims, links?.length ? { links } : {}));
  }
  return { set, mode: "llm", generatedAt: new Date().toISOString(), metrics: summarize(emails), emails, llmFailures };
}

export const TARGETS = {
  catchRate: 0.85,
  provenanceCoverage: 1,
  blindTestAccuracy: 0.8,
  reviewMinutes: 5,
  usefulness: 4,
} as const;
