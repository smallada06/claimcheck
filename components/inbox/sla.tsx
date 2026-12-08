"use client";

import { useEffect, useState, useTransition } from "react";
import { plural } from "@/lib/format";
import { useRouter } from "next/navigation";
import { simulateTimeAction } from "@/app/actions/registry";
import { Button } from "@/components/ui/button";
import { formatSpan, slaStatus } from "@/lib/runtime/sla";
import type { Ticket } from "@/lib/runtime/types";
import { cn } from "@/lib/cn";

/** Live SLA countdown on the demo clock. `offsetMs` is the total offset from real time (sample-data base + simulated). */
export function SlaCountdown({ ticket, offsetMs, slaHours }: { ticket: Ticket; offsetMs: number; slaHours: number }) {
  const [now, setNow] = useState(() => Date.now() + offsetMs);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offsetMs), 30_000);
    return () => clearInterval(t);
  }, [offsetMs]);
  const s = slaStatus(ticket, now);
  if (!s) return null;
  if (ticket.status === "resolved") {
    const at = ticket.resolution ? Date.parse(ticket.resolution.at) : now;
    const within = at <= s.dueAt;
    return <span className={cn("text-sm font-medium", within ? "text-pass" : "text-clarify")}>{within ? "Answered within SLA" : "Answered after the SLA"}</span>;
  }
  return (
    <span suppressHydrationWarning className={cn("inline-flex flex-wrap items-center gap-x-1 text-sm", s.breached ? "font-medium text-escalate" : "text-ink")}>
      {s.breached ? (Math.abs(s.remainingMs) < 60_000 ? "SLA just passed" : `SLA passed ${formatSpan(s.remainingMs)} ago`) : `Due in ${formatSpan(s.remainingMs)}`}
      <span className="font-normal text-ink-soft">· {slaHours} business-hour SLA</span>
    </span>
  );
}

/** Demo control: move the clock forward 24 business hours; unanswered tickets past their SLA auto-escalate. */
export function SimulateTimeButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        busy={pending}
        onClick={() =>
          start(async () => {
            const r = await simulateTimeAction();
            setMsg(r.escalated ? `${plural(r.escalated, "ticket")} auto-escalated.` : "No open ticket passed its SLA.");
            router.refresh();
          })
        }
      >
        {pending ? "Moving the clock…" : "Simulate 24 business hours passing"}
      </Button>
      {msg && (
        <span className="text-sm text-ink-soft" role="status">
          {msg}
        </span>
      )}
    </span>
  );
}

/**
 * The demo clock, refreshed every 30 s. `offsetMs` is the total offset from real time (sample-data base + simulated);
 * `simulatedMs` is only the part moved forward in the demo; `anchorLabel` is set when the sample-data clock is on.
 */
export function DemoClock({ offsetMs, simulatedMs, anchorLabel }: { offsetMs: number; simulatedMs: number; anchorLabel: string | null }) {
  const [now, setNow] = useState(() => Date.now() + offsetMs);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offsetMs), 30_000);
    return () => clearInterval(t);
  }, [offsetMs]);
  return (
    <span className="min-w-0 text-ink-soft">
      Demo clock: <strong className="font-semibold text-ink tabular-nums" suppressHydrationWarning>{new Date(now).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</strong>
      {simulatedMs > 0 && <span className="text-ink-soft"> (moved forward {Math.round(simulatedMs / 3_600_000)} h)</span>}
      {anchorLabel && <span className="text-[0.8125rem] text-muted"> · Sample-data clock: starts on {anchorLabel} when the app starts or the demo is reset</span>}
    </span>
  );
}
