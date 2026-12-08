"use client";

import { useState } from "react";
import Link from "next/link";
import type { CheckResponse } from "@/lib/review/types";
import { auditValidUntil, type AuditRecord, type SubmissionRecord } from "@/lib/runtime/types";
import { properties } from "@/data/properties";
import { formatDate } from "@/lib/dates";
import { Badge } from "@/components/ui/badge";
import { REASON_LABEL } from "@/lib/domain/labels";
import { MIN_JUSTIFICATION, nonOverridable } from "@/lib/review/gate";
import { sendWindowLine } from "@/lib/review/audit";
import { coverageForCampaign } from "@/lib/review/coverage";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { VerdictChip } from "@/components/verdict";
import { RolePrompt } from "@/components/auth/role-prompt";
import { can } from "@/lib/auth/permissions";
import type { Persona } from "@/data/personas";
import { cn } from "@/lib/cn";
import { diffSegments } from "@/lib/review/staleness";
import { formatDuration } from "./timer";
import { VerdictCounts } from "./verdict-counts";
import type { ReviewState } from "./state";

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ApproveStep({
  check,
  stale,
  persona,
  reviewer: _reviewer,
  approval,
  supersededAuditId,
  approving,
  error,
  pendingOverride,
  submission,
  submitting,
  onSubmitForReview,
  onResubmit,
  onReturnSubmission,
  onReviewer: _onReviewer,
  onApprove,
  onBack,
  onNew,
}: {
  check: CheckResponse | null;
  stale: boolean;
  persona?: Persona;
  reviewer?: string;
  approval: ReviewState["approval"];
  /** Set when this review was approved and then edited: that approval covers the earlier text only. */
  supersededAuditId?: string | null;
  approving: boolean;
  error: string | null;
  pendingOverride?: { requestId: string; message: string } | null;
  submission?: SubmissionRecord | null;
  submitting?: boolean;
  onSubmitForReview?: () => void;
  onResubmit?: () => void;
  onReturnSubmission?: (comment: string) => void;
  onReviewer?: (r: string) => void;
  onApprove: (justification: string | null) => void;
  onBack: () => void;
  onNew: () => void;
}) {
  const [override, setOverride] = useState(false);
  const [justification, setJustification] = useState("");
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnText, setReturnText] = useState("");
  const [showDiff, setShowDiff] = useState(false);

  if (approval) return <Approved audit={approval.audit} markdown={approval.markdown} html={approval.html} onNew={onNew} />;

  const unresolvedClaims = check ? check.claims.map((c, i) => ({ c, v: check.verdicts[i] })).filter((x) => x.v.result !== "PASS") : [];
  const missing = (check?.emailChecks ?? []).filter((c) => c.status === "fail");
  // Each unresolved claim and each missing required element blocks approval (the server applies the same gate).
  const unresolved = [...unresolvedClaims, ...missing];
  // Override policy (lib/review/gate.ts): legal requirements can't be overridden; they are fixed in the copy.
  const legal = check ? nonOverridable(check.verdicts, check.emailChecks ?? []) : { claims: 0, elements: 0 };
  const legalCount = legal.claims + legal.elements;
  const noSegment = Boolean(check) && !check?.campaign.audienceSegment;
  const permission = can(persona, "approve", { propertyId: check?.campaign.propertyId });
  // Informational only: the approval gate (lib/review/gate.ts) does not change.
  const notExamined = check ? coverageForCampaign(check.draft, check.claims, check.campaign).totals.notExamined : 0;

  const prop = check ? properties.find((p) => p.id === check.campaign.propertyId) : undefined;
  const isFranchised = prop?.operatingModel === "franchised";
  const franchisePending = Boolean(submission && submission.status === "pending");
  const franchiseGateBlocked = isFranchised && !franchisePending;
  const selfApprovalBlocked = Boolean(submission && persona?.id === submission.submitterId);

  const canApprove =
    Boolean(check) &&
    !pendingOverride &&
    !stale &&
    !noSegment &&
    permission.ok &&
    !franchiseGateBlocked &&
    !selfApprovalBlocked &&
    (unresolved.length === 0 || (legalCount === 0 && override && justification.trim().length >= MIN_JUSTIFICATION));

  const disabledReason = pendingOverride
    ? "Sent for co-sign: a second reviewer must confirm the override in the review queue"
    : !check
      ? "Run the check first"
      : !permission.ok
        ? permission.reason
        : franchiseGateBlocked
          ? `Franchise emails (${prop?.name}) require a pending submission from the property marketer before brand approval`
          : selfApprovalBlocked
            ? "Approver cannot be the same persona as the submitter (self-approval not permitted)"
            : stale
              ? "Stale: re-check needed"
              : noSegment
                ? "Audience segment not set"
                : unresolved.length && (!override || justification.trim().length < MIN_JUSTIFICATION)
                  ? `Unresolved claims require a written justification (at least ${MIN_JUSTIFICATION} characters)`
                  : undefined;

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="min-w-0 lg:col-span-2">
        <CardHeader>
          <CardTitle>Step 5 · Human approval</CardTitle>
          <p className="mt-1 max-w-[70ch] text-sm leading-6 text-ink-soft">A person makes the final send decision. ClaimCheck never sends email — approving exports the draft and an audit record.</p>
        </CardHeader>
        <CardBody className="space-y-5 py-5">
          {supersededAuditId && (
            <div className="rounded-lg bg-clarify-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-clarify-line ring-inset" role="status">
              <strong className="font-semibold text-clarify">Changed after approval.</strong> Approval {supersededAuditId} covers the earlier text only. Check this version and approve it again before it is sent.
            </div>
          )}
          {pendingOverride && (
            <div className="space-y-2 rounded-lg bg-clarify-soft px-4 py-3 text-sm ring-1 ring-clarify-line ring-inset" role="status">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-clarify">Sent for co-sign: a second reviewer must confirm the override in the review queue</p>
                <Badge tone="clarify">Awaiting Co-Sign</Badge>
              </div>
              <p className="leading-6 text-ink">
                Overrides that waive an escalation require a second reviewer. This override request ({pendingOverride.requestId}) has been sent to the review queue for co-signing.
              </p>
              <div className="pt-1 flex items-center gap-2">
                <ButtonLink href="/queue" variant="secondary" size="sm">
                  Open review queue
                </ButtonLink>
              </div>
            </div>
          )}
          {/* Not while stale: the count describes the text as last checked, and the text has changed since. */}
          {check && !stale && unresolved.length === 0 && (
            <div className="rounded-lg bg-pass-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-pass-line ring-inset">
              <strong className="font-semibold text-pass">{check.claims.length === 1 ? "The only claim passes." : `All ${check.claims.length} claims pass.`}</strong> Every claim has a current, approved, in-scope source with an owner
              {check.emailChecks?.length ? ", and every required email element is present" : ""}.
            </div>
          )}
          {!check ? (
            <p className="text-sm text-ink-soft">Run the check first.</p>
          ) : unresolved.length > 0 ? (
            <div className="space-y-3">
              <p className="text-sm leading-6 font-medium text-ink">
                {[unresolvedClaims.length && `${unresolvedClaims.length} claim${unresolvedClaims.length === 1 ? "" : "s"} unresolved`, missing.length && `${missing.length} required element${missing.length === 1 ? "" : "s"} missing`].filter(Boolean).join(" and ")}, so approval
                is locked:
              </p>
              <ul className="divide-y divide-line border-y border-line-strong">
                {unresolvedClaims.map(({ c, v }) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm">
                    <VerdictChip verdict={v.result} size="sm" />
                    <span className="font-medium text-ink">“{c.text}”</span>
                    <span className="font-label text-[0.8125rem] text-ink-soft">{REASON_LABEL[v.reasonCode]}</span>
                  </li>
                ))}
                {missing.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm">
                    <Badge tone="escalate">MISSING</Badge>
                    <span className="font-medium text-ink">{m.label}</span>
                    <span className="font-label text-[0.8125rem] text-ink-soft">{m.basis === "legal" ? "Required by a legal rule for this region" : "Required by the brand standard"}</span>
                  </li>
                ))}
              </ul>
              {legalCount > 0 ? (
                <p className="rounded-lg bg-escalate-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-escalate-line ring-inset">
                  <strong className="font-semibold text-escalate">
                    {legalCount} {legalCount === 1 ? "item is a legal requirement" : "items are legal requirements"}
                  </strong>{" "}
                  ({[legal.claims && `${legal.claims} claim${legal.claims === 1 ? "" : "s"} on a legal rule`, legal.elements && `${legal.elements} legally required element${legal.elements === 1 ? "" : "s"}`].filter(Boolean).join(", ")}), so no override is
                  offered: fix the copy in Step 4 and re-check.
                </p>
              ) : (
                <>
                  <p className="max-w-[70ch] text-sm leading-6 text-ink-soft">Resolve {unresolved.length === 1 ? "it" : "them"} in Step 4 (apply a fix, or get the owner to approve and re-check) — or override below with a written justification. Overrides are logged.</p>
                  <label className="flex min-h-10 items-center gap-2 pt-1 text-sm font-medium text-ink">
                    <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} className="size-4 accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" />
                    Override with written justification
                  </label>
                </>
              )}
              {override && legalCount === 0 && (
                <div>
                  <label htmlFor="justification" className="font-label mb-1.5 block text-[0.8125rem] text-ink-soft">
                    Justification
                  </label>
                  <textarea
                    id="justification"
                    rows={3}
                    value={justification}
                    onChange={(e) => setJustification(e.target.value)}
                    placeholder={`Why is it acceptable to send with these claims unresolved? (min. ${MIN_JUSTIFICATION} characters)`}
                    className="w-full rounded-md border border-control bg-paper px-3 py-2 text-sm text-ink focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
                  />
                  <p className={cn("mt-1 text-xs", justification.trim().length >= MIN_JUSTIFICATION ? "text-pass" : "text-muted")}>{justification.trim().length}/{MIN_JUSTIFICATION} characters minimum</p>
                </div>
              )}
            </div>
          ) : null}
          {check && !stale && notExamined > 0 && (
            <p data-testid="not-examined-notice" className="border-l-2 border-line-strong pl-3 text-sm leading-6 text-ink-soft">
              {notExamined} {notExamined === 1 ? "sentence was" : "sentences were"} not examined by ClaimCheck. Approving confirms you have read{" "}
              {notExamined === 1 ? "it" : "them"}.
            </p>
          )}
          {check?.sendWindow && !stale && (
            <p className="border-t border-line pt-4 text-sm leading-6 text-ink-soft">
              <span className="font-label text-[0.8125rem] text-ink">Send window:</span>{" "}
              {sendWindowLine({ ...check.sendWindow, persistent: check.sendWindow.persistent.length })}. It goes into the audit record, and approved emails are re-checked
              against the registry until they are sent.
            </p>
          )}
          {noSegment && (
            <p className="rounded-lg bg-clarify-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-clarify-line ring-inset" role="status">
              <strong className="font-semibold text-clarify">Audience segment not set.</strong> Choose who receives this email in Step 1 and re-check: without a segment, member and elite-tier perks aren&apos;t
              checked against the recipients, so approval is locked.
            </p>
          )}
          {stale && (
            <p className="rounded-lg bg-clarify-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-clarify-line ring-inset" role="status">
              <strong className="font-semibold text-clarify">Stale: re-check needed.</strong> The text changed after the last check, so approval is locked. Go back to Step 4 and re-check.
            </p>
          )}
          {isFranchised && franchiseGateBlocked && (
            <div className="space-y-3 border-t border-line pt-5">
              <div className="space-y-2 rounded-lg bg-clarify-soft px-4 py-3 text-sm ring-1 ring-clarify-line ring-inset">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-clarify">Franchise submission required</p>
                <Badge tone="clarify">Franchised property</Badge>
              </div>
              <p className="leading-6 text-ink">
                Emails for {prop?.name ?? "franchised hotels"} must be checked and submitted by the property marketer and reviewed through the brand queue before brand approval.
              </p>
              {submission?.status === "returned" && (
                <div className="border-l-2 border-clarify-line py-1 pl-3 text-sm leading-6">
                  <p className="font-semibold text-clarify">Returned for revision by {submission.reviewerLabel ?? "Brand reviewer"}:</p>
                  <p className="mt-0.5 text-ink">&ldquo;{submission.returnComment}&rdquo;</p>
                </div>
              )}
              </div>
              {(!persona?.propertyIds?.includes(prop?.id ?? "")) && (
                <div className="pt-1">
                  <RolePrompt
                    message={`Switch to the ${prop?.name} marketer to submit this draft:`}
                    suggestPersonaId={`mkt-${prop?.id}`}
                    className="border-t border-line pt-3 text-sm"
                  />
                </div>
              )}
              {persona?.kind === "marketer" && persona.propertyIds?.includes(prop?.id ?? "") && (
                <div className="pt-2 flex flex-wrap items-center gap-2">
                  {submission?.status === "returned" ? (
                    <Button onClick={onResubmit} disabled={stale || submitting} busy={submitting}>
                      {submitting ? "Resubmitting revision…" : `Resubmit revision (Rev ${submission.revision + 1})`}
                    </Button>
                  ) : (
                    <Button onClick={onSubmitForReview} disabled={stale || submitting} busy={submitting}>
                      {submitting ? "Submitting…" : "Submit for brand review"}
                    </Button>
                  )}
                  <ButtonLink href="/queue" variant="ghost" size="sm">
                    View review queue
                  </ButtonLink>
                </div>
              )}
            </div>
          )}

          {isFranchised && franchisePending && submission && (
            <section className="space-y-3 border-t border-line pt-5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-ink">Franchise submission Rev {submission.revision}</span>
                  <span className="ml-2 text-ink-soft">by {submission.submitterLabel}</span>
                </div>
                <Badge tone="clarify">Pending Brand Approval</Badge>
              </div>
              {selfApprovalBlocked &&
                (permission.ok ? (
                  <p className="leading-6 font-medium text-escalate">
                    Approver cannot be the same persona as the submitter (approver ≠ submitter separation of duties). Switch to Brand marketing reviewer to approve.
                  </p>
                ) : (
                  // The marketer who just submitted: this is the submission going through, not an error.
                  <p role="status" data-testid="submitted-notice" className="rounded-lg bg-pass-soft px-4 py-3 leading-6 text-ink ring-1 ring-pass-line ring-inset">
                    <strong className="font-semibold text-pass">Submitted for brand review.</strong> A brand reviewer approves this exact text or returns it with comments.{" "}
                    <Link href="/queue" className="font-medium text-accent underline underline-offset-2">
                      Open review queue
                    </Link>
                  </p>
                ))}
              {submission.history.length > 0 && (
                <div className="space-y-2 border-t border-line pt-3">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setShowDiff(!showDiff)}
                      className="font-semibold text-accent hover:underline"
                    >
                      {showDiff ? "Hide changes" : `View changes from Rev ${submission.history[submission.history.length - 1].revision}`}
                    </button>
                    {submission.history[submission.history.length - 1].diff && (
                      <span className="text-xs text-muted">
                        {submission.history[submission.history.length - 1].diff?.summary}
                      </span>
                    )}
                  </div>
                  {showDiff && check?.draft && (
                    <div className="space-y-2 border-l-2 border-line-strong py-1 pl-3 leading-6">
                      <p className="font-semibold text-ink-soft">Diff summary: {submission.history[submission.history.length - 1].diff?.summary}</p>
                      {submission.history[submission.history.length - 1].diff?.subjectChanged && (
                        <p className="text-xs font-medium text-ink">Subject changed from previous revision.</p>
                      )}
                      <p className="font-label text-xs text-ink-soft">Body word diff:</p>
                      <div className="rounded-lg bg-canvas px-4 py-3">
                        {diffSegments(submission.history[submission.history.length - 1].draft.body, check.draft.body).map((s, idx) => {
                          if (s.op === "added") return <span key={idx} className="bg-pass-soft text-pass font-medium px-0.5 rounded">{s.text}</span>;
                          if (s.op === "removed") return <span key={idx} className="bg-escalate-soft text-escalate line-through px-0.5 rounded">{s.text}</span>;
                          return <span key={idx}>{s.text}</span>;
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
              {persona?.kind === "reviewer" && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                  <ButtonLink href="/queue" variant="ghost" size="sm">
                    Back to review queue
                  </ButtonLink>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowReturnModal(!showReturnModal)}
                  >
                    {showReturnModal ? "Cancel return" : "Return with comments"}
                  </Button>
                </div>
              )}
              {showReturnModal && (
                <div className="space-y-2 border-t border-line pt-3">
                  <p className="font-semibold text-ink">Return comments for {submission.submitterLabel}</p>
                  <textarea
                    rows={3}
                    value={returnText}
                    onChange={(e) => setReturnText(e.target.value)}
                    placeholder="Explain what needs to be changed before this email can be approved..."
                    className="w-full rounded-md border border-control bg-paper px-3 py-2 text-sm text-ink focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={submitting || returnText.trim().length < 3}
                      busy={submitting}
                      onClick={() => {
                        onReturnSubmission?.(returnText.trim());
                        setShowReturnModal(false);
                      }}
                    >
                      {submitting ? "Returning…" : "Return to marketer"}
                    </Button>
                  </div>
                </div>
              )}
            </section>
          )}

          {error && (
            <p className="rounded-lg bg-escalate-soft px-4 py-3 text-sm text-escalate ring-1 ring-escalate-line ring-inset" role="alert">
              {error}
            </p>
          )}
          {!permission.ok && (
            <RolePrompt message={permission.reason} suggestPersonaId={permission.suggestPersonaId} className="border-t border-line pt-5 text-sm" />
          )}
        </CardBody>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-strong bg-canvas px-5 py-3">
          <p className="font-label w-full text-[0.8125rem] text-ink-soft sm:w-auto">Approving as: <span className="font-medium text-ink">{persona?.label ?? "Brand marketing reviewer"}</span></p>
          <div className="flex w-full flex-col gap-2 sm:ml-auto sm:w-auto sm:flex-row sm:items-center">
          <Button variant="secondary" onClick={onBack}>
            Back to check
          </Button>
          <Button
            onClick={() => onApprove(unresolved.length ? justification : null)}
            disabled={!canApprove || approving}
            busy={approving}
            title={disabledReason}
            variant={unresolved.length && override && !legalCount ? "danger" : "primary"}
          >
            {approving
              ? "Approving…"
              : pendingOverride
                ? "Awaiting co-sign in queue"
                : unresolved.length && override && !legalCount
                  ? "Approve with override"
                  : "Approve for send"}
          </Button>
          </div>
        </div>
      </Card>
      <section className="h-fit min-w-0 border-t border-line-strong pt-5 text-sm lg:border-t-0 lg:border-l lg:pt-1 lg:pl-6">
        <div className="space-y-4">
          <h2 className="font-heading text-base text-ink">What approval does</h2>
          <ul className="list-disc space-y-2 pl-5 leading-6 text-ink-soft marker:text-muted">
            <li>Re-checks the final text on the server and refuses it if its SHA-256 hash differs from the text you checked, or if the results differ from the ones you saw.</li>
            <li>Stores the exact claim set you reviewed, including any claims the LLM found, so later monitoring re-verifies every one of them.</li>
            <li>Exports the email (HTML) and an audit record (JSON + Markdown) with every claim, verdict, source, owner and the dates checked.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}

function Approved({ audit, markdown, html, onNew }: { audit: AuditRecord; markdown: string; html: string; onNew: () => void }) {
  return (
    <div>
      <Card className="max-w-4xl">
        <CardBody className="space-y-5 py-5">
          <div className="flex items-start gap-3">
            <span className="font-heading flex size-10 items-center justify-center text-2xl text-pass" aria-hidden>
              ✓
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-heading text-xl text-ink">Approved for send by {audit.reviewer}</h2>
              <dl className="mt-4 grid grid-cols-1 gap-x-5 gap-y-2 border-t border-line pt-4 text-sm leading-6 text-ink-soft sm:grid-cols-[auto_minmax(0,1fr)]">
                <dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Audit</dt>
                <dd><code className="font-mono text-xs text-ink">{audit.id}</code></dd>
                <dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Results</dt>
                <dd><VerdictCounts size="sm" counts={{ PASS: audit.summary.pass, CLARIFY: audit.summary.clarify, ESCALATE: audit.summary.escalate }} /></dd>
                {audit.reviewDurationMs != null && <><dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Review time</dt><dd className="tabular-nums">{formatDuration(audit.reviewDurationMs)}</dd></>}
              {audit.textHash && (
                <><dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Approved text SHA-256</dt><dd className="min-w-0 text-xs"><code className="break-all font-mono text-ink-soft">{audit.textHash}</code> — any later edit no longer matches this record.</dd></>
              )}
              {audit.sendWindow && <><dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Send window</dt><dd>{sendWindowLine(audit.sendWindow)}.</dd></>}
              {auditValidUntil(audit) && (
                <><dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Approval valid until</dt><dd><strong className="font-medium text-ink">{formatDate(auditValidUntil(audit)!)}</strong>.</dd></>
              )}
              {audit.overrideJustification && <><dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Override logged:</dt><dd className="text-escalate">“{audit.overrideJustification}”</dd></>}
              </dl>
            </div>
          </div>
          <p className="rounded-lg bg-canvas px-4 py-3 text-sm leading-6 text-ink ring-1 ring-line ring-inset">
            <strong className="font-semibold">ClaimCheck never sends email.</strong> Hand the exported HTML to your email platform; keep the audit record with the campaign.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => download(`${audit.id}-email.html`, html, "text/html")}>Download email (HTML)</Button>
            <Button variant="secondary" onClick={() => download(`${audit.id}-audit.json`, JSON.stringify(audit, null, 2), "application/json")}>
              Audit record (JSON)
            </Button>
            <Button variant="secondary" onClick={() => download(`${audit.id}-audit.md`, markdown, "text/markdown")}>
              Audit record (Markdown)
            </Button>
            <ButtonLink variant="ghost" href={`/api/audit/${audit.id}?format=print`} target="_blank">
              Printable audit ↗
            </ButtonLink>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <Button variant="secondary" onClick={onNew}>
              Start a new review
            </Button>
            <Link href="/inbox" className="self-center text-sm text-accent hover:underline">
              Open owner inbox
            </Link>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
