"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Source } from "@/lib/domain/schemas";
import type { Ticket } from "@/lib/runtime/types";
import { REASON_LABEL } from "@/lib/domain/labels";
import { formatWindow } from "@/lib/dates";
import { properties } from "@/data/properties";
import { withoutPending } from "@/data/sources";
import { resolveTicketAction } from "@/app/actions/registry";
import { VerdictChip } from "@/components/verdict";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/badges";
import { SlaCountdown } from "./sla";
import { can } from "@/lib/auth/permissions";
import type { Persona } from "@/data/personas";
import { RolePrompt } from "@/components/auth/role-prompt";
import { RecordPanel, RecordHeader, RecordBody, RecordFacts } from "@/components/records/record";
import { markResume } from "@/components/review/state";

export function TicketCard({
  ticket: t,
  sources,
  ownerRole,
  slaHours,
  clockOffsetMs,
  persona,
}: {
  ticket: Ticket;
  sources: Source[];
  ownerRole: string;
  slaHours: number;
  clockOffsetMs: number;
  persona?: Persona;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const draftSource = sources.find((s) => s.status === "draft" && s.ownerId === t.ownerId);
  const property = properties.find((p) => p.id === t.campaign.propertyId)?.name;
  const canResolve = persona ? can(persona, "resolveTicket", { ownerId: t.ownerId, ticket: t }) : { ok: true as const };
  const disabledReason = !canResolve.ok ? `Only ${ownerRole} can answer this request.` : undefined;

  const resolve = (approve: boolean) =>
    start(async () => {
      await resolveTicketAction({
        ticketId: t.id,
        // The record stops being "(pending)" the moment this goes through, so the note doesn't call it that.
        note: note.trim() || (approve ? `Approved ${withoutPending(draftSource?.title ?? "the source")}` : "Reviewed and resolved"),
        approveSourceId: approve ? draftSource!.id : null,
        by: ownerRole,
      });
      router.refresh();
    });

  return (
    <RecordPanel>
      <RecordHeader
        title={t.items && t.items.length > 0 ? `Items (${t.items.length}):` : `“${t.claimText}”`}
        id={t.id}
        marks={<>
          <Badge tone={t.kind === "clarification" ? "clarify" : "escalate"}>{t.kind === "clarification" ? "Clarification" : "Escalation"}</Badge>
          <VerdictChip verdict={t.result} size="sm" />
          <span className="font-label text-[0.8125rem] text-ink-soft">{REASON_LABEL[t.reasonCode]}</span>
          {t.status === "open" && (canResolve.ok ? <Badge tone="pass">You can answer</Badge> : <span className="font-label text-[0.8125rem] text-ink-soft">Awaiting {ownerRole}</span>)}
        </>}
      />
      <RecordBody>
        <RecordFacts items={[
          { label: "Created", value: new Date(t.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) },
          { label: "Property", value: property },
          { label: "Stay", value: formatWindow(t.campaign.stayWindow) },
          { label: "Requested by", value: t.requestedBy },
          { label: "SLA", value: <SlaCountdown key={clockOffsetMs} ticket={t} offsetMs={clockOffsetMs} slaHours={slaHours} /> },
        ]} />
      {t.escalation && (
        <p className="rounded-lg bg-escalate-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-escalate-line ring-inset">
          <strong className="font-semibold text-escalate">Auto-escalated</strong> to {t.escalation.to} — {t.escalation.reason}
        </p>
      )}
      {t.items && t.items.length > 0 ? (
        <div className="space-y-2">
          <ul className="divide-y divide-line rounded-lg bg-canvas px-4 text-sm leading-6">
            {t.items.map((item, idx) => (
              <li key={idx} className="space-y-1 py-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <VerdictChip verdict={item.result} size="sm" />
                  <span className="font-medium text-ink">“{item.claimText}”</span>
                  <span className="font-label text-[0.8125rem] text-ink-soft">({REASON_LABEL[item.reasonCode]})</span>
                </div>
                <p className="max-w-[75ch] text-ink-soft">{item.explanation}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="max-w-[75ch] text-sm leading-6 text-ink-soft">{t.explanation}</p>
      )}
      {t.requestNote && <p className="rounded-lg bg-canvas px-4 py-3 text-[0.9375rem] leading-6 text-ink">{t.requestNote}</p>}
      {sources.length > 0 && (
        <ul className="space-y-1.5 border-t border-line pt-4">
          {sources.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-6">
              <StatusBadge status={s.status} />
              <span className="text-ink">{s.title}</span>
              <span className="font-mono text-xs text-muted">
                {s.id} {s.version}
              </span>
            </li>
          ))}
        </ul>
      )}

      {t.status === "resolved" && t.resolution ? (
        <div className="rounded-lg bg-pass-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-pass-line ring-inset">
          <strong className="font-semibold text-pass">Resolved</strong> by {t.resolution.by}: {t.resolution.note}
          {t.resolution.action === "approved_source" && (
            <>
              {" "}
              — source approved.{" "}
              <Link href="/review" onClick={markResume} className="font-medium text-accent underline underline-offset-2">
                Back to the review to re-check
              </Link>
            </>
          )}
        </div>
      ) : (
        <form
          className="space-y-3 border-t border-line pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            resolve(false);
          }}
        >
          {!canResolve.ok && (
            <RolePrompt
              message={`Only ${ownerRole} can answer this request.`}
              suggestPersonaId={canResolve.suggestPersonaId}
              className="mb-2"
            />
          )}
          <label htmlFor={`res-${t.id}`} className="sr-only">
            Resolution note
          </label>
          <textarea
            id={`res-${t.id}`}
            rows={2}
            value={note}
            disabled={!canResolve.ok || pending}
            title={disabledReason}
            onChange={(e) => setNote(e.target.value)}
            placeholder={draftSource ? "e.g., December rates are confirmed." : "Resolution note"}
            className="w-full rounded-md border border-control bg-paper px-3 py-2 text-sm leading-6 text-ink disabled:cursor-not-allowed disabled:bg-canvas disabled:text-muted"
          />
          <div className="flex flex-wrap justify-end gap-2">
            {draftSource && (
              <Button size="sm" disabled={!canResolve.ok || pending} title={disabledReason} onClick={() => resolve(true)}>
                Approve draft source & resolve
              </Button>
            )}
            <Button size="sm" variant="secondary" type="submit" disabled={!canResolve.ok || pending} title={disabledReason}>
              Resolve with note
            </Button>
          </div>
        </form>
      )}
      </RecordBody>
    </RecordPanel>
  );
}
