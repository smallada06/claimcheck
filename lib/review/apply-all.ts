import { z } from "zod";
import type { Campaign, Claim, EmailDraft, LinkProposal } from "@/lib/domain/schemas";
import { ReasonCode, Verdict } from "@/lib/domain/schemas";
import { splitSentences } from "@/lib/extract/text";
import { checkEmail } from "@/lib/pipeline";
import { staticRegistry, type Registry } from "@/lib/domain/registry";

export const AppliedFix = z.object({
  part: z.enum(["subject", "preheader", "body"]),
  before: z.string(),
  after: z.string(),
  description: z.string(),
  sourceIds: z.array(z.string()),
});
export type AppliedFix = z.infer<typeof AppliedFix>;

export const RemainingItem = z.object({
  claimText: z.string(),
  result: Verdict,
  reasonCode: ReasonCode,
  why: z.string(),
});
export type RemainingItem = z.infer<typeof RemainingItem>;

export const ApplyAllSafeFixesResult = z.object({
  draft: z.object({
    subject: z.string(),
    preheader: z.string(),
    body: z.string(),
  }),
  applied: z.array(AppliedFix),
  remaining: z.array(RemainingItem),
});
export type ApplyAllSafeFixesResult = z.infer<typeof ApplyAllSafeFixesResult>;

interface CandidateEdit {
  part: keyof EmailDraft;
  start: number;
  end: number;
  before: string;
  after: string;
  description: string;
  sourceIds: string[];
}

/**
 * Apply all safe fixes (item 3 in Release 6 Plan R6.9):
 * Up to 5 rounds: check the email, take every `replace` and `replace_sentence` fix on non-PASS claims
 * (never `remove_sentence` or `none`), apply them last offset first within each part, skipping edits
 * that overlap an edit already chosen in the round, then re-check.
 * If a round makes any previously passing claim fail, undo that whole round and stop.
 * Return `{ draft, applied, remaining }` where remaining explains what still needs a person.
 */
export function applyAllSafeFixes(
  draft: EmailDraft,
  campaign: Campaign,
  registry: Registry = staticRegistry,
  extraClaims: Claim[] = [],
  /** The check's source-linking answers (LLM mode), replayed on every round so fixes see the verdicts the check showed. */
  links: LinkProposal[] = [],
): ApplyAllSafeFixesResult {
  let currentDraft = { ...draft };
  const allApplied: AppliedFix[] = [];
  const parts: (keyof EmailDraft)[] = ["subject", "preheader", "body"];

  for (let round = 0; round < 5; round++) {
    const checkBefore = checkEmail(currentDraft, campaign, registry, extraClaims, { links });

    // Identify candidate edits on non-PASS claims with replace / replace_sentence fixes
    const candidatesByPart: Record<keyof EmailDraft, CandidateEdit[]> = {
      subject: [],
      preheader: [],
      body: [],
    };

    for (let i = 0; i < checkBefore.claims.length; i++) {
      const claim = checkBefore.claims[i];
      const verdict = checkBefore.verdicts[i];

      if (verdict.result === "PASS") continue;
      const fix = verdict.fix;
      if (fix.kind !== "replace" && fix.kind !== "replace_sentence") continue;
      // Fallback copy drops the claim (and anything else in its sentence) instead of correcting it: a per-claim choice.
      if (fix.kind === "replace_sentence" && fix.fallback) continue;

      const partText = currentDraft[claim.part];

      if (fix.kind === "replace") {
        if (claim.start < 0 || claim.end > partText.length || partText.slice(claim.start, claim.end) !== claim.text) {
          continue;
        }
        candidatesByPart[claim.part].push({
          part: claim.part,
          start: claim.start,
          end: claim.end,
          before: claim.text,
          after: fix.replacement,
          description: fix.description,
          sourceIds: fix.sourceIds,
        });
      } else if (fix.kind === "replace_sentence") {
        const sentence = splitSentences(partText).find((s) => claim.start >= s.start && claim.start < s.end);
        if (!sentence) continue;
        candidatesByPart[claim.part].push({
          part: claim.part,
          start: sentence.start,
          end: sentence.end,
          before: partText.slice(sentence.start, sentence.end),
          after: fix.replacement,
          description: fix.description,
          sourceIds: fix.sourceIds,
        });
      }
    }

    const hasAnyCandidates = parts.some((p) => candidatesByPart[p].length > 0);
    if (!hasAnyCandidates) break;

    // For each part, sort candidates last offset first (descending start offset),
    // and greedily pick non-overlapping edits.
    const chosenEditsByPart: Record<keyof EmailDraft, CandidateEdit[]> = {
      subject: [],
      preheader: [],
      body: [],
    };
    const roundApplied: AppliedFix[] = [];

    for (const p of parts) {
      const cands = [...candidatesByPart[p]];
      cands.sort((a, b) => b.start - a.start || b.end - a.end);

      for (const cand of cands) {
        const overlaps = chosenEditsByPart[p].some(
          (chosen) => Math.max(cand.start, chosen.start) < Math.min(cand.end, chosen.end),
        );
        if (!overlaps) {
          chosenEditsByPart[p].push(cand);
        }
      }
    }

    const roundDraft: EmailDraft = { ...currentDraft };
    for (const p of parts) {
      const chosen = chosenEditsByPart[p]; // already sorted descending by start
      let text = roundDraft[p];
      for (const edit of chosen) {
        text = text.slice(0, edit.start) + edit.after + text.slice(edit.end);
        roundApplied.push({
          part: edit.part,
          before: edit.before,
          after: edit.after,
          description: edit.description,
          sourceIds: edit.sourceIds,
        });
      }
      roundDraft[p] = text;
    }

    // Check if any text changed
    const draftChanged = parts.some((p) => roundDraft[p] !== currentDraft[p]);
    if (!draftChanged) break;

    // Re-check after this round's edits
    const checkAfter = checkEmail(roundDraft, campaign, registry, extraClaims, { links });

    // Verify whether any previously passing claim failed, or the round failed to resolve any non-PASS claim
    let roundMadePassingFail = false;

    const nonPassBefore = checkBefore.verdicts.filter((v) => v.result !== "PASS").length;
    const nonPassAfter = checkAfter.verdicts.filter((v) => v.result !== "PASS").length;
    if (nonPassAfter >= nonPassBefore) {
      roundMadePassingFail = true;
    }

    // 1. Email-level checks
    if (!roundMadePassingFail) {
      for (const ecBefore of checkBefore.emailChecks) {
        if (ecBefore.status === "pass") {
          const ecAfter = checkAfter.emailChecks.find((c) => c.id === ecBefore.id);
          if (ecAfter && ecAfter.status === "fail") {
            roundMadePassingFail = true;
            break;
          }
        }
      }
    }

    // 2. Position-adjusted check for passing claims
    if (!roundMadePassingFail) {
      for (let i = 0; i < checkBefore.claims.length; i++) {
        if (checkBefore.verdicts[i].result !== "PASS") continue;
        const claim = checkBefore.claims[i];
        const chosenInPart = chosenEditsByPart[claim.part];

        const overlapsEdit = chosenInPart.some(
          (e) => Math.max(e.start, claim.start) < Math.min(e.end, claim.end),
        );

        if (!overlapsEdit) {
          let newStart = claim.start;
          let newEnd = claim.end;
          for (const e of chosenInPart) {
            if (e.end <= claim.start) {
              const delta = e.after.length - (e.end - e.start);
              newStart += delta;
              newEnd += delta;
            }
          }

          const matchingAfter = checkAfter.claims.findIndex(
            (c) => c.part === claim.part && c.start === newStart && c.end === newEnd,
          );
          if (matchingAfter >= 0 && checkAfter.verdicts[matchingAfter].result !== "PASS") {
            roundMadePassingFail = true;
            break;
          }
        }
      }
    }

    // 3. Text and claimType check: if any claim that was fully PASS before is now non-PASS
    if (!roundMadePassingFail) {
      const passingKeysBefore = new Set<string>();
      const failingKeysBefore = new Set<string>();
      for (let i = 0; i < checkBefore.claims.length; i++) {
        const c = checkBefore.claims[i];
        const key = `${c.part}|${c.claimType}|${c.text}`;
        if (checkBefore.verdicts[i].result === "PASS") {
          passingKeysBefore.add(key);
        } else {
          failingKeysBefore.add(key);
        }
      }

      for (let i = 0; i < checkAfter.claims.length; i++) {
        const c = checkAfter.claims[i];
        const key = `${c.part}|${c.claimType}|${c.text}`;
        if (checkAfter.verdicts[i].result !== "PASS" && passingKeysBefore.has(key) && !failingKeysBefore.has(key)) {
          roundMadePassingFail = true;
          break;
        }
      }
    }

    if (roundMadePassingFail) {
      // Undo this round and stop
      break;
    }

    // Accept this round
    currentDraft = roundDraft;
    allApplied.push(...roundApplied);
  }

  // Final check to report remaining non-PASS claims
  const finalCheck = checkEmail(currentDraft, campaign, registry, extraClaims, { links });
  const remaining: RemainingItem[] = [];
  for (let i = 0; i < finalCheck.claims.length; i++) {
    const c = finalCheck.claims[i];
    const v = finalCheck.verdicts[i];
    if (v.result !== "PASS") {
      remaining.push({
        claimText: c.text,
        result: v.result,
        reasonCode: v.reasonCode,
        why: v.fix.description || v.nextSteps?.action || v.explanation,
      });
    }
  }

  return {
    draft: currentDraft,
    applied: allApplied,
    remaining,
  };
}
