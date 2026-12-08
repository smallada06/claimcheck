import { extractClaims } from "@/lib/extract";
import { staticRegistry, type Registry } from "@/lib/domain/registry";
import type { Campaign, Claim, EmailDraft, VerdictRecord } from "@/lib/domain/schemas";
import { verifyClaims } from "@/lib/verify/verify";
import { emailChecks, type EmailCheck } from "@/lib/verify/email-checks";
import { applyLinks, type LinkProposal } from "@/lib/link/apply";

export interface CheckResult {
  claims: Claim[];
  verdicts: VerdictRecord[];
  /** Requirements on the message as a whole (opt-out, sender address, terms reference). */
  emailChecks: EmailCheck[];
}

/**
 * The deterministic check: re-extract every claim from the final text and verify each one from scratch, then check
 * the email-level requirements of the region's legal rule set and the brand standard. It never looks at any tags a
 * generator may have attached to the draft (defense in depth).
 */
export function checkEmail(
  draft: EmailDraft,
  campaign: Campaign,
  registry: Registry = staticRegistry,
  extraClaims: Claim[] = [],
  /**
   * Extraction switches (only the ablation study changes them), and the stored answers of an LLM-mode check's source
   * linking (lib/link), replayed deterministically so a recomputation shows the verdicts that check showed.
   */
  opts: { safetyNet?: boolean; links?: LinkProposal[] } = {},
): CheckResult {
  const claims = mergeClaims(extractClaims(draft, { registry, campaign, safetyNet: opts.safetyNet }), extraClaims);
  const checked = verifyClaims(claims, campaign, registry, draft);
  const verdicts = opts.links?.length ? applyLinks(draft, campaign, registry, claims, checked, opts.links).verdicts : checked;
  return { claims, verdicts, emailChecks: emailChecks(draft, campaign, registry) };
}

/** Add claims from another extractor (e.g., the optional LLM pass) that don't overlap rule-based ones. */
export function mergeClaims(base: Claim[], extra: Claim[]): Claim[] {
  const out = [...base];
  for (const c of extra) {
    if (out.some((b) => b.part === c.part && c.start < b.end && b.start < c.end)) continue;
    // Link to offer names in the same sentence, exactly as rule-based claims are linked; take the sentence's audience
    // from a rule claim there (E10). With no rule claim in its sentence, an LLM claim has no qualifier (stricter).
    const sameSentence = base.filter((b) => b.sentenceId === c.sentenceId);
    const refs = [...new Set(sameSentence.flatMap((b) => b.subjectRefs))];
    const audienceMention = c.audienceMention ?? sameSentence.find((b) => b.audienceMention)?.audienceMention;
    out.push({ ...c, subjectRefs: c.subjectRefs.length ? c.subjectRefs : refs, ...(audienceMention ? { audienceMention } : {}) });
  }
  const order = { subject: 0, preheader: 1, body: 2 } as const;
  return out.sort((a, b) => order[a.part] - order[b.part] || a.start - b.start);
}
