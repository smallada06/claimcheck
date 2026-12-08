import { z } from "zod";
import { Campaign, Claim, ClaimType, DateWindow, EmailDraft, ISODate, LinkProposal, LinkProvenance, ReasonCode, SourceStatus, Verdict } from "@/lib/domain/schemas";

/** Runtime state persisted to /.runtime/state.json (gitignored). Never written to /data. */

export const SourceOverride = z.object({
  status: SourceStatus.optional(),
  publishWindow: DateWindow.optional(),
  bookingWindow: DateWindow.optional(),
  stayWindow: DateWindow.optional(),
  /** The owner re-verified the record on this date (E12). */
  lastVerified: ISODate.optional(),
  note: z.string(),
  updatedAt: z.string(),
  by: z.string(),
  byId: z.string().optional(),
});
export type SourceOverride = z.infer<typeof SourceOverride>;

export const TicketResolution = z.object({
  note: z.string(),
  action: z.enum(["approved_source", "none"]),
  sourceId: z.string().optional(),
  at: z.string(),
  by: z.string(),
  byId: z.string().optional(),
});

export const TicketItem = z.object({
  claimText: z.string(),
  claimType: ClaimType,
  result: Verdict,
  reasonCode: ReasonCode,
  explanation: z.string(),
  sourceIds: z.array(z.string()),
});
export type TicketItem = z.infer<typeof TicketItem>;

export const Ticket = z.object({
  id: z.string(),
  kind: z.enum(["clarification", "escalation"]),
  status: z.enum(["open", "resolved"]),
  createdAt: z.string(),
  ownerId: z.string(),
  claimText: z.string(),
  claimType: ClaimType,
  result: Verdict,
  reasonCode: ReasonCode,
  explanation: z.string(),
  sourceIds: z.array(z.string()),
  /** Optional batch items for multi-item owner requests (R6.9). The first item stays mirrored in the top-level fields. */
  items: z.array(TicketItem).optional(),
  campaign: Campaign,
  requestNote: z.string(),
  requestedBy: z.string(),
  requestedById: z.string().optional(),
  resolution: TicketResolution.optional(),
  /** Response due (owner SLA in business hours, demo clock); absent on tickets created before SLAs existed. */
  dueAt: z.string().optional(),
  /** Set when the SLA passed without an answer and the ticket was auto-escalated. */
  escalation: z.object({ at: z.string(), to: z.string(), reason: z.string() }).optional(),
});
export type Ticket = z.infer<typeof Ticket>;

export const AuditClaim = z.object({
  text: z.string(),
  part: z.string(),
  claimType: ClaimType,
  result: Verdict,
  reasonCode: ReasonCode,
  explanation: z.string(),
  sources: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      version: z.string(),
      status: SourceStatus,
      provenance: z.string(),
      /** The source's windows at approval, so a later edit can be described (absent in older records). */
      publishWindow: DateWindow.optional(),
      bookingWindow: DateWindow.optional(),
      stayWindow: DateWindow.optional(),
    }),
  ),
  owner: z.object({ id: z.string(), role: z.string() }),
  checks: z.array(z.object({ label: z.string(), status: z.string(), detail: z.string() })),
  /** Plain-language next step for a non-PASS claim (absent in records written before it existed). */
  nextStep: z.string().optional(),
  /** Present when source linking changed or annotated this verdict: the record(s) were proposed by the AI reading. */
  link: LinkProvenance.optional(),
});

export const AuditRecord = z.object({
  id: z.string(),
  approvedAt: z.string(),
  reviewer: z.string(),
  approvedBy: z.object({ personaId: z.string(), label: z.string(), kind: z.string() }).optional(),
  campaign: Campaign,
  propertyName: z.string(),
  brandName: z.string(),
  draft: EmailDraft,
  summary: z.object({ pass: z.number(), clarify: z.number(), escalate: z.number() }),
  overrideJustification: z.string().nullable(),
  /** Reviewer who co-signed the escalation override (R6.12). */
  overrideCosignedBy: z.object({ personaId: z.string(), label: z.string() }).optional(),
  overrideCosignNote: z.string().optional(),
  reviewDurationMs: z.number().nullable(),
  mode: z.enum(["mock", "llm"]),
  dataVersion: z.string(),
  claims: z.array(AuditClaim),
  /**
   * The exact claim set that was reviewed and approved (rule-based and any LLM-found claims), index-aligned with
   * `claims`. Monitoring and the pre-send check re-verify these claims rather than re-extracting the text, so a claim
   * only an LLM found stays checked. Absent in records written before it existed.
   */
  reviewedClaims: z.array(Claim).optional(),
  /**
   * The source-linking answers the approved check used (LLM mode only), so monitoring replays them with `reviewedClaims`
   * and a claim the AI reading linked to a record stays judged against that record. Absent when none.
   */
  links: z.array(LinkProposal).optional(),
  statement: z.string(),
  /** SHA-256 of the exact approved text (F14); optional only for records written before hash locking. */
  textHash: z.string().optional(),
  /** When the check of this exact text ran. */
  checkedAt: z.string().optional(),
  /** Email-level checks (opt-out, sender address, terms) at approval; absent in records written before they existed. */
  emailChecks: z
    .array(z.object({ id: z.string(), label: z.string(), status: z.enum(["pass", "fail"]), detail: z.string(), basis: z.enum(["legal", "brand"]), sourceIds: z.array(z.string()) }))
    .optional(),
  /**
   * Sentence coverage of the approved text: content sentences, those with at least one checked claim, and those in
   * which no claim was found (footer lines are not counted). Optional: absent in records written before it existed, so
   * their sealed hashes still verify.
   */
  coverage: z.object({ sentences: z.number().int().nonnegative(), checked: z.number().int().nonnegative(), notExamined: z.number().int().nonnegative() }).optional(),
  /** Send dates on which the approved text's time-sensitive claims pass (booking and stay held fixed). */
  sendWindow: z
    .object({ planned: ISODate, range: DateWindow, window: DateWindow.nullable(), nearest: DateWindow.nullable(), persistent: z.number().int().nonnegative() })
    .optional(),
  /** Approval valid-until date (end of workable send window containing planned send date; backward compatible). */
  validUntil: ISODate.nullable().optional(),
  /** Tamper evidence (lib/review/chain.ts): the previous record's hash and this record's own SHA-256 and HMAC. */
  prevHash: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  recordHash: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  recordMac: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  /** Franchise submission ID if approved through the review queue (R5.8). */
  submissionId: z.string().optional(),
});
export type AuditRecord = z.infer<typeof AuditRecord>;

/** Compute or read validUntil for an audit record with backward compatibility. */
export function auditValidUntil(audit: AuditRecord): string | null {
  if (audit.validUntil !== undefined) return audit.validUntil;
  return audit.sendWindow?.window?.end ?? null;
}

export const ActivityEvent = z.object({
  at: z.string(),
  type: z.string(),
  message: z.string(),
});
export type ActivityEvent = z.infer<typeof ActivityEvent>;

/**
 * A check the server ran: approval later requires a check of the exact same text and campaign (F14), and approves the
 * results that check showed. `llmClaims` are the claims the LLM passes found (typed extraction claims and AI sentence-pass
 * claims; empty for a rules-only check) so approval re-verifies them without calling the model again; `resultDigest` fingerprints the claims, verdicts and email checks
 * shown (lib/review/hash.ts). Records without a digest predate it and can't be approved from.
 */
export const CheckRecord = z.object({
  hash: z.string(),
  campaignKey: z.string(),
  at: z.string(),
  mode: z.enum(["mock", "llm"]).optional(),
  llmClaims: z.array(Claim).default([]),
  /** The source-linking answers of an LLM-mode check (lib/link), replayed with `llmClaims`; empty for every other check. */
  links: z.array(LinkProposal).default([]),
  resultDigest: z.string().optional(),
});
export type CheckRecord = z.infer<typeof CheckRecord>;

/** Historical revision of a returned and resubmitted franchise email (R5.8). */
export const SubmissionRevision = z.object({
  revision: z.number().int().positive(),
  campaign: Campaign,
  draft: EmailDraft,
  textHash: z.string().regex(/^[0-9a-f]{64}$/),
  checkDigest: z.string(),
  checkMode: z.enum(["mock", "llm"]).optional(),
  submittedAt: z.string(),
  submitterId: z.string(),
  submitterLabel: z.string(),
  returnComment: z.string().optional(),
  reviewerId: z.string().optional(),
  reviewerLabel: z.string().optional(),
  reviewedAt: z.string().optional(),
  diff: z
    .object({
      subjectChanged: z.boolean(),
      preheaderChanged: z.boolean(),
      bodyChanged: z.boolean(),
      campaignChanged: z.boolean(),
      summary: z.string(),
      bodyAddedWords: z.number().int().nonnegative().optional(),
      bodyRemovedWords: z.number().int().nonnegative().optional(),
    })
    .optional(),
});
export type SubmissionRevision = z.infer<typeof SubmissionRevision>;

/**
 * A franchise promotional email submitted by a property marketer to the brand review queue (R5.8).
 * Persisted in /.runtime/state.json. Approval is restricted to the exact submitted draft and hash.
 */
export const SubmissionRecord = z.object({
  id: z.string(),
  campaign: Campaign,
  draft: EmailDraft,
  textHash: z.string().regex(/^[0-9a-f]{64}$/),
  submitterId: z.string(),
  submitterLabel: z.string(),
  submittedAt: z.string(),
  status: z.enum(["pending", "returned", "approved"]),
  checkDigest: z.string(),
  checkMode: z.enum(["mock", "llm"]).optional(),
  returnComment: z.string().optional(),
  reviewerId: z.string().optional(),
  reviewerLabel: z.string().optional(),
  reviewedAt: z.string().optional(),
  revision: z.number().int().positive().default(1),
  history: z.array(SubmissionRevision).default([]),
  auditId: z.string().optional(),
});
export type SubmissionRecord = z.infer<typeof SubmissionRecord>;

export const AlertKind = z.enum(["drift", "expiring", "expired", "stale"]);
export type AlertKind = z.infer<typeof AlertKind>;

export const AlertOwner = z.object({
  id: z.string(),
  role: z.string(),
});
export type AlertOwner = z.infer<typeof AlertOwner>;

export const MonitoringAlert = z.object({
  id: z.string(),
  auditId: z.string(),
  kind: AlertKind,
  detail: z.string(),
  subject: z.string(),
  hotel: z.string(),
  owners: z.array(AlertOwner),
  createdAt: z.string(),
  status: z.enum(["open", "acknowledged"]).default("open"),
  acknowledgedAt: z.string().nullable().optional(),
  acknowledgedBy: z.object({ personaId: z.string(), label: z.string() }).nullable().optional(),
});
export type MonitoringAlert = z.infer<typeof MonitoringAlert>;

export const MonitorRun = z.object({
  id: z.string().optional(),
  at: z.string(),
  emailsChecked: z.number().int().nonnegative(),
  newAlerts: z.number().int().nonnegative(),
});
export type MonitorRun = z.infer<typeof MonitorRun>;

/**
 * An escalation override request awaiting a second reviewer's co-sign in the review queue (R6.12).
 * Persisted in /.runtime/state.json. Holds everything needed to seal the audit later.
 */
export const OverrideRequest = z.object({
  id: z.string(),
  campaign: Campaign,
  draft: EmailDraft,
  textHash: z.string().regex(/^[0-9a-f]{64}$/),
  campaignKey: z.string(),
  resultDigest: z.string(),
  justification: z.string(),
  requestedBy: z.object({ personaId: z.string(), label: z.string() }),
  requestedAt: z.string(),
  startedAt: z.number().int().positive().nullable().optional(),
  durationMs: z.number().nullable().optional(),
  submissionId: z.string().optional(),
  escalatedItems: z.array(z.object({ claimText: z.string(), reason: z.string() })),
  status: z.enum(["awaiting_cosign", "cosigned", "rejected"]).default("awaiting_cosign"),
  cosignedBy: z.object({ personaId: z.string(), label: z.string() }).optional(),
  cosignedAt: z.string().optional(),
  cosignNote: z.string().optional(),
  rejectedBy: z.object({ personaId: z.string(), label: z.string() }).optional(),
  rejectedAt: z.string().optional(),
  rejectNote: z.string().optional(),
  auditId: z.string().optional(),
});
export type OverrideRequest = z.infer<typeof OverrideRequest>;

export const RuntimeState = z.object({
  version: z.literal(1),
  overrides: z.record(z.string(), SourceOverride),
  tickets: z.array(Ticket),
  audits: z.array(AuditRecord),
  activity: z.array(ActivityEvent),
  /** Recent checks (newest first, capped); defaulted so older state files still load. */
  checks: z.array(CheckRecord).default([]),
  /** Demo clock offset ("simulate 24 business hours passing"); 0 = real time. */
  clockOffsetMs: z.number().default(0),
  /** Franchise submissions queue (R5.8); defaulted so older state files still load. */
  submissions: z.array(SubmissionRecord).default([]),
  /** Monitoring alerts (R6.10); defaulted so older state files still load. */
  alerts: z.array(MonitoringAlert).default([]),
  /** Recent monitoring runs (last 20, newest first); defaulted so older state files still load. */
  monitorRuns: z.array(MonitorRun).default([]),
  /** Override requests awaiting co-sign (R6.12); defaulted so older state files still load. */
  overrideRequests: z.array(OverrideRequest).default([]),
});
export type RuntimeState = z.infer<typeof RuntimeState>;

export const emptyState = (): RuntimeState => ({
  version: 1,
  overrides: {},
  tickets: [],
  audits: [],
  activity: [],
  checks: [],
  clockOffsetMs: 0,
  submissions: [],
  alerts: [],
  monitorRuns: [],
  overrideRequests: [],
});
