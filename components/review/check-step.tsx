"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AudienceSegment, Campaign, EmailDraft, Verdict } from "@/lib/domain/schemas";
import type { CheckResponse } from "@/lib/review/types";
import type { AudienceSweepResult } from "@/lib/review/audiences";
import type { AppliedFix, RemainingItem } from "@/lib/review/apply-all";
import { properties } from "@/data/properties";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { cn } from "@/lib/cn";
import { ClaimCard } from "./claim-card";
import { brandFidelity, VOICE_FLOOR } from "@/lib/voice/fidelity";
import { DiffPreview, EmailPreview } from "./email-preview";
import { VerdictCounts } from "./verdict-counts";
import { claimSentenceScope, coverageForCampaign, notExaminedRanges, passScopeNote } from "@/lib/review/coverage";
import { SendWindowPanel } from "./send-window";
import { markResume, type ReviewState } from "./state";

type Filter = "attention" | "all" | "pass";

export function ticketKey(c: { text: string; part: string }, reason: string) {
  return `${c.part}|${c.text}|${reason}`;
}

export function CheckStep({
  campaign,
  draft,
  check,
  stale,
  checking,
  tickets,
  scenarioEdit,
  onRecheck,
  onApplyFix,
  onApplyAllFixes,
  appliedFixesResult,
  onDismissAppliedFixes,
  onRequestAllFromOwners,
  onTicket,
  onMoveSendDate,
  onSelectAudienceSegment,
  onBack,
  onNext,
}: {
  campaign: Campaign;
  draft: EmailDraft;
  check: CheckResponse | null;
  stale: boolean;
  checking: boolean;
  tickets: ReviewState["tickets"];
  /** Demo only: apply the scenario's scripted marketer edit after a check. */
  scenarioEdit: { label: string; onApply: () => void } | null;
  onRecheck: () => void;
  onApplyFix: (claimId: string) => void;
  onApplyAllFixes?: () => void;
  appliedFixesResult?: { applied: AppliedFix[]; remaining: RemainingItem[] } | null;
  onDismissAppliedFixes?: () => void;
  onRequestAllFromOwners?: (note: string) => Promise<void>;
  onTicket: (claimId: string, kind: "clarification" | "escalation", note: string) => void;
  /** Move the campaign's send date (from the send-window analysis) and re-check. */
  onMoveSendDate: (sendDate: string) => void;
  /** Select an audience segment from the audience sweep card (marks check stale). */
  onSelectAudienceSegment?: (segment: AudienceSegment) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const router = useRouter();
  const [focused, setFocused] = useState<string | null>(null);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [batchNote, setBatchNote] = useState("");
  const [submittingBatch, setSubmittingBatch] = useState(false);
  const [batchSuccess, setBatchSuccess] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const batchTriggerRef = useRef<HTMLButtonElement>(null);
  const batchDialogRef = useRef<HTMLDivElement>(null);
  const batchNoteRef = useRef<HTMLTextAreaElement>(null);

  // Focus the note when the dialog opens; give focus back to the trigger when it closes.
  const batchWasOpen = useRef(false);
  useEffect(() => {
    if (showBatchModal) {
      batchWasOpen.current = true;
      batchNoteRef.current?.focus();
    } else if (batchWasOpen.current) {
      batchWasOpen.current = false;
      batchTriggerRef.current?.focus();
    }
  }, [showBatchModal]);

  const closeBatchModal = () => {
    if (!submittingBatch) setShowBatchModal(false);
  };

  const onBatchDialogKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeBatchModal();
      return;
    }
    if (e.key !== "Tab" || !batchDialogRef.current) return;
    const focusable = [
      ...batchDialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled]), textarea:not([disabled]), a[href], input:not([disabled])"),
    ];
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !batchDialogRef.current.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !batchDialogRef.current.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };

  const safeFixCount = useMemo(() => {
    if (!check) return 0;
    return check.claims.reduce((acc, c, idx) => {
      const v = check.verdicts[idx];
      if (v && v.result !== "PASS" && (v.fix.kind === "replace" || (v.fix.kind === "replace_sentence" && !v.fix.fallback))) {
        return acc + 1;
      }
      return acc;
    }, 0);
  }, [check]);

  const ownersBreakdown = useMemo(() => {
    if (!check) return [];
    const map = new Map<string, { ownerId: string; role: string; team: string; hasEscalation: boolean; items: { text: string; result: Verdict }[] }>();
    for (let i = 0; i < check.claims.length; i++) {
      const c = check.claims[i];
      const v = check.verdicts[i];
      if (!v || v.result === "PASS") continue;
      const owner = check.owners[v.ownerId] ?? { id: v.ownerId, role: v.ownerId, team: "" };
      const current = map.get(v.ownerId) ?? {
        ownerId: v.ownerId,
        role: owner.role,
        team: owner.team ?? "",
        hasEscalation: false,
        items: [],
      };
      if (v.result === "ESCALATE") current.hasEscalation = true;
      current.items.push({ text: c.text, result: v.result });
      map.set(v.ownerId, current);
    }
    return [...map.values()];
  }, [check]);

  const handleBatchRequestSubmit = async () => {
    if (!onRequestAllFromOwners) return;
    setSubmittingBatch(true);
    setBatchError(null);
    try {
      await onRequestAllFromOwners(batchNote);
      setBatchSuccess(true);
      markResume();
      router.push("/inbox");
    } catch {
      setBatchError("Couldn't create requests. Please verify your permissions.");
      setSubmittingBatch(false);
    }
  };

  const counts = useMemo(() => {
    const c: Record<Verdict, number> = { PASS: 0, CLARIFY: 0, ESCALATE: 0 };
    check?.verdicts.forEach((v) => (c[v.result] += 1));
    return c;
  }, [check]);
  const attention = counts.CLARIFY + counts.ESCALATE;
  // Coverage of the checked text: sentences in which no claim was found were never examined (computed, not stored, so
  // checks restored from browser storage get it too).
  const coverage = useMemo(() => (check ? coverageForCampaign(check.draft, check.claims, check.campaign) : null), [check]);
  const [highlightUnexamined, setHighlightUnexamined] = useState(true);
  const [chosen, setFilter] = useState<Filter>("attention");
  const filter: Filter = chosen === "attention" && !attention ? "all" : chosen;

  if (!check) {
    return checking ? (
      <CheckingSheet campaign={campaign} draft={draft} />
    ) : (
      <EmptyState title="Not checked yet" action={<Button onClick={onRecheck}>Run the check</Button>} />
    );
  }

  const verdictById = new Map(check.verdicts.map((v) => [v.claimId, v]));
  // Checks returned before email-level checks existed (restored from browser storage) have none.
  const emailChecks = check.emailChecks ?? [];
  const missingElements = emailChecks.filter((c) => c.status === "fail");
  const order: Record<Verdict, number> = { ESCALATE: 0, CLARIFY: 1, PASS: 2 };
  const rows = check.claims
    .map((c) => ({ claim: c, verdict: verdictById.get(c.id)! }))
    .filter((r) => (filter === "all" ? true : filter === "pass" ? r.verdict.result === "PASS" : r.verdict.result !== "PASS"))
    .sort((a, b) => order[a.verdict.result] - order[b.verdict.result]);
  const propertyName = properties.find((p) => p.id === campaign.propertyId)?.name ?? "";

  const focus = (id: string, from: "mark" | "card") => {
    setFocused(id);
    const v = verdictById.get(id);
    if (v && filter !== "all" && (filter === "pass") !== (v.result === "PASS")) setFilter("all");
    requestAnimationFrame(() =>
      document.getElementById(from === "mark" ? `card-${id}` : `mark-${id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
    );
  };

  return (
    <div className="space-y-6">
      <div className="z-20 rounded-xl border border-line-strong bg-paper xl:sticky xl:top-14">
        {stale && (
          <div className="mx-5 mt-4 flex flex-wrap items-center gap-3 rounded-lg bg-clarify-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-clarify-line ring-inset" role="status">
            <span className="min-w-0 flex-1">
              <strong className="font-semibold text-clarify">Stale: re-check needed.</strong> The draft or campaign changed. The results below describe the previous version; approval stays locked until you re-check.
            </span>
            <Button size="sm" onClick={onRecheck} disabled={checking} busy={checking}>
              {checking ? "Checking…" : "Re-check now"}
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4 lg:flex-nowrap">
          <div className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 sm:w-auto sm:shrink-0" aria-label="Verdict summary">
            {stale && <Badge tone="clarify">Previous check</Badge>}
            <VerdictCounts counts={counts} muted={stale} />
            {coverage && <NotExaminedCount count={coverage.totals.notExamined} muted={stale} />}
          </div>
          <div className="w-full min-w-0 sm:w-auto">
            <FidelityControl
              fidelity={brandFidelity(check.verdicts, check.voice.overall, missingElements.length)}
              voice={check.voice}
              stale={stale}
            />
          </div>
          <span className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto sm:shrink-0" title={modeTitle(check)}>
            <span className="font-label text-xs text-ink-soft">{modeLabel(check)}</span>
          </span>
        </div>
        {/* The panel's foot: a tinted strip with the actions, and the notes that answer them. */}
        <div className="space-y-3 rounded-b-xl border-t border-line-strong bg-canvas px-5 py-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
          {safeFixCount > 0 && onApplyAllFixes && (
            <Button size="sm" variant="secondary" onClick={onApplyAllFixes} disabled={checking}>
              Apply all safe fixes ({safeFixCount})
            </Button>
          )}
          {attention > 0 && onRequestAllFromOwners && (
            <Button ref={batchTriggerRef} size="sm" variant="secondary" onClick={() => setShowBatchModal(true)} disabled={checking || stale}>
              Request all from owners
            </Button>
          )}
          {!stale && <Button size="sm" variant="secondary" onClick={onRecheck} disabled={checking} busy={checking}>
            {checking ? "Checking…" : "Re-check"}
          </Button>}
          </div>
          {/* The step's navigation, together: back to the draft, on to approval. */}
          <div className="flex items-center gap-2 sm:ml-auto sm:shrink-0">
            <Button variant="ghost" size="sm" onClick={onBack} className="max-sm:flex-1 not-disabled:hover:bg-paper">
              Edit draft
            </Button>
            <Button size="sm" onClick={onNext} className="max-sm:flex-1">
              Continue to approval
            </Button>
          </div>
        </div>
        {appliedFixesResult && (
          <div className="space-y-2 rounded-lg bg-paper px-4 py-3 text-sm leading-6 text-ink ring-1 ring-line ring-inset" role="status">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-ink">
                Applied safe {appliedFixesResult.applied.length === 1 ? "fix" : "fixes"} ({appliedFixesResult.applied.length}):
              </strong>
              {onDismissAppliedFixes && (
                <button
                  type="button"
                  onClick={onDismissAppliedFixes}
                  className="text-sm text-ink-soft underline hover:text-ink max-sm:min-h-10"
                >
                  Dismiss
                </button>
              )}
            </div>
            {appliedFixesResult.applied.length > 0 && (
              <ul className="list-disc space-y-1 pl-4 text-ink-soft">
                {appliedFixesResult.applied.map((a, idx) => (
                  <li key={idx}>
                    <span className="font-semibold text-ink">{a.part}:</span> &ldquo;{a.before}&rdquo; &rarr; &ldquo;{a.after}&rdquo; ({a.description})
                  </li>
                ))}
              </ul>
            )}
            {appliedFixesResult.remaining.length > 0 ? (
              <div className="mt-2 pt-2 border-t border-line">
                <strong className="text-ink">
                  Remaining ({appliedFixesResult.remaining.length}) needing human review:
                </strong>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-ink-soft">
                  {appliedFixesResult.remaining.map((r, idx) => (
                    <li key={idx}>
                      <span className="font-semibold text-ink">&ldquo;{r.claimText}&rdquo;</span> ({r.result}): {r.why}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="font-semibold text-pass">All safe fixes applied. No remaining issues.</p>
            )}
          </div>
        )}
        {/* Portalled to <body>: the sticky toolbar's backdrop-blur would otherwise trap this fixed overlay inside it. */}
        {showBatchModal && createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeBatchModal();
            }}
          >
            <div
              ref={batchDialogRef}
              className="w-full max-w-lg space-y-4 rounded-xl border border-line-strong bg-paper p-5 shadow-xl"
              role="dialog"
              aria-modal="true"
              aria-labelledby="batch-req-title"
              onKeyDown={onBatchDialogKeyDown}
            >
              <div className="flex items-center justify-between">
                <h3 id="batch-req-title" className="font-heading text-lg text-ink">
                  Request all from owners
                </h3>
                <button
                  type="button"
                  onClick={closeBatchModal}
                  disabled={submittingBatch}
                  className="-mr-2 flex size-10 items-center justify-center rounded text-lg leading-none text-muted hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  aria-label="Close"
                >
                  &times;
                </button>
              </div>

              <p className="text-sm leading-6 text-ink-soft">
                Non-PASS claims are grouped by owner. Below is the breakdown of owners and how many items will be requested:
              </p>

              {/* Ruled rows, not a box: the dialog is the panel. */}
              <div>
                <ul className="divide-y divide-line border-y border-line-strong text-sm">
                  {ownersBreakdown.map((ob) => (
                    <li key={ob.ownerId} className="flex items-center justify-between gap-3 py-2.5">
                      <div>
                        <span className="font-semibold text-ink">{ob.role}</span>
                        {ob.team && <span className="ml-1.5 text-ink-soft">({ob.team})</span>}
                      </div>
                      <Badge tone={ob.hasEscalation ? "escalate" : "clarify"}>
                        {ob.items.length} {ob.items.length === 1 ? "item" : "items"}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <label htmlFor="batch-req-note" className="mb-1.5 block font-label text-[0.8125rem] text-ink-soft">
                  Optional note to owners:
                </label>
                <textarea
                  id="batch-req-note"
                  ref={batchNoteRef}
                  rows={2}
                  value={batchNote}
                  onChange={(e) => setBatchNote(e.target.value)}
                  placeholder="e.g., Please review and clarify these items before send date."
                  className="w-full rounded-md border border-control bg-paper px-3 py-2 text-sm focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
                />
              </div>

              {batchError && <p className="text-sm text-escalate">{batchError}</p>}

              {batchSuccess ? (
                <div className="flex items-center justify-between rounded-lg bg-pass-soft px-4 py-3 text-sm text-ink ring-1 ring-pass-line ring-inset">
                  <span className="font-semibold text-pass">Tickets created successfully!</span>
                  <Link href="/inbox" className="ml-2 font-semibold text-accent underline">
                    Go to Owner inbox &rarr;
                  </Link>
                </div>
              ) : (
                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    type="button"
                    onClick={closeBatchModal}
                    disabled={submittingBatch}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    type="button"
                    onClick={handleBatchRequestSubmit}
                    disabled={submittingBatch || ownersBreakdown.length === 0}
                  >
                    {submittingBatch ? "Creating requests…" : "Send to owners & open inbox"}
                  </Button>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
        {scenarioEdit && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-paper px-4 py-3 text-sm leading-6 text-ink ring-1 ring-line ring-inset">
            <span>Demo: the marketer {scenarioEdit.label} after this check.</span>
            <Button size="sm" variant="secondary" onClick={scenarioEdit.onApply}>
              Simulate the edit
            </Button>
          </div>
        )}
        {check.modeNote && <p className="text-sm leading-6 text-clarify">{check.modeNote}</p>}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-6 lg:col-span-7">
          {stale ? (
            <DiffPreview checked={check.draft} current={draft} propertyName={propertyName} />
          ) : (
            <>
              {coverage && <CoverageLine totals={coverage.totals} aiRead={aiReadCount(coverage, check)} on={highlightUnexamined} onToggle={() => setHighlightUnexamined((v) => !v)} />}
              <EmailPreview
                draft={draft}
                claims={check.claims}
                verdicts={verdictById}
                focusedId={focused}
                onFocus={(id) => focus(id, "mark")}
                propertyName={propertyName}
                unexamined={
                  coverage && highlightUnexamined
                    ? { subject: notExaminedRanges(coverage, "subject"), preheader: notExaminedRanges(coverage, "preheader"), body: notExaminedRanges(coverage, "body") }
                    : undefined
                }
              />
            </>
          )}
          <p className="max-w-[70ch] text-[0.8125rem] leading-6 text-ink-soft">
            {stale
              ? "Highlighted text was added or changed after the last check; struck-through text was removed. Re-check to verify the new text."
              : "Click any highlight to see its claim card. Claims are re-extracted from this final text and verified from scratch — generator tags are never trusted. The verifier is deterministic in every mode."}{" "}
            Last checked draft fingerprint <code className="text-xs">{check.textHash.slice(0, 12)}…</code>
          </p>
          {check.audiences && (
            <AudienceSweepCard
              audiences={check.audiences}
              currentSegment={campaign.audienceSegment}
              stale={stale}
              onSelectSegment={onSelectAudienceSegment}
            />
          )}
          {emailChecks.length > 0 && <EmailChecksPanel checks={emailChecks} owners={check.owners} stale={stale} />}
          {check.sendWindow && <SendWindowPanel report={check.sendWindow} campaign={check.campaign} stale={stale} busy={checking} onMove={onMoveSendDate} />}
        </div>

        <section aria-labelledby="claims-h" className="min-w-0 lg:col-span-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="claims-h" className="font-heading text-lg text-ink">
              Claims ({check.claims.length})
            </h2>
            <div role="tablist" aria-label="Filter claims" className="flex flex-wrap gap-1 text-xs">
              {(
                [
                  ["attention", `Needs attention (${attention})`],
                  ["all", "All"],
                  ["pass", `Pass (${counts.PASS})`],
                ] as Array<[Filter, string]>
              ).map(([f, l]) => (
                <button
                  key={f}
                  role="tab"
                  type="button"
                  aria-selected={filter === f}
                  onClick={() => setFilter(f)}
                  className={cn("rounded-full border px-3 py-1 text-[0.8125rem] max-sm:min-h-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent", filter === f ? "border-accent bg-accent-soft text-accent" : "border-line-strong text-ink-soft hover:bg-canvas")}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
          {rows.length === 0 ? (
            <EmptyState title={filter === "attention" ? "Nothing needs attention" : "No claims in this view"}>
              {filter === "attention" ? "Every claim has a current, approved, in-scope source." : check.claims.length === 0 ? "No prices, fees, offers, perks or hotel facts were found." : null}
            </EmptyState>
          ) : (
            <ClaimsScroller resetKey={`${check.checkedAt}|${filter}`}>
            <ul className="space-y-2" aria-label={stale ? "Claims from the last check (stale)" : "Claims"}>
              {rows.map(({ claim, verdict }, i) => (
                <ClaimCard
                  key={`${claim.id}-${check.checkedAt}`}
                  order={i}
                  claim={claim}
                  verdict={verdict}
                  sources={check.sources}
                  owner={check.owners[verdict.ownerId]}
                  focused={focused === claim.id}
                  ticket={tickets[ticketKey(claim, verdict.reasonCode)]}
                  stale={stale}
                  busy={checking || stale}
                  onFocus={() => focus(claim.id, "card")}
                  onApplyFix={() => onApplyFix(claim.id)}
                  onTicket={(kind, note) => onTicket(claim.id, kind, note)}
                  passScope={verdict.result === "PASS" && coverage ? passScopeFor(claim, verdict, check, coverage) : undefined}
                />
              ))}
            </ul>
            </ClaimsScroller>
          )}
        </section>
      </div>
    </div>
  );
}

type CoverageData = ReturnType<typeof coverageForCampaign>;

/**
 * The first check of a draft, while it runs: the email already sits where its results will appear, read under a moving
 * rule, so the page does not jump when the verdicts land. In LLM mode this wait is several seconds.
 */
function CheckingSheet({ campaign, draft }: { campaign: Campaign; draft: EmailDraft }) {
  const propertyName = properties.find((p) => p.id === campaign.propertyId)?.name ?? "";
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="rounded-xl border border-line-strong bg-paper">
        <p role="status" className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-4 text-sm leading-6 text-ink-soft">
          <span className="flex items-center gap-2 font-heading text-base text-ink">
            <span aria-hidden className="busy-mark text-accent" />
            Checking every claim…
          </span>
          <span>Extracting prices, fees, offers, perks and hotel facts, then verifying each against the authority registry.</span>
        </p>
      </div>
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="reading-rule min-w-0 lg:col-span-7">
          <EmailPreview draft={draft} claims={[]} verdicts={new Map()} focusedId={null} onFocus={() => {}} propertyName={propertyName} />
        </div>
        <div aria-hidden className="min-w-0 space-y-2 lg:col-span-5">
          <div className="mb-3 h-7 w-28 rounded-sm bg-line/70" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-3 rounded-xl border border-line bg-paper px-5 py-4">
              <div className="flex gap-2">
                <div className="h-4 w-16 rounded-[3px] bg-line/80" />
                <div className="h-4 w-24 rounded-sm bg-line/50" />
              </div>
              <div className="h-5 w-3/5 rounded-sm bg-line/60" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function passScopeFor(claim: CheckResponse["claims"][number], verdict: CheckResponse["verdicts"][number], check: CheckResponse, coverage: CoverageData) {
  const scope = claimSentenceScope(claim, check.claims, coverage);
  const title = verdict.matchedSourceIds.map((id) => check.sources[id]?.title).find(Boolean);
  return { note: passScopeNote(claim.text, title, scope), gap: scope.uncheckedWording };
}

/**
 * The fourth count beside the verdicts: sentences (not claims) in which no claim was found. Neutral ink and a dotted
 * rule like the email's own treatment, so it reads as information, never as a verdict or an alarm.
 */
function NotExaminedCount({ count, muted }: { count: number; muted: boolean }) {
  return (
    <span
      data-testid="not-examined-count"
      className="inline-flex items-baseline gap-1.5 border-l border-line pl-3"
      title="Sentences in which no claim was found, so ClaimCheck did not examine them"
    >
      <span className={cn("font-display text-[1.375rem] leading-none tabular-nums", count && !muted ? "text-ink-soft" : "text-muted")}>{count}</span>{" "}
      <span className="font-label text-xs text-muted underline decoration-control decoration-dotted underline-offset-4">not examined</span>
    </span>
  );
}

function modeLabel(check: CheckResponse): string {
  if (check.mode !== "llm") return "Rules";
  return check.sentencePass?.ok ? "LLM + sentence pass + rules" : "LLM + rules";
}

function modeTitle(check: CheckResponse): string {
  if (check.mode !== "llm") return "Sample-data mode: rule-based extraction; the verifier is deterministic in every mode";
  const passes = check.sentencePass?.ok ? "LLM extraction, an AI reading of every sentence, and rules" : "LLM extraction and rules";
  return `${passes} (${check.llmClaims} LLM-found claims); the verifier is deterministic`;
}

/**
 * Of the not-examined sentences, how many the AI sentence pass read and judged to carry no checkable fact, counting
 * questions with no figure, which the pass never turns into claims (0 in
 * rules-only mode, when the pass failed, and on checks saved before it existed).
 */
function aiReadCount(coverage: CoverageData, check: CheckResponse): number {
  const pass = check.sentencePass;
  if (!pass?.ok) return 0;
  return (["subject", "preheader", "body"] as const).reduce(
    (n, part) =>
      n + coverage.parts[part].filter((s) => s.status === "not_examined" && pass.notCheckable.some((r) => r.part === part && r.start === s.start && r.end === s.end)).length,
    0,
  );
}

/** The line above the email: how many sentences were not examined, and the switch for their treatment. */
function CoverageLine({ totals, aiRead, on, onToggle }: { totals: CoverageData["totals"]; aiRead: number; on: boolean; onToggle: () => void }) {
  const n = totals.notExamined;
  const unread = n - aiRead;
  const m = totals.sentences;
  const aiText = `${aiRead} of ${m} ${aiRead === 1 ? "sentence carries" : "sentences carry"} no checkable fact (a question with no figure, or according to the AI reading) and ${aiRead === 1 ? "was" : "were"} not checked against sources.`;
  const unreadText = `${unread} of ${m} ${m === 1 ? "sentence was" : "sentences were"} not examined — no claim was found in ${unread === 1 ? "it" : "them"}. Read ${unread === 1 ? "it" : "these"} yourself.`;
  return (
    <div data-testid="coverage-line" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-ink-soft">
      <p className="max-w-[60ch] leading-6">
        {n === 0 ? "Every sentence contains at least one checked claim." : aiRead === 0 ? unreadText : unread === 0 ? aiText : `${aiText} ${unreadText}`}
      </p>
      {n > 0 && (
        <Button size="sm" variant="secondary" aria-pressed={on} onClick={onToggle} className="shrink-0 aria-pressed:bg-canvas">
          <span aria-hidden className={cn("inline-block size-3 rounded-[2px] border", on ? "border-ink-soft bg-ink-soft" : "border-control")} />
          Highlight unexamined text
        </Button>
      )}
    </div>
  );
}

/**
 * From `lg` up the claims scroll beside the email (clicking a highlight scrolls its card into view here). From `xl` the
 * toolbar is sticky, so the region is shorter: its bottom edge stays on screen under the toolbar and heading. The region
 * fades at an edge while there is more in that direction (`scroll-shade` in globals.css), keeps a little room under the
 * last card, and takes keyboard focus only while it actually scrolls, so it can be scrolled with the arrow keys.
 * A new set of results or another filter is a new list (`resetKey`): it starts at its first card, not wherever the
 * last list was scrolled to (after a fix, that left the first card cut off under the top edge).
 */
function ClaimsScroller({ resetKey, children }: { resetKey: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  // Before paint, and before a clicked highlight scrolls its card into view on the next frame.
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [resetKey]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setScrollable(el.scrollHeight > el.clientHeight + 1);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    measure();
    return () => ro.disconnect();
  }, []);
  return (
    <div className="lg:scroll-shade">
      <div
        ref={ref}
        role={scrollable ? "region" : undefined}
        aria-label={scrollable ? "Claim cards (scrolls)" : undefined}
        tabIndex={scrollable ? 0 : undefined}
        className="lg:scroll-shade-body lg:max-h-[calc(100dvh-12rem)] xl:max-h-[calc(100dvh-17rem)] lg:overflow-y-auto lg:pr-1 lg:pb-6 focus-visible:outline-offset-0"
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Brand fidelity = factual gate + compliance gate + voice score (F2); the gates decide, voice can't override them.
 * One control: the pill shows the gates and the voice score; opening it shows the (secondary) voice rubric.
 */
export function FidelityControl({ fidelity: f, voice, stale }: { fidelity: ReturnType<typeof brandFidelity>; voice: CheckResponse["voice"]; stale: boolean }) {
  const gate = (ok: boolean, label: string) => (
    <span className={ok ? "text-pass" : "text-escalate"}>
      <span aria-hidden>{ok ? "✓" : "✗"}</span> {label}
    </span>
  );
  return (
    <details className="relative text-xs">
      <summary
        title={stale ? "Results are stale: re-check to update brand fidelity" : f.summary}
        className={cn(
          "inline-flex cursor-pointer list-none flex-wrap items-center gap-x-2 rounded-md border px-3 py-2 max-sm:min-h-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          stale ? "border-dashed border-clarify bg-canvas" : "border-line-strong",
        )}
      >
        <span className="font-semibold text-ink">Brand fidelity</span>
        {gate(f.factual.ok, f.factual.ok ? "facts" : `facts (${f.factual.unverified})`)}
        {gate(f.compliance.ok, f.compliance.ok ? "compliance" : `compliance (${f.compliance.issues})`)}
        {/* The caret stays with the last item, so on a narrow screen it never wraps onto a line of its own. */}
        <span className="inline-flex items-center gap-x-2 whitespace-nowrap text-ink-soft">
          <span>
            voice <span className="font-semibold tabular-nums">{voice.overall.toFixed(1)}</span>/5
          </span>
          <span aria-hidden className="text-muted">▾</span>
        </span>
        <span className="sr-only">{f.summary}</span>
      </summary>
      <div className="absolute left-0 z-30 mt-2 w-[min(24rem,calc(100vw-3rem))] rounded-lg border border-line-strong bg-paper p-4 shadow-lg">
        <p className="text-xs leading-5 text-ink">{f.summary}</p>
        <p className="mt-2 text-xs text-muted">Facts and compliance are gates; the voice score is secondary and never blocks approval.</p>
        <p data-testid="voice-floor-note" className="mt-1 text-xs text-muted">The on-brand label needs {VOICE_FLOOR.toFixed(1)}/5 or more. Advisory only.</p>
        <div data-testid="voice-scorecard" className="mt-2 max-h-96 space-y-3 overflow-y-auto border-t border-line pt-2">
          {(["mechanics", "tone"] as const).map((layer) => (
            <section key={layer} aria-label={layer === "mechanics" ? "Mechanics" : "Tone"} data-testid={`voice-${layer}`}>
              <h3 className="font-semibold text-ink">{layer === "mechanics" ? "Mechanics" : "Tone"} · {voice[layer] === null ? "not assessed" : `${voice[layer].toFixed(1)}/5`}</h3>
              {layer === "tone" && voice.dimensions.some((d) => d.layer === "tone" && d.assessed === false) && (
                <p className="mt-0.5 text-muted">A scale with no tone cue words in the draft is not assessed and is left out of the score.</p>
              )}
              <ul className="mt-1 space-y-2">
                {voice.dimensions.filter((d) => d.layer === layer).map((d) => d.assessed === false ? (
                  <li key={d.id} data-testid={`voice-dimension-${d.id}`} className="text-muted">
                    <span className="font-medium text-ink-soft">{d.label}</span>: not assessed{d.target !== undefined && <> · brand target <span className="tabular-nums">{d.target}/5</span></>}
                  </li>
                ) : (
                  <li key={d.id} data-testid={`voice-dimension-${d.id}`}>
                    <p><span className="font-medium text-ink">{d.label}</span>: <span className="tabular-nums">{d.score}/5</span> — {d.explanation}</p>
                    {layer === "tone" && <p className="text-muted">Position {d.position}/5, target {d.target}/5{d.estimate === "heuristic" ? " · heuristic estimate" : " · LLM assessment"}</p>}
                    {d.evidence.length > 0 && <p className="text-muted">Evidence: {d.evidence.map((e) => `“${e.text}”`).join("; ")}</p>}
                    {d.suggestion && <p className="text-ink-soft">Suggestion: {d.suggestion}</p>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </details>
  );
}

/** Requirements on the email as a whole: the region's legal rule set (opt-out, sender address) and the brand standard. */
function EmailChecksPanel({ checks, owners, stale }: { checks: NonNullable<CheckResponse["emailChecks"]>; owners: CheckResponse["owners"]; stale: boolean }) {
  const failing = checks.filter((c) => c.status === "fail").length;
  return (
    <section aria-labelledby="email-checks-h" className="border-t border-line-strong pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="email-checks-h" className="font-heading text-lg text-ink">
          Email-level checks
        </h3>
        {stale ? (
          <Badge tone="clarify">Stale — re-check</Badge>
        ) : (
          <span className={cn("text-sm font-semibold", failing ? "text-escalate" : "text-pass")}>{failing ? `${failing} missing · blocks approval` : "All present"}</span>
        )}
      </div>
      <p className="mt-1 max-w-[70ch] text-sm leading-6 text-ink-soft">Required in every message by the region&apos;s legal rule set and the brand standard — checked once per email, not per claim.</p>
      <ul className="mt-4 divide-y divide-line border-y border-line">
        {checks.map((c) => (
          <li key={c.id} className="flex gap-3 py-2.5 text-sm leading-6">
            <span aria-hidden className={cn("w-3 shrink-0 font-bold", c.status === "pass" ? "text-pass" : "text-escalate")}>
              {c.status === "pass" ? "✓" : "✗"}
            </span>
            <span className="sr-only">{c.status}: </span>
            <span>
              <span className="font-medium text-ink">{c.label}</span>{" "}
              <Badge tone={c.basis === "legal" ? "accent" : "neutral"}>{c.basis === "legal" ? "Legal rule" : "Brand standard"}</Badge>{" "}
              <span className="text-ink-soft">
                {c.detail}
                {c.status === "fail" && owners[c.ownerId] ? ` Owner: ${owners[c.ownerId].role}.` : ""}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function sameSegment(a?: AudienceSegment, b?: AudienceSegment): boolean {
  if (!a || !b) return false;
  if (a.kind !== b.kind) return false;
  if (a.kind === "min_tier" && b.kind === "min_tier") {
    return a.minTier === b.minTier;
  }
  return true;
}

/** Card showing who can receive this email across recipient segments (R6.11). */
function AudienceSweepCard({
  audiences,
  currentSegment,
  stale: _stale,
  onSelectSegment,
}: {
  audiences: AudienceSweepResult;
  currentSegment?: AudienceSegment;
  stale: boolean;
  onSelectSegment?: (segment: AudienceSegment) => void;
}) {
  return (
    <details className="group border-t border-line-strong pt-6 text-sm" id="audience-sweep-card">
      <summary className="flex cursor-pointer list-none flex-col gap-1 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent max-sm:py-2">
        <span className="flex items-baseline justify-between gap-4">
          <span className="font-heading text-lg">Who can receive this email?</span>
          <span aria-hidden className="text-ink-soft group-open:rotate-180">▾</span>
        </span>
        <span className="max-w-[70ch] text-sm leading-6 font-normal text-ink-soft">
          {audiences.summary}
        </span>
      </summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[500px] text-left text-sm" aria-label="Audience eligibility by segment">
          <caption className="sr-only">Audience eligibility and blocking claims by segment</caption>
          <thead className="border-y border-line-strong bg-canvas font-label text-xs text-ink-soft">
            <tr>
              {/* Segment, Result and Action shrink to their content; the blocking claims take the rest. */}
              <th scope="col" className="w-40 px-2 py-2 font-medium">Segment</th>
              <th scope="col" className="w-px whitespace-nowrap px-2 py-2 font-medium">Result</th>
              <th scope="col" className="px-2 py-2 font-medium">Claims that block it</th>
              <th scope="col" className="w-px whitespace-nowrap py-2 pr-0 pl-2 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line border-b border-line-strong align-top">
            {audiences.segments.map((row) => {
              const isCurrent = sameSegment(currentSegment, row.segment);
              return (
                <tr key={row.label} className={cn(isCurrent && "bg-canvas/50")}>
                  <td className="px-2 py-3 font-medium text-ink">
                    <span className="inline-block first-letter:uppercase">{row.label}</span>
                    {isCurrent && <span className="ml-2 text-xs font-normal text-muted">(current)</span>}
                  </td>
                  <td className="whitespace-nowrap px-2 py-3">
                    {row.ok ? (
                      <span className="inline-flex items-center gap-1 rounded bg-pass-soft px-1.5 py-0.5 text-xs font-semibold text-pass ring-1 ring-pass-line">
                        Safe
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded bg-escalate-soft px-1.5 py-0.5 text-xs font-semibold text-escalate ring-1 ring-escalate-line">
                        Blocked
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-3 text-ink-soft">
                    {row.blocking.length === 0 ? (
                      <span className="text-muted">—</span>
                    ) : (
                      <ul className="space-y-1">
                        {row.blocking.map((b) => (
                          <li key={b.claimId}>
                            <span className="font-medium text-ink">&ldquo;{b.text}&rdquo;</span>
                            <span className="text-xs text-muted"> (requires {b.requiredAudience})</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="whitespace-nowrap py-3 pr-0 pl-2 text-right">
                    {row.ok ? (
                      isCurrent ? (
                        <span className="text-xs text-muted">Active</span>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => onSelectSegment?.(row.segment)}
                        >
                          Use this segment
                        </Button>
                      )
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>{audiences.summary}</span>
        {audiences.independent.length > 0 && (
          <span>{audiences.independent.length} independent non-PASS claim{audiences.independent.length === 1 ? "" : "s"} not affected by audience</span>
        )}
      </div>
    </details>
  );
}
