import type { Registry } from "@/lib/domain/registry";
import type { Campaign, Claim, EmailDraft, VerdictRecord } from "@/lib/domain/schemas";
import type { LlmResult } from "@/lib/llm/client";
import { llmConfigured } from "@/lib/llm/config";
import { llmLinkClaims } from "@/lib/llm/link";
import { llmCheckClaims, type LlmCheckClaims } from "@/lib/llm/triage";
import { checkEmail } from "@/lib/pipeline";
import { applyLinks, linkTargets, type LinkCounts, type LinkProposal } from "./apply";
import { factCatalog } from "./catalog";

export { applyLinks, LinkProposal, type LinkCounts } from "./apply";

/**
 * Source linking (LLM mode only), the one entry point every LLM-mode caller uses after the normal check: the review
 * check, the evaluation script and the evaluation page. It asks the model about every CLARIFY / NO_SOURCE claim, then
 * applies the answers deterministically (./apply.ts). The answers are returned so the caller can store them with the
 * check; everything recomputed later (approval, fixes, the queue, the sweeps, monitoring) replays them through
 * `checkEmail(…, { links })`. On by default when a model is configured; CLAIMCHECK_LINK=off turns it off.
 */

export interface LinkSummary {
  /** True when linking ran, or had nothing to ask. False when the call failed (verdicts unchanged) or linking is off. */
  ok: boolean;
  /** Statements sent to the model. */
  asked: number;
  passed: number;
  sourceStatus: number;
  contradiction: number;
  closestRecord: number;
  /** Why linking did not run: turned off, no model configured, or the call failed. */
  skipped?: "off" | "no_llm";
  error?: string;
}

export interface LinkRun {
  verdicts: VerdictRecord[];
  /** The model's answers, to store with the check (empty when linking did not run). */
  proposals: LinkProposal[];
  summary: LinkSummary;
}

/** Linking runs only when a model is configured and CLAIMCHECK_LINK is not "off". */
export function linkingEnabled(): boolean {
  return llmConfigured() && process.env.CLAIMCHECK_LINK?.trim().toLowerCase() !== "off";
}

const ZERO: LinkCounts = { passed: 0, sourceStatus: 0, contradiction: 0, closestRecord: 0 };

export async function linkNoSourceClaims(
  draft: EmailDraft,
  campaign: Campaign,
  registry: Registry,
  check: { claims: Claim[]; verdicts: VerdictRecord[] },
): Promise<LinkRun> {
  const unchanged = (extra: Partial<LinkSummary>): LinkRun => ({ verdicts: check.verdicts, proposals: [], summary: { ok: false, asked: 0, ...ZERO, ...extra } });
  if (!llmConfigured()) return unchanged({ skipped: "no_llm" });
  if (!linkingEnabled()) return unchanged({ skipped: "off" });
  const targets = linkTargets(draft, check.claims, check.verdicts);
  if (!targets.length) return { verdicts: check.verdicts, proposals: [], summary: { ok: true, asked: 0, ...ZERO } };
  const catalog = factCatalog(campaign, registry);
  const byKey = new Map(catalog.map((e) => [e.key, e]));
  const r = await llmLinkClaims(
    targets.map((t) => ({ part: t.claim.part, text: t.claim.text, sentence: t.sentence })),
    catalog,
    campaign,
    registry,
  );
  if (!r.ok) return unchanged({ error: r.error, asked: targets.length });
  const proposals: LinkProposal[] = r.value
    .filter((a) => a.relation !== "not_covered" && a.keys.length > 0)
    .map((a) => {
      const t = targets[a.index];
      return {
        part: t.claim.part,
        text: t.claim.text,
        sentence: t.sentence,
        relation: a.relation,
        refs: a.keys.map((key) => {
          const e = byKey.get(key)!;
          return { key, sourceId: e.sourceId, ...(e.path ? { path: e.path } : {}) };
        }),
      };
    });
  const applied = applyLinks(draft, campaign, registry, check.claims, check.verdicts, proposals);
  return { verdicts: applied.verdicts, proposals, summary: { ok: true, asked: targets.length, ...applied.counts } };
}

/** The note shown under the check when the link call failed (the unlinked verdicts are kept). */
export function linkModeNote(summary: LinkSummary): string | undefined {
  if (summary.error) return `AI source linking unavailable (${summary.error}); statements without a matched source stay with a person.`;
  return undefined;
}

/**
 * One email in LLM mode for the evaluation (scripts/eval.ts and the evaluation page): both LLM passes, the check, then
 * source linking, exactly as the review check runs them. `link: false` skips linking (`--no-link`). Both LLM passes
 * failing gives { ok: false }, and the caller scores the email rules-only.
 */
export async function llmCheckAndLink(
  draft: EmailDraft,
  campaign: Campaign,
  registry: Registry,
  opts: { link?: boolean } = {},
): Promise<LlmResult<{ check: LlmCheckClaims; links: LinkProposal[]; summary: LinkSummary | null }>> {
  const r = await llmCheckClaims(draft, campaign, registry);
  if (!r.ok) return r;
  if (opts.link === false || !linkingEnabled()) return { ok: true, value: { check: r.value, links: [], summary: null } };
  const run = await linkNoSourceClaims(draft, campaign, registry, checkEmail(draft, campaign, registry, r.value.claims));
  return { ok: true, value: { check: r.value, links: run.proposals, summary: run.summary } };
}

/** Add one email's link summary to a running total (evaluation output). */
export function addLinkSummary(total: LinkTotals, s: LinkSummary | null): LinkTotals {
  if (!s) return total;
  return {
    emails: total.emails + 1,
    failed: total.failed + (s.error ? 1 : 0),
    asked: total.asked + s.asked,
    passed: total.passed + s.passed,
    sourceStatus: total.sourceStatus + s.sourceStatus,
    contradiction: total.contradiction + s.contradiction,
    closestRecord: total.closestRecord + s.closestRecord,
  };
}

/** Link counts over a set of emails: emails linked, emails whose link call failed, statements asked, outcomes. */
export interface LinkTotals {
  emails: number;
  failed: number;
  asked: number;
  passed: number;
  sourceStatus: number;
  contradiction: number;
  closestRecord: number;
}
export const NO_LINK_TOTALS: LinkTotals = { emails: 0, failed: 0, asked: 0, passed: 0, sourceStatus: 0, contradiction: 0, closestRecord: 0 };
