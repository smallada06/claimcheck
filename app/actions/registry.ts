"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { plural } from "@/lib/format";
import { withoutPending } from "@/data/sources";
import { z } from "zod";
import { DateWindow, SourceStatus } from "@/lib/domain/schemas";
import { staticRegistry } from "@/lib/domain/registry";
import { effectiveRegistry, logActivity, readState, resetState, updateState } from "@/lib/runtime/store";
import { addBusinessHours, autoEscalate } from "@/lib/runtime/sla";
import { demoIso, demoNow } from "@/lib/runtime/clock";
import type { RuntimeState, SourceOverride } from "@/lib/runtime/types";
import { impactOf } from "@/lib/review/drift";
import { currentPersona } from "@/lib/auth/session";
import { PERSONA_COOKIE } from "@/lib/auth/session-cookie";
import { can, PermissionDeniedError } from "@/lib/auth/permissions";

/** Demo editing of the registry. Writes runtime overrides to /.runtime — never to /data. */

const OverrideInput = z.object({
  sourceId: z.string(),
  status: SourceStatus,
  publishWindow: DateWindow,
  bookingWindow: DateWindow.nullable(),
  stayWindow: DateWindow.nullable(),
  note: z.string().max(500),
  by: z.string().max(120).optional(),
});
type OverrideInput = z.infer<typeof OverrideInput>;

function toOverride(o: OverrideInput, at: string, personaLabel: string, personaId?: string): SourceOverride {
  const base = staticRegistry.sources.find((s) => s.id === o.sourceId);
  if (!base) throw new Error("Unknown source");
  return {
    status: o.status,
    publishWindow: o.publishWindow,
    bookingWindow: base.bookingWindow ? (o.bookingWindow ?? base.bookingWindow) : undefined,
    stayWindow: base.stayWindow ? (o.stayWindow ?? base.stayWindow) : undefined,
    note: o.note || "Edited in the authority registry (demo)",
    updatedAt: at,
    by: personaLabel,
    byId: personaId,
  };
}

/** Approved emails that the proposed override would change, compared with the registry as it is now. */
function impactFor(state: RuntimeState, o: OverrideInput, personaLabel: string, personaId?: string) {
  const next: RuntimeState = { ...state, overrides: { ...state.overrides, [o.sourceId]: toOverride(o, demoIso(state), personaLabel, personaId) } };
  return impactOf(state.audits, effectiveRegistry(state), effectiveRegistry(next));
}

export type ImpactPreview = ReturnType<typeof impactOf>;

/** Preview, before saving: which approved emails would drift if this edit were saved (no state is written). */
export async function impactPreviewAction(input: unknown): Promise<ImpactPreview> {
  const o = OverrideInput.parse(input);
  const persona = await currentPersona();
  return impactFor(readState(), o, persona.label, persona.id);
}

export async function saveOverrideAction(input: unknown): Promise<{ ok: true }> {
  const o = OverrideInput.parse(input);
  const base = staticRegistry.sources.find((s) => s.id === o.sourceId);
  if (!base) throw new Error("Unknown source");

  const persona = await currentPersona();
  const perm = can(persona, "editSource", { ownerId: base.ownerId, source: base });
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);

  await updateState((state) => {
    const affected = impactFor(state, o, persona.label, persona.id).filter((x) => x.worse > 0);
    state.overrides[o.sourceId] = toOverride(o, demoIso(state), persona.label, persona.id);
    logActivity(state, "override", `${persona.label} edited ${o.sourceId}: status ${o.status}`);
    for (const x of affected) {
      logActivity(
        state,
        "drift",
        `Drift: "${x.subject}" (approved, send ${x.sendDate}) has ${plural(x.worse, "claim")} that no longer ${x.worse === 1 ? "passes" : "pass"} after the edit to ${o.sourceId} — re-check before it is sent`,
      );
    }
  });
  revalidatePath("/sources");
  revalidatePath("/approved");
  return { ok: true };
}

/**
 * Demo only: edit the oldest sealed audit record in place without re-sealing it, as a person with file access might.
 * The approved-emails page then shows the chain breaking at that record. Reset demo restores a clean state.
 */
export async function tamperDemoAction(): Promise<{ ok: boolean; id?: string }> {
  const persona = await currentPersona();
  const perm = can(persona, "tamperDemo");
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);

  const id = await updateState((state) => {
    const target = [...state.audits].reverse().find((a) => a.recordHash);
    if (!target) return undefined;
    target.reviewer = `${target.reviewer} (edited later)`;
    target.draft = { ...target.draft, body: target.draft.body.replace(/\n\n/, " Valet parking is free.\n\n") };
    logActivity(state, "tamper", `${persona.label} simulated tampering on audit record ${target.id}`);
    return target.id;
  });
  revalidatePath("/approved");
  return id ? { ok: true, id } : { ok: false };
}

export async function clearOverrideAction(sourceId: unknown): Promise<{ ok: true }> {
  const id = z.string().parse(sourceId);
  const base = staticRegistry.sources.find((s) => s.id === id);
  if (!base) throw new Error("Unknown source");

  const persona = await currentPersona();
  const perm = can(persona, "editSource", { ownerId: base.ownerId, source: base });
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);

  await updateState((state) => {
    delete state.overrides[id];
    logActivity(state, "override", `${persona.label} cleared override for ${id}`);
  });
  revalidatePath("/sources");
  revalidatePath("/approved");
  return { ok: true };
}

/** Demo owner attestation of an existing source. */
export async function reverifySource(sourceId: unknown): Promise<{ ok: true }> {
  const id = z.string().parse(sourceId);
  const base = staticRegistry.sources.find((s) => s.id === id);
  if (!base) throw new Error("Unknown source");

  const persona = await currentPersona();
  const perm = can(persona, "reverify", { ownerId: base.ownerId, source: base });
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);

  await updateState((state) => {
    const at = demoIso(state);
    state.overrides[id] = {
      ...state.overrides[id],
      lastVerified: at.slice(0, 10),
      note: "Re-verified by the record owner",
      updatedAt: at,
      by: persona.label,
      byId: persona.id,
    };
    logActivity(state, "override", `${persona.label} re-verified ${id} (${base.title})`);
  });
  revalidatePath("/data-sources");
  revalidatePath("/sources");
  revalidatePath("/approved");
  return { ok: true };
}

const ResolveInput = z.object({
  ticketId: z.string(),
  note: z.string().trim().min(1).max(2000),
  approveSourceId: z.string().nullable(),
  by: z.string().max(120).optional(),
});

/** Owner resolves a ticket; optionally approves a draft source (the closed loop: re-check then passes). */
export async function resolveTicketAction(input: unknown): Promise<{ ok: true }> {
  const r = ResolveInput.parse(input);
  const state = readState();
  const t = state.tickets.find((x) => x.id === r.ticketId);
  if (!t) throw new Error("Unknown ticket");

  const persona = await currentPersona();
  const perm = can(persona, "resolveTicket", { ownerId: t.ownerId, ticket: t });
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);

  await updateState((st) => {
    const ticket = st.tickets.find((x) => x.id === r.ticketId);
    if (!ticket) throw new Error("Unknown ticket");
    const by = persona.label;
    const byId = persona.id;
    const at = demoIso(st);
    let approvedAny = false;
    let primarySourceId: string | undefined = undefined;

    if (r.approveSourceId) {
      const allCandidateIds = [...new Set([...ticket.sourceIds, ...(ticket.items?.flatMap((it) => it.sourceIds) ?? [])])];

      if (r.approveSourceId !== "all") {
        const base = staticRegistry.sources.find((s) => s.id === r.approveSourceId);
        if (!base || !allCandidateIds.includes(base.id)) throw new Error("Source is not part of this ticket");
        if (base.ownerId !== ticket.ownerId) throw new Error("Only the source's owner can approve it");
        st.overrides[base.id] = {
          ...st.overrides[base.id],
          status: "approved",
          note: `Approved by ${by} via ticket ${ticket.id}: ${r.note}`,
          updatedAt: at,
          by,
          byId,
        };
        logActivity(st, "override", `${by} approved ${base.id} ("${withoutPending(base.title)}")`);
        approvedAny = true;
        primarySourceId = base.id;
      }

      // For multi-item tickets, also approve every other draft source belonging to this ticket's items
      if (ticket.items && ticket.items.length > 0) {
        for (const sId of allCandidateIds) {
          if (sId === primarySourceId) continue;
          const other = staticRegistry.sources.find((s) => s.id === sId);
          if (other && other.status === "draft" && other.ownerId === ticket.ownerId) {
            st.overrides[other.id] = {
              ...st.overrides[other.id],
              status: "approved",
              note: `Approved by ${by} via ticket ${ticket.id}: ${r.note}`,
              updatedAt: at,
              by,
              byId,
            };
            logActivity(st, "override", `${by} approved ${other.id} ("${withoutPending(other.title)}")`);
            approvedAny = true;
            if (!primarySourceId) primarySourceId = other.id;
          }
        }
      }
    }
    ticket.status = "resolved";
    ticket.resolution = {
      note: r.note,
      action: approvedAny ? "approved_source" : "none",
      sourceId: primarySourceId,
      at,
      by,
      byId,
    };
    logActivity(st, "resolution", `${by} resolved ${ticket.id}: ${r.note}`);
  });
  revalidatePath("/inbox");
  revalidatePath("/sources");
  revalidatePath("/approved");
  return { ok: true };
}

/** Demo: move the clock forward by 24 business hours; open tickets past their SLA are auto-escalated (F10). */
export async function simulateTimeAction(): Promise<{ ok: true; escalated: number }> {
  const persona = await currentPersona();
  const perm = can(persona, "demoControls");
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);

  const escalated = await updateState((state) => {
    const from = demoNow(state);
    const to = addBusinessHours(from, 24);
    state.clockOffsetMs += to - from;
    logActivity(state, "clock", `${persona.label} moved demo clock forward 24 business hours (${Math.round((to - from) / 3_600_000)} clock hours)`);
    const done = autoEscalate(state, to, staticRegistry.owners);
    for (const e of done) logActivity(state, "sla", `SLA passed for ${e.id}: auto-escalated to ${e.escalation!.to}`);
    return done.length;
  });
  revalidatePath("/inbox");
  return { ok: true, escalated };
}

export async function resetDemoAction(): Promise<{ ok: true }> {
  const persona = await currentPersona();
  const perm = can(persona, "demoControls");
  if (!perm.ok) throw new PermissionDeniedError(perm.reason, perm.requiredRole, perm.suggestPersonaId);

  resetState();
  // A reset demo starts where the demo script does: signed in as the default persona again, not as whoever the last
  // run ended on (an owner or reviewer left over from a rehearsal changes which role prompts each scene shows).
  try {
    (await cookies()).delete(PERSONA_COOKIE);
  } catch {
    /* called outside a request (unit tests): there is no cookie to clear */
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
