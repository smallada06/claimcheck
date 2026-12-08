import { z } from "zod";
import { findProperty, staticRegistry, type Registry } from "@/lib/domain/registry";
import type { Campaign, Claim, EmailDraft, EmailPart } from "@/lib/domain/schemas";
import { extractClaims, LLM_SENTENCE_VALUE, PARTS } from "@/lib/extract";
import { splitSentences } from "@/lib/extract/text";
import { mergeClaims } from "@/lib/pipeline";
import { coverageForCampaign } from "@/lib/review/coverage";
import { llmExtractClaims, structured, type LlmResult } from "./client";

/**
 * The AI sentence pass ("triage"). The model reads the email sentence by sentence and says, for each one, whether it
 * states something checkable. It never says whether anything is true and never supplies a value.
 *
 * Trust rule: the model may only ADD scrutiny, never remove it. A sentence it marks checkable that no other claim covers
 * becomes one unreviewed claim (`LLM_SENTENCE_VALUE`), which the deterministic verifier can only send to a person
 * (CLARIFY / NO_SOURCE or stricter) because it carries no feature id and no value to match a source. A "not checkable"
 * mark never suppresses, downgrades or removes a rule-based claim or verdict. Its one other use: an unverifiable claim
 * from the LLM extraction pass (unreviewed, or a feature with no id) in a sentence marked not checkable is dropped, so the
 * model's two answers don't contradict each other. Rule claims and typed, source-checkable LLM claims are never dropped.
 *
 * One deterministic exception, applied after the model: a not-examined sentence that is a bare question
 * (`isBareQuestion`: it ends with "?" and contains no figure) never becomes a sentence claim, whatever the model answered
 * and even when it did not answer. This only stops a sentence claim from being created; it never removes, changes or
 * downgrades a rule claim, a typed LLM-extraction claim or any verdict. Such a sentence is reported with the sentences
 * the model judged not checkable (`sentencePass.notCheckable`), so the coverage line still says it was not checked.
 */

export const TRIAGE_SYSTEM_PROMPT =
  "You help a compliance checker for hotel marketing emails. For each numbered sentence, decide whether it states or implies something a reader could rely on that could be true or false about this hotel or its offer: a price, fee, discount, points, a perk, an amenity or service, opening hours or a schedule, a policy (cancellation, check-in, pets, children, parking), availability or scarcity, a deadline or date, a comparison, ranking, award or guarantee, or a partnership. Mood, greetings, invitations and calls to action that carry no such content are not checkable. Answer for every sentence number.";

const QUESTION_END = /\?\s*$/;
/** A figure or a quantity word: a digit, a number word one to ten, half, double, a price word, percent, midnight, noon. */
const FIGURE = /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|half|double|free|complimentary|included|percent|midnight|noon)\b/i;

/**
 * A question to the reader that states no figure ("Heading out of town?", "Looking for a quiet weekend?"). Such a line asks
 * rather than states, so it is not turned into a sentence claim. Any digit, quantity word, price word or time word keeps
 * the sentence in (fail closed). General English only; pure and deterministic.
 */
export function isBareQuestion(text: string): boolean {
  const t = text.trim();
  return QUESTION_END.test(t) && !FIGURE.test(t);
}

/** Sentences per model call; long emails are sent in batches of this size. */
export const TRIAGE_BATCH = 20;

const TriageOut = z.object({ sentences: z.array(z.object({ n: z.number().int(), checkable: z.boolean() })) });

/** One sentence of the email as the model saw it, with its answer. */
export interface TriageSentence {
  /** 1-based number across subject, preheader and body, as sent to the model. */
  n: number;
  part: EmailPart;
  start: number;
  end: number;
  text: string;
  /** False only when the model explicitly answered "not checkable"; an unanswered sentence is checkable (fail closed). */
  checkable: boolean;
  answered: boolean;
}

export function numberedSentences(draft: EmailDraft): Array<Omit<TriageSentence, "checkable" | "answered">> {
  let n = 0;
  return PARTS.flatMap((part) => splitSentences(draft[part]).map((s) => ({ n: ++n, part, start: s.start, end: s.end, text: s.text })));
}

const PART_LABEL: Record<EmailPart, string> = { subject: "SUBJECT", preheader: "PREHEADER", body: "BODY" };

/** Ask the model, in batches, whether each sentence states a checkable fact. Any failed call fails the whole pass. */
export async function llmTriageSentences(draft: EmailDraft, campaign: Campaign, registry: Registry = staticRegistry): Promise<LlmResult<TriageSentence[]>> {
  const sentences = numberedSentences(draft);
  const hotel = findProperty(campaign.propertyId, registry)?.name;
  const answers = new Map<number, boolean>();
  // Sequential: a local server answers one request at a time, and each call has its own timeout.
  for (let i = 0; i < sentences.length; i += TRIAGE_BATCH) {
    const batch = sentences.slice(i, i + TRIAGE_BATCH);
    const lines: string[] = [];
    let part: EmailPart | null = null;
    for (const s of batch) {
      if (s.part !== part) lines.push(`${PART_LABEL[s.part]}:`);
      part = s.part;
      lines.push(`${s.n}. ${s.text}`);
    }
    const user = `${hotel ? `Hotel: ${hotel}.\n` : ""}Send date: ${campaign.sendDate}.\n\nSentences ${batch[0].n} to ${batch.at(-1)!.n}:\n${lines.join("\n")}`;
    const r = await structured(TriageOut, TRIAGE_SYSTEM_PROMPT, user, 2000);
    if (!r.ok) return r;
    const inBatch = new Set(batch.map((s) => s.n));
    for (const a of r.value.sentences) {
      if (!inBatch.has(a.n)) continue;
      // Conflicting answers for one number: checkable wins (fail closed).
      answers.set(a.n, (answers.get(a.n) ?? false) || a.checkable);
    }
  }
  return { ok: true, value: sentences.map((s) => ({ ...s, checkable: answers.get(s.n) ?? true, answered: answers.has(s.n) })) };
}

/** An LLM-extraction claim with no value a source could confirm (the verifier can only send it to a person). */
function unverifiable(c: Claim): boolean {
  return c.extractor === "llm" && c.value.kind === "feature" && (Boolean(c.value.unreviewed) || c.value.featureId === null);
}

const markedNotCheckable = (marks: TriageSentence[], c: Claim) => {
  const touched = marks.filter((m) => m.part === c.part && c.start < m.end && m.start < c.end);
  return touched.length > 0 && touched.every((m) => !m.checkable);
};

/** Turn a sentence mark into the claim the verifier sees: the whole sentence, unreviewed, with no value. */
function sentenceClaim(m: TriageSentence, index: number): Claim {
  return {
    id: `llm-sentence-${m.part}-${m.start}-${m.end}`,
    part: m.part,
    start: m.start,
    end: m.end,
    text: m.text,
    sentenceId: `${m.part}:${index}`,
    claimType: "property_fact",
    value: { kind: "feature", featureId: null, name: LLM_SENTENCE_VALUE, complimentary: false, unreviewed: true },
    subjectRefs: [],
    confidence: 0.5,
    extractor: "llm",
  };
}

/**
 * Combine the two LLM passes into the extra claims handed to `checkEmail` (and stored with the check). Order: typed
 * claims from the extraction pass, then one sentence claim per sentence still uncovered by rule or typed claims that the
 * model marked checkable (or did not answer for), that is not footer boilerplate and that is not a bare question
 * (`isBareQuestion`). Pure and deterministic.
 */
export function combineLlmClaims(
  draft: EmailDraft,
  campaign: Campaign,
  registry: Registry,
  extracted: Claim[],
  marks: TriageSentence[],
): Claim[] {
  // The only removal: unverifiable LLM-extraction claims in sentences the model itself called not checkable.
  const typed = extracted.filter((c) => !(unverifiable(c) && markedNotCheckable(marks, c)));
  const covered = mergeClaims(extractClaims(draft, { registry, campaign }), typed);
  const coverage = coverageForCampaign(draft, covered, campaign, registry);
  const out: Claim[] = [...typed];
  for (const part of PARTS) {
    coverage.parts[part].forEach((s, index) => {
      if (s.status !== "not_examined" || isBareQuestion(s.text)) return;
      const m = marks.find((x) => x.part === part && x.start === s.start && x.end === s.end);
      // A sentence the pass did not see at all is treated like an unanswered one: checkable.
      if (m && !m.checkable) return;
      out.push(sentenceClaim(m ?? { n: 0, part, start: s.start, end: s.end, text: s.text, checkable: true, answered: false }, index));
    });
  }
  return out;
}

/** What the LLM-assisted check did, for the mode note, the stored record and the coverage line. */
export interface LlmCheckClaims {
  /** Extra claims for `checkEmail` (typed extraction claims, then sentence claims). */
  claims: Claim[];
  extraction: { ok: true; claims: number } | { ok: false; error: string };
  /**
   * The sentence pass; on success, the ranges judged to carry no checkable fact: those the model marked not checkable,
   * plus bare questions (`isBareQuestion`), which never become sentence claims.
   */
  sentencePass: { ok: true; claims: number; notCheckable: Array<{ part: EmailPart; start: number; end: number }> } | { ok: false; error: string };
}

/**
 * Both LLM passes, run in parallel. Both fail: { ok: false } with the extraction error (the caller runs rules only). Triage fails: the extraction claims
 * alone (today's behaviour). Extraction fails: the sentence pass alone.
 */
export async function llmCheckClaims(draft: EmailDraft, campaign: Campaign, registry: Registry = staticRegistry): Promise<LlmResult<LlmCheckClaims>> {
  const [ex, tr] = await Promise.all([llmExtractClaims(draft, campaign, registry), llmTriageSentences(draft, campaign, registry)]);
  if (!ex.ok && !tr.ok) return { ok: false, error: ex.error === tr.error ? ex.error : `${ex.error}; sentence pass: ${tr.error}` };
  const extracted = ex.ok ? ex.value : [];
  const claims = tr.ok ? combineLlmClaims(draft, campaign, registry, extracted, tr.value) : extracted;
  const sentenceClaims = claims.filter((c) => c.value.kind === "feature" && c.value.name === LLM_SENTENCE_VALUE && c.id.startsWith("llm-sentence-")).length;
  const value: LlmCheckClaims = {
    claims,
    extraction: ex.ok ? { ok: true, claims: claims.length - sentenceClaims } : { ok: false, error: ex.error },
    sentencePass: tr.ok
      ? { ok: true, claims: sentenceClaims, notCheckable: tr.value.filter((m) => !m.checkable || isBareQuestion(m.text)).map(({ part, start, end }) => ({ part, start, end })) }
      : { ok: false, error: tr.error },
  };
  return { ok: true, value };
}

/** The note shown under the check when one of the two passes failed. */
export function llmModeNote(r: LlmCheckClaims): string | undefined {
  if (!r.extraction.ok) return `LLM extraction unavailable (${r.extraction.error}); the AI sentence pass and rules were used.`;
  if (!r.sentencePass.ok) return `AI sentence pass unavailable (${r.sentencePass.error}); LLM extraction and rules only.`;
  return undefined;
}
