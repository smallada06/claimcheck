import type { Claim, EmailDraft, VerdictRecord } from "@/lib/domain/schemas";
import type { EmailCheck } from "@/lib/verify/email-checks";

export interface DraftAcceptance {
  ok: boolean;
  /** Claims the verifier could not back (anything non-PASS except a placeholder), plus any missing required email elements. */
  unsupported: number;
  /** [NEEDS SOURCE: …] placeholders — the drafter refusing to guess, which is the behavior we ask for. */
  placeholders: number;
}

/**
 * Pure: may an LLM draft be shown to the marketer? Only if the independent verifier backs every claim (apart from
 * placeholders the model wrote instead of guessing, sponsor feedback F6a) and every required legal/brand email element
 * (unsubscribe, sender address footer, terms) is present. Anything else means the draft is incomplete or invented
 * something, and it is discarded.
 */
export function draftAcceptance(
  verdicts: Pick<VerdictRecord, "result" | "reasonCode">[],
  emailChecks: Pick<EmailCheck, "status">[] = [],
): DraftAcceptance {
  const placeholders = verdicts.filter((v) => v.reasonCode === "UNRESOLVED_PLACEHOLDER").length;
  const unsupportedClaims = verdicts.filter((v) => v.result !== "PASS" && v.reasonCode !== "UNRESOLVED_PLACEHOLDER").length;
  const missingElements = emailChecks.filter((e) => e.status === "fail").length;
  const unsupported = unsupportedClaims + missingElements;
  return { ok: unsupported === 0, unsupported, placeholders };
}

/**
 * Pure: what the check refused in a discarded draft, in words the drafter can act on (each unsupported claim with the
 * verifier's explanation, any missing required email elements, then the draft itself). A retry sends it back with the
 * next try. The verifier still judges that next draft from scratch, so this steers the drafter and never relaxes the gate.
 */
export function rejectionBrief(
  draft: EmailDraft,
  claims: Pick<Claim, "text">[],
  verdicts: Pick<VerdictRecord, "result" | "reasonCode" | "explanation">[],
  emailChecks: Pick<EmailCheck, "id" | "label" | "status" | "detail">[] = [],
  max = 8,
): string {
  const refused = claims
    .map((claim, i) => ({ claim, verdict: verdicts[i] }))
    .filter(({ verdict }) => verdict.result !== "PASS" && verdict.reasonCode !== "UNRESOLVED_PLACEHOLDER")
    .slice(0, max)
    .map(({ claim, verdict }) => `- "${claim.text}": ${verdict.explanation}`);
  const missing = emailChecks
    .filter((e) => e.status === "fail")
    .map((e) => `- Missing required email element "${e.label}": ${e.detail} Include it in the footer at the end of the body.`);
  return `${[...refused, ...missing].join("\n")}\nPrevious draft body:\n${draft.body}`;
}
