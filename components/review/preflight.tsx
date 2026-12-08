"use client";

import { useEffect, useState } from "react";
import type { CheckResponse } from "@/lib/api/v1";
import type { Campaign, EmailDraft, EmailPart } from "@/lib/domain/schemas";
import { REASON_LABEL } from "@/lib/domain/labels";
import { PREFLIGHT_DEBOUNCE_MS, preflightRequest, preflightView, type Preflight, type PreflightIssue } from "@/lib/review/preflight";
import { VerdictChip } from "@/components/verdict";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { keyOf } from "./state";
import { VerdictCounts } from "./verdict-counts";

type Result = { key: string; view: Preflight } | { key: string; error: string };

const PART_LABEL: Record<EmailPart, string> = { subject: "Subject", preheader: "Preheader", body: "Body" };
const UNAVAILABLE = "Pre-flight couldn't check this draft. The full check in Step 4 still works.";
const NO_SEGMENT = "Choose an audience segment in Step 1 to run pre-flight: member and elite-tier perks are checked against who receives the email.";

/** The API's reason for refusing the request (e.g., a region that isn't the hotel's), when it gives one. */
function refusal(body: unknown): string {
  const issue = (body as { issues?: Array<{ message?: string }> } | null)?.issues?.[0]?.message;
  return issue ? `Pre-flight couldn't check this draft: ${issue} The full check in Step 4 still works.` : UNAVAILABLE;
}

/**
 * Checks the draft a moment after typing stops (lib/review/preflight.ts). A newer edit aborts the request in flight, so
 * an older result can never overwrite a newer one; `fresh` says whether the result describes the text on screen.
 */
function usePreflight(campaign: Campaign, draft: EmailDraft, enabled: boolean) {
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const key = keyOf(campaign, draft);
    // The check API requires a recipient segment; say so instead of sending a request that will be refused.
    if (!campaign.audienceSegment) {
      const t = setTimeout(() => setResult({ key, error: NO_SEGMENT }), 0);
      return () => clearTimeout(t);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/v1/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(preflightRequest(campaign, draft)),
          signal: ctrl.signal,
        });
        const body: unknown = await res.json();
        if (ctrl.signal.aborted) return;
        setResult(res.ok ? { key, view: preflightView(body as CheckResponse) } : { key, error: refusal(body) });
      } catch {
        if (!ctrl.signal.aborted) setResult({ key, error: UNAVAILABLE });
      }
    }, PREFLIGHT_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [campaign, draft, enabled]);
  return { result, fresh: result !== null && result.key === keyOf(campaign, draft) };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function headline({ summary, missing }: Preflight): string {
  const open = summary.clarify + summary.escalate;
  const gaps = missing.length ? ` · ${plural(missing.length, "required element")} missing` : "";
  if (!summary.claims) return `No claims to check yet${gaps}`;
  if (!open && !missing.length) return `All ${plural(summary.claims, "claim")} pass so far`;
  return `${open} of ${plural(summary.claims, "claim")} ${open === 1 ? "needs" : "need"} attention${gaps}`;
}

export function PreflightPanel({
  campaign,
  draft,
  llm,
  onShow,
  className,
}: {
  campaign: Campaign;
  draft: EmailDraft;
  llm: boolean;
  /** Select the claim's text in the editor. */
  onShow: (issue: PreflightIssue) => void;
  className?: string;
}) {
  const empty = !draft.subject.trim() && !draft.preheader.trim() && !draft.body.trim();
  const { result, fresh } = usePreflight(campaign, draft, !empty);
  const status = empty ? "No draft yet" : !result ? "Checking…" : "error" in result ? result.error : headline(result.view);
  return (
    <Card className={className}>
      <section aria-labelledby="preflight-h">
        <CardHeader className="flex items-start justify-between gap-3">
          <div>
            <CardTitle id="preflight-h">Pre-flight</CardTitle>
            <p className="mt-1 text-sm leading-6 text-ink-soft">Checks the draft whenever you pause typing, with the same rules as Step 4.</p>
          </div>
          <Badge>Live · rules</Badge>
        </CardHeader>
        <CardBody className="space-y-3 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <p role="status" className={cn("font-medium", result && "error" in result && !empty ? "text-clarify" : "text-ink")}>
              {status}
            </p>
            {!empty && result && !fresh && <span className="shrink-0 font-label text-xs text-ink-soft">Updating…</span>}
          </div>
          {empty ? (
            <p className="leading-6 text-ink-soft">Generate or paste a draft to see, while you write, which claims would need a source or an owner before the full check.</p>
          ) : (
            result && "view" in result && <Findings view={result.view} fresh={fresh} onShow={onShow} />
          )}
          <p className="border-t border-line pt-3 text-[0.8125rem] leading-5 text-ink-soft">
            Nothing is recorded and nothing can be approved from here. The check in Step 4 is the one that counts
            {llm ? "; with the LLM on, it can also find claims these rules miss" : ""}.
          </p>
        </CardBody>
      </section>
    </Card>
  );
}

function Findings({ view, fresh, onShow }: { view: Preflight; fresh: boolean; onShow: (issue: PreflightIssue) => void }) {
  const { summary, issues, more, missing } = view;
  return (
    // While a newer result is on its way the "Updating…" note says so; nothing is dimmed (opacity took text below 4.5:1).
    <div className="space-y-3" aria-busy={!fresh || undefined}>
      <VerdictCounts size="sm" counts={{ PASS: summary.pass, CLARIFY: summary.clarify, ESCALATE: summary.escalate }} />
      {issues.length > 0 && (
        <ul className="border-t border-line" aria-label="Claims that need attention">
          {issues.map((issue) => (
            <li key={issue.id}>
              <button
                type="button"
                onClick={() => onShow(issue)}
                className="w-full border-b border-line px-2 py-3 text-left hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
              >
                <span className="flex items-start gap-2">
                  <VerdictChip verdict={issue.verdict} size="sm" className="mt-0.5 shrink-0" />
                  <span className="min-w-0">
                    <span className="line-clamp-2 font-medium text-ink">“{issue.text}”</span>
                    <span className="mt-0.5 block text-[0.8125rem] leading-5 text-ink-soft">
                      {[REASON_LABEL[issue.reason], issue.ownerRole && `Owner: ${issue.ownerRole}`, PART_LABEL[issue.part]].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </span>
                <span className="sr-only"> (select it in the draft)</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {more > 0 && <p className="text-[0.8125rem] text-ink-soft">+ {more} more in the full check.</p>}
      {missing.length > 0 && (
        <p className="rounded-lg bg-escalate-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-escalate-line ring-inset">
          <strong className="font-semibold text-escalate">Missing · blocks approval:</strong> {missing.join(" · ")}
        </p>
      )}
    </div>
  );
}
