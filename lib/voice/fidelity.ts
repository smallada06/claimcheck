import type { VerdictRecord } from "@/lib/domain/schemas";

/**
 * Brand fidelity (sponsor feedback F2) = factual fidelity (a gate) + voice fidelity (a score) + compliance (a gate).
 * An email with an unverified claim or a compliance issue can't be "on brand", however it sounds. Pure.
 */
export interface BrandFidelity {
  factual: { ok: boolean; unverified: number };
  compliance: { ok: boolean; issues: number };
  voice: { score: number; ok: boolean };
  onBrand: boolean;
  summary: string;
}

/**
 * Minimum voice score for the "on brand" label once both gates pass (team policy for the POC). Advisory: it never
 * blocks approval. Set from the separation data in eval-results/voice-separation.json (scripts/voice-separation.ts):
 * the value most own-brand drafts reach and fewer than half of the drafts scored against the other brand's profile do.
 */
export const VOICE_FLOOR = 4;

/** Compliance = the region's legal rules, brand naming/IP rules and the link policy. */
function isCompliance(v: Pick<VerdictRecord, "reasonCode" | "authority">): boolean {
  return v.reasonCode === "LEGAL_RULE" || v.reasonCode === "FEE_DISCLOSURE" || v.reasonCode === "UNAPPROVED_LINK" || v.authority?.category === "brand";
}

export function brandFidelity(
  verdicts: Array<Pick<VerdictRecord, "result" | "reasonCode" | "authority">>,
  voiceScore: number,
  /** Failing email-level checks (missing opt-out, sender address or terms) count as compliance issues. */
  missingElements = 0,
): BrandFidelity {
  const open = verdicts.filter((v) => v.result !== "PASS");
  const claimIssues = open.filter(isCompliance).length;
  const issues = claimIssues + missingElements;
  const unverified = open.length - claimIssues;
  const factual = { ok: unverified === 0, unverified };
  const compliance = { ok: issues === 0, issues };
  const voice = { score: Math.round(voiceScore * 10) / 10, ok: voiceScore >= VOICE_FLOOR };
  // With no claims there is nothing to verify, which is not the same as every claim verified (B10).
  const nothingToVerify = verdicts.length === 0;
  const onBrand = factual.ok && compliance.ok && voice.ok && !nothingToVerify;
  const summary = onBrand
    ? `On brand: every claim verified, no compliance issues, voice ${voice.score}/5.`
    : nothingToVerify && compliance.ok
      ? `Nothing to verify: no claims found, no compliance issues, voice ${voice.score}/5.`
    : !factual.ok || !compliance.ok
      ? `Not on brand yet: ${[!factual.ok && `${unverified} unverified claim(s)`, !compliance.ok && `${issues} compliance issue(s)`].filter(Boolean).join(" and ")} — however good it sounds.`
      : `Facts and compliance pass, but the voice score (${voice.score}/5) is below the ${VOICE_FLOOR.toFixed(1)}/5 floor.`;
  return { factual, compliance, voice, onBrand, summary };
}
