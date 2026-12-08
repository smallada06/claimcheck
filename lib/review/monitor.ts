import { createHash } from "node:crypto";
import { plural } from "@/lib/format";
import { addDays, formatDate } from "@/lib/dates";
import { defaultOwnerFor, getOwner, type Registry } from "@/lib/domain/registry";
import { REASON_LABEL } from "@/lib/domain/labels";
import { driftReport, type ClaimDrift } from "@/lib/review/drift";
import { freshnessPolicy, isStaleOn } from "@/lib/temporal/staleness";
import { demoIso } from "@/lib/runtime/clock";
import { effectiveRegistry, logActivity } from "@/lib/runtime/store";
import {
  auditValidUntil,
  type AlertOwner,
  type AuditRecord,
  type MonitoringAlert,
  type MonitorRun,
  type RuntimeState,
} from "@/lib/runtime/types";

export interface MonitoringResult {
  emailsChecked: number;
  newAlerts: MonitoringAlert[];
  alerts: MonitoringAlert[];
  monitorRuns: MonitorRun[];
  run: MonitorRun;
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

function approvingReviewerOwner(audit: AuditRecord): AlertOwner {
  if (audit.approvedBy) {
    return { id: audit.approvedBy.personaId, role: audit.approvedBy.label };
  }
  return { id: "rev-brand", role: audit.reviewer };
}

/** The owner of brand standards in this registry (fallback for email-level and unattributed alerts). */
function brandOwner(registry: Registry): AlertOwner {
  const o = getOwner(defaultOwnerFor("brand_rule"), registry);
  return { id: o.id, role: o.role };
}

function ownersForClaim(c: ClaimDrift, audit: AuditRecord, registry: Registry): AlertOwner[] {
  const ownersMap = new Map<string, string>();
  const auditClaim = audit.claims.find((ac) => ac.text === c.text && ac.part === c.part);
  if (auditClaim) {
    for (const s of auditClaim.sources) {
      const regSource = registry.sources.find((rs) => rs.id === s.id);
      if (regSource) {
        const owner = getOwner(regSource.ownerId, registry);
        ownersMap.set(owner.id, owner.role);
      }
    }
    if (ownersMap.size === 0 && auditClaim.owner) {
      ownersMap.set(auditClaim.owner.id, auditClaim.owner.role);
    }
  }
  if (ownersMap.size === 0) {
    const b = brandOwner(registry);
    ownersMap.set(b.id, b.role);
  }
  return [...ownersMap.entries()].map(([id, role]) => ({ id, role }));
}

function alertId(auditId: string, kind: string, detail: string): string {
  const h = createHash("sha256").update(`${auditId}:${kind}:${detail}`).digest("hex").slice(0, 8);
  return `ALT-${auditId}-${kind}-${h}`;
}

/**
 * Pure and deterministic monitoring for a fixed today (ISO date).
 * Re-verifies approved emails whose planned send date or valid-until date is today or later.
 * Raises alerts of kind:
 *   - drift: a claim no longer passes against current registry
 *   - expiring: valid until within 3 days
 *   - expired: valid until date is in the past
 *   - stale: a source relied on is stale on today
 */
export function runMonitoring(
  state: RuntimeState,
  registry: Registry,
  today: string,
  nowIso: string = `${today}T12:00:00.000Z`,
): MonitoringResult {
  const eligibleAudits = (state.audits ?? []).filter((audit) => {
    const planned = audit.campaign.sendDate;
    const validUntil = auditValidUntil(audit);
    return planned >= today || (validUntil != null && validUntil >= today);
  });

  const emailsChecked = eligibleAudits.length;
  const candidates: MonitoringAlert[] = [];

  for (const audit of eligibleAudits) {
    const validUntil = auditValidUntil(audit);

    // 1. Expired alert
    if (validUntil != null && validUntil < today) {
      const detail = `Approval expired on ${formatDate(validUntil)}: re-check and re-approve.`;
      candidates.push({
        id: alertId(audit.id, "expired", detail),
        auditId: audit.id,
        kind: "expired",
        detail,
        subject: audit.draft.subject,
        hotel: audit.propertyName,
        owners: [approvingReviewerOwner(audit)],
        createdAt: nowIso,
        status: "open",
      });
    }

    // 2. Expiring alert (valid until within 3 days)
    if (validUntil != null && validUntil >= today && validUntil <= addDays(today, 3)) {
      const days = daysBetween(today, validUntil);
      const daysText = days === 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`;
      const detail = `Approval valid until ${formatDate(validUntil)} (expires ${daysText}): re-check and re-approve before sending.`;
      candidates.push({
        id: alertId(audit.id, "expiring", detail),
        auditId: audit.id,
        kind: "expiring",
        detail,
        subject: audit.draft.subject,
        hotel: audit.propertyName,
        owners: [approvingReviewerOwner(audit)],
        createdAt: nowIso,
        status: "open",
      });
    }

    // 3. Drift report and alerts
    const drift = driftReport(audit, registry);
    for (const c of drift.claims) {
      if (c.change === "worse" || c.change === "gone") {
        const detail = c.after
          ? `Claim "${c.text}" passed at approval but now results in ${c.after.result} (${REASON_LABEL[c.after.reasonCode]}): ${c.after.explanation}`
          : `Claim "${c.text}" passed at approval but is no longer extracted from the email draft.`;
        candidates.push({
          id: alertId(audit.id, "drift", detail),
          auditId: audit.id,
          kind: "drift",
          detail,
          subject: audit.draft.subject,
          hotel: audit.propertyName,
          owners: ownersForClaim(c, audit, registry),
          createdAt: nowIso,
          status: "open",
        });
      }
    }

    for (const checkId of drift.newlyFailingEmailChecks) {
      const detail = `Required email element "${checkId}" now fails against the current registry.`;
      candidates.push({
        id: alertId(audit.id, "drift", detail),
        auditId: audit.id,
        kind: "drift",
        detail,
        subject: audit.draft.subject,
        hotel: audit.propertyName,
        owners: [brandOwner(registry)],
        createdAt: nowIso,
        status: "open",
      });
    }

    if (!drift.textIntact) {
      const detail = "The stored text no longer matches the approved SHA-256.";
      candidates.push({
        id: alertId(audit.id, "drift", detail),
        auditId: audit.id,
        kind: "drift",
        detail,
        subject: audit.draft.subject,
        hotel: audit.propertyName,
        owners: [approvingReviewerOwner(audit)],
        createdAt: nowIso,
        status: "open",
      });
    }

    // 4. Stale alerts (today's freshness blockers)
    for (const id of drift.passingSourceIds) {
      const s = registry.sources.find((x) => x.id === id);
      if (!s) continue;
      const policy = freshnessPolicy(s);
      if (!policy) continue;
      const asOf = policy.maintainedBy === "system" ? today : audit.campaign.sendDate <= today ? today : audit.campaign.sendDate;
      if (isStaleOn(s, asOf)) {
        const when = policy.maintainedBy === "system" ? "today" : `on ${formatDate(asOf)}`;
        const owner = getOwner(s.ownerId, registry);
        const detail = `"${s.title}" was last verified on ${formatDate(s.lastVerified)} and must be re-verified every ${plural(policy.maxAgeDays ?? 0, "day")}, so it is too old to rely on ${when}. Ask ${owner.role} to re-verify it before sending.`;
        candidates.push({
          id: alertId(audit.id, "stale", detail),
          auditId: audit.id,
          kind: "stale",
          detail,
          subject: audit.draft.subject,
          hotel: audit.propertyName,
          owners: [{ id: owner.id, role: owner.role }],
          createdAt: nowIso,
          status: "open",
        });
      }
    }
  }

  // Dedupe candidates within this run
  const seenThisRun = new Set<string>();
  const uniqueCandidates: MonitoringAlert[] = [];
  for (const cand of candidates) {
    const key = `${cand.auditId}::${cand.kind}::${cand.detail}`;
    if (!seenThisRun.has(key)) {
      seenThisRun.add(key);
      uniqueCandidates.push(cand);
    }
  }

  // Dedupe against existing state.alerts
  const existingKeys = new Set((state.alerts ?? []).map((a) => `${a.auditId}::${a.kind}::${a.detail}`));
  const newAlerts = uniqueCandidates.filter((cand) => !existingKeys.has(`${cand.auditId}::${cand.kind}::${cand.detail}`));

  const run: MonitorRun = {
    id: `RUN-${createHash("sha256").update(`${today}:${nowIso}:${emailsChecked}:${newAlerts.length}`).digest("hex").slice(0, 8)}`,
    at: nowIso,
    emailsChecked,
    newAlerts: newAlerts.length,
  };

  const monitorRuns = [run, ...(state.monitorRuns ?? [])].slice(0, 20);

  return {
    emailsChecked,
    newAlerts,
    alerts: [...newAlerts, ...(state.alerts ?? [])],
    monitorRuns,
    run,
  };
}

/**
 * Run monitoring against the current registry (with demo overrides) and record it in `state`: the alerts replace the
 * stored ones, the run is kept with the 19 before it, and the activity log says who ran it (`actor`, e.g. "Pat ran" or
 * "API triggered"). Mutates `state`; call inside updateState. Shared by the monitor action and POST /api/v1/monitor/run.
 */
export function recordMonitoringRun(state: RuntimeState, actor: string): MonitoringResult {
  const nowIso = demoIso(state);
  const res = runMonitoring(state, effectiveRegistry(state), nowIso.slice(0, 10), nowIso);
  state.alerts = res.alerts;
  state.monitorRuns = [res.run, ...(state.monitorRuns ?? [])].slice(0, 20);
  logActivity(state, "monitoring", `${actor} monitoring: ${plural(res.emailsChecked, "email")} checked, ${plural(res.newAlerts.length, "new alert")}`);
  return res;
}
