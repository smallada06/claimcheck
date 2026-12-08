import { z } from "zod";
import { plural } from "@/lib/format";
import { getOwner, type Registry } from "@/lib/domain/registry";
import { AudienceSegment, Campaign, ClaimType, DateWindow, EmailDraft, EmailPart, ISODate, ReasonCode, SourceStatus, Verdict } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";
import { verifyChain } from "@/lib/review/chain";
import { driftReport } from "@/lib/review/drift";
import { approvalGate } from "@/lib/review/gate";
import { textHash } from "@/lib/review/hash";
import { auditValidUntil, type AuditRecord } from "@/lib/runtime/types";
import { exclusionReasons, selectSources } from "@/lib/scope/assess";
import { sendWindowReport } from "@/lib/temporal/send-window";
import { freshnessPolicy, isStaleOn } from "@/lib/temporal/staleness";
import { canonicalizeHtmlEmail } from "@/lib/extract/html";
import { audienceSweep } from "@/lib/review/audiences";
import { demoNow } from "@/lib/runtime/clock";

/**
 * Integration API, version 1: ClaimCheck as a pre-send gate another system can call (an email platform's pre-send hook,
 * a local-marketing approval workflow). Dry-run only: it never writes state, never approves and never sends — approval
 * stays a human action in the review workspace, where the hash lock applies. The same Zod schemas validate requests and
 * describe them in the OpenAPI document (lib/api/openapi.ts), and a test parses real responses with the response schemas.
 */

export const API_VERSION = "1";

/**
 * Largest email body checked, in characters. A plain-text body is capped by the schema; an HTML draft (whose field may
 * hold up to 65,536 characters) is capped after it is canonicalized to text, since that text is what gets checked.
 */
export const MAX_BODY_CHARS = 20_000;

/** Plain text promotional email draft. */
export const TextDraftIn = z.object({
  subject: z.string().max(500),
  preheader: z.string().max(500),
  body: z.string().max(MAX_BODY_CHARS),
});

/** HTML promotional email draft. */
export const HtmlDraftIn = z.object({
  subject: z.string().max(500),
  preheader: z.string().max(500).optional(),
  html: z.string().max(65_536),
});

export const DraftIn = z.union([TextDraftIn, HtmlDraftIn]);
export type DraftIn = z.infer<typeof DraftIn>;

/**
 * The campaign a check request describes: the shared Campaign with the recipient segment required. Without a segment
 * the audience eligibility check can't run, and a limited perk (e.g., an elite-only late checkout) would pass for a
 * general list, so the API refuses the request instead. (Legacy corpora keep the optional field; they never reach here.)
 */
export const ApiCampaign = Campaign.safeExtend({ audienceSegment: AudienceSegment });

export const CheckRequest = z.object({
  campaign: ApiCampaign,
  draft: DraftIn,
  options: z
    .object({
      /** Include the send-window analysis (default true). */
      sendWindow: z.boolean().default(true),
    })
    .default({ sendWindow: true }),
});
export type CheckRequest = z.infer<typeof CheckRequest>;

export const ScopeRequest = z.object({ campaign: Campaign });

const SourceRef = z.object({ id: z.string(), title: z.string(), version: z.string(), status: SourceStatus });

export const AudienceBlockingClaim = z.object({
  claimId: z.string(),
  text: z.string(),
  requiredAudience: z.string(),
});
export type AudienceBlockingClaim = z.infer<typeof AudienceBlockingClaim>;

export const AudienceSegmentSweep = z.object({
  segment: AudienceSegment,
  label: z.string(),
  ok: z.boolean(),
  blocking: z.array(AudienceBlockingClaim),
});
export type AudienceSegmentSweep = z.infer<typeof AudienceSegmentSweep>;

export const AudienceIndependentClaim = z.object({
  claimId: z.string(),
  text: z.string(),
  result: Verdict,
  reasonCode: ReasonCode,
  explanation: z.string(),
});
export type AudienceIndependentClaim = z.infer<typeof AudienceIndependentClaim>;

export const AudienceSweep = z.object({
  segments: z.array(AudienceSegmentSweep),
  independent: z.array(AudienceIndependentClaim),
  safeFrom: AudienceSegment.nullable(),
  summary: z.string(),
});
export type AudienceSweep = z.infer<typeof AudienceSweep>;

export const CheckResponse = z.object({
  apiVersion: z.literal(API_VERSION),
  checkedAt: z.string(),
  /** SHA-256 of [subject, preheader, body]: the same hash the review workspace locks approval to. */
  textSha256: z.string().regex(/^[0-9a-f]{64}$/),
  /** When checked from HTML, the canonical plain text draft. */
  canonical: EmailDraft.optional(),
  extraction: z.literal("rules"),
  summary: z.object({
    claims: z.number().int(),
    pass: z.number().int(),
    clarify: z.number().int(),
    escalate: z.number().int(),
    emailChecksFailing: z.number().int(),
    /** True when nothing blocks approval (no unresolved claim, no missing required element). A person still approves. */
    approvable: z.boolean(),
  }),
  claims: z.array(
    z.object({
      id: z.string(),
      part: EmailPart,
      start: z.number().int(),
      end: z.number().int(),
      text: z.string(),
      type: ClaimType,
      verdict: Verdict,
      reason: ReasonCode,
      explanation: z.string(),
      sources: z.array(SourceRef),
      owner: z.object({ id: z.string(), role: z.string() }),
      nextStep: z.string().optional(),
      fix: z.object({ kind: z.enum(["replace", "replace_sentence", "remove_sentence", "none"]), description: z.string(), replacement: z.string().optional() }),
    }),
  ),
  emailChecks: z.array(z.object({ id: z.string(), label: z.string(), status: z.enum(["pass", "fail"]), basis: z.enum(["legal", "brand"]), detail: z.string() })),
  sendWindow: z
    .object({
      planned: ISODate,
      range: DateWindow,
      window: DateWindow.nullable(),
      nearest: DateWindow.nullable(),
      persistentClaimIds: z.array(z.string()),
    })
    .optional(),
  audiences: AudienceSweep,
});
export type CheckResponse = z.infer<typeof CheckResponse>;

export const ScopeResponse = z.object({
  apiVersion: z.literal(API_VERSION),
  included: z.array(SourceRef.extend({ claimType: ClaimType, ownerRole: z.string() })),
  excluded: z.array(SourceRef.extend({ claimType: ClaimType, reasons: z.array(z.string()) })),
});
export type ScopeResponse = z.infer<typeof ScopeResponse>;

/**
 * What the platform is about to send: the hotel and recipient segment it sends for, and the day it sends. All three
 * are required, because an approval holds only for the campaign it was checked against: copy approved for Gold Elite
 * members can fail for a general member list, and a claim that passes on the planned date can fail a week later.
 */
export const SendIntent = z.object({
  sendDate: ISODate,
  propertyId: z.string().min(1),
  audienceSegment: AudienceSegment,
});
export type SendIntent = z.infer<typeof SendIntent>;

/** Query parameters of GET /api/v1/approvals/{textSha256}: sendDate, propertyId, segment and (for min_tier) minTier. */
export function sendIntentFromQuery(q: URLSearchParams): { data: SendIntent } | { error: ApiError } {
  const minTier = q.get("minTier");
  const parsed = SendIntent.safeParse({
    sendDate: q.get("sendDate") ?? undefined,
    propertyId: q.get("propertyId") ?? undefined,
    audienceSegment: { kind: q.get("segment") ?? undefined, ...(minTier ? { minTier } : {}) },
  });
  if (parsed.success) return { data: parsed.data };
  const param = (path: PropertyKey[]) => (path[0] === "audienceSegment" ? (path[1] === "minTier" ? "minTier" : "segment") : String(path[0]));
  return {
    error: {
      error: "invalid_request",
      message: "sendDate (a real YYYY-MM-DD date), propertyId and segment (all_guests, members or min_tier, with minTier) are required.",
      issues: parsed.error.issues.map((i) => ({ path: param(i.path), message: i.message })),
    },
  };
}

/** Pre-send check by draft content (POST /api/v1/approvals/lookup). */
export const ApprovalLookupRequest = z
  .object({
    draft: DraftIn,
    sendDate: ISODate,
    propertyId: z.string().min(1),
    segment: z.enum(["all_guests", "members", "min_tier"]).optional(),
    minTier: z.enum(["Silver", "Gold", "Platinum", "Titanium", "Ambassador"]).optional(),
    audienceSegment: AudienceSegment.optional(),
  })
  .refine(
    (d) => d.audienceSegment !== undefined || d.segment !== undefined,
    { message: "segment (all_guests, members, or min_tier) or audienceSegment is required." }
  )
  .refine(
    (d) => d.segment !== "min_tier" || Boolean(d.minTier),
    { message: "minTier is required when segment is min_tier." }
  );
export type ApprovalLookupRequest = z.infer<typeof ApprovalLookupRequest>;

export function intentFromLookup(req: ApprovalLookupRequest): SendIntent {
  if (req.audienceSegment) {
    return {
      sendDate: req.sendDate,
      propertyId: req.propertyId,
      audienceSegment: req.audienceSegment,
    };
  }
  if (req.segment === "min_tier") {
    return {
      sendDate: req.sendDate,
      propertyId: req.propertyId,
      audienceSegment: { kind: "min_tier", minTier: req.minTier! },
    };
  }
  return {
    sendDate: req.sendDate,
    propertyId: req.propertyId,
    audienceSegment: { kind: req.segment! },
  };
}

/**
 * The last-mile question an email platform asks right before sending: is this exact text approved for this hotel and
 * audience, and does the approval still hold on the day it goes out? Sendable only when an approval exists for this
 * SHA-256 and this hotel and segment, its stored text still hashes to it, the audit chain verifies, no claim has drifted
 * since approval, the send date is inside the send window, and the records it relies on are fresh enough. A person
 * approved it; ClaimCheck still doesn't send it.
 */
export const ApprovalStatus = z.object({
  apiVersion: z.literal(API_VERSION),
  textSha256: z.string(),
  approved: z.literal(true),
  sendable: z.boolean(),
  auditId: z.string(),
  approvedAt: z.string(),
  reviewer: z.string(),
  propertyName: z.string(),
  /** The hotel and segment the approval covers; when they differ from the request, it is not sendable. */
  approvedFor: z.object({ propertyId: z.string(), audienceSegment: AudienceSegment.nullable() }),
  /** True when the approval covers the hotel and segment in the request. */
  campaignMatches: z.boolean(),
  sendDate: ISODate,
  plannedSendDate: ISODate,
  validUntil: ISODate.nullable(),
  override: z.boolean(),
  drift: z.object({ status: z.enum(["current", "drifted", "improved"]), claimsNoLongerPassing: z.number().int(), claimsNowPassing: z.number().int() }),
  textIntact: z.boolean(),
  auditChainIntact: z.boolean(),
  sendWindow: z.object({ window: DateWindow.nullable(), nearest: DateWindow.nullable() }),
  /** Why it isn't sendable, in plain language (empty when it is). */
  blockers: z.array(z.string()),
});
export type ApprovalStatus = z.infer<typeof ApprovalStatus>;

export const ApiError = z.object({
  error: z.enum([
    "invalid_json",
    "invalid_request",
    "unknown_reference",
    "too_large",
    "unauthorized",
    "rate_limited",
    "not_found",
  ]),
  message: z.string(),
  issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});
export type ApiError = z.infer<typeof ApiError>;

export function invalidRequest(err: z.ZodError): ApiError {
  return { error: "invalid_request", message: "The request does not match the schema.", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) };
}

/**
 * The campaign must name a registered brand, one of that brand's hotels, and that hotel's region (schema-valid ids can
 * still be unknown). The review workspace lets a person try another region on purpose, with a warning; an integration
 * sending a mismatched region is a data error, so the API rejects it rather than checking against the wrong rules.
 */
export function unknownReferences(campaign: z.infer<typeof Campaign>, registry: Registry): ApiError | null {
  const issues: Array<{ path: string; message: string }> = [];
  if (!registry.brands.some((b) => b.id === campaign.brandId)) issues.push({ path: "campaign.brandId", message: `Unknown brand. Registered: ${registry.brands.map((b) => b.id).join(", ")}.` });
  const property = registry.properties.find((p) => p.id === campaign.propertyId);
  if (!property) issues.push({ path: "campaign.propertyId", message: "Unknown hotel." });
  else if (property.brandId !== campaign.brandId) issues.push({ path: "campaign.propertyId", message: `This hotel belongs to ${property.brandId}, not ${campaign.brandId}.` });
  else if (property.region !== campaign.region) issues.push({ path: "campaign.region", message: `This hotel is in region ${property.region}, not ${campaign.region}.` });
  return issues.length ? { error: "unknown_reference", message: "The campaign names a brand or hotel the registry doesn't know, or a region that isn't the hotel's.", issues } : null;
}

/**
 * Records behind the approved text's passing claims that are too old to rely on (E12): records a person re-attests, as
 * of the send date; records a system keeps current (rate feed, link checker), as of `today` — the day the gate is asked.
 * The passing claims are the approved claim set re-verified now (lib/review/drift.ts), including LLM-found claims.
 */
function staleBlockers(passingSourceIds: string[], registry: Registry, sendDate: string, today: string | undefined): string[] {
  const ids = new Set(passingSourceIds);
  const out: string[] = [];
  for (const s of registry.sources.filter((x) => ids.has(x.id))) {
    const policy = freshnessPolicy(s);
    const asOf = policy?.maintainedBy === "system" ? today : sendDate;
    if (!policy || !asOf || !isStaleOn(s, asOf)) continue;
    const when = policy.maintainedBy === "system" ? "today" : `on ${asOf}`;
    out.push(`"${s.title}" was last verified on ${s.lastVerified} and must be re-verified every ${plural(policy.maxAgeDays ?? 0, "day")}, so it is too old to rely on ${when}. Ask ${getOwner(s.ownerId, registry).role} to re-verify it before sending.`);
  }
  return out;
}

type Segment = z.infer<typeof AudienceSegment>;
const sameSegment = (a: Segment | undefined, b: Segment) => a?.kind === b.kind && (a.minTier ?? null) === (b.minTier ?? null);
const segmentText = (s: Segment | undefined) => (!s ? "no recipient segment" : s.kind === "all_guests" ? "all guests" : s.kind === "members" ? "members" : `${s.minTier} Elite and above`);

/**
 * The newest approval of this exact text (by SHA-256) for the hotel and segment in `intent`, checked against the
 * current registry on `intent.sendDate`; null if the text was never approved. When the text was approved only for
 * another hotel or segment, the newest such approval is reported with a blocker, never as sendable.
 */
export function approvalStatus(hash: string, audits: AuditRecord[], registry: Registry, intent: SendIntent, today?: string): ApprovalStatus | null {
  const forText = audits.filter((a) => a.textHash === hash);
  if (!forText.length) return null;
  const match = forText.find((a) => a.campaign.propertyId === intent.propertyId && sameSegment(a.campaign.audienceSegment, intent.audienceSegment));
  const audit = match ?? forText[0];
  const drift = driftReport(audit, registry);
  const chain = verifyChain(audits);
  const w = drift.sendWindow.window;
  const { sendDate } = intent;
  const inWindow = Boolean(w && w.start <= sendDate && sendDate <= w.end);
  const validUntil = auditValidUntil(audit);
  const isExpired = Boolean(validUntil && ((today && today > validUntil) || sendDate > validUntil));
  const requestedHotel = registry.properties.find((p) => p.id === intent.propertyId)?.name ?? intent.propertyId;
  const blockers = [
    match
      ? null
      : `This text was approved for ${audit.propertyName} (${segmentText(audit.campaign.audienceSegment)}), not for ${requestedHotel} (${segmentText(intent.audienceSegment)}). Check and approve it for this hotel and audience first.`,
    isExpired ? `Approval expired on ${validUntil}: re-check and re-approve.` : null,
    drift.status === "drifted" ? `${plural(drift.worse, "claim")} no longer ${drift.worse === 1 ? "passes" : "pass"} against the current registry — re-check and re-approve.` : null,
    drift.textIntact ? null : "The stored text no longer matches the approved SHA-256.",
    chain.ok ? null : "The audit trail does not verify, so this record can't be trusted.",
    inWindow ? null : `${sendDate} is outside the email's send window (${w ? `${w.start} to ${w.end}` : "no workable send date around the planned one"}).`,
    ...staleBlockers(drift.passingSourceIds, registry, sendDate, today),
  ].filter((x): x is string => x !== null);
  return {
    apiVersion: API_VERSION,
    textSha256: hash,
    approved: true,
    sendable: blockers.length === 0,
    auditId: audit.id,
    approvedAt: audit.approvedAt,
    reviewer: audit.reviewer,
    propertyName: audit.propertyName,
    approvedFor: { propertyId: audit.campaign.propertyId, audienceSegment: audit.campaign.audienceSegment ?? null },
    campaignMatches: Boolean(match),
    sendDate,
    plannedSendDate: audit.campaign.sendDate,
    validUntil,
    override: Boolean(audit.overrideJustification),
    drift: { status: drift.status, claimsNoLongerPassing: drift.worse, claimsNowPassing: drift.better },
    textIntact: drift.textIntact,
    auditChainIntact: chain.ok,
    sendWindow: { window: drift.sendWindow.window, nearest: drift.sendWindow.nearest },
    blockers,
  };
}

const ref = (registry: Registry, id: string) => {
  const s = registry.sources.find((x) => x.id === id);
  return s ? { id: s.id, title: s.title, version: s.version, status: s.status } : null;
};

/** The `too_large` error for a body over MAX_BODY_CHARS once canonicalized, or null when it fits (B14). */
export function bodyTooLarge(draft: EmailDraft): ApiError | null {
  if (draft.body.length <= MAX_BODY_CHARS) return null;
  return {
    error: "too_large",
    message: `The email body is limited to ${MAX_BODY_CHARS.toLocaleString("en-US")} characters once HTML is converted to text; this one is ${draft.body.length.toLocaleString("en-US")}.`,
  };
}

/** The draft a check request checks: the canonical text of an HTML draft, or the plain-text draft as sent. */
export function draftToCheck(req: CheckRequest): EmailDraft {
  return "html" in req.draft ? canonicalizeHtmlEmail(req.draft) : req.draft;
}

/** Run the deterministic check and shape it as the v1 response. Pure given the registry (no state is read or written). */
export function apiCheck(req: CheckRequest, registry: Registry, now: Date = new Date(demoNow({ clockOffsetMs: 0 }))): CheckResponse {
  let canonical: EmailDraft | undefined;
  let draftToCheck: EmailDraft;
  if ("html" in req.draft) {
    canonical = canonicalizeHtmlEmail(req.draft);
    draftToCheck = canonical;
  } else {
    draftToCheck = req.draft;
  }
  const { claims, verdicts, emailChecks } = checkEmail(draftToCheck, req.campaign, registry);
  const count = (v: z.infer<typeof Verdict>) => verdicts.filter((x) => x.result === v).length;
  const sw = req.options.sendWindow ? sendWindowReport(claims, req.campaign, registry) : null;
  return {
    apiVersion: API_VERSION,
    checkedAt: now.toISOString(),
    textSha256: textHash(draftToCheck),
    ...(canonical ? { canonical } : {}),
    extraction: "rules",
    summary: {
      claims: claims.length,
      pass: count("PASS"),
      clarify: count("CLARIFY"),
      escalate: count("ESCALATE"),
      emailChecksFailing: emailChecks.filter((c) => c.status === "fail").length,
      approvable: approvalGate(verdicts, null, emailChecks).ok,
    },
    claims: claims.map((c, i) => {
      const v = verdicts[i];
      const owner = getOwner(v.ownerId, registry);
      return {
        id: c.id,
        part: c.part,
        start: c.start,
        end: c.end,
        text: c.text,
        type: c.claimType,
        verdict: v.result,
        reason: v.reasonCode,
        explanation: v.explanation,
        sources: v.matchedSourceIds.map((id) => ref(registry, id)).filter((x): x is NonNullable<typeof x> => x !== null),
        owner: { id: owner.id, role: owner.role },
        ...(v.nextSteps ? { nextStep: v.nextSteps.action } : {}),
        fix: { kind: v.fix.kind, description: v.fix.description, ...("replacement" in v.fix ? { replacement: v.fix.replacement } : {}) },
      };
    }),
    emailChecks: emailChecks.map(({ id, label, status, basis, detail }) => ({ id, label, status, basis, detail })),
    ...(sw ? { sendWindow: { planned: sw.planned, range: sw.range, window: sw.window, nearest: sw.nearest, persistentClaimIds: sw.persistent.map((p) => p.claimId) } } : {}),
    audiences: audienceSweep(draftToCheck, req.campaign, registry),
  };
}

/** Step 2 of the review flow as an API: the sources that apply to this campaign, and why the others don't. */
export function apiScope(campaign: z.infer<typeof Campaign>, registry: Registry): ScopeResponse {
  const { included, excluded } = selectSources(campaign, registry.sources, registry.participation);
  return {
    apiVersion: API_VERSION,
    included: included.map(({ source: s }) => ({ id: s.id, title: s.title, version: s.version, status: s.status, claimType: s.claimType, ownerRole: getOwner(s.ownerId, registry).role })),
    excluded: excluded
      .filter(({ assessment }) => assessment.brandInScope)
      .map(({ source: s, assessment }) => ({ id: s.id, title: s.title, version: s.version, status: s.status, claimType: s.claimType, reasons: exclusionReasons(assessment, s) })),
  };
}
