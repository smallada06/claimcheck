import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import type { CheckResponse, ScopeResponse } from "@/lib/review/types";
import type { AuditRecord } from "@/lib/runtime/types";
import type { RiskKind } from "@/lib/generate/template";

export type Step = 1 | 2 | 3 | 4 | 5;

export interface GeneratorInfo {
  usedSourceIds: string[];
  notes: string[];
  injected: RiskKind | null;
  generator: "template" | "llm";
  /** `keyOf(campaign)` of the campaign this draft was generated for; another campaign is a new request, not a repeat. */
  campaignKey?: string;
}

export interface ReviewState {
  step: Step;
  campaign: Campaign;
  scenarioId: string | null;
  draft: EmailDraft;
  draftOrigin: "scenario" | "generated" | "pasted" | null;
  generator: GeneratorInfo | null;
  scope: ScopeResponse | null;
  scopeKey: string | null;
  check: CheckResponse | null;
  checkedKey: string | null;
  tickets: Record<string, { id: string; kind: "clarification" | "escalation" }>;
  timer: { startedAt: number | null; stoppedAt: number | null };
  reviewer: string;
  approval: { audit: AuditRecord; markdown: string; html: string } | null;
  /** `keyOf(campaign, draft)` when approved: an approval covers that exact text and campaign only. */
  approvedKey?: string | null;
  submissionId: string | null;
  /** The live-run marketer edit (data/live-edits.ts) was applied in this run, so it is not offered again after fixes. */
  liveEditApplied?: boolean;
}

/** Bumped when the saved review's shape changes (v2: authority and routing; v3: checked text + hash, next steps). */
export const STORAGE_KEY = "claimcheck.review.v3";

/** The last run's review, set aside when a new visit to Review starts a clean run, so it can still be resumed. */
export const PREVIOUS_KEY = "claimcheck.review.v3.previous";

/** Per-tab, one-shot: the next visit to Review continues the saved review instead of starting a new run. */
const RESUME_KEY = "claimcheck.review.resume";

/**
 * Call before navigating to Review when the trip continues the saved review (a hand-off from another page, or coming
 * back from the owner inbox or queue). Any other visit to Review starts a clean run.
 */
export function markResume(): void {
  try {
    sessionStorage.setItem(RESUME_KEY, "1");
  } catch {
    /* storage blocked: Review starts a clean run */
  }
}

/** Whether this visit should continue the saved review. Read-only, so it is safe in a state initializer. */
export function resumeRequested(): boolean {
  try {
    return sessionStorage.getItem(RESUME_KEY) === "1";
  } catch {
    return false;
  }
}

export function clearResume(): void {
  try {
    sessionStorage.removeItem(RESUME_KEY);
  } catch {
    /* ignore */
  }
}

export const emptyDraft: EmailDraft = { subject: "", preheader: "", body: "" };

/** A review worth offering to resume: it got past Step 1 or has a draft. */
export function hasProgress(s: Pick<ReviewState, "step" | "draft">): boolean {
  return s.step > 1 || Boolean(s.draft.subject.trim() || s.draft.body.trim());
}

export function keyOf(campaign: Campaign, draft?: EmailDraft): string {
  return JSON.stringify(draft ? { campaign, draft } : { campaign });
}

export function initialState(campaign: Campaign): ReviewState {
  return {
    step: 1,
    campaign,
    scenarioId: null,
    draft: emptyDraft,
    draftOrigin: null,
    generator: null,
    scope: null,
    scopeKey: null,
    check: null,
    checkedKey: null,
    tickets: {},
    timer: { startedAt: null, stoppedAt: null },
    reviewer: "Demo reviewer",
    approval: null,
    approvedKey: null,
    submissionId: null,
  };
}
