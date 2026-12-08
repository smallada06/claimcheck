import type { Owner } from "@/lib/domain/schemas";
import type { RuntimeState, Ticket } from "./types";

/**
 * Response SLAs for owner tickets (sponsor feedback F10). Business hours = every hour of Monday–Friday (UTC, for a
 * deterministic demo); weekends don't count. The demo clock can be moved forward ("simulate 24 business hours"), and
 * open tickets past their due time are auto-escalated to the owner's escalation role. Pure functions over state.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** `start` plus `hours` business hours, skipping Saturdays and Sundays (UTC). */
export function addBusinessHours(startMs: number, hours: number): number {
  let t = startMs;
  let remaining = hours * HOUR;
  while (remaining > 0) {
    const day = new Date(t).getUTCDay();
    const midnight = Math.floor(t / DAY) * DAY + DAY;
    if (day === 0 || day === 6) {
      t = midnight;
      continue;
    }
    const chunk = Math.min(remaining, midnight - t);
    t += chunk;
    remaining -= chunk;
  }
  return t;
}

export interface SlaStatus {
  dueAt: number;
  remainingMs: number;
  breached: boolean;
}

export function slaStatus(ticket: Pick<Ticket, "dueAt" | "status">, nowMs: number): SlaStatus | null {
  if (!ticket.dueAt) return null;
  const dueAt = Date.parse(ticket.dueAt);
  return { dueAt, remainingMs: dueAt - nowMs, breached: ticket.status === "open" && nowMs > dueAt };
}

/** "23h 10m", "2d 4h" — for countdowns. */
export function formatSpan(ms: number): string {
  const m = Math.max(0, Math.round(Math.abs(ms) / 60_000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const min = m % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${min}m` : `${min}m`;
}

/** The demo's "now" lives in ./clock (sample-data anchor + simulated offset); re-exported for existing imports. */
export { demoNow } from "./clock";

/** Escalate every open ticket whose SLA has passed (once). Mutates and returns the escalated tickets. */
export function autoEscalate(state: Pick<RuntimeState, "tickets">, nowMs: number, owners: Owner[]): Ticket[] {
  const done: Ticket[] = [];
  for (const t of state.tickets) {
    const s = slaStatus(t, nowMs);
    if (!s?.breached || t.escalation) continue;
    const owner = owners.find((o) => o.id === t.ownerId);
    t.escalation = {
      at: new Date(nowMs).toISOString(),
      to: owner?.escalatesTo ?? "Marketing governance",
      reason: `No answer from ${owner?.role ?? t.ownerId} within the ${owner?.slaHours ?? 24}-business-hour SLA.`,
    };
    done.push(t);
  }
  return done;
}
