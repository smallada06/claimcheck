import type { Persona } from "@/data/personas";
import type { Registry } from "@/lib/domain/registry";
import type { RuntimeState } from "@/lib/runtime/types";
import { driftReport } from "./drift";
import { canViewSubmission } from "./queue";

/**
 * The live counts on the masthead: how much work waits on each workflow page, so the closed loop is visible from any
 * page. Pure over the runtime state and the effective registry; the same numbers the pages themselves show.
 * - queue: for a reviewer, franchise submissions awaiting review plus other reviewers' escalation overrides awaiting a
 *   co-sign (nobody co-signs their own); for a
 *   franchise marketer, their own submissions returned with feedback. Other personas see none (the queue isn't theirs).
 * - inbox: open owner tickets plus open monitoring alerts.
 * - approved: approved emails with a claim that no longer passes against the registry as it is now (drift), re-checked
 *   by the same deterministic verifier /approved uses.
 */
export interface NavCounts {
  queue: number;
  inbox: number;
  approved: number;
}

export function navCounts(state: RuntimeState, registry: Registry, persona: Persona): NavCounts {
  const visible = state.submissions.filter((s) => canViewSubmission(persona, s));
  const queue =
    persona.kind === "reviewer"
      ? visible.filter((s) => s.status === "pending").length + (state.overrideRequests ?? []).filter((r) => r.status === "awaiting_cosign" && r.requestedBy.personaId !== persona.id).length
      : persona.kind === "marketer"
        ? visible.filter((s) => s.status === "returned").length
        : 0;
  const inbox = state.tickets.filter((t) => t.status === "open").length + (state.alerts ?? []).filter((a) => a.status === "open").length;
  let approved = 0;
  for (const audit of state.audits) {
    try {
      if (driftReport(audit, registry).status === "drifted") approved++;
    } catch {
      // A record that can't be re-checked is shown on /approved itself; the masthead count never breaks the page.
    }
  }
  return { queue, inbox, approved };
}
