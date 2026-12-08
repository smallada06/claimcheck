"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { QueueItem } from "@/lib/review/queue";
import type { Persona } from "@/data/personas";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { RecordPanel, RecordHeader, RecordBody, RecordFacts } from "@/components/records/record";
import { RolePrompt } from "@/components/auth/role-prompt";
import { EmptyState } from "@/components/empty-state";
import { formatDate } from "@/lib/dates";
import { describeAudience } from "@/lib/verify/audience";
import { diffSegments } from "@/lib/review/staleness";
import { cosignOverrideAction, rejectOverrideAction, returnSubmissionAction } from "@/app/actions/review";
import { properties } from "@/data/properties";
import type { OverrideRequest } from "@/lib/runtime/types";
import { cn } from "@/lib/cn";
import { VERDICT_STYLE } from "@/components/verdict";
import type { Verdict } from "@/lib/domain/schemas";

function CountStamp({ count, verdict }: { count: number; verdict: Verdict }) {
  return (
    <span className={cn("inline-flex items-baseline gap-1.5 rounded-[3px] px-2 py-1 leading-none ring-[1.5px] ring-inset", VERDICT_STYLE[verdict].chip)}>
      <span className="font-display text-sm tabular-nums">{count}</span>
      <span className="font-stamp text-[11.5px]">{verdict.toLowerCase()}</span>
    </span>
  );
}

export function QueueList({
  items,
  persona,
  overrideRequests = [],
}: {
  items: QueueItem[];
  persona?: Persona;
  overrideRequests?: OverrideRequest[];
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "pending" | "returned" | "approved">("all");
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});
  const [returningId, setReturningId] = useState<string | null>(null);
  const [returnComment, setReturnComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [cosigningId, setCosigningId] = useState<string | null>(null);
  const [cosignNote, setCosignNote] = useState("");
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [targetRequestId, setTargetRequestId] = useState<string | null>(null);
  /** What the last co-sign or rejection did. Without it the request just vanishes from the list. */
  const [outcome, setOutcome] = useState<{ kind: "cosigned" | "rejected"; subject: string; auditId?: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const isReviewer = persona?.kind === "reviewer";
  const pendingOverrides = overrideRequests.filter((r) => r.status === "awaiting_cosign");

  const filtered = items.filter((item) => {
    if (filter === "all") return true;
    return item.submission.status === filter;
  });

  const toggleHistory = (id: string) => {
    setExpandedHistory((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCosign = (requestId: string) => {
    setOverrideError(null);
    const subject = overrideRequests.find((r) => r.id === requestId)?.draft.subject ?? "";
    startTransition(async () => {
      try {
        const res = await cosignOverrideAction({
          requestId,
          note: cosignNote.trim() || undefined,
        });
        if (res.ok) {
          setCosigningId(null);
          setCosignNote("");
          setOutcome({ kind: "cosigned", subject, auditId: res.audit.id });
          router.refresh();
        } else {
          setOverrideError(res.error);
        }
      } catch (err: unknown) {
        setOverrideError(err instanceof Error ? err.message : "Failed to co-sign override.");
      }
    });
  };

  const handleReject = (requestId: string) => {
    if (rejectNote.trim().length < 3) {
      setOverrideError("Rejection note must be at least 3 characters.");
      return;
    }
    setOverrideError(null);
    const subject = overrideRequests.find((r) => r.id === requestId)?.draft.subject ?? "";
    startTransition(async () => {
      try {
        const res = await rejectOverrideAction({
          requestId,
          note: rejectNote.trim(),
        });
        if (res.ok) {
          setRejectingId(null);
          setRejectNote("");
          setOutcome({ kind: "rejected", subject });
          router.refresh();
        } else {
          setOverrideError(res.error);
        }
      } catch (err: unknown) {
        setOverrideError(err instanceof Error ? err.message : "Failed to reject override.");
      }
    });
  };

  const handleReturnSubmit = (submissionId: string) => {
    if (returnComment.trim().length < 3) {
      setError("Return comment must be at least 3 characters.");
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const res = await returnSubmissionAction({
          submissionId,
          comment: returnComment.trim(),
        });
        if (res.ok) {
          setReturningId(null);
          setReturnComment("");
          router.refresh();
        } else {
          setError(res.error);
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to return submission.");
      }
    });
  };

  return (
    <div className="space-y-12">
      {isReviewer && (
        <section aria-labelledby="overrides-awaiting-cosign-heading" className="space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 id="overrides-awaiting-cosign-heading" className="font-heading text-xl text-ink">
              Overrides awaiting co-sign ({pendingOverrides.length})
            </h2>
            <span className="text-sm leading-6 text-ink-soft">
              Escalation overrides require a second reviewer before sending
            </span>
          </div>

          {outcome && (
            <p
              role="status"
              data-testid="override-outcome"
              className={cn(
                "rounded-lg px-4 py-3 text-sm leading-6 text-ink ring-1 ring-inset",
                outcome.kind === "cosigned" ? "bg-pass-soft ring-pass-line" : "bg-canvas ring-line-strong",
              )}
            >
              {outcome.kind === "cosigned" ? (
                <>
                  <strong className="font-semibold text-pass">Override co-signed.</strong> &ldquo;{outcome.subject}&rdquo; is approved for send with both
                  reviewers on the record{outcome.auditId && <> · <span className="font-mono text-xs text-ink-soft">{outcome.auditId}</span></>}.{" "}
                  <Link href="/approved" className="font-medium text-accent underline underline-offset-2">
                    Open approved emails
                  </Link>
                </>
              ) : (
                <>
                  <strong className="font-semibold text-ink">Override rejected.</strong> &ldquo;{outcome.subject}&rdquo; stays blocked, and your note is
                  on the record.
                </>
              )}
            </p>
          )}

          {pendingOverrides.length === 0 ? (
            <p className="text-sm leading-6 text-ink-soft">No overrides awaiting co-sign.</p>
          ) : (
            <ul className="space-y-4">
              {pendingOverrides.map((req) => {
                const hotelName = properties.find((p) => p.id === req.campaign.propertyId)?.name ?? req.campaign.propertyId;
                const isRequester = persona?.id === req.requestedBy.personaId;
                const isCosigningThis = cosigningId === req.id;
                const isRejectingThis = rejectingId === req.id;

                return (
                  <RecordPanel key={req.id}>
                    <RecordHeader title={hotelName} id={req.id} marks={<><Badge tone="clarify">Awaiting Co-Sign</Badge><Badge tone="neutral">{req.campaign.brandId.toUpperCase()}</Badge></>} />
                    <RecordBody>
                      <RecordFacts items={[
                        { label: "Email Subject", value: req.draft.subject },
                        { label: "Requester", value: req.requestedBy.label },
                        { label: "Requested", value: formatDate(req.requestedAt.slice(0, 10)) },
                      ]} />

                      <div className="rounded-lg bg-canvas px-4 py-3">
                        <p className="font-label text-[0.8125rem] leading-5 text-ink-soft">Justification:</p>
                        <p className="mt-1 max-w-[70ch] text-sm leading-6 text-ink italic">&ldquo;{req.justification}&rdquo;</p>
                      </div>

                      <div>
                        <p className="mb-2 font-label text-[0.8125rem] leading-5 text-ink-soft">Escalated items being overridden:</p>
                        <ul className="divide-y divide-line border-t border-line-strong text-sm">
                          {req.escalatedItems.map((item, idx) => (
                            <li key={idx} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2.5">
                              <span className="font-medium text-ink">&ldquo;{item.claimText}&rdquo;</span>
                              <Badge tone="escalate">{item.reason}</Badge>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {overrideError && targetRequestId === req.id && (
                        <p className="rounded-lg bg-escalate-soft px-4 py-3 text-sm font-medium text-escalate ring-1 ring-escalate-line ring-inset" role="alert">
                          {overrideError}
                        </p>
                      )}

                      {isCosigningThis && (
                        <div className="rounded-lg bg-canvas px-4 py-3 space-y-2">
                          <label htmlFor={`cosign-note-${req.id}`} className="block font-label text-[0.8125rem] leading-5 text-ink-soft">
                            Co-sign note (optional)
                          </label>
                          <input
                            id={`cosign-note-${req.id}`}
                            type="text"
                            value={cosignNote}
                            onChange={(e) => setCosignNote(e.target.value)}
                            placeholder="Optional co-sign note..."
                            className="h-10 w-full rounded-md border border-control bg-paper px-3 text-sm text-ink"
                          />
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => { setCosigningId(null); setCosignNote(""); setOverrideError(null); }}
                            >
                              Cancel
                            </Button>
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={pending}
                              busy={pending}
                              onClick={() => handleCosign(req.id)}
                            >
                              {pending ? "Co-signing…" : "Confirm Co-sign"}
                            </Button>
                          </div>
                        </div>
                      )}

                      {isRejectingThis && (
                        <div className="rounded-lg bg-canvas px-4 py-3 space-y-2">
                          <label htmlFor={`reject-note-${req.id}`} className="block font-label text-[0.8125rem] leading-5 text-ink-soft">
                            Rejection note (required)
                          </label>
                          <textarea
                            id={`reject-note-${req.id}`}
                            rows={2}
                            value={rejectNote}
                            onChange={(e) => setRejectNote(e.target.value)}
                            placeholder="Explain why this escalation override cannot be co-signed..."
                            className="w-full rounded-md border border-control bg-paper px-3 py-2 text-sm leading-6 text-ink"
                          />
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => { setRejectingId(null); setRejectNote(""); setOverrideError(null); }}
                            >
                              Cancel
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={pending || rejectNote.trim().length < 3}
                              busy={pending}
                              onClick={() => handleReject(req.id)}
                            >
                              {pending ? "Rejecting…" : "Reject override"}
                            </Button>
                          </div>
                        </div>
                      )}

                      {!isCosigningThis && !isRejectingThis && (
                        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-line pt-4">
                          {isRequester ? (
                            <p className="max-w-[60ch] text-sm leading-6 text-ink-soft">
                              You requested this override. A different reviewer must co-sign or reject it.
                            </p>
                          ) : <span />}
                          <div className="ml-auto flex items-center gap-2">
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={isRequester || pending}
                              title={isRequester ? "You requested this override. A different reviewer must reject." : undefined}
                              onClick={() => {
                                setRejectingId(req.id);
                                setCosigningId(null);
                                setRejectNote("");
                                setOverrideError(null);
                                setTargetRequestId(req.id);
                              }}
                            >
                              Reject
                            </Button>
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={isRequester || pending}
                              title={isRequester ? "You requested this override. A different reviewer must co-sign." : undefined}
                              onClick={() => {
                                setCosigningId(req.id);
                                setRejectingId(null);
                                setCosignNote("");
                                setOverrideError(null);
                                setTargetRequestId(req.id);
                              }}
                            >
                              Co-sign
                            </Button>
                          </div>
                        </div>
                      )}
                    </RecordBody>
                  </RecordPanel>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line-strong pb-4">
        <div className="flex flex-wrap items-center gap-2">
          {(["all", "pending", "returned", "approved"] as const).map((key) => {
            const count = key === "all" ? items.length : items.filter((i) => i.submission.status === key).length;
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={cn(
                  "inline-flex h-8 items-center whitespace-nowrap rounded-full border px-3.5 text-sm tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent max-sm:h-10",
                  active
                    ? "border-accent bg-accent font-medium text-white"
                    : "border-control bg-paper text-ink-soft hover:bg-canvas hover:text-ink",
                )}
              >
                {key.charAt(0).toUpperCase() + key.slice(1)} ({count})
              </button>
            );
          })}
        </div>
        <p className="font-label text-[0.8125rem] text-ink-soft">Riskiest first</p>
      </div>

      {items.length === 0 ? (
        <EmptyState title="No submissions yet" action={<ButtonLink href="/review">Start a review</ButtonLink>}>
          A franchised hotel&rsquo;s marketer sends an email here from Step 5 of the review workspace, after checking every claim.
        </EmptyState>
      ) : filtered.length === 0 ? (
        <EmptyState title="No submissions match this filter." />
      ) : (
        <ul className="space-y-4">
          {filtered.map((item) => {
            const isPending = item.submission.status === "pending";
            const isReturned = item.submission.status === "returned";
            const isApproved = item.submission.status === "approved";
            const isReviewer = persona?.kind === "reviewer";
            const isReturningThis = returningId === item.submission.id;
            const showHistory = expandedHistory[item.submission.id];

            return (
              <RecordPanel key={item.submission.id}>
                <RecordHeader
                  title={item.property?.name ?? item.submission.campaign.propertyId}
                  id={item.submission.id}
                  marks={<>
                    <Badge tone={isApproved ? "pass" : isReturned ? "escalate" : "clarify"}>{item.submission.status.toUpperCase()}</Badge>
                    <Badge tone={item.riskTier === "critical" ? "escalate" : item.riskTier === "warning" ? "clarify" : item.riskTier === "clean" ? "pass" : "neutral"}>{item.riskLabel}</Badge>
                    <Badge tone="neutral">{item.brandName}</Badge>
                    <Badge tone="neutral">Franchised</Badge>
                    <Badge tone="neutral">Rev {item.submission.revision}</Badge>
                  </>}
                />

                <RecordBody>
                  <RecordFacts items={[
                    { label: "Submitter", value: item.submission.submitterLabel },
                    { label: "Submitted", value: formatDate(item.submission.submittedAt) },
                    { label: "Audience", value: item.submission.campaign.audienceSegment ? describeAudience(item.submission.campaign.audienceSegment) : "Not set" },
                    { label: "Send date", value: formatDate(item.submission.campaign.sendDate) },
                  ]} />

                  <div className="space-y-1 rounded-lg bg-canvas px-4 py-3 text-[0.9375rem] leading-6">
                    <p className="grid items-baseline gap-x-3 sm:grid-cols-[5.25rem_1fr] font-medium text-ink">
                      <span className="font-label text-[0.8125rem] text-ink-soft">Subject:</span> <span className="min-w-0">{item.submission.draft.subject}</span>
                    </p>
                    {item.submission.draft.preheader && (
                      <p className="grid items-baseline gap-x-3 sm:grid-cols-[5.25rem_1fr] text-ink-soft">
                        <span className="font-label text-[0.8125rem] text-ink-soft">Preheader:</span> <span className="min-w-0">{item.submission.draft.preheader}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <CountStamp count={item.passCount} verdict="PASS" />
                    {item.clarifyCount > 0 && (
                      <CountStamp count={item.clarifyCount} verdict="CLARIFY" />
                    )}
                    {item.escalateCount > 0 && (
                      <CountStamp count={item.escalateCount} verdict="ESCALATE" />
                    )}
                    {item.missingElements > 0 && (
                      <Badge tone="escalate">{item.missingElements} missing elements</Badge>
                    )}
                    <span className="flex-1" />
                    {item.drift && (
                      <Badge tone="escalate">
                        Results drifted vs submission
                      </Badge>
                    )}
                    {isPending && item.checkMissing && (
                      <Badge tone="clarify">
                        Check record unavailable · re-check required
                      </Badge>
                    )}
                    {item.staleSources && (
                      <Badge tone="clarify">
                        Stale source detected
                      </Badge>
                    )}
                  </div>

                  {isReturned && item.submission.returnComment && (
                    <div className="rounded-lg bg-clarify-soft px-4 py-3 text-sm leading-6 ring-1 ring-clarify-line ring-inset">
                      <p className="font-semibold text-clarify">
                        Returned by {item.submission.reviewerLabel ?? "Brand reviewer"} on{" "}
                        {item.submission.reviewedAt ? formatDate(item.submission.reviewedAt) : "review"}:
                      </p>
                      <p className="mt-1 text-ink">{item.submission.returnComment}</p>
                    </div>
                  )}

                  {isApproved && (
                    <div className="rounded-lg bg-pass-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-pass-line ring-inset">
                      <strong className="font-semibold text-pass">Approved for send</strong> by {item.submission.reviewerLabel ?? "Brand reviewer"} on{" "}
                      {item.submission.reviewedAt ? formatDate(item.submission.reviewedAt) : "review"}.
                    </div>
                  )}

                  {item.submission.history.length > 0 && (
                    <div className="border-t border-line pt-4">
                      <button
                        type="button"
                        onClick={() => toggleHistory(item.submission.id)}
                        className="text-sm font-medium text-accent hover:underline max-sm:min-h-10"
                      >
                        {showHistory ? "Hide" : "Show"} revision history ({item.submission.history.length}{" "}
                        previous revision{item.submission.history.length === 1 ? "" : "s"})
                      </button>

                      {showHistory && (
                        <div className="mt-3 space-y-3">
                          {item.submission.history.map((rev) => {
                            const segs = diffSegments(rev.draft.body, item.submission.draft.body);
                            return (
                              <div
                                key={rev.revision}
                                className="space-y-3 border-t border-line py-4 text-sm leading-6"
                              >
                                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                                  <span className="font-heading text-base text-ink">Revision {rev.revision}</span>
                                  <span className="font-label text-[0.8125rem] tabular-nums text-ink-soft">{formatDate(rev.submittedAt)}</span>
                                </div>
                                {rev.returnComment && (
                                  <p className="rounded-lg bg-canvas px-4 py-3 text-ink-soft">
                                    <strong className="font-semibold text-ink">Feedback:</strong> &ldquo;{rev.returnComment}&rdquo;
                                  </p>
                                )}
                                {rev.diff && (
                                  <p className="max-w-[70ch] text-ink-soft">
                                    <strong className="font-semibold text-ink">Changes made in next revision:</strong> {rev.diff.summary}
                                  </p>
                                )}
                                <div className="rounded-lg border border-line px-4 py-3 text-sm leading-7 text-ink">
                                  <p className="mb-1 font-label text-[0.8125rem] text-ink-soft">Body word diff (Rev {rev.revision} vs Rev {item.submission.revision}):</p>
                                  {segs.map((s, idx) => {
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
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {isReturningThis && (
                    <div className="rounded-lg bg-canvas px-4 py-3 space-y-3">
                      <p className="font-heading text-sm text-ink">Return submission with feedback</p>
                      <textarea
                        rows={3}
                        value={returnComment}
                        onChange={(e) => setReturnComment(e.target.value)}
                        placeholder="Explain what needs to be changed before this email can be approved..."
                        className="w-full rounded-md border border-control bg-paper px-3 py-2 text-sm leading-6 text-ink"
                      />
                      {error && <p className="text-sm font-medium text-escalate">{error}</p>}
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setReturningId(null);
                            setReturnComment("");
                            setError(null);
                          }}
                        >
                          Cancel
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => handleReturnSubmit(item.submission.id)}
                          disabled={pending || returnComment.trim().length < 3}
                          busy={pending}
                        >
                          {pending ? "Returning…" : "Return to marketer"}
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
                    <ButtonLink href={`/review?submission=${item.submission.id}`} variant="primary" size="sm">
                      Open in Review
                    </ButtonLink>

                    {isPending && isReviewer && !isReturningThis && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setReturningId(item.submission.id);
                          setReturnComment("");
                          setError(null);
                        }}
                      >
                        Return with comments
                      </Button>
                    )}

                    {isPending && !isReviewer && (
                      <RolePrompt
                        className="text-sm"
                        message="Signed in as property marketer. Switch to Brand reviewer to return or approve:"
                        suggestPersonaId="rev-brand"
                      />
                    )}
                  </div>
                </RecordBody>
              </RecordPanel>
            );
          })}
        </ul>
      )}
      </div>
    </div>
  );
}
