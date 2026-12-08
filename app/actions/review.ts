"use server";

import { z } from "zod";
import { plural } from "@/lib/format";
import { Campaign, Claim, ClaimType, EmailDraft, ReasonCode, Verdict, type LinkProposal, type VerdictRecord } from "@/lib/domain/schemas";
import { selectSources } from "@/lib/scope/assess";
import { generateDraft, RISKS, type GeneratedDraft, type RiskKind } from "@/lib/generate/template";
import { checkEmail } from "@/lib/pipeline";
import { scoreVoice } from "@/lib/voice/heuristic";
import { effectiveRegistry, logActivity, newId, readState, updateState } from "@/lib/runtime/store";
import { buildAuditRecord, auditToMarkdown, emailToHtml } from "@/lib/review/audit";
import type { CheckResponse, ScopeResponse } from "@/lib/review/types";
import type { AuditRecord, OverrideRequest, SubmissionRecord, SubmissionRevision, Ticket, TicketItem } from "@/lib/runtime/types";
import { applyAllSafeFixes, type ApplyAllSafeFixesResult } from "@/lib/review/apply-all";
import { REASON_LABEL } from "@/lib/domain/labels";
import { getOwner } from "@/lib/domain/registry";
import { properties } from "@/data/properties";
import { llmConfigured } from "@/lib/llm/config";
import { llmGenerateDraft, llmScoreVoice, REDRAFT_ATTEMPTS, redraftOptions } from "@/lib/llm/client";
import { llmCheckClaims, llmModeNote } from "@/lib/llm/triage";
import { linkingEnabled, linkModeNote, linkNoSourceClaims } from "@/lib/link";
import { approvalGate, findCheck, hashLock, resultsLock } from "@/lib/review/gate";
import { addBusinessHours, autoEscalate } from "@/lib/runtime/sla";
import { demoIso, demoNow } from "@/lib/runtime/clock";
import { campaignKey, resultDigest, textHash } from "@/lib/review/hash";
import { computeRevisionDiff } from "@/lib/review/revisions";
import { draftAcceptance, rejectionBrief } from "@/lib/generate/accept";
import { sendWindowReport, sendWindowSummary } from "@/lib/temporal/send-window";
import { audienceSweep } from "@/lib/review/audiences";
import { GENESIS, sealAudit } from "@/lib/review/chain";
import { currentPersona } from "@/lib/auth/session";
import { can, checkApproverNotSubmitter, PermissionDeniedError } from "@/lib/auth/permissions";
import { canonicalizeHtmlEmailWithSummary, type HtmlSummary } from "@/lib/extract/html";
import { buildClaimLibrary, type ClaimBlock } from "@/lib/generate/claim-library";
import { bodyTooLarge } from "@/lib/api/v1";

/**
 * Server actions for the review workspace. Every input is validated; verdicts are always recomputed on the
 * server from the text (never accepted from the client).
 */

export async function scopeAction(input: unknown): Promise<ScopeResponse> {
  const campaign = Campaign.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "scope", { propertyId: campaign.propertyId, campaign });
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);
  const state = readState();
  const registry = effectiveRegistry(state);
  const { included, excluded } = selectSources(campaign, registry.sources);
  return { included, excluded, overriddenIds: Object.keys(state.overrides) };
}

const GenerateInput = z.object({
  campaign: Campaign,
  risk: z.enum(Object.keys(RISKS) as [RiskKind, ...RiskKind[]]).nullable(),
  useLlm: z.boolean().default(true),
  /** A Regenerate click on a draft the generator already wrote for this campaign: ask the model for a different one. */
  regenerate: z.boolean().default(false),
});

export async function generateAction(input: unknown): Promise<GeneratedDraft & { modeNote?: string }> {
  const { campaign, risk, useLlm, regenerate } = GenerateInput.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "draft", { propertyId: campaign.propertyId, campaign });
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);
  const registry = effectiveRegistry();
  if (useLlm && llmConfigured() && !risk) {
    // First Generate starts at temperature 0 for repeatability; Regenerate samples right away (redraftOptions).
    // If the deterministic verifier rejects a draft (unsupported claim or missing legal/brand footer), retry up to
    // REDRAFT_ATTEMPTS with the exact rejection reasons so the model can correct itself before falling back.
    const tries = REDRAFT_ATTEMPTS;
    let rejected: string | undefined;
    for (let attempt = 1; attempt <= tries; attempt++) {
      const opts = regenerate || attempt > 1 ? redraftOptions() : {};
      const res = await llmGenerateDraft(campaign, registry, rejected ? { ...opts, rejected } : opts);
      if (!res.ok) return { ...generateDraft(campaign, { risk, registry }), modeNote: `LLM drafting unavailable (${res.error}); used the template generator.` };
      // Defense in depth: the LLM draft must pass the deterministic verifier (placeholders aside) and required email checks, or it is not offered.
      const { claims, verdicts, emailChecks } = checkEmail(res.value.draft, campaign, registry);
      const accept = draftAcceptance(verdicts, emailChecks);
      if (accept.ok) {
        return accept.placeholders
          ? { ...res.value, modeNote: `The LLM left ${plural(accept.placeholders, "[NEEDS SOURCE] placeholder")} instead of guessing; each needs an owner's answer before approval.` }
          : res.value;
      }
      rejected = rejectionBrief(res.value.draft, claims, verdicts, emailChecks);
    }
    return {
      ...generateDraft(campaign, { risk, registry }),
      modeNote: `The LLM wrote ${tries} drafts and each had a claim without a valid approved source, so they were discarded; used the template generator.`,
    };
  }
  return generateDraft(campaign, { risk, registry });
}

const CanonicalizeHtmlInput = z.object({
  campaign: Campaign,
  html: z.string().max(65_536),
  subject: z.string().default(""),
  preheader: z.string().optional(),
});

export async function canonicalizeHtmlAction(input: unknown): Promise<
  { ok: true; draft: EmailDraft; summary: HtmlSummary } | { ok: false; error: string }
> {
  const { campaign, html, subject, preheader } = CanonicalizeHtmlInput.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "draft", { propertyId: campaign.propertyId, campaign });
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);

  const res = canonicalizeHtmlEmailWithSummary({ subject, preheader, html });
  // The canonical text is what gets checked, so it is held to the same body limit as the API (B14).
  const tooLarge = bodyTooLarge(res.draft);
  if (tooLarge) return { ok: false, error: tooLarge.message };
  return { ok: true, ...res };
}

const ClaimLibraryInput = z.object({
  campaign: Campaign,
});

export async function claimLibraryAction(input: unknown): Promise<ClaimBlock[]> {
  const { campaign } = ClaimLibraryInput.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "draft", { propertyId: campaign.propertyId, campaign });
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);
  const registry = effectiveRegistry();
  return buildClaimLibrary(campaign, registry);
}

const CheckInput = z.object({
  campaign: Campaign,
  draft: EmailDraft,
  useLlm: z.boolean().default(true),
});

export async function checkAction(input: unknown): Promise<CheckResponse> {
  const { campaign, draft, useLlm } = CheckInput.parse(input);
  // Every check needs a persona allowed to check this hotel.
  const persona = await currentPersona();
  const perm = can(persona, "check", { propertyId: campaign.propertyId, campaign });
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);
  const registry = effectiveRegistry();
  let extra: Claim[] = [];
  let mode: "mock" | "llm" = "mock";
  let modeNote: string | undefined;
  let sentencePass: CheckResponse["sentencePass"];
  let voice = scoreVoice(draft, campaign.brandId, registry);
  if (useLlm && llmConfigured()) {
    // The extraction pass and the sentence pass run in parallel (lib/llm/triage.ts); either one alone still counts.
    const [ex, vs] = await Promise.all([llmCheckClaims(draft, campaign, registry), llmScoreVoice(draft, campaign.brandId, registry)]);
    if (ex.ok) {
      extra = ex.value.claims;
      mode = "llm";
      modeNote = llmModeNote(ex.value);
      sentencePass = ex.value.sentencePass.ok ? { ok: true, notCheckable: ex.value.sentencePass.notCheckable } : { ok: false };
    } else modeNote = `LLM extraction unavailable (${ex.error}); rule-based extraction only.`;
    if (vs.ok) voice = vs.value;
  }
  const checked = checkEmail(draft, campaign, registry, extra);
  const { claims, emailChecks } = checked;
  let verdicts = checked.verdicts;
  let links: LinkProposal[] = [];
  if (mode === "llm" && linkingEnabled()) {
    // Source linking (lib/link): the AI reading proposes a record for each CLARIFY / NO_SOURCE claim; rules decide. The
    // answers are stored with the check, so approval and everything else recomputed later replays the same verdicts.
    const run = await linkNoSourceClaims(draft, campaign, registry, checked);
    verdicts = run.verdicts;
    links = run.proposals;
    const note = linkModeNote(run.summary);
    if (note) modeNote = modeNote ? `${modeNote} ${note}` : note;
  }
  const sources: CheckResponse["sources"] = {};
  const owners: CheckResponse["owners"] = {};
  for (const v of [...verdicts, ...emailChecks.map((c) => ({ matchedSourceIds: c.sourceIds, ownerId: c.ownerId }))]) {
    for (const id of v.matchedSourceIds) {
      const s = registry.sources.find((x) => x.id === id);
      if (s) sources[id] = s;
    }
    owners[v.ownerId] = getOwner(v.ownerId, registry);
  }
  // Record the check (hash of the exact text + campaign) so approval can insist on a check of the same text (F14), with
  // the LLM-found claims and a fingerprint of the results shown, so approval approves exactly these results.
  const hash = textHash(draft);
  const digest = resultDigest(claims, verdicts, emailChecks);
  const checkedAt = await updateState((state) => {
    const at = demoIso(state);
    const record = { hash, campaignKey: campaignKey(campaign), at, mode, llmClaims: extra, links, resultDigest: digest };
    state.checks = [record, ...state.checks].slice(0, 200);
    return at;
  });
  return {
    claims,
    verdicts,
    emailChecks,
    sources,
    owners,
    voice,
    mode,
    modeNote,
    llmClaims: claims.filter((c) => c.extractor === "llm").length,
    ...(sentencePass ? { sentencePass } : {}),
    checkedAt,
    draft,
    campaign,
    textHash: hash,
    resultDigest: digest,
    // The same claims (rules + any LLM-found ones), judged on every candidate send date.
    sendWindow: sendWindowReport(claims, campaign, registry, { draft, links }),
    audiences: audienceSweep(draft, campaign, registry, extra, links),
  };
}

const TicketInput = z.object({
  kind: z.enum(["clarification", "escalation"]),
  campaign: Campaign,
  claimText: z.string().min(1).max(500),
  claimType: ClaimType,
  result: Verdict,
  reasonCode: ReasonCode,
  explanation: z.string().max(2000),
  sourceIds: z.array(z.string()).max(20),
  ownerId: z.string(),
  note: z.string().max(2000),
  requestedBy: z.string().max(120).optional(),
});

export async function createTicketAction(input: unknown): Promise<Ticket> {
  const t = TicketInput.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "requestOwner", { propertyId: t.campaign.propertyId, campaign: t.campaign });
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);
  const registry = effectiveRegistry();
  const owner = getOwner(t.ownerId, registry);
  return updateState((state) => {
    const now = demoNow(state);
    const ticket: Ticket = {
      id: newId(t.kind === "clarification" ? "CLR" : "ESC"),
      kind: t.kind,
      status: "open",
      createdAt: new Date(now).toISOString(),
      dueAt: new Date(addBusinessHours(now, owner.slaHours)).toISOString(),
      ownerId: owner.id,
      claimText: t.claimText,
      claimType: t.claimType,
      result: t.result,
      reasonCode: t.reasonCode,
      explanation: t.explanation,
      sourceIds: t.sourceIds,
      campaign: t.campaign,
      requestNote: t.note,
      requestedBy: persona.label,
      requestedById: persona.id,
    };
    state.tickets.unshift(ticket);
    logActivity(
      state,
      t.kind,
      `${persona.label} requested ${t.kind === "clarification" ? "clarification" : "escalation"}: "${t.claimText}" → ${owner.role} (due within ${owner.slaHours} business hours)`,
    );
    for (const e of autoEscalate(state, now, registry.owners)) logActivity(state, "sla", `SLA passed for ${e.id}: auto-escalated to ${e.escalation!.to}`);
    return ticket;
  });
}

const ApplyAllSafeFixesInput = z.object({
  campaign: Campaign,
  draft: EmailDraft,
  extraClaims: z.array(Claim).optional(),
});

export async function applyAllSafeFixesAction(input: unknown): Promise<ApplyAllSafeFixesResult> {
  const { campaign, draft, extraClaims } = ApplyAllSafeFixesInput.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "check", { propertyId: campaign.propertyId, campaign });
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);

  const state = readState();
  const hash = textHash(draft);
  const key = campaignKey(campaign);
  const latestCheck = state.checks.find((c) => c.hash === hash && c.campaignKey === key);
  const extra = extraClaims ?? latestCheck?.llmClaims ?? [];
  const registry = effectiveRegistry(state);
  return applyAllSafeFixes(draft, campaign, registry, extra, latestCheck?.links ?? []);
}

const RequestAllFromOwnersInput = z.object({
  campaign: Campaign,
  draft: EmailDraft,
  note: z.string().max(2000).optional().default(""),
});

export async function requestAllFromOwnersAction(input: unknown): Promise<Ticket[]> {
  const { campaign, draft, note } = RequestAllFromOwnersInput.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "requestOwner", { propertyId: campaign.propertyId, campaign });
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);

  const state = readState();
  const hash = textHash(draft);
  const key = campaignKey(campaign);
  const latestCheck = state.checks.find((c) => c.hash === hash && c.campaignKey === key);
  const extra = latestCheck?.llmClaims ?? [];
  const registry = effectiveRegistry(state);
  const { claims, verdicts } = checkEmail(draft, campaign, registry, extra, { links: latestCheck?.links });

  const openTickets = state.tickets.filter((t) => t.status === "open");
  const openClaimTexts = new Set<string>();
  for (const t of openTickets) {
    if (t.items && t.items.length > 0) {
      for (const it of t.items) openClaimTexts.add(it.claimText);
    } else {
      openClaimTexts.add(t.claimText);
    }
  }

  const claimsByOwner = new Map<string, { claim: Claim; verdict: VerdictRecord }[]>();
  for (let i = 0; i < claims.length; i++) {
    const c = claims[i];
    const v = verdicts[i];
    if (v.result === "PASS") continue;
    if (openClaimTexts.has(c.text)) continue;

    const list = claimsByOwner.get(v.ownerId) ?? [];
    list.push({ claim: c, verdict: v });
    claimsByOwner.set(v.ownerId, list);
  }

  if (claimsByOwner.size === 0) return [];

  return updateState((st) => {
    const now = demoNow(st);
    const createdTickets: Ticket[] = [];

    for (const [ownerId, itemsList] of claimsByOwner.entries()) {
      const owner = getOwner(ownerId, registry);
      const items: TicketItem[] = itemsList.map(({ claim, verdict }) => ({
        claimText: claim.text,
        claimType: claim.claimType,
        result: verdict.result,
        reasonCode: verdict.reasonCode,
        explanation: verdict.explanation,
        sourceIds: verdict.matchedSourceIds,
      }));

      const hasEscalation = items.some((it) => it.result === "ESCALATE");
      const kind: "escalation" | "clarification" = hasEscalation ? "escalation" : "clarification";
      const allSourceIds = [...new Set(items.flatMap((it) => it.sourceIds))];

      const ticket: Ticket = {
        id: newId(kind === "clarification" ? "CLR" : "ESC"),
        kind,
        status: "open",
        createdAt: new Date(now).toISOString(),
        dueAt: new Date(addBusinessHours(now, owner.slaHours)).toISOString(),
        ownerId: owner.id,
        claimText: items[0].claimText,
        claimType: items[0].claimType,
        result: items[0].result,
        reasonCode: items[0].reasonCode,
        explanation: items[0].explanation,
        sourceIds: allSourceIds,
        items,
        campaign,
        requestNote: note,
        requestedBy: persona.label,
        requestedById: persona.id,
      };

      st.tickets.unshift(ticket);
      createdTickets.push(ticket);

      logActivity(
        st,
        kind,
        `${persona.label} requested ${kind} (${items.length} items) → ${owner.role} (due within ${owner.slaHours} business hours)`,
      );
    }

    for (const e of autoEscalate(st, now, registry.owners)) {
      logActivity(st, "sla", `SLA passed for ${e.id}: auto-escalated to ${e.escalation!.to}`);
    }

    return createdTickets;
  });
}

const ApproveInput = z.object({
  campaign: Campaign,
  draft: EmailDraft,
  reviewer: z.string().trim().max(120).optional(),
  overrideJustification: z.string().trim().max(2000).nullable(),
  startedAt: z.number().int().positive().nullable(),
  /** The hash the reviewer's last check returned; approval is refused unless it matches the text being approved. */
  checkedHash: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
  /** The result digest the reviewer's own check returned: approval binds to that check, not the newest one of the text. */
  checkedDigest: z.string().regex(/^[0-9a-f]{64}$/).nullable().optional(),
  submissionId: z.string().optional(),
});

export type ApproveResult =
  | { ok: true; audit: AuditRecord; markdown: string; html: string }
  | { ok: false; pending?: false; error: string; requiredRole?: string; suggestPersonaId?: string }
  | { ok: false; pending: true; requestId: string; error: string; requiredRole?: string; suggestPersonaId?: string };

interface SealAuditParams {
  state: Parameters<typeof updateState>[0] extends (state: infer S) => unknown ? S : never;
  approver: { personaId: string; label: string; kind: string };
  campaign: Campaign;
  draft: EmailDraft;
  claims: Claim[];
  verdicts: ReturnType<typeof checkEmail>["verdicts"];
  emailChecks: ReturnType<typeof checkEmail>["emailChecks"];
  overrideJustification: string | null;
  durationMs: number | null;
  mode: "mock" | "llm";
  /** Source-linking answers the check used (LLM mode), stored with the audit record for monitoring. */
  links: LinkProposal[];
  registry: ReturnType<typeof effectiveRegistry>;
  currentHash: string;
  checkedAt?: string;
  matchingSubmission?: SubmissionRecord;
  overrideCosignedBy?: { personaId: string; label: string };
  overrideCosignNote?: string;
  unresolvedCount: number;
}

function sealAuditRecord(params: SealAuditParams): {
  record: AuditRecord;
  markdown: string;
  html: string;
} {
  const {
    state,
    approver,
    campaign,
    draft,
    claims,
    verdicts,
    emailChecks,
    overrideJustification,
    durationMs,
    mode,
    links,
    registry,
    currentHash,
    checkedAt,
    matchingSubmission,
    overrideCosignedBy,
    overrideCosignNote,
    unresolvedCount,
  } = params;

  const audit = buildAuditRecord({
    id: newId("AUD"),
    approvedAt: demoIso(state),
    reviewer: approver.label,
    approvedBy: approver,
    campaign,
    draft,
    claims,
    verdicts,
    emailChecks,
    overrideJustification: unresolvedCount > 0 ? overrideJustification : null,
    reviewDurationMs: durationMs,
    mode,
    registry,
    textHash: currentHash,
    checkedAt,
    sendWindow: sendWindowSummary(sendWindowReport(claims, campaign, registry, { draft, links })),
    links,
    submissionId: matchingSubmission?.id,
    overrideCosignedBy,
    overrideCosignNote,
  });

  const record = sealAudit(audit, state.audits.find((x) => x.recordHash)?.recordHash ?? GENESIS);
  state.audits.unshift(record);

  if (matchingSubmission) {
    matchingSubmission.status = "approved";
    matchingSubmission.reviewerId = approver.personaId;
    matchingSubmission.reviewerLabel = approver.label;
    matchingSubmission.reviewedAt = audit.approvedAt;
    matchingSubmission.auditId = audit.id;
  }

  logActivity(
    state,
    "approval",
    `${approver.label} approved for send: "${draft.subject}" (text SHA-256 ${currentHash.slice(0, 12)}…)${unresolvedCount ? ` (override: ${unresolvedCount} unresolved)` : ""}${matchingSubmission ? ` (Franchise submission ${matchingSubmission.id} Rev ${matchingSubmission.revision})` : ""}${overrideCosignedBy ? ` (co-signed by ${overrideCosignedBy.label})` : ""}`,
  );

  return { record, markdown: auditToMarkdown(record), html: emailToHtml(record) };
}

export async function approveAction(input: unknown): Promise<ApproveResult> {
  const a = ApproveInput.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "approve", { propertyId: a.campaign.propertyId, campaign: a.campaign });
  if (!perm.ok) {
    return {
      ok: false,
      error: perm.reason,
      requiredRole: perm.requiredRole,
      suggestPersonaId: perm.suggestPersonaId,
    };
  }
  // Without a recipient segment, member- and tier-limited perks aren't checked against who receives the email (E10).
  if (!a.campaign.audienceSegment) {
    return { ok: false, error: "Choose an audience segment in Step 1 and re-check before approving: without one, member and elite-tier perks aren't checked against who receives the email." };
  }
  // Hash lock (F14): approve only the exact text and campaign that were checked.
  const currentHash = textHash(a.draft);
  const key = campaignKey(a.campaign);
  const prop = properties.find((p) => p.id === a.campaign.propertyId);
  const isFranchised = prop?.operatingModel === "franchised";
  const durationMs = a.startedAt ? Math.max(0, Date.now() - a.startedAt) : null;
  // Read the check, current authority registry and submission inside one serialized state update. A return, source edit
  // or another approval arriving between requests must not leave an orphan audit or approve a stale submission.
  return updateState((state): ApproveResult => {
    const issued = findCheck(state.checks, currentHash, key, a.checkedDigest);
    const lock = hashLock({ checkedHash: a.checkedHash, currentHash, issued: Boolean(issued) });
    if (!lock.ok || !issued) return { ok: false, error: lock.ok ? "There is no check on record for this exact text and campaign. Re-check before approving." : lock.error };

    let matchingSubmission: SubmissionRecord | undefined;
    if (isFranchised) {
      if (!a.submissionId) return { ok: false, error: `Franchise hotel emails (${prop?.name ?? "franchised property"}) must have a pending submission in the brand review queue before approval.` };
      matchingSubmission = state.submissions.find((s) => s.id === a.submissionId);
      if (!matchingSubmission) return { ok: false, error: `Submission ${a.submissionId} not found.` };
      if (matchingSubmission.campaign.propertyId !== a.campaign.propertyId || matchingSubmission.textHash !== currentHash || campaignKey(matchingSubmission.campaign) !== key) {
        return { ok: false, error: "The text or campaign does not match the submitted record. Re-check and re-submit before approving." };
      }
      if (matchingSubmission.status !== "pending") return { ok: false, error: `Submission ${matchingSubmission.id} is ${matchingSubmission.status}, not pending.` };
      if (!checkApproverNotSubmitter(persona.id, matchingSubmission.submitterId)) {
        return { ok: false, error: "Approver cannot be the same persona as the submitter (self-approval is not permitted).", requiredRole: "Different reviewer", suggestPersonaId: "rev-brand" };
      }
    }

    // Re-verify the exact checked claim set, including any LLM-found claims, against current authority data.
    const registry = effectiveRegistry(state);
    const mode = issued.mode ?? "mock";
    const { claims, verdicts, emailChecks } = checkEmail(a.draft, a.campaign, registry, issued.llmClaims, { links: issued.links });
    const digest = resultDigest(claims, verdicts, emailChecks);
    const results = resultsLock({ checked: issued.resultDigest, current: digest });
    if (!results.ok) return { ok: false, error: results.error };
    if (matchingSubmission && matchingSubmission.checkDigest !== digest) {
      return { ok: false, error: "Results changed since the franchise submission. Return it to the marketer for a fresh check and resubmission." };
    }
    const gate = approvalGate(verdicts, a.overrideJustification, emailChecks);
    if (!gate.ok) return { ok: false, error: gate.error };
    const { unresolved } = gate;
    const justification = gate.override;

    // Second approver for escalation overrides (R6.12 item 1):
    // When the gate passes only through an override AND at least one unresolved claim verdict is ESCALATE,
    // do not seal. Create an override request in state.overrideRequests[] and return a pending result.
    const unresolvedEscalateClaims = claims
      .map((c, i) => ({ c, v: verdicts[i] }))
      .filter((x) => x.v.result === "ESCALATE");

    if (unresolved > 0 && unresolvedEscalateClaims.length > 0) {
      // One open request per exact text and campaign: a second click must not create a second request that could be
      // co-signed into a duplicate approval.
      const open = state.overrideRequests.find((r) => r.status === "awaiting_cosign" && r.textHash === currentHash && r.campaignKey === key);
      if (open) {
        return {
          ok: false,
          pending: true,
          requestId: open.id,
          error: `This override is already waiting for a second reviewer (request ${open.id}). It can be co-signed in the review queue.`,
        };
      }
      const overrideReq: OverrideRequest = {
        id: newId("OVR"),
        campaign: a.campaign,
        draft: a.draft,
        textHash: currentHash,
        campaignKey: key,
        resultDigest: digest,
        justification: justification ?? "",
        requestedBy: { personaId: persona.id, label: persona.label },
        requestedAt: new Date(demoNow(state)).toISOString(),
        startedAt: a.startedAt,
        durationMs,
        submissionId: matchingSubmission?.id,
        escalatedItems: unresolvedEscalateClaims.map((x) => ({
          claimText: x.c.text,
          reason: REASON_LABEL[x.v.reasonCode] ?? x.v.reasonCode,
        })),
        status: "awaiting_cosign",
      };
      state.overrideRequests.unshift(overrideReq);
      logActivity(
        state,
        "override_request",
        `${persona.label} requested escalation override: "${a.draft.subject}" (awaiting co-sign)`,
      );
      return {
        ok: false,
        pending: true,
        requestId: overrideReq.id,
        error: "Sent for co-sign: a second reviewer must confirm the override in the review queue",
      };
    }

    const sealed = sealAuditRecord({
      state,
      approver: { personaId: persona.id, label: persona.label, kind: persona.kind },
      campaign: a.campaign,
      draft: a.draft,
      claims,
      verdicts,
      emailChecks,
      overrideJustification: justification,
      durationMs,
      mode,
      links: issued.links,
      registry,
      currentHash,
      checkedAt: issued.at,
      matchingSubmission,
      unresolvedCount: unresolved,
    });
    return { ok: true, audit: sealed.record, markdown: sealed.markdown, html: sealed.html };
  });
}

const CosignOverrideInput = z.object({
  requestId: z.string().min(1),
  note: z.string().trim().max(2000).optional(),
});

export type CosignOverrideResult =
  | { ok: true; audit: AuditRecord; markdown: string; html: string }
  | { ok: false; error: string; requiredRole?: string; suggestPersonaId?: string };

export async function cosignOverrideAction(input: unknown): Promise<CosignOverrideResult> {
  const { requestId, note } = CosignOverrideInput.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "cosignOverride");
  if (!perm.ok) {
    return { ok: false, error: perm.reason, requiredRole: perm.requiredRole, suggestPersonaId: perm.suggestPersonaId };
  }

  return updateState((state): CosignOverrideResult => {
    const req = state.overrideRequests.find((r) => r.id === requestId);
    if (!req) return { ok: false, error: `Override request ${requestId} not found.` };
    if (req.status !== "awaiting_cosign") {
      return { ok: false, error: `Override request ${req.id} is ${req.status}, not awaiting co-sign.` };
    }
    if (persona.id === req.requestedBy.personaId) {
      return {
        ok: false,
        error: "A second reviewer must co-sign this override request (requester cannot co-sign).",
        requiredRole: "Different reviewer",
        suggestPersonaId: "rev-lead",
      };
    }

    // The requester's check: the one whose results the override request recorded (B8).
    const issued = findCheck(state.checks, req.textHash, req.campaignKey, req.resultDigest);
    if (!issued) {
      return { ok: false, error: "There is no check on record for this exact text and campaign. Re-check before approving." };
    }

    const registry = effectiveRegistry(state);
    const mode = issued.mode ?? "mock";
    const { claims, verdicts, emailChecks } = checkEmail(req.draft, req.campaign, registry, issued.llmClaims, { links: issued.links });
    const digest = resultDigest(claims, verdicts, emailChecks);
    const results = resultsLock({ checked: req.resultDigest, current: digest });
    if (!results.ok) return { ok: false, error: results.error };

    let matchingSubmission: SubmissionRecord | undefined;
    if (req.submissionId) {
      matchingSubmission = state.submissions.find((s) => s.id === req.submissionId);
      if (!matchingSubmission) return { ok: false, error: `Submission ${req.submissionId} not found.` };
      if (matchingSubmission.status !== "pending") return { ok: false, error: `Submission ${matchingSubmission.id} is ${matchingSubmission.status}, not pending.` };
      if (
        matchingSubmission.campaign.propertyId !== req.campaign.propertyId ||
        matchingSubmission.textHash !== req.textHash ||
        campaignKey(matchingSubmission.campaign) !== req.campaignKey
      ) {
        return { ok: false, error: "The text or campaign does not match the submitted record. Re-check and re-submit before approving." };
      }
    }

    const gate = approvalGate(verdicts, req.justification, emailChecks);
    if (!gate.ok) return { ok: false, error: gate.error };

    const sealed = sealAuditRecord({
      state,
      approver: {
        personaId: req.requestedBy.personaId,
        label: req.requestedBy.label,
        kind: "reviewer",
      },
      campaign: req.campaign,
      draft: req.draft,
      claims,
      verdicts,
      emailChecks,
      overrideJustification: req.justification,
      durationMs: req.durationMs ?? (req.startedAt ? Math.max(0, Date.now() - req.startedAt) : null),
      mode,
      links: issued.links,
      registry,
      currentHash: req.textHash,
      checkedAt: issued.at,
      matchingSubmission,
      overrideCosignedBy: { personaId: persona.id, label: persona.label },
      overrideCosignNote: note || undefined,
      unresolvedCount: gate.unresolved,
    });

    req.status = "cosigned";
    req.cosignedBy = { personaId: persona.id, label: persona.label };
    req.cosignedAt = sealed.record.approvedAt;
    req.cosignNote = note || undefined;
    req.auditId = sealed.record.id;

    logActivity(
      state,
      "override_cosigned",
      `${persona.label} co-signed escalation override for "${req.draft.subject}" (originally requested by ${req.requestedBy.label})`,
    );

    return { ok: true, audit: sealed.record, markdown: sealed.markdown, html: sealed.html };
  });
}

const RejectOverrideInput = z.object({
  requestId: z.string().min(1),
  note: z.string().trim().min(3, "Rejection note must be at least 3 characters").max(2000),
});

export type RejectOverrideResult =
  | { ok: true }
  | { ok: false; error: string; requiredRole?: string; suggestPersonaId?: string };

export async function rejectOverrideAction(input: unknown): Promise<RejectOverrideResult> {
  const { requestId, note } = RejectOverrideInput.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "rejectOverride");
  if (!perm.ok) {
    return { ok: false, error: perm.reason, requiredRole: perm.requiredRole, suggestPersonaId: perm.suggestPersonaId };
  }

  return updateState((state): RejectOverrideResult => {
    const req = state.overrideRequests.find((r) => r.id === requestId);
    if (!req) return { ok: false, error: `Override request ${requestId} not found.` };
    if (req.status !== "awaiting_cosign") {
      return { ok: false, error: `Override request ${req.id} is ${req.status}, not awaiting co-sign.` };
    }
    if (persona.id === req.requestedBy.personaId) {
      return {
        ok: false,
        error: "A second reviewer must reject this override request (requester cannot reject their own request).",
        requiredRole: "Different reviewer",
        suggestPersonaId: "rev-lead",
      };
    }

    req.status = "rejected";
    req.rejectedBy = { personaId: persona.id, label: persona.label };
    req.rejectedAt = new Date(demoNow(state)).toISOString();
    req.rejectNote = note;

    logActivity(
      state,
      "override_rejected",
      `${persona.label} rejected override request for "${req.draft.subject}": "${note}"`,
    );

    return { ok: true };
  });
}

const SubmitDraftInput = z.object({
  campaign: Campaign,
  draft: EmailDraft,
  checkedHash: z.string().regex(/^[0-9a-f]{64}$/),
  /** The result digest the marketer's own check returned; the submission binds to that check (B8). */
  checkedDigest: z.string().regex(/^[0-9a-f]{64}$/).optional(),
});

export type SubmitDraftResult =
  | { ok: true; submission: SubmissionRecord }
  | { ok: false; error: string; requiredRole?: string; suggestPersonaId?: string };

export async function submitDraftAction(input: unknown): Promise<SubmitDraftResult> {
  const a = SubmitDraftInput.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "submit", { propertyId: a.campaign.propertyId, campaign: a.campaign });
  if (!perm.ok) {
    return {
      ok: false,
      error: perm.reason,
      requiredRole: perm.requiredRole,
      suggestPersonaId: perm.suggestPersonaId,
    };
  }
  if (properties.find((p) => p.id === a.campaign.propertyId)?.operatingModel !== "franchised") {
    return { ok: false, error: "The brand review queue accepts franchised hotel submissions only." };
  }

  const currentHash = textHash(a.draft);
  const key = campaignKey(a.campaign);
  return updateState((st): SubmitDraftResult => {
    const issued = findCheck(st.checks, currentHash, key, a.checkedDigest);
    const lock = hashLock({ checkedHash: a.checkedHash, currentHash, issued: Boolean(issued) });
    if (!lock.ok || !issued) return { ok: false, error: lock.ok ? "There is no check on record for this exact text and campaign. Re-check before submitting." : lock.error };
    const registry = effectiveRegistry(st);
    const { claims, verdicts, emailChecks } = checkEmail(a.draft, a.campaign, registry, issued.llmClaims, { links: issued.links });
    const results = resultsLock({ checked: issued.resultDigest, current: resultDigest(claims, verdicts, emailChecks) });
    if (!results.ok) return { ok: false, error: results.error };
    if (st.submissions.some((s) => s.status === "pending" && s.textHash === currentHash && campaignKey(s.campaign) === key)) {
      return { ok: false, error: "This exact email and campaign are already pending brand review." };
    }
    const nowIso = new Date(demoNow(st)).toISOString();
    const record: SubmissionRecord = {
      id: newId("SUB"),
      campaign: a.campaign,
      draft: a.draft,
      textHash: currentHash,
      submitterId: persona.id,
      submitterLabel: persona.label,
      submittedAt: nowIso,
      status: "pending",
      checkDigest: issued.resultDigest ?? resultDigest(claims, verdicts, emailChecks),
      checkMode: issued.mode ?? "mock",
      revision: 1,
      history: [],
    };
    st.submissions.unshift(record);
    logActivity(
      st,
      "submission",
      `${persona.label} submitted for brand review: "${a.draft.subject}" (Rev 1)`,
    );
    return { ok: true, submission: record };
  });
}

const ResubmitDraftInput = z.object({
  submissionId: z.string().min(1),
  campaign: Campaign,
  draft: EmailDraft,
  checkedHash: z.string().regex(/^[0-9a-f]{64}$/),
  /** The result digest the marketer's own check returned; the revision binds to that check (B8). */
  checkedDigest: z.string().regex(/^[0-9a-f]{64}$/).optional(),
});

export type ResubmitDraftResult =
  | { ok: true; submission: SubmissionRecord }
  | { ok: false; error: string; requiredRole?: string; suggestPersonaId?: string };

export async function resubmitDraftAction(input: unknown): Promise<ResubmitDraftResult> {
  const a = ResubmitDraftInput.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "resubmit", { propertyId: a.campaign.propertyId, campaign: a.campaign });
  if (!perm.ok) {
    return {
      ok: false,
      error: perm.reason,
      requiredRole: perm.requiredRole,
      suggestPersonaId: perm.suggestPersonaId,
    };
  }

  const currentHash = textHash(a.draft);
  const key = campaignKey(a.campaign);
  return updateState((st): ResubmitDraftResult => {
    const sub = st.submissions.find((s) => s.id === a.submissionId);
    if (!sub) return { ok: false, error: `Submission ${a.submissionId} not found.` };
    if (sub.status !== "returned") return { ok: false, error: `Only returned submissions can be revised and resubmitted (current status: ${sub.status}).` };
    if (sub.campaign.propertyId !== a.campaign.propertyId) return { ok: false, error: "Resubmission must be for the same hotel." };
    if (sub.submitterId !== persona.id) return { ok: false, error: "Only the original submitter can revise this returned submission." };

    const issued = findCheck(st.checks, currentHash, key, a.checkedDigest);
    const lock = hashLock({ checkedHash: a.checkedHash, currentHash, issued: Boolean(issued) });
    if (!lock.ok || !issued) return { ok: false, error: lock.ok ? "There is no check on record for this exact text and campaign. Re-check before resubmitting." : lock.error };
    const registry = effectiveRegistry(st);
    const { claims, verdicts, emailChecks } = checkEmail(a.draft, a.campaign, registry, issued.llmClaims, { links: issued.links });
    const results = resultsLock({ checked: issued.resultDigest, current: resultDigest(claims, verdicts, emailChecks) });
    if (!results.ok) return { ok: false, error: results.error };
    if (st.submissions.some((s) => s.id !== sub.id && s.status === "pending" && s.textHash === currentHash && campaignKey(s.campaign) === key)) {
      return { ok: false, error: "This exact email and campaign are already pending brand review." };
    }
    const diff = computeRevisionDiff(sub.draft, sub.campaign, a.draft, a.campaign);

    const prevRevision: SubmissionRevision = {
      revision: sub.revision,
      campaign: sub.campaign,
      draft: sub.draft,
      textHash: sub.textHash,
      checkDigest: sub.checkDigest,
      checkMode: sub.checkMode,
      submittedAt: sub.submittedAt,
      submitterId: sub.submitterId,
      submitterLabel: sub.submitterLabel,
      returnComment: sub.returnComment,
      reviewerId: sub.reviewerId,
      reviewerLabel: sub.reviewerLabel,
      reviewedAt: sub.reviewedAt,
      diff,
    };

    sub.history.unshift(prevRevision);
    sub.revision += 1;
    sub.campaign = a.campaign;
    sub.draft = a.draft;
    sub.textHash = currentHash;
    sub.checkDigest = issued.resultDigest ?? resultDigest(claims, verdicts, emailChecks);
    sub.checkMode = issued.mode ?? "mock";
    sub.submittedAt = new Date(demoNow(st)).toISOString();
    sub.submitterId = persona.id;
    sub.submitterLabel = persona.label;
    sub.status = "pending";
    sub.returnComment = undefined;
    sub.reviewerId = undefined;
    sub.reviewerLabel = undefined;
    sub.reviewedAt = undefined;

    logActivity(
      st,
      "submission",
      `${persona.label} resubmitted for brand review: "${a.draft.subject}" (Rev ${sub.revision})`,
    );
    return { ok: true, submission: sub };
  });
}

const ReturnSubmissionInput = z.object({
  submissionId: z.string().min(1),
  comment: z.string().trim().min(3, "Return comment must be at least 3 characters").max(2000),
});

export type ReturnSubmissionResult =
  | { ok: true; reviewedAt: string }
  | { ok: false; error: string; requiredRole?: string; suggestPersonaId?: string };

export async function returnSubmissionAction(input: unknown): Promise<ReturnSubmissionResult> {
  const a = ReturnSubmissionInput.parse(input);
  const persona = await currentPersona();
  const perm = can(persona, "returnSubmission");
  if (!perm.ok) {
    return {
      ok: false,
      error: perm.reason,
      requiredRole: perm.requiredRole,
      suggestPersonaId: perm.suggestPersonaId,
    };
  }

  return updateState((st): ReturnSubmissionResult => {
    const sub = st.submissions.find((s) => s.id === a.submissionId);
    if (!sub) return { ok: false, error: `Submission ${a.submissionId} not found.` };
    if (sub.status !== "pending") return { ok: false, error: `Only pending submissions can be returned (current status: ${sub.status}).` };
    sub.status = "returned";
    sub.returnComment = a.comment;
    sub.reviewerId = persona.id;
    sub.reviewerLabel = persona.label;
    sub.reviewedAt = new Date(demoNow(st)).toISOString();
    logActivity(
      st,
      "return",
      `${persona.label} returned submission ${sub.id} (Rev ${sub.revision}) to ${sub.submitterLabel}: "${a.comment}"`,
    );
    return { ok: true, reviewedAt: sub.reviewedAt };
  });
}
