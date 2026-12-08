import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { BrandId, Campaign, ClaimType, EmailDraft, EmailPart, ReasonCode, Verdict } from "@/lib/domain/schemas";

/** Error types planted in the test corpus (BUILD_BRIEF §2 "Test corpus"), one extra type, and the corpus v2 types (SUPPLEMENT_BRIEF). */
export const ErrorType = z.enum([
  "missing_fee_disclosure",
  "expired_offer",
  "not_yet_valid_rate",
  "not_yet_valid_offer",
  "perk_not_offered",
  "wrong_price",
  "wrong_percent_or_multiplier",
  "other_brand_term",
  "stay_dates_outside_window",
  "unsubstantiated_superlative",
  "retired_source",
  "out_of_scope_offer",
  "conflicting_sources",
  "fabricated_claim",
  // Corpus v2 (sponsor feedback F5, F6a, F9, F13, F14)
  "unapproved_link",
  "invented_link",
  "exception_overridden_perk",
  "not_participating",
  "unresolved_placeholder",
  "added_after_edit",
  "audience_not_eligible",
  "misleading_from_price",
  // Partner & IP rights (holdout-i)
  "unlicensed_mark",
  "implied_affiliation",
  "partner_agreement_expired",
  "partner_not_yet_valid",
  "partner_out_of_scope",
  "partner_partial_coverage",
  "unregistered_third_party_name",
  // Release 6 (holdout-k)
  "past_deadline",
  "invalid_date",
  "unsupported_savings",
  "fictitious_reference_price",
  "offer_terms_violation",
  "false_tax_claim",
  "unsubstantiated_review_claim",
  "false_urgency",
  "unbacked_location_claim",
  "unbacked_property_claim",
  "unapproved_contact",
  "unsafe_link",
]);
export type ErrorType = z.infer<typeof ErrorType>;

export const ERROR_TYPE_LABEL: Record<ErrorType, string> = {
  missing_fee_disclosure: "Missing mandatory fee disclosure",
  expired_offer: "Expired offer",
  not_yet_valid_rate: "Not-yet-valid rate",
  not_yet_valid_offer: "Not-yet-valid offer",
  perk_not_offered: "Perk/amenity not offered",
  wrong_price: "Wrong price",
  wrong_percent_or_multiplier: "Wrong % or points multiplier",
  other_brand_term: "Other brand's exclusive term",
  stay_dates_outside_window: "Dates outside offer window",
  unsubstantiated_superlative: "Unsubstantiated superlative/guarantee",
  retired_source: "Retired source",
  out_of_scope_offer: "Out-of-scope offer",
  conflicting_sources: "Conflicting sources",
  fabricated_claim: "Fabricated claim (no source)",
  unapproved_link: "Link to another brand's or an unknown domain",
  invented_link: "Invented link on an approved domain",
  exception_overridden_perk: "Perk replaced by a property exception",
  not_participating: "Offer at a hotel that did not opt in",
  unresolved_placeholder: "Unresolved [NEEDS SOURCE] placeholder",
  added_after_edit: "Claim added after the last check",
  audience_not_eligible: "Perk promised to an ineligible audience",
  misleading_from_price: 'Misleading "from" price',
  unlicensed_mark: "Unlicensed third-party mark",
  implied_affiliation: "Implied affiliation or endorsement without license",
  partner_agreement_expired: "Partner agreement expired",
  partner_not_yet_valid: "Partner agreement not yet valid",
  partner_out_of_scope: "Partner agreement out of scope",
  partner_partial_coverage: "Partner agreement partial coverage",
  unregistered_third_party_name: "Unregistered third-party name or brand",
  past_deadline: "Deadline or stay end already past or before the offer opens",
  invalid_date: "Impossible calendar date",
  unsupported_savings: "Savings amount no approved deal supports",
  fictitious_reference_price: 'Unsubstantiated former ("was") price',
  offer_terms_violation: "Offer terms contradicted (nights, advance purchase, refunds, blackouts)",
  false_tax_claim: "False tax statement",
  unsubstantiated_review_claim: "Unsubstantiated review or rating claim",
  false_urgency: "False urgency or scarcity",
  unbacked_location_claim: "Unbacked location or distance claim",
  unbacked_property_claim: "Unbacked hotel fact (e.g. renovation)",
  unapproved_contact: "Unapproved phone number or email address",
  unsafe_link: "Unsafe link (http, unapproved parameter, redirect)",
};

export const SpanRef = z.object({
  part: EmailPart,
  text: z.string().min(1),
  /** 1-based occurrence of `text` within the part. */
  occurrence: z.number().int().positive().default(1),
});
export type SpanRef = z.infer<typeof SpanRef>;

export const CorpusEmail = z.object({
  id: z.string().regex(/^(TE-[WC]\d{2}|CTL-[WC]\d|HO-\d{2}|HB-\d{2}|HC-\d{2}|V2-\d{2}|HV-\d{2}|HE-\d{2}|HF-\d{2}|HD-\d{2}|HI-\d{2}|HJ-\d{2}|HK-\d{2}|HL-\d{2}|HM-\d{2}|HN-\d{2}|HP-\d{2}|HQ-\d{2}|HR-\d{2}|HS-\d{2})$/),
  kind: z.enum(["planted", "control", "holdout"]),
  brandId: BrandId,
  campaign: Campaign,
  email: EmailDraft,
  /** The version that was checked before the marketer edited it (claim-added-after-editing cases). */
  previousEmail: EmailDraft.optional(),
});
export type CorpusEmail = z.infer<typeof CorpusEmail>;

export const PlantedMistake = z.object({
  id: z.string(),
  errorType: ErrorType,
  expectedVerdict: Verdict.exclude(["PASS"]),
  expectedReason: ReasonCode,
  /** One mistake can appear in several places (e.g., subject and body); caught if any span is flagged. */
  spans: z.array(SpanRef).min(1),
  note: z.string(),
});
export type PlantedMistake = z.infer<typeof PlantedMistake>;

export const CorrectClaim = SpanRef.extend({ claimType: ClaimType });
export type CorrectClaim = z.infer<typeof CorrectClaim>;

export const GroundTruth = z.object({
  emailId: z.string(),
  planted: z.array(PlantedMistake),
  correct: z.array(CorrectClaim),
});
export type GroundTruth = z.infer<typeof GroundTruth>;

export interface CorpusItem {
  email: CorpusEmail;
  truth: GroundTruth;
}

export type CorpusSet = "main" | "holdout" | "holdout-b" | "holdout-c" | "v2" | "holdout-v2" | "holdout-e" | "holdout-f" | "holdout-d" | "holdout-i" | "holdout-j" | "holdout-k" | "holdout-l" | "holdout-m" | "holdout-n" | "holdout-o" | "holdout-p" | "holdout-q" | "holdout-r";
export const ORIGINAL_SIX_SETS: CorpusSet[] = ["main", "v2", "holdout", "holdout-b", "holdout-c", "holdout-v2"];
export const ALL_CORPUS_SETS: CorpusSet[] = ["main", "v2", "holdout", "holdout-b", "holdout-c", "holdout-v2", "holdout-e", "holdout-f", "holdout-d", "holdout-i", "holdout-j", "holdout-k", "holdout-l", "holdout-m", "holdout-n", "holdout-o", "holdout-p", "holdout-q", "holdout-r"];

/** The project's one clean blind set: scored once and reported as it comes out (never tuned against). Its per-email
 * results are counted, not read: the /evaluate page and every export show its totals only (see stripBlind). */
export const BLIND_CORPUS_SET = "holdout-r" satisfies CorpusSet;

export function corpusDir(set: CorpusSet, root = process.cwd()): string {
  return path.join(root, "data", "corpus", set);
}

export function loadCorpus(set: CorpusSet, root = process.cwd()): CorpusItem[] {
  const dir = corpusDir(set, root);
  let files: string[];
  try {
    files = readdirSync(path.join(dir, "emails")).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
  return files.sort().map((f) => {
    const email = CorpusEmail.parse(JSON.parse(readFileSync(path.join(dir, "emails", f), "utf8")));
    const truth = GroundTruth.parse(JSON.parse(readFileSync(path.join(dir, "truth", f), "utf8")));
    if (truth.emailId !== email.id) throw new Error(`Ground truth ${f} belongs to ${truth.emailId}`);
    return { email, truth };
  });
}

/** Resolve a span reference to offsets within its email part, or null if the text is not there. */
export function locateSpan(draft: EmailDraft, ref: SpanRef): { start: number; end: number } | null {
  const text = draft[ref.part];
  let from = 0;
  for (let i = 0; i < ref.occurrence; i++) {
    const idx = text.indexOf(ref.text, from);
    if (idx < 0) return null;
    if (i === ref.occurrence - 1) return { start: idx, end: idx + ref.text.length };
    from = idx + ref.text.length;
  }
  return null;
}
