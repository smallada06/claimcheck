"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Claim, Owner, Source, VerdictRecord } from "@/lib/domain/schemas";
import { CLAIM_TYPE_LABEL, linkLabel, REASON_LABEL } from "@/lib/domain/labels";
import { DECISION_TABLE } from "@/lib/verify/decision-table";
import { VerdictChip, VERDICT_STYLE } from "@/components/verdict";
import { ProvenanceBadge, StatusBadge } from "@/components/badges";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";

/**
 * Why this result: the decision-table rows whose conditions were true, in table order. The first one decides; any later
 * ones were outranked (e.g., a price that matches its source but lacks the all-in total).
 */
function DecisionTrace({ decision }: { decision: NonNullable<VerdictRecord["decision"]> }) {
  const rows = DECISION_TABLE.filter((r) => decision.flags.includes(r.flag) || r.rule === decision.rule);
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-ink-soft hover:text-ink max-sm:py-2.5">How ClaimCheck reached this result</summary>
      <ol className="mt-2 space-y-2 rounded-lg bg-canvas px-4 py-3 leading-6 group-data-stale/card:bg-paper">
        {rows.map((r) => {
          const fired = r.rule === decision.rule;
          return (
            <li key={r.rule} className={cn("flex gap-2", !fired && "text-muted")}>
              <span className="w-5 shrink-0 text-right tabular-nums">{r.rule}.</span>
              <span>
                <span className={fired ? "font-medium text-ink" : ""}>{r.condition}</span>{" "}
                {fired ? <VerdictChip verdict={r.result} size="sm" /> : <span className="italic">— also true, outranked</span>}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs leading-5 text-muted">
        {DECISION_TABLE.length} rows checked in order — legal, then conflicts, then information gaps, then verified; the first true row decides. A claim never passes by
        default.
      </p>
    </details>
  );
}

const CHECK_ICON = { pass: "✓", fail: "✗", na: "–" } as const;
const CHECK_COLOR = { pass: "text-pass", fail: "text-escalate", na: "text-muted" } as const;

export function ClaimCard({
  claim,
  verdict,
  sources,
  owner,
  focused,
  ticket,
  stale = false,
  busy,
  onFocus,
  onApplyFix,
  onTicket,
  passScope,
  order = 0,
}: {
  /** PASS only: what the pass confirms and what it does not (`gap`: the sentence has wording no claim covers). */
  passScope?: { note: string; gap: boolean };
  /** Place in the list, so the verdict stamps land one after another when a check's results arrive. */
  order?: number;
  claim: Claim;
  verdict: VerdictRecord;
  sources: Record<string, Source>;
  owner: Owner | undefined;
  focused: boolean;
  ticket?: { id: string; kind: "clarification" | "escalation" };
  /** The text changed after this check: the card describes old text and must not be acted on. */
  stale?: boolean;
  busy: boolean;
  onFocus: () => void;
  onApplyFix: () => void;
  onTicket: (kind: "clarification" | "escalation", note: string) => void;
}) {
  const [open, setOpen] = useState(verdict.result !== "PASS");
  const [composing, setComposing] = useState<null | "clarification" | "escalation">(null);
  const [note, setNote] = useState("");
  const expanded = open || focused;
  const matched = verdict.matchedSourceIds.map((id) => sources[id]).filter(Boolean);
  const style = VERDICT_STYLE[verdict.result];
  const showScope = verdict.result === "PASS" && passScope !== undefined;

  // The request form opens under the buttons that asked for it. The claim list scrolls inside its own region, so bring
  // the whole form (down to its Send button) into view and put the caret at the end of the suggested note.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const form = formRef.current;
    if (!composing || !form) return;
    const field = form.querySelector("textarea");
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(field.value.length, field.value.length);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    form.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [composing]);

  const startTicket = (kind: "clarification" | "escalation") => {
    setComposing(kind);
    setNote(
      kind === "clarification"
        ? `Please confirm "${claim.text}" for this campaign (${REASON_LABEL[verdict.reasonCode].toLowerCase()}).`
        : `Needs a decision: "${claim.text}" — ${REASON_LABEL[verdict.reasonCode].toLowerCase()}.`,
    );
  };

  return (
    <li
      id={`card-${claim.id}`}
      data-stale={stale || undefined}
      style={{ "--stamp-i": Math.min(order, 8) } as React.CSSProperties}
      // Stale = an old result: a dashed amber edge on a tinted card (its wells turn white) and the Stale badge. Text keeps
      // its full color: dimming it with opacity took muted text and the PASS stamp below 4.5:1.
      className={cn(
        "group/card overflow-clip rounded-xl border",
        stale ? "border-dashed border-clarify bg-canvas" : focused ? cn("bg-paper ring-2", style.ring, "border-transparent") : "border-line-strong bg-paper",
      )}
    >
      {/* Open, the head is the card's tinted strip; closed, the card is one plain row that tints on hover. */}
      <button
        type="button"
        onClick={() => { setOpen(!expanded); onFocus(); }}
        aria-expanded={expanded}
        className={cn(
          "flex w-full items-start gap-3 px-5 py-4 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
          !stale && (expanded ? "border-b border-line-strong bg-canvas" : "hover:bg-canvas"),
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <VerdictChip verdict={verdict.result} size="sm" className={stale ? undefined : "stamp-in"} />
            <span className="font-label text-[0.8125rem] text-ink">{CLAIM_TYPE_LABEL[claim.claimType]}</span>
            <span className="font-label text-xs text-ink-soft">· {REASON_LABEL[verdict.reasonCode]}</span>
            {stale && <Badge tone="clarify">Stale · re-check</Badge>}
            {claim.extractor === "llm" && <Badge tone="accent">LLM-found</Badge>}
            {verdict.link && (
              <Badge tone="neutral" data-testid="link-badge" title="The AI reading proposed this record; rules checked its status, scope, dates and figures. The match in meaning was judged by the model.">
                {linkLabel(verdict.link)}
              </Badge>
            )}
            {ticket && <Badge tone="accent">{ticket.kind === "clarification" ? "Clarification sent" : "Escalated"}</Badge>}
          </span>
          <span className="font-heading mt-2.5 block text-[1.0625rem] leading-6 text-ink">“{claim.text}”</span>
          {!expanded && (
            <span className="mt-1 block truncate text-[0.8125rem] text-ink-soft">
              {matched[0] ? matched[0].title : "No source found"} · {owner?.role}
            </span>
          )}
          {showScope && !expanded && passScope.gap && (
            <span data-testid="pass-scope" className="mt-1.5 block text-[0.8125rem] leading-5 text-ink-soft">
              {passScope.note}
            </span>
          )}
        </span>
        <span aria-hidden className="text-ink-soft">{expanded ? "▾" : "▸"}</span>
      </button>

      {expanded && (
        <div className={cn("space-y-4 px-5 py-4 text-sm", stale && "border-t border-clarify-line")}>
          <p className="leading-6 text-ink-soft">{verdict.explanation}</p>
          {showScope && (
            <p data-testid="pass-scope" className="border-l-2 border-line-strong pl-3 text-sm leading-6 text-ink-soft">
              {passScope.note}
            </p>
          )}

          {verdict.nextSteps && (
            <div className="rounded-lg bg-canvas px-4 py-3.5 text-sm group-data-stale/card:bg-paper">
              <p className="font-heading text-[0.9375rem] text-ink">What to do next</p>
              <p className="mt-1.5 leading-6 text-ink">{verdict.nextSteps.action}</p>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-line pt-3 text-sm text-ink-soft">
                <dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Ask</dt>
                <dd>{verdict.nextSteps.ownerRole}</dd>
                <dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Response</dt>
                <dd>within {verdict.nextSteps.slaHours} business hours (sample SLA) · then {verdict.nextSteps.escalatesTo}</dd>
                <dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">Helpline</dt>
                <dd>{verdict.nextSteps.helpline}</dd>
                {verdict.nextSteps.faqUrl && (
                  <>
                    <dt className="font-label text-[0.8125rem] leading-6 text-ink-soft">FAQ</dt>
                    <dd>
                      <a className="text-accent underline" href={verdict.nextSteps.faqUrl} target="_blank" rel="noreferrer" title="Sample link on a reserved .example domain">
                        {verdict.nextSteps.faqLabel}
                      </a>
                    </dd>
                  </>
                )}
              </dl>
            </div>
          )}

          {verdict.result !== "PASS" && (
            <div className="border-t border-line pt-4">
              <p className="font-heading text-[0.9375rem] text-ink">Suggested fix</p>
              <p className="mt-1.5 text-sm leading-6 text-ink">{verdict.fix.description}</p>
              {(verdict.fix.kind === "replace" || verdict.fix.kind === "replace_sentence") && (
                <p className="mt-2 text-sm leading-6">
                  <span className="text-ink-soft line-through">{verdict.fix.kind === "replace" ? claim.text : "the sentence"}</span> →{" "}
                  <span className="font-medium text-pass">{verdict.fix.replacement}</span>
                </p>
              )}
            </div>
          )}

          {verdict.result !== "PASS" && (
            <div className="flex flex-wrap gap-2">
              {verdict.fix.kind !== "none" && (
                <Button size="sm" onClick={onApplyFix} disabled={busy}>
                  {verdict.fix.kind === "remove_sentence" ? "Remove sentence" : "Apply suggested fix"}
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => startTicket("clarification")} disabled={busy || Boolean(ticket)}>
                Request clarification
              </Button>
              <Button size="sm" variant="secondary" onClick={() => startTicket("escalation")} disabled={busy || Boolean(ticket)}>
                Escalate
              </Button>
            </div>
          )}

          {composing && (
            <form
              ref={formRef}
              // Room under the Send button, clear of the list's bottom fade.
              className="scroll-mb-10 space-y-3 rounded-lg bg-canvas px-4 py-3.5 ring-1 ring-line ring-inset group-data-stale/card:bg-paper"
              onSubmit={(e) => {
                e.preventDefault();
                onTicket(composing, note);
                setComposing(null);
              }}
            >
              <label htmlFor={`note-${claim.id}`} className="block font-label text-[0.8125rem] text-ink-soft">
                {composing === "clarification" ? "Request clarification from" : "Escalate to"} {owner?.role}
              </label>
              <textarea id={`note-${claim.id}`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} className="w-full rounded-md border border-control bg-paper px-3 py-2 text-sm leading-6 focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30" />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" type="submit">
                  Send to owner inbox
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setComposing(null)} className="not-disabled:hover:bg-paper">
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {ticket && (
            <p role="status" data-testid="ticket-sent" className="rounded-lg bg-accent-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-accent/30 ring-inset">
              <strong className="font-semibold text-accent">{ticket.kind === "clarification" ? "Clarification sent" : "Escalated"}</strong> to {owner?.role ?? "the owner"}
              {" · "}
              <span className="font-mono text-xs text-ink-soft">{ticket.id}</span>.{" "}
              <Link href="/inbox" className="font-medium text-accent underline underline-offset-2">
                Open owner inbox
              </Link>
            </p>
          )}

          <details className="border-t border-line pt-4 text-sm">
            <summary className="cursor-pointer font-label text-[0.8125rem] text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent max-sm:py-2.5">Evidence and check details</summary>
            <div className="mt-3 space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg bg-canvas px-4 py-3 group-data-stale/card:bg-paper">
                  <p className="font-label text-xs text-ink-soft">Source</p>
                  {matched.length ? (
                    matched.slice(0, 3).map((s) => (
                      <div key={s.id} className="mt-1">
                        <p className="text-sm leading-5 font-medium text-ink">{s.title}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <StatusBadge status={s.status} />
                          <ProvenanceBadge provenance={s.provenance} />
                          <span className="font-mono text-xs text-muted">{s.id} {s.version}</span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="mt-1 text-sm font-medium text-escalate">No source found</p>
                  )}
                </div>
                <div className="rounded-lg bg-canvas px-4 py-3 group-data-stale/card:bg-paper">
                  <p className="font-label text-xs text-ink-soft">Owner</p>
                  <p className="mt-1 text-sm leading-5 font-medium text-ink">{owner?.role}</p>
                  <p className="text-xs leading-5 text-ink-soft">{owner?.team}</p>
                  {verdict.routedBecause && <p className="mt-1 text-xs leading-5 text-muted">{verdict.routedBecause}</p>}
                </div>
              </div>

              {verdict.authority && (
                <p className="text-xs leading-5 text-ink-soft">
                  Authority: <span className="font-medium text-ink">{verdict.authority.authorityLabel}</span> · {verdict.authority.label}
                </p>
              )}
              <ul className="space-y-1" aria-label="Checks">
                {verdict.checks.map((k) => (
                  <li key={k.id} className="flex gap-2 text-[0.8125rem] leading-5">
                    <span aria-hidden className={cn("w-3 shrink-0 font-bold", CHECK_COLOR[k.status])}>
                      {CHECK_ICON[k.status]}
                    </span>
                    <span className="sr-only">{k.status}: </span>
                    <span>
                      <span className="font-medium text-ink">{k.label}.</span> <span className="text-ink-soft">{k.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>

              {verdict.decision && <DecisionTrace decision={verdict.decision} />}
            </div>
          </details>

        </div>
      )}
    </li>
  );
}
