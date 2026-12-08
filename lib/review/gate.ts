import type { ReasonCode, Verdict } from "@/lib/domain/schemas";
import type { EmailCheck } from "@/lib/verify/email-checks";
import { DECISION_TABLE } from "@/lib/verify/decision-table";

/**
 * The stored check a person acts on (B8): the one with this exact text hash and campaign key whose result digest is the
 * one that person's own check returned. Not simply the newest check of the text: another tab or persona may have checked
 * the same text since, in another mode, with different results. No digest, or no such check stored, finds nothing.
 */
export function findCheck<T extends { hash: string; campaignKey: string; resultDigest?: string }>(
  checks: readonly T[],
  hash: string,
  campaignKey: string,
  digest: string | null | undefined,
): T | undefined {
  if (!digest) return undefined;
  return checks.find((c) => c.hash === hash && c.campaignKey === campaignKey && c.resultDigest === digest);
}

/** Minimum length of a written override justification. */
export const MIN_JUSTIFICATION = 20;

/**
 * Override policy (DECISIONS.md, "Override policy"). A written justification can waive an information gap (CLARIFY), a
 * conflict or contradiction, or a missing brand-standard element: a person may know something the registry doesn't
 * yet, and the override is logged and reported by the pre-send API. It cannot waive a legal requirement: a claim the
 * decision table escalates on a legal row (a region's legal rule, the US fee-disclosure rule) or a missing element the
 * region's law requires (e.g., the CAN-SPAM opt-out). Those are fixed in the copy, never approved around.
 */
export const NON_OVERRIDABLE_REASONS: ReadonlySet<ReasonCode> = new Set(DECISION_TABLE.filter((r) => r.group === "legal").map((r) => r.reasonCode));

type GateVerdict = { result: Verdict; reasonCode?: ReasonCode };
type GateEmailCheck = Pick<EmailCheck, "status"> & { basis?: EmailCheck["basis"] };

/** Unresolved items no override can waive: legal-rule claims and missing legally required elements. */
export function nonOverridable(verdicts: GateVerdict[], emailChecks: GateEmailCheck[] = []): { claims: number; elements: number } {
  return {
    claims: verdicts.filter((v) => v.result !== "PASS" && v.reasonCode !== undefined && NON_OVERRIDABLE_REASONS.has(v.reasonCode)).length,
    elements: emailChecks.filter((c) => c.status === "fail" && c.basis === "legal").length,
  };
}

export type GateResult = { ok: true; unresolved: number; override: string | null } | { ok: false; unresolved: number; error: string };

/**
 * The approval gate (pure): approval is blocked while any claim is CLARIFY or ESCALATE, or any email-level check fails
 * (e.g., no opt-out link). A reviewer can override with a justification of at least MIN_JUSTIFICATION characters
 * (logged in the audit record), except for the legal items in the override policy above, which always block.
 */
export function approvalGate(verdicts: GateVerdict[], justification: string | null | undefined, emailChecks: GateEmailCheck[] = []): GateResult {
  const claims = verdicts.filter((v) => v.result !== "PASS").length;
  const missing = emailChecks.filter((c) => c.status === "fail").length;
  const unresolved = claims + missing;
  const text = justification?.trim() || null;
  if (unresolved === 0) return { ok: true, unresolved, override: null };
  const legal = nonOverridable(verdicts, emailChecks);
  if (legal.claims || legal.elements) {
    const what = [legal.claims && `${legal.claims} claim(s) break a legal rule`, legal.elements && `${legal.elements} legally required email element(s) are missing`].filter(Boolean).join(" and ");
    return { ok: false, unresolved, error: `${what[0].toUpperCase()}${what.slice(1)}. Legal requirements can't be overridden: fix the copy and re-check.` };
  }
  if (!text || text.length < MIN_JUSTIFICATION) {
    const what = [claims && `${claims} claim(s) still need clarification or escalation`, missing && `${missing} required email element(s) are missing`].filter(Boolean).join(" and ");
    return {
      ok: false,
      unresolved,
      error: `${what[0].toUpperCase()}${what.slice(1)}. Resolve them, or override with a written justification (at least ${MIN_JUSTIFICATION} characters).`,
    };
  }
  return { ok: true, unresolved, override: text };
}

/**
 * The results lock (pure): approve only the results the reviewer saw. `checked` is the digest stored with the server's
 * record of the reviewer's check; `current` is recomputed at approval from the same text, campaign and stored LLM claims.
 */
export function resultsLock(input: { checked: string | undefined; current: string }): { ok: true } | { ok: false; error: string } {
  if (!input.checked) return { ok: false, error: "This check was recorded before results were fingerprinted. Re-check before approving." };
  if (input.checked !== input.current) {
    return { ok: false, error: "The results changed since your last check (a registry record changed in between). Re-check to see the current results before approving." };
  }
  return { ok: true };
}

/**
 * The hash lock (pure, F14): approve only the exact text that was checked. `checkedHash` is the hash the reviewer's last
 * check returned; `currentHash` is the hash of the text being approved; `issued` says whether the server recorded a
 * check of this exact text and campaign.
 */
export function hashLock(input: { checkedHash: string | null; currentHash: string; issued: boolean }): { ok: true } | { ok: false; error: string } {
  if (!input.checkedHash) return { ok: false, error: "This text has not been checked yet. Run the check before approving." };
  if (input.checkedHash !== input.currentHash) {
    return { ok: false, error: "The text changed after the last check (its SHA-256 hash no longer matches). Re-check before approving." };
  }
  if (!input.issued) return { ok: false, error: "There is no check on record for this exact text and campaign. Re-check before approving." };
  return { ok: true };
}
