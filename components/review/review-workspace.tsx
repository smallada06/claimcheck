"use client";

import { refreshNavCounts } from "@/lib/nav-refresh";
import { useCallback, useEffect, useRef, useState, useTransition, type MouseEvent } from "react";
import type { Scenario } from "@/data/scenarios";
import { liveEditsFor } from "@/data/live-edits";
import type { Persona } from "@/data/personas";
import { can } from "@/lib/auth/permissions";
import { RolePrompt } from "@/components/auth/role-prompt";
import { Campaign as CampaignSchema, type Campaign, type EmailDraft } from "@/lib/domain/schemas";
import type { RiskKind } from "@/lib/generate/template";
import { applyFix } from "@/lib/review/apply-fix";
import { applyScenarioEdit, diffSegments } from "@/lib/review/staleness";
import {
  applyAllSafeFixesAction,
  approveAction,
  checkAction,
  createTicketAction,
  generateAction,
  requestAllFromOwnersAction,
  scopeAction,
  submitDraftAction,
  resubmitDraftAction,
  returnSubmissionAction,
} from "@/app/actions/review";
import type { AppliedFix, RemainingItem } from "@/lib/review/apply-all";
import type { SubmissionRecord } from "@/lib/runtime/types";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { formatDate } from "@/lib/dates";
import { ApproveStep } from "./approve-step";
import { CampaignStep } from "./campaign-step";
import { CampaignSummary } from "./campaign-summary";
import { CheckStep, ticketKey } from "./check-step";
import { DraftStep } from "./draft-step";
import { SourcesStep } from "./sources-step";
import { Stepper } from "./stepper";
import {
  clearResume,
  emptyDraft,
  hasProgress,
  initialState,
  keyOf,
  markResume,
  PREVIOUS_KEY,
  resumeRequested,
  STORAGE_KEY,
  type ReviewState,
  type Step,
} from "./state";

function readSaved(key: string): ReviewState | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const saved = JSON.parse(raw) as ReviewState;
    return CampaignSchema.safeParse(saved.campaign).success ? { ...initialState(saved.campaign), ...saved } : null;
  } catch {
    return null;
  }
}

/**
 * Each visit to Review starts a clean run, so last run's draft never shows up in a new one. A hand-off (see
 * `markResume`) continues the saved review instead. A clean start sets the saved review aside so Step 1 can offer it
 * back; an untouched one doesn't replace a review already set aside.
 */
function restore(): ReviewState | null {
  const saved = readSaved(STORAGE_KEY);
  // Back from a hand-off (owner inbox, queue…): the registry may have changed meanwhile, so the cached sources reload.
  if (resumeRequested()) return saved ? { ...saved, scopeKey: null } : null;
  if (saved && hasProgress(saved)) {
    try {
      localStorage.setItem(PREVIOUS_KEY, JSON.stringify(saved));
    } catch {
      /* storage blocked: nothing to resume later */
    }
  }
  return null;
}

function forgetPrevious() {
  try {
    localStorage.removeItem(PREVIOUS_KEY);
  } catch {
    /* ignore */
  }
}

export function ReviewWorkspace({
  scenarios,
  llm,
  persona,
  submission,
}: {
  scenarios: Scenario[];
  llm: boolean;
  persona?: Persona;
  submission?: SubmissionRecord;
}) {
  const [submissionRecord, setSubmissionRecord] = useState<SubmissionRecord | undefined>(submission);
  const [showRevisionDiff, setShowRevisionDiff] = useState(false);

  // Rendered client-only (see review-loader.tsx), so the saved review can be restored in the initializer.
  const [state, setState] = useState<ReviewState>(() =>
    submission
      ? {
          ...initialState(submission.campaign),
          draft: submission.draft,
          draftOrigin: "pasted",
          step: 4,
          submissionId: submission.id,
        }
      : restore() ?? initialState(scenarios[0].campaign),
  );
  // Whether this visit continues the saved review after a hand-off (read before the effect below clears the request).
  const [resumed] = useState(() => !submission && resumeRequested());
  // The review set aside by a clean start, offered back on Step 1 until this run gets going.
  const [previous, setPrevious] = useState<ReviewState | null>(() => (submission ? null : readSaved(PREVIOUS_KEY)));
  // The resume request is one-shot: clear it once this visit has used it (not in the initializer, which may run twice).
  useEffect(() => {
    if (!submission) clearResume();
  }, [submission]);
  const [busy, startTransition] = useTransition();
  const [busyWhat, setBusyWhat] = useState<null | "scope" | "generate" | "check" | "approve" | "submit" | "return">(null);
  const [error, setError] = useState<string | null>(null);
  // An override sent for co-sign covers one text: `key` is `keyOf(campaign, draft)` when it was sent.
  const [pendingOverride, setPendingOverride] = useState<{ requestId: string; message: string; key: string } | null>(null);
  const [modeNote, setModeNote] = useState<string | undefined>();
  const [appliedFixesResult, setAppliedFixesResult] = useState<{ applied: AppliedFix[]; remaining: RemainingItem[] } | null>(null);
  /**
   * Which run this is. Start over, a scenario and Resume each begin a new run; a server answer that arrives after that
   * (a slow model draft or check) belongs to the old run and is dropped, so it can never replace the new run's draft or
   * results. `latest` is the state as last rendered, for answers that must also match the campaign they were asked for.
   */
  const run = useRef(0);
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });
  // Persist the in-progress review (so you can visit the owner inbox and come back).
  useEffect(() => {
    if (submission) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* storage full or blocked: the review still works, it just won't persist */
    }
  }, [state, submission]);

  const patch = useCallback((p: Partial<ReviewState>) => setState((s) => ({ ...s, ...p })), []);

  const currentKey = keyOf(state.campaign, state.draft);
  const stale = Boolean(state.check) && state.checkedKey !== currentKey;
  // An approval and a co-sign request each cover the exact text (and campaign) they were made for; after an edit they
  // no longer apply to what is on screen. (A review saved before `approvedKey` existed keeps its approval.)
  const approval = state.approval && (state.approvedKey == null || state.approvedKey === currentKey) ? state.approval : null;
  const supersededAuditId = state.approval && !approval ? state.approval.audit.id : null;
  const currentPendingOverride = pendingOverride && pendingOverride.key === currentKey ? pendingOverride : null;

  // Can the signed-in persona work on this hotel? (A marketer works only on their own hotel; the server enforces the same
  // rule — this check just avoids calling it, and offers a one-click switch instead.)
  const hotelAccess = can(persona, "scope", { propertyId: state.campaign.propertyId });

  const loadScope = useCallback((campaign: Campaign) => {
    if (!can(persona, "scope", { propertyId: campaign.propertyId }).ok) return; // banner below offers the switch
    const r = run.current;
    setBusyWhat("scope");
    startTransition(async () => {
      try {
        const scope = await scopeAction(campaign);
        if (r !== run.current) return;
        setState((s) => ({ ...s, scope, scopeKey: keyOf(campaign) }));
      } catch {
        if (r !== run.current) return;
        setError("Couldn't load the sources for this hotel. Check who you're signed in as, then try again.");
      }
      setBusyWhat(null);
    });
  }, [persona]);

  /** Run the check and store its result; never throws (a failure shows the inline error). Callers own the busy state. */
  const checkNow = useCallback(async (campaign: Campaign, draft: EmailDraft) => {
    const r = run.current;
    try {
      const check = await checkAction({ campaign, draft });
      if (r !== run.current) return;
      setState((s) => ({ ...s, check, checkedKey: keyOf(campaign, draft) }));
    } catch {
      if (r !== run.current) return;
      setError("The check failed. Please try again.");
    }
  }, []);

  const runCheck = useCallback((campaign: Campaign, draft: EmailDraft) => {
    const r = run.current;
    setBusyWhat("check");
    setError(null);
    startTransition(async () => {
      await checkNow(campaign, draft);
      if (r === run.current) setBusyWhat(null);
    });
  }, [checkNow]);

  // After switching persona (the page refreshes with the new one), load the sources the previous persona couldn't.
  useEffect(() => {
    if (state.step >= 2 && hotelAccess.ok && state.scopeKey !== keyOf(state.campaign)) queueMicrotask(() => loadScope(state.campaign));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the persona (and so access) changes
  }, [persona?.id]);

  useEffect(() => {
    if (submission) queueMicrotask(() => runCheck(submission.campaign, submission.draft));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initialize this submission email once
  }, []);

  // Back from a hand-off (e.g. an owner approved a source in the inbox): results for the unchanged text are re-run so
  // they reflect the registry now. Results already stale stay as they are (the reviewer re-checks, F14), and an
  // approved review is left alone.
  useEffect(() => {
    if (!resumed) return;
    if (state.step === 2 && hotelAccess.ok) queueMicrotask(() => loadScope(state.campaign));
    if (state.check && !stale && !approval) queueMicrotask(() => runCheck(state.campaign, state.draft));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  // An approved email re-opened from the monitor (or a reload mid-review) can land on Step 4 with no results: check it.
  useEffect(() => {
    if (!submission && state.step === 4 && !state.check) queueMicrotask(() => runCheck(state.campaign, state.draft));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  const go = (step: Step) => {
    const s = state;
    if (busyWhat === "generate" && step !== s.step) return; // the new draft lands on Step 3
    setError(null);
    if (step === 2 && s.scopeKey !== keyOf(s.campaign)) loadScope(s.campaign);
    if (step === 4) {
      // Arriving from an earlier step checks the text as it now stands: the first time, and again whenever the draft or
      // campaign changed since the last check. Edits made on this step, and a return from approval, leave the results
      // stale until a re-check, so the reviewer sees what changed (F14).
      const changed = Boolean(s.check) && s.checkedKey !== keyOf(s.campaign, s.draft);
      if (!s.check || (changed && s.step < 4)) runCheck(s.campaign, s.draft);
      if (!s.timer.startedAt) patch({ timer: { startedAt: Date.now(), stoppedAt: null } });
    }
    patch({ step });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const reachable = (step: Step) => {
    if (busyWhat === "generate" && step !== state.step) return false;
    if (step === 1) return true;
    if (step === 2) return CampaignSchema.safeParse(state.campaign).success;
    if (step === 3) return Boolean(state.scope);
    if (step === 4) return Boolean(state.draft.subject.trim() || state.draft.body.trim());
    return Boolean(state.check);
  };

  /**
   * A new run (Start over, a scenario, a resumed review) also clears what lives outside the saved review: the last
   * Generate's mode note, the "applied safe fixes" summary, a co-sign request, the submission banner and any error.
   */
  const resetRunUi = () => {
    run.current += 1;
    setBusyWhat(null);
    setModeNote(undefined);
    setAppliedFixesResult(null);
    setPendingOverride(null);
    setSubmissionRecord(undefined);
    setShowRevisionDiff(false);
    setError(null);
  };

  const onScenario = (s: Scenario) => {
    resetRunUi();
    const fresh = initialState(s.campaign);
    setState({ ...fresh, reviewer: state.reviewer, scenarioId: s.id, draft: s.draft, draftOrigin: "scenario", step: 2 });
    loadScope(s.campaign);
    // The scenario cards sit low on Step 1; Step 2 starts at the top of the page, like every other step change.
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const onGenerate = (risk: RiskKind | null, regenerate: boolean) => {
    const campaign = state.campaign;
    const r = run.current;
    setBusyWhat("generate");
    startTransition(async () => {
      try {
        const g = await generateAction({ campaign, risk, useLlm: true, regenerate });
        // A draft for an earlier run, or for a campaign changed since, is not this review's draft.
        if (r !== run.current || keyOf(latest.current.campaign) !== keyOf(campaign)) {
          if (r === run.current) setBusyWhat(null);
          return;
        }
        setModeNote(g.modeNote);
        patch({
          draft: g.draft,
          draftOrigin: "generated",
          liveEditApplied: false,
          generator: { usedSourceIds: g.usedSourceIds, notes: g.notes, injected: g.injected, generator: g.generator, campaignKey: keyOf(campaign) },
        });
      } catch {
        if (r !== run.current) return;
        setError("Couldn't draft the email. Check who you're signed in as, then try again.");
      }
      setBusyWhat(null);
    });
  };

  const onApplyFix = (claimId: string) => {
    const s = state;
    const i = s.check?.claims.findIndex((c) => c.id === claimId) ?? -1;
    if (!s.check || i < 0) return;
    const next = applyFix(s.draft, s.check.claims[i], s.check.verdicts[i].fix);
    patch({ draft: next });
    runCheck(s.campaign, next);
  };

  const onApplyAllFixes = () => {
    const s = state;
    if (!s.check) return;
    const r = run.current;
    setBusyWhat("check");
    setError(null);
    startTransition(async () => {
      try {
        const res = await applyAllSafeFixesAction({ campaign: s.campaign, draft: s.draft });
        if (r !== run.current) return;
        setAppliedFixesResult({ applied: res.applied, remaining: res.remaining });
        patch({ draft: res.draft });
        // Re-check inside this same transition so "Checking…" stays on until the new results are in.
        await checkNow(s.campaign, res.draft);
      } catch {
        if (r !== run.current) return;
        setError("Couldn't apply all safe fixes. Please try again.");
      }
      if (r === run.current) setBusyWhat(null);
    });
  };

  const onRequestAllFromOwners = async (note: string) => {
    const s = state;
    if (!s.check) return;
    await requestAllFromOwnersAction({ campaign: s.campaign, draft: s.draft, note });
    refreshNavCounts();
  };

  /** From the send-window analysis: move only the send date (booking and stay stay as they are) and re-check. */
  const onMoveSendDate = (sendDate: string) => {
    const campaign = { ...state.campaign, sendDate };
    if (!CampaignSchema.safeParse(campaign).success) return;
    patch({ campaign });
    runCheck(campaign, state.draft);
  };

  const onTicket = (claimId: string, kind: "clarification" | "escalation", note: string) => {
    const s = state;
    const i = s.check?.claims.findIndex((c) => c.id === claimId) ?? -1;
    if (!s.check || i < 0) return;
    const c = s.check.claims[i];
    const v = s.check.verdicts[i];
    const r = run.current;
    startTransition(async () => {
      let t: Awaited<ReturnType<typeof createTicketAction>>;
      try {
        t = await createTicketAction({
        kind,
        campaign: s.campaign,
        claimText: c.text,
        claimType: c.claimType,
        result: v.result,
        reasonCode: v.reasonCode,
        explanation: v.explanation,
        sourceIds: v.matchedSourceIds,
        ownerId: v.ownerId,
        note,
        requestedBy: s.reviewer,
        });
        refreshNavCounts();
      } catch {
        if (r === run.current) setError("Couldn't send the request. Only the hotel's marketer or a brand reviewer can ask an owner.");
        return;
      }
      if (r !== run.current) return;
      setState((st) => ({ ...st, tickets: { ...st.tickets, [ticketKey(c, v.reasonCode)]: { id: t.id, kind } } }));
    });
  };

  const onApprove = (justification: string | null) => {
    const s = state;
    const r = run.current;
    setBusyWhat("approve");
    setError(null);
    startTransition(async () => {
      try {
        const res = await approveAction({
          campaign: s.campaign,
          draft: s.draft,
          reviewer: s.reviewer,
          overrideJustification: justification,
          startedAt: s.timer.startedAt,
          checkedHash: s.check?.textHash ?? null,
          checkedDigest: s.check?.resultDigest ?? null,
          submissionId: s.submissionId ?? undefined,
        });
        refreshNavCounts();
        if (r !== run.current) return;
        if (res.ok) {
          patch({ approval: res, approvedKey: keyOf(s.campaign, s.draft), timer: { startedAt: s.timer.startedAt, stoppedAt: Date.now() } });
          setSubmissionRecord((prev) =>
            prev ? { ...prev, status: "approved", reviewerLabel: res.audit.reviewer, reviewedAt: res.audit.approvedAt } : prev,
          );
          setPendingOverride(null);
        } else if (res.pending) {
          setPendingOverride({ requestId: res.requestId, message: res.error, key: keyOf(s.campaign, s.draft) });
        } else {
          setError(res.error);
        }
      } catch (err: unknown) {
        if (r !== run.current) return;
        setError(err instanceof Error ? err.message : "Approval was refused. Approval needs a brand reviewer.");
      }
      setBusyWhat(null);
    });
  };

  const onSubmitForReview = () => {
    const s = state;
    if (!s.check?.textHash) return;
    const r = run.current;
    setBusyWhat("submit");
    setError(null);
    startTransition(async () => {
      try {
        const res = await submitDraftAction({
          campaign: s.campaign,
          draft: s.draft,
          checkedHash: s.check!.textHash,
          checkedDigest: s.check!.resultDigest,
        });
        refreshNavCounts();
        if (r !== run.current) return;
        if (res.ok) {
          patch({ submissionId: res.submission.id });
          setSubmissionRecord(res.submission);
        } else {
          setError(res.error);
        }
      } catch (err: unknown) {
        if (r !== run.current) return;
        setError(err instanceof Error ? err.message : "Failed to submit for brand review.");
      }
      setBusyWhat(null);
    });
  };

  const onResubmit = () => {
    const s = state;
    if (!s.submissionId || !s.check?.textHash) return;
    const r = run.current;
    setBusyWhat("submit");
    setError(null);
    startTransition(async () => {
      try {
        const res = await resubmitDraftAction({
          submissionId: s.submissionId!,
          campaign: s.campaign,
          draft: s.draft,
          checkedHash: s.check!.textHash,
          checkedDigest: s.check!.resultDigest,
        });
        refreshNavCounts();
        if (r !== run.current) return;
        if (res.ok) {
          setSubmissionRecord(res.submission);
        } else {
          setError(res.error);
        }
      } catch (err: unknown) {
        if (r !== run.current) return;
        setError(err instanceof Error ? err.message : "Failed to resubmit revision.");
      }
      setBusyWhat(null);
    });
  };

  const onReturnSubmission = (comment: string) => {
    const s = state;
    if (!s.submissionId) return;
    const r = run.current;
    setBusyWhat("return");
    setError(null);
    startTransition(async () => {
      try {
        const res = await returnSubmissionAction({
          submissionId: s.submissionId!,
          comment,
        });
        refreshNavCounts();
        if (r !== run.current) return;
        if (res.ok) {
          setSubmissionRecord((prev) =>
            prev
              ? {
                  ...prev,
                  status: "returned",
                  returnComment: comment,
                  reviewerId: persona?.id,
                  reviewerLabel: persona?.label,
                  reviewedAt: res.reviewedAt,
                }
              : prev,
          );
        } else {
          setError(res.error);
        }
      } catch (err: unknown) {
        if (r !== run.current) return;
        setError(err instanceof Error ? err.message : "Failed to return submission.");
      }
      setBusyWhat(null);
    });
  };

  const onResumePrevious = () => {
    if (!previous) return;
    setState({ ...previous, reviewer: state.reviewer });
    setPrevious(null);
    forgetPrevious();
    resetRunUi();
  };

  // Leaving through the workspace's own links (owner inbox, queue) is a round trip: coming back continues this review.
  const onLinkClickCapture = (e: MouseEvent) => {
    if (submission) return;
    const a = (e.target as HTMLElement).closest("a");
    if (a && a.target !== "_blank" && a.origin === window.location.origin && a.pathname !== "/review") markResume();
  };

  const onNew = () => {
    setPrevious(null);
    forgetPrevious();
    setState({ ...initialState(state.campaign), reviewer: state.reviewer });
    resetRunUi();
  };

  const scenario = scenarios.find((x) => x.id === state.scenarioId);
  // A scenario's scripted edit, or, for a generated draft with no scenario, the hotel's live-run edit (once per run).
  const editChoices = scenario ? (scenario.edit ? [scenario.edit] : []) : state.draftOrigin === "generated" && !state.liveEditApplied ? liveEditsFor(state.campaign.propertyId) : [];
  const editToOffer = state.check && !stale ? editChoices.find((e) => applyScenarioEdit(state.draft, e) !== state.draft) : undefined;
  const scenarioEdit = editToOffer
    ? { label: editToOffer.label, onApply: () => patch({ draft: applyScenarioEdit(state.draft, editToOffer), ...(scenario ? {} : { liveEditApplied: true }) }) }
    : null;

  const offerResume = previous && state.step === 1 && !hasProgress(state);

  // Moving between steps slides the new panel in from the side you are heading to; the first panel just appears.
  const [shownStep, setShownStep] = useState(state.step);
  const [stepMotion, setStepMotion] = useState<"forward" | "back" | null>(null);
  if (shownStep !== state.step) {
    setStepMotion(state.step > shownStep ? "forward" : "back");
    setShownStep(state.step);
  }

  return (
    <div onClickCapture={onLinkClickCapture}>
      {/* The page band holds what stays put through the five steps: the title, the campaign and the progress rail. */}
      <div className="page-band mb-8 pb-5! sm:pb-6!">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            {/* Smaller than PageHeader's title: the workspace is dense, and the navigation already says where you are. */}
            <h1 className="font-display text-[1.625rem] leading-tight text-ink sm:text-[2rem]">Check a promotional email before it goes out</h1>
            {state.step > 1 && (
              <div className="mt-3">
                <CampaignSummary campaign={state.campaign} />
              </div>
            )}
          </div>
          {state.step > 1 && (
            // The ghost button's padding is pulled back so its text lines up with the content's right edge.
            <Button variant="ghost" size="sm" onClick={onNew} className="ml-auto -mr-3 not-disabled:hover:bg-paper">
              Start over
            </Button>
          )}
        </div>
        <Stepper step={state.step} reachable={reachable} onGo={go} />
      </div>

      {!hotelAccess.ok && (
        <RolePrompt
          className="mb-6 rounded-lg bg-clarify-soft px-4 py-3 text-sm ring-1 ring-clarify-line ring-inset"
          message={`${hotelAccess.reason} Marketers work on their own hotel's emails only.`}
          suggestPersonaId={hotelAccess.suggestPersonaId}
        />
      )}

      {submissionRecord && (
        <div className="mb-6 space-y-2">
          {submissionRecord.status === "returned" && (
            <div className="rounded-lg bg-clarify-soft px-4 py-3 text-sm ring-1 ring-clarify-line ring-inset">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-clarify">
                    Revision requested by {submissionRecord.reviewerLabel ?? "Brand reviewer"} on{" "}
                    {submissionRecord.reviewedAt ? formatDate(submissionRecord.reviewedAt) : "review"}:
                  </p>
                  <p className="mt-1 leading-6 text-ink">&ldquo;{submissionRecord.returnComment}&rdquo;</p>
                </div>
                <Badge tone="clarify">Rev {submissionRecord.revision} Returned</Badge>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-clarify-line pt-3">
                <button
                  type="button"
                  onClick={() => setShowRevisionDiff(!showRevisionDiff)}
                  className="text-sm font-semibold text-accent hover:underline max-sm:min-h-10"
                >
                  {showRevisionDiff ? "Hide revision diff" : "Compare current edit with previous revision"}
                </button>
                <span className="flex-1" />
                {persona?.kind === "marketer" && persona.propertyIds?.includes(state.campaign.propertyId) && (
                  <Button
                    size="sm"
                    onClick={onResubmit}
                    disabled={stale || busyWhat === "submit"}
                  >
                    {busyWhat === "submit" ? "Resubmitting…" : `Resubmit revision (Rev ${submissionRecord.revision + 1})`}
                  </Button>
                )}
              </div>
              {showRevisionDiff && submissionRecord.history.length > 0 && (
                <div className="mt-3 rounded-lg bg-paper px-4 py-3 text-sm leading-6 ring-1 ring-line ring-inset">
                  <p className="mb-1 font-label text-xs text-ink-soft">Body word diff (Rev 1 vs current text):</p>
                  {diffSegments(submissionRecord.history[0].draft.body, state.draft.body).map((s, idx) => {
                    if (s.op === "added") {
                      return (
                        <span key={idx} className="bg-pass-soft text-pass font-medium px-0.5 rounded">
                          {s.text}
                        </span>
                      );
                    }
                    if (s.op === "removed") {
                      return (
                        <span key={idx} className="bg-escalate-soft text-escalate line-through px-0.5 rounded">
                          {s.text}
                        </span>
                      );
                    }
                    return <span key={idx}>{s.text}</span>;
                  })}
                </div>
              )}
            </div>
          )}

          {submissionRecord.status === "pending" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-canvas px-4 py-3 text-sm text-ink ring-1 ring-line ring-inset">
              <div>
                <strong>Franchise submission Rev {submissionRecord.revision} (Pending)</strong> submitted by{" "}
                {submissionRecord.submitterLabel} on {formatDate(submissionRecord.submittedAt)}.
              </div>
              <div className="flex items-center gap-2">
                <ButtonLink href="/queue" variant="ghost" size="sm">
                  View in queue
                </ButtonLink>
                <Badge tone="clarify">Awaiting Brand Approval</Badge>
              </div>
            </div>
          )}

          {submissionRecord.status === "approved" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-pass-soft px-4 py-3 text-sm text-ink ring-1 ring-pass-line ring-inset">
              <span>
                <strong className="font-semibold text-pass">Approved for send</strong> by {submissionRecord.reviewerLabel ?? "Brand reviewer"} on{" "}
                {submissionRecord.reviewedAt ? formatDate(submissionRecord.reviewedAt) : "review"}.
              </span>
              <ButtonLink href="/queue" variant="ghost" size="sm">
                View in queue
              </ButtonLink>
            </div>
          )}
        </div>
      )}


      <div aria-live="polite" className={busy ? "opacity-[0.98]" : undefined}>
        {previous && offerResume && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-canvas px-4 py-3 text-sm text-ink-soft ring-1 ring-line ring-inset">
            <span className="min-w-0">
              This is a new review. Your last one
              {previous.draft.subject.trim() ? (
                <>
                  {" "}
                  (<span className="text-ink">&ldquo;{previous.draft.subject.trim()}&rdquo;</span>)
                </>
              ) : null}{" "}
              is saved at step {previous.step}.
            </span>
            <Button variant="ghost" size="sm" onClick={onResumePrevious} className="-my-1">
              Resume last review
            </Button>
          </div>
        )}
        <div key={state.step} data-step-motion={stepMotion ?? undefined}>
        {state.step === 1 && (
          <CampaignStep
            campaign={state.campaign}
            scenarios={scenarios}
            activeScenario={state.scenarioId}
            persona={persona}
            onChange={(campaign) => patch({ campaign, scenarioId: null })}
            onScenario={onScenario}
            onNext={() => go(2)}
          />
        )}
        {state.step === 2 && <SourcesStep scope={state.scopeKey === keyOf(state.campaign) ? state.scope : null} loading={busyWhat === "scope"} onBack={() => go(1)} onNext={() => go(3)} />}
        {state.step === 3 && (
          <DraftStep
            campaign={state.campaign}
            draft={state.draft}
            origin={state.draftOrigin}
            generator={state.generator}
            generating={busyWhat === "generate"}
            llm={llm}
            modeNote={state.draftOrigin === "generated" ? modeNote : undefined}
            onDraft={(draft) => patch({ draft })}
            onGenerate={onGenerate}
            onPasteMode={() => {
              if (state.draftOrigin !== "pasted") patch({ draft: emptyDraft, draftOrigin: "pasted", generator: null });
            }}
            onBack={() => go(2)}
            onNext={() => go(4)}
          />
        )}
        {state.step === 4 && (
          <CheckStep
            campaign={state.campaign}
            draft={state.draft}
            check={state.check}
            stale={stale}
            checking={busyWhat === "check"}
            tickets={state.tickets}
            scenarioEdit={scenarioEdit}
            onRecheck={() => runCheck(state.campaign, state.draft)}
            onApplyFix={onApplyFix}
            onApplyAllFixes={onApplyAllFixes}
            appliedFixesResult={appliedFixesResult}
            onDismissAppliedFixes={() => setAppliedFixesResult(null)}
            onRequestAllFromOwners={onRequestAllFromOwners}
            onTicket={onTicket}
            onMoveSendDate={onMoveSendDate}
            onSelectAudienceSegment={(audienceSegment) => patch({ campaign: { ...state.campaign, audienceSegment } })}
            onBack={() => go(3)}
            onNext={() => go(5)}
          />
        )}
        {state.step === 5 && (
          <ApproveStep
            check={state.check}
            stale={stale}
            reviewer={state.reviewer}
            approval={approval}
            supersededAuditId={supersededAuditId}
            approving={busyWhat === "approve"}
            error={error}
            pendingOverride={currentPendingOverride}
            persona={persona}
            submission={submissionRecord}
            submitting={busyWhat === "submit"}
            onSubmitForReview={onSubmitForReview}
            onResubmit={onResubmit}
            onReturnSubmission={onReturnSubmission}
            onReviewer={(reviewer) => patch({ reviewer })}
            onApprove={onApprove}
            onBack={() => go(4)}
            onNew={onNew}
          />
        )}
        </div>
        {error && state.step !== 5 && (
          <p className="mt-4 rounded-lg bg-escalate-soft px-4 py-3 text-sm text-escalate ring-1 ring-escalate-line ring-inset" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
