import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { ResetDemo } from "@/components/reset-demo";
import { EmptyState } from "@/components/empty-state";
import { TicketCard } from "@/components/inbox/ticket-card";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CLAIM_TYPE_LABEL } from "@/lib/domain/labels";
import { effectiveRegistry, readState } from "@/lib/runtime/store";
import { DemoClock, SimulateTimeButton } from "@/components/inbox/sla";
import { currentPersona } from "@/lib/auth/session";
import { AcknowledgeAlertButton } from "@/components/inbox/acknowledge-alert-button";
import { cn } from "@/lib/cn";
import { clientClockOffsetMs, clockInfo } from "@/lib/runtime/clock";
import { formatDate } from "@/lib/dates";

export const metadata: Metadata = { title: "Owner inbox" };
export const dynamic = "force-dynamic";

export default async function InboxPage() {
  const persona = await currentPersona();
  const state = readState();
  const clockOffset = clientClockOffsetMs(state);
  const clock = clockInfo();
  const registry = effectiveRegistry(state);
  const open = state.tickets.filter((t) => t.status === "open").length;

  const alerts = state.alerts ?? [];
  const openAlertsCount = alerts.filter((a) => a.status === "open").length;

  const alertsByOwner = new Map<string, { ownerId: string; ownerRole: string; alerts: typeof alerts }>();
  for (const a of alerts) {
    const alertOwners = a.owners.length > 0 ? a.owners : [{ id: "own-brand", role: "Brand Standards" }];
    for (const o of alertOwners) {
      const existing = alertsByOwner.get(o.id) ?? { ownerId: o.id, ownerRole: o.role, alerts: [] };
      if (!existing.alerts.some((x) => x.id === a.id)) {
        existing.alerts.push(a);
      }
      alertsByOwner.set(o.id, existing);
    }
  }
  return (
    <>
      <PageHeader
        rule={false}
        title="Clarifications and escalations, routed to one owner per content type"
        description="Each content type has exactly one owner per operating model. Owners answer within a response SLA (sample: 24 business hours); unanswered tickets escalate automatically. When an owner resolves a ticket — for example, approving December rates — the review re-check passes. That closes the loop."
        actions={<ResetDemo />}
      />
      <div className="mb-10 flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-line-strong py-4 text-sm leading-6">
        <DemoClock key={clockOffset} offsetMs={clockOffset} simulatedMs={state.clockOffsetMs} anchorLabel={clock.anchor ? formatDate(clock.anchor) : null} />
        <span className="flex-1" />
        <SimulateTimeButton />
      </div>
      {state.tickets.length === 0 ? (
        <EmptyState title="No tickets yet" action={<ButtonLink href="/review">Start a review</ButtonLink>}>
          In the review workspace, use “Request clarification” or “Escalate” on any claim. Try the “Courtyard business promo — December rates not set” scenario.
        </EmptyState>
      ) : (
        <div className="space-y-10">
          <p className="font-label text-[0.9375rem] tabular-nums text-ink-soft">
            {open} open · {state.tickets.length - open} resolved
          </p>
          {registry.owners
            .filter((o) => state.tickets.some((t) => t.ownerId === o.id))
            .map((o) => {
            const tickets = state.tickets.filter((t) => t.ownerId === o.id).sort((a, b) => Number(a.status === "resolved") - Number(b.status === "resolved"));
            const canAnswer = persona.kind === "owner" && Boolean(persona.ownerIds?.includes(o.id));
            const card = (t: (typeof tickets)[number]) => (
              <TicketCard
                key={t.id}
                ticket={t}
                ownerRole={o.role}
                slaHours={o.slaHours}
                clockOffsetMs={clockOffset}
                sources={t.sourceIds.map((id) => registry.sources.find((s) => s.id === id)!).filter(Boolean)}
                persona={persona}
              />
            );
            return (
              <section key={o.id} aria-labelledby={`owner-${o.id}`}>
                <div className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-b border-line-strong pb-3">
                  <div className="min-w-0 max-w-[75ch]">
                    <h2 id={`owner-${o.id}`} className="font-heading text-lg leading-7 text-ink">
                      {o.role}
                    </h2>
                    <p className="mt-0.5 text-sm leading-6 text-ink-soft">
                      {o.team} · owns {o.owns.map((t) => CLAIM_TYPE_LABEL[t]).join(", ")} · SLA {o.slaHours} business hours · escalates to {o.escalatesTo}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:pt-1">
                    {canAnswer && <Badge tone="pass">You can answer</Badge>}
                    <Badge tone={tickets.some((t) => t.status === "open") ? "clarify" : "neutral"}>{tickets.filter((t) => t.status === "open").length} open</Badge>
                  </div>
                </div>
                {tickets.length === 0 ? (
                  <p className="text-sm leading-6 text-ink-soft">Nothing waiting.</p>
                ) : (
                  <div className="space-y-8">
                    {tickets.some((t) => t.status === "open") && <div><h3 className="font-heading mb-3 text-base text-ink">Open tickets</h3><ul className="space-y-4">
                    {tickets.filter((t) => t.status === "open").map(card)}
                    </ul></div>}
                    {tickets.some((t) => t.status === "resolved") && <div><h3 className="font-heading mb-3 text-base text-ink">Resolved tickets</h3><ul className="space-y-4">
                    {tickets.filter((t) => t.status === "resolved").map(card)}
                    </ul></div>}
                  </div>
                )}
              </section>
            );
          })}
          <p className="max-w-[90ch] text-sm leading-6 text-ink-soft">
            Nothing waiting for:{" "}
            {registry.owners
              .filter((o) => !state.tickets.some((t) => t.ownerId === o.id))
              .map((o) => o.role)
              .join(" · ")}
          </p>
        </div>
      )}

      {/* Monitoring alerts section (R6.10) */}
      <section className="mt-14" aria-labelledby="monitoring-alerts-heading">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <div className="min-w-0 max-w-[70ch]">
            <h2 id="monitoring-alerts-heading" className="font-heading text-xl text-ink">
              Monitoring alerts
            </h2>
            <p className="mt-1 text-sm leading-6 text-ink-soft">
              Automated alerts raised when approved emails drift against current sources, approach valid-until expiration, or rely on stale records.
            </p>
          </div>
          <Badge className="sm:mt-1" tone={openAlertsCount > 0 ? "clarify" : "neutral"}>
            {openAlertsCount} open · {alerts.length - openAlertsCount} acknowledged
          </Badge>
        </div>

        {alerts.length === 0 ? (
          <p className="rounded-lg bg-canvas px-4 py-3 text-sm leading-6 text-ink-soft ring-1 ring-line ring-inset">
            No monitoring alerts recorded. All monitored emails are within their valid windows and current against the authority registry.
          </p>
        ) : (
          <div className="space-y-8">
            {[...alertsByOwner.values()].map((group) => {
              const canAckGroup =
                persona.kind === "reviewer" ||
                persona.kind === "admin" ||
                (persona.kind === "owner" && Boolean(persona.ownerIds?.includes(group.ownerId)));
              const openInGroup = group.alerts.filter((a) => a.status === "open").length;

              return (
                <div key={group.ownerId} className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-heading text-base text-ink">
                      {group.ownerRole}
                    </h3>
                    <span className="flex-1" />
                    {canAckGroup && <Badge tone="pass">You can acknowledge</Badge>}
                    <Badge tone={openInGroup > 0 ? "clarify" : "neutral"}>
                      {openInGroup} open
                    </Badge>
                  </div>
                  <ul className="divide-y divide-line border-y border-line-strong">
                    {group.alerts.map((a) => (
                      <li
                        key={a.id}
                        className={cn("space-y-1.5 py-4 text-sm leading-6", a.status !== "open" && "text-ink-soft")}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <Badge tone={a.kind === "expired" || a.kind === "drift" ? "escalate" : "clarify"}>
                              {a.kind}
                            </Badge>
                            <span className="font-semibold text-ink">{a.hotel}</span>
                            <span className="text-ink-soft">&ldquo;{a.subject}&rdquo;</span>
                            <span className="break-all font-mono text-xs text-muted">({a.auditId})</span>
                          </div>
                          <div className="shrink-0">
                            {a.status === "open" ? (
                              <AcknowledgeAlertButton alert={a} persona={persona} />
                            ) : (
                              <span className="font-medium text-pass">
                                ✓ Acknowledged by {a.acknowledgedBy?.label ?? "reviewer"}{" "}
                                {a.acknowledgedAt && `on ${new Date(a.acknowledgedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="max-w-[75ch] text-sm leading-6 text-ink-soft">{a.detail}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </section>
      {state.activity.length > 0 && (
        <section className="mt-14" aria-labelledby="activity-h">
          <h2 id="activity-h" className="mb-5 font-heading text-xl text-ink">
            Activity log <span className="font-sans text-sm font-normal tracking-normal text-ink-soft">· times on the demo clock</span>
          </h2>
          <ol className="overflow-clip rounded-xl border border-line-strong bg-paper text-sm leading-6">
            {state.activity.slice(0, 25).map((a, i) => (
              <li key={i} className="grid border-line not-first:border-t sm:grid-cols-[12rem_1fr]">
                <span className="px-4 pt-3 font-label text-[0.8125rem] leading-6 tabular-nums text-ink-soft sm:border-r sm:border-line sm:bg-canvas sm:py-3 sm:pl-5">{new Date(a.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</span>
                <span className="px-4 pb-3 text-ink sm:py-3 sm:pl-5">{a.message}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm leading-6 text-ink-soft">
            Changes made for this demo are visible in the <Link className="text-accent underline" href="/sources">authority registry</Link>.
          </p>
        </section>
      )}
    </>
  );
}
