import { formatWindow } from "@/lib/dates";
import type { Registry } from "@/lib/domain/registry";
import type { DateWindow, ReasonCode, SourceStatus, Verdict } from "@/lib/domain/schemas";
import { SEVERITY } from "@/lib/domain/severity";
import { checkEmail } from "@/lib/pipeline";
import type { AuditRecord } from "@/lib/runtime/types";
import { sendWindowReport, sendWindowSummary } from "@/lib/temporal/send-window";
import { extractClaims } from "@/lib/extract";
import { verifyClaims } from "@/lib/verify/verify";
import { applyLinks } from "@/lib/link/apply";
import { emailChecks as emailLevelChecks, type EmailCheck } from "@/lib/verify/email-checks";
import { textHash } from "./hash";
import { numericPromise, recallSeverity, type RecallSeverity } from "./severity";
import type { Claim, VerdictRecord } from "@/lib/domain/schemas";

/**
 * Post-approval monitoring. An approval is a judgment at one point in time, but the registry keeps changing: a rate is
 * revised, an offer is withdrawn, an exception is approved, a publish window is cut short. Until an approved email is
 * sent, ClaimCheck re-verifies the approved claims against the current registry and compares every claim with its
 * verdict at approval.
 *
 * The approval stores the exact claim set the reviewer saw (rule-based and any LLM-found claims), and monitoring
 * re-verifies those claims, so an LLM-found claim is checked as long as the email is approved; the LLM is never called
 * again. Today's rules also re-extract the text, and any claim they find that isn't exactly an approved claim is
 * verified and listed as new. Records written before claim sets were stored are re-extracted by rules only; an
 * approved claim that extraction no longer finds ("gone") then counts as a regression, because nothing re-verified it.
 * The stored text is also re-hashed, so an edit to the record itself shows up as well.
 */

export type ClaimChange = "same" | "worse" | "better" | "changed" | "gone";
export type DriftStatus = "current" | "drifted" | "improved";

export interface SourceDrift {
  id: string;
  title: string;
  /** What differs between the source at approval and now, in plain language. */
  changes: string[];
  status: { before: SourceStatus; after: SourceStatus | null };
}

export interface ClaimDrift {
  part: string;
  text: string;
  claimType: string;
  before: { result: Verdict; reasonCode: ReasonCode };
  after: { result: Verdict; reasonCode: ReasonCode; explanation: string } | null;
  change: ClaimChange;
  /** Recall priority for a claim whose verdict became worse. */
  severity?: RecallSeverity;
}

export interface DriftReport {
  auditId: string;
  status: DriftStatus;
  /** The stored text still hashes to the SHA-256 recorded at approval. */
  textIntact: boolean;
  claims: ClaimDrift[];
  /** Claims extracted now that match no approved claim (a registry or pipeline change, or an edited record); listed, never hidden. */
  newClaims: Array<{ part: string; text: string; result: Verdict; reasonCode: ReasonCode }>;
  worse: number;
  better: number;
  /** Cited sources whose status or windows differ from the approval snapshot. */
  sources: SourceDrift[];
  /** Email-level requirements failing now that passed at approval (ids). */
  newlyFailingEmailChecks: string[];
  /** Sources behind the claims that pass now (the records a send relies on, e.g., for the staleness check). */
  passingSourceIds: string[];
  /** Send window recomputed against the current registry. */
  sendWindow: NonNullable<AuditRecord["sendWindow"]>;
}

const windowText = (w: DateWindow | undefined) => (w ? formatWindow(w) : "not date-bound");

function currentNumericPromise(claim: Claim, sourceIds: string[], registry: Registry) {
  for (const id of sourceIds) {
    const source = registry.sources.find((s) => s.id === id);
    if (!source) continue;
    const pair = numericPromise(claim, source);
    if (pair) return pair;
  }
  return null;
}

function sourceDrift(audit: AuditRecord, registry: Registry): SourceDrift[] {
  const seen = new Map<string, SourceDrift>();
  for (const c of audit.claims) {
    for (const s of c.sources) {
      if (seen.has(s.id)) continue;
      const now = registry.sources.find((x) => x.id === s.id);
      const changes: string[] = [];
      if (!now) changes.push("no longer in the registry");
      else {
        if (now.status !== s.status) changes.push(`status ${s.status} → ${now.status}`);
        if (now.version !== s.version) changes.push(`version ${s.version} → ${now.version}`);
        const dims = [
          ["publish window", s.publishWindow, now.publishWindow],
          ["booking window", s.bookingWindow, now.bookingWindow],
          ["stay window", s.stayWindow, now.stayWindow],
        ] as const;
        for (const [name, was, is] of dims) {
          // Older records didn't store windows; only describe a change when the snapshot has one.
          if (s.publishWindow && windowText(was) !== windowText(is)) changes.push(`${name} ${windowText(was)} → ${windowText(is)}`);
        }
      }
      if (changes.length) seen.set(s.id, { id: s.id, title: s.title, changes, status: { before: s.status, after: now?.status ?? null } });
    }
  }
  return [...seen.values()];
}

/** The claims of an approved email re-verified against a registry (see the module comment). */
export interface ApprovedRecheck {
  /** Approved claims first (index-aligned with `audit.claims` when `stored`), then claims extracted now that match none. */
  claims: Claim[];
  verdicts: VerdictRecord[];
  emailChecks: EmailCheck[];
  /** True when the approval stored its claim set, so the approved claims themselves were re-verified. */
  stored: boolean;
}

const sameClaim = (a: Claim, b: Claim) => a.part === b.part && a.start === b.start && a.end === b.end && a.text === b.text;
const PART_ORDER = { subject: 0, preheader: 1, body: 2 } as const;

export function recheckApproved(audit: AuditRecord, registry: Registry): ApprovedRecheck {
  const stored = audit.reviewedClaims;
  if (!stored || stored.length !== audit.claims.length) {
    const r = checkEmail(audit.draft, audit.campaign, registry);
    return { ...r, stored: false };
  }
  // A claim today's rules find is new unless it is exactly an approved claim (same place, same text). An overlapping but
  // different claim is verified too: the rules now read that text differently, or the stored text was edited.
  const fresh = extractClaims(audit.draft, { registry, campaign: audit.campaign });
  const added = fresh.filter((c) => !stored.some((a) => sameClaim(a, c))).map((c) => ({ ...c, id: `now-${c.id}` }));
  // Verify all claims together: some checks look across the email (e.g., whether a price's mandatory fee is disclosed).
  const all = [...stored, ...added];
  const order = all.map((c, i) => ({ c, i })).sort((x, y) => PART_ORDER[x.c.part] - PART_ORDER[y.c.part] || x.c.start - y.c.start || x.i - y.i);
  const sorted = order.map((x) => x.c);
  const checked = verifyClaims(sorted, audit.campaign, registry);
  // Source-linking answers the approved check used (LLM mode) are replayed, so a claim the AI reading linked to a record
  // is judged against that record again rather than reported as having lost its source.
  const sortedVerdicts = audit.links?.length ? applyLinks(audit.draft, audit.campaign, registry, sorted, checked, audit.links).verdicts : checked;
  const verdicts: VerdictRecord[] = new Array(all.length);
  order.forEach((x, j) => (verdicts[x.i] = sortedVerdicts[j]));
  return { claims: all, verdicts, emailChecks: emailLevelChecks(audit.draft, audit.campaign, registry), stored: true };
}

export function driftReport(audit: AuditRecord, registry: Registry): DriftReport {
  const recheck = recheckApproved(audit, registry);
  const { claims, verdicts, emailChecks } = recheck;
  const now = claims.map((c, i) => ({ c, v: verdicts[i] }));
  const used = new Set<number>();
  const out: ClaimDrift[] = audit.claims.map((a, k) => {
    const i = recheck.stored ? k : now.findIndex((x, j) => !used.has(j) && x.c.part === a.part && x.c.text === a.text);
    if (i < 0) return { part: a.part, text: a.text, claimType: a.claimType, before: { result: a.result, reasonCode: a.reasonCode }, after: null, change: "gone" as const };
    used.add(i);
    const { v, c } = now[i];
    const change: ClaimChange =
      SEVERITY[v.result] > SEVERITY[a.result] ? "worse" : SEVERITY[v.result] < SEVERITY[a.result] ? "better" : v.reasonCode !== a.reasonCode ? "changed" : "same";
    return {
      part: a.part,
      text: a.text,
      claimType: a.claimType,
      before: { result: a.result, reasonCode: a.reasonCode },
      after: { result: v.result, reasonCode: v.reasonCode, explanation: v.explanation },
      change,
      ...(change === "worse" ? { severity: recallSeverity({ result: v.result, reasonCode: v.reasonCode, audienceSegment: audit.campaign.audienceSegment, ...currentNumericPromise(c, [...v.matchedSourceIds, ...a.sources.map((s) => s.id)], registry) }) } : {}),
    };
  });
  const newClaims = now.filter((_, j) => !used.has(j)).map(({ c, v }) => ({ part: c.part, text: c.text, result: v.result, reasonCode: v.reasonCode }));
  const failedBefore = new Set((audit.emailChecks ?? []).filter((k) => k.status === "fail").map((k) => k.id));
  const newlyFailingEmailChecks = audit.emailChecks ? emailChecks.filter((k) => k.status === "fail" && !failedBefore.has(k.id)).map((k) => k.id) : [];
  // An approved claim nobody re-verified ("gone") counts against the approval: fail closed.
  const worse = out.filter((c) => c.change === "worse" || c.change === "gone").length + newClaims.filter((c) => c.result !== "PASS").length;
  const better = out.filter((c) => c.change === "better").length;
  return {
    auditId: audit.id,
    status: worse > 0 || newlyFailingEmailChecks.length > 0 ? "drifted" : better > 0 ? "improved" : "current",
    textIntact: !audit.textHash || textHash(audit.draft) === audit.textHash,
    claims: out,
    newClaims,
    worse,
    better,
    sources: sourceDrift(audit, registry),
    newlyFailingEmailChecks,
    passingSourceIds: [...new Set(verdicts.filter((v) => v.result === "PASS").flatMap((v) => v.matchedSourceIds))],
    sendWindow: sendWindowSummary(sendWindowReport(claims, audit.campaign, registry, { draft: audit.draft, links: audit.links })),
  };
}

/**
 * Impact analysis for a registry change: which approved emails would drift if `next` replaced `current`. Compares
 * each email under both registries (not against its approval), so it shows the effect of this change alone.
 */
export function impactOf(audits: AuditRecord[], current: Registry, next: Registry) {
  const key = (c: Claim) => `${c.part}:${c.start}:${c.end}:${c.text}`;
  return audits
    .map((a) => {
      const before = recheckApproved(a, current);
      const after = recheckApproved(a, next);
      const afterByKey = new Map(after.claims.map((c, i) => [key(c), after.verdicts[i]]));
      const changes = before.claims
        .map((c, i) => ({ claim: c, text: c.text, part: c.part, from: before.verdicts[i], to: afterByKey.get(key(c)) }))
        .filter((x): x is typeof x & { to: VerdictRecord } => Boolean(x.to) && (x.from.result !== x.to!.result || x.from.reasonCode !== x.to!.reasonCode))
        .map((x) => ({ text: x.text, part: x.part, from: { result: x.from.result, reasonCode: x.from.reasonCode }, to: { result: x.to.result, reasonCode: x.to.reasonCode },
          ...(SEVERITY[x.to.result] > SEVERITY[x.from.result] ? { severity: recallSeverity({ result: x.to.result, reasonCode: x.to.reasonCode, audienceSegment: a.campaign.audienceSegment, ...currentNumericPromise(x.claim, [...x.to.matchedSourceIds, ...x.from.matchedSourceIds], next) }) } : {}),
        }));
      const worse = changes.filter((x) => SEVERITY[x.to.result] > SEVERITY[x.from.result]).length;
      const better = changes.filter((x) => SEVERITY[x.to.result] < SEVERITY[x.from.result]).length;
      return { auditId: a.id, subject: a.draft.subject, propertyName: a.propertyName, sendDate: a.campaign.sendDate, worse, better, changes };
    })
    .filter((x) => x.changes.length > 0);
}
