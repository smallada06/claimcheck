import type { LinkRelation, ReasonCode, Verdict } from "@/lib/domain/schemas";
import { gapFlags, type SourceAssessment } from "@/lib/scope/assess";
import { decide, NO_FLAGS, type DecisionFlags } from "@/lib/verify/decision-table";
import type { CatalogEntry } from "./catalog";
import { checkGuards, sentenceTerms, sharedTerms, unionGuard, type GuardResult } from "./guards";

/**
 * The deterministic half of source linking. The model said which catalog record(s) a CLARIFY / NO_SOURCE statement relies
 * on and whether they say the same thing; this pure function decides what that may change. It never makes anything
 * weaker than CLARIFY except through the one narrow PASS below, and the PASS needs every one of these to hold:
 * - the model said "same";
 * - every proposed record shares at least one distinctive term with the sentence (a record that shares none is dropped
 *   before anything else, for every outcome, as if the model had not proposed it);
 * - every number, clock time, day and date written in the sentence is in the proposed record(s), "free" in the sentence
 *   is backed by a free fact and no proposed fact carries a charge, no proposed fact says the thing is not offered,
 *   and the sentence does not deny what the proposed facts offer ("guests cannot use the pool");
 * - every proposed record states a fact (not a rule) and is valid for this campaign: approved, in scope, every window
 *   covering the campaign dates, and fresh;
 * - nothing else blocks it (a members-only benefit promised to a wider audience, an active exception replacing it).
 * The match in meaning is the model's; everything else is checked here.
 */

export type LinkOutcome = "unchanged" | "passed" | "source_status" | "contradiction" | "closest_record";

export interface ProposedEntry {
  entry: CatalogEntry;
  assessment: SourceAssessment;
  /** Older than its data's freshness limit on the send date (lib/temporal/staleness.ts). */
  stale?: boolean;
  /** A reason this record cannot back a PASS for this email even though it is valid (audience, exception). */
  blocked?: string;
  /** The other hotel's entry the model proposed, when this hotel's own entry for the same fact replaced it (lib/link/apply.ts). */
  replaces?: CatalogEntry;
}

export interface LinkInput {
  /** The text the guards read: the claim's sentence, without the parts other claims already verified. */
  text: string;
  /** Resolves dates without a year. */
  reference: string;
  relation: LinkRelation;
  proposed: ProposedEntry[];
}

export interface LinkDecision {
  outcome: LinkOutcome;
  guards: "passed" | "failed";
  guard?: GuardResult;
  /** For "passed", "source_status" and "contradiction": the result and reason the decision table gives. */
  result?: Verdict;
  reasonCode?: ReasonCode;
  rule?: number;
  flags?: Array<keyof DecisionFlags>;
  /** The record(s) the result is based on, most relevant first. */
  focus: ProposedEntry[];
  /** For "closest_record": why the rules could not confirm the model's link. */
  why?: string;
  /** Proposed records dropped before deciding because they share no distinctive term with the sentence. */
  dropped: ProposedEntry[];
}

/** Rows 8–13 of the decision table, for records that exist but are not valid (or not fresh) for this campaign. */
function statusFlags(proposed: ProposedEntry[]): DecisionFlags {
  const flags: DecisionFlags = { ...NO_FLAGS };
  for (const p of proposed) {
    const a = p.assessment;
    if (a.valid) {
      if (p.stale) flags.staleSource = true;
      continue;
    }
    // (Callers pass only the records that are not usable, so a valid record here is a stale one.)
    const gap = gapFlags(a);
    for (const k of Object.keys(gap) as Array<keyof typeof gap>) flags[k] ||= gap[k];
  }
  return flags;
}

const trueFlags = (f: DecisionFlags) => (Object.keys(f) as Array<keyof DecisionFlags>).filter((k) => f[k]);

export function decideLink(input: LinkInput): LinkDecision {
  const { relation } = input;
  if (relation === "not_covered" || input.proposed.length === 0) return { outcome: "unchanged", guards: "passed", focus: [], dropped: [] };
  // A record that has no distinctive term in common with the sentence is not the record the sentence relies on, whatever
  // the model said (a heading, a superlative or another amenity's sentence pointed at an unrelated record).
  const terms = sentenceTerms(input.text);
  const proposed = input.proposed.filter((p) => sharedTerms(terms, p.entry.terms).length > 0);
  const dropped = input.proposed.filter((p) => !proposed.includes(p));
  if (proposed.length === 0) return { outcome: "unchanged", guards: "passed", focus: [], dropped };

  const guard = checkGuards(input.text, input.reference, unionGuard(proposed.map((p) => p.entry.guard)));
  const contentOk = guard.figures && guard.free && guard.available;
  const guards = contentOk ? "passed" : "failed";

  // A proposed record that is not valid (or not fresh) for this campaign: its own status decides, as it would for a
  // rule-matched claim. Only when the sentence's figures agree with it: otherwise the record is not shown to back it.
  // Freshness only matters to a claim the record would otherwise back ("same"), as in the verifier.
  const notUsable = proposed.filter((p) => !p.assessment.valid || (p.stale && relation === "same"));
  if (notUsable.length && contentOk && proposed.every((p) => p.entry.backsFacts)) {
    const flags = statusFlags(notUsable);
    const d = decide(flags);
    // Never weaker than the CLARIFY it replaces (rows 8–13 are all CLARIFY; the guard is for safety).
    if (d.result !== "PASS") return { outcome: "source_status", guards, guard, result: d.result, reasonCode: d.reasonCode, rule: d.rule, flags: trueFlags(flags), focus: notUsable, dropped };
  }

  const allValid = notUsable.length === 0;
  const factual = proposed.every((p) => p.entry.backsFacts);

  if (relation === "same" && contentOk && allValid && factual) {
    const blocked = proposed.find((p) => p.blocked)?.blocked;
    if (blocked) return { outcome: "closest_record", guards, guard, focus: proposed, why: blocked, dropped };
    return { outcome: "passed", guards, guard, result: "PASS", reasonCode: "VERIFIED", rule: 17, flags: ["verified"], focus: proposed, dropped };
  }

  // A contradiction needs the model to say the records differ AND a rule to find the difference, against records that
  // state facts and are valid for this campaign.
  if (relation === "conflicts" && guard.mismatches.length > 0 && allValid && factual) {
    return { outcome: "contradiction", guards, guard, result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE", rule: 7, flags: ["contradictsSource"], focus: proposed, dropped };
  }

  const why = !factual
    ? "the record states a rule, not a fact about the hotel"
    : guard.mismatches.length
      ? guard.mismatches.join("; ")
      : !guard.available
        ? "the record says the hotel does not offer it"
        : relation === "conflicts"
          ? "the AI reading judged that the record says something different, but no figure in the sentence differs from it"
          : "the record is not valid for this campaign and the sentence's figures do not all appear in it";
  return { outcome: "closest_record", guards, guard, focus: proposed, why, dropped };
}
