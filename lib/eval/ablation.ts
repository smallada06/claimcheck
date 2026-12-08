import type { Registry } from "@/lib/domain/registry";
import type { CampaignParticipation, Source } from "@/lib/domain/schemas";
import type { CorpusItem, ErrorType } from "./corpus";
import { scoreEmail, summarize, type EmailResult, type Metrics, type PipelineOptions } from "./harness";

/**
 * Ablation study: what does each verification layer contribute to the catch rate?
 *
 * The thesis of the project is that grounding a claim in *some* approved source is not enough — the source must apply
 * to this hotel and region and be valid on the send, booking and stay dates (temporal authority). An ablation removes
 * one layer at a time and re-scores every corpus, so the contribution of each layer is measured, not asserted.
 *
 * Ablations change the information the verifier sees, never its code: a time-blind verifier is the same verifier reading
 * a registry whose windows are always open; a place-blind one reads a registry where every source applies everywhere.
 * The "full" configuration is therefore, by construction, the shipped system (a test checks it reproduces the committed
 * evaluation). The naive baseline combines the blind spots — "does any source, anywhere, ever, say this value?" — which
 * is roughly what grounding a generator in a document store checks.
 */

const ALWAYS = { start: "0001-01-01", end: "9999-12-31" };
const EVERYWHERE = { brandIds: [], propertyIds: [], regions: [] };

/** Regional legal rule sets (not substantiation evidence, which is a fact about one hotel). */
const isRuleSet = (s: Source) => s.claimType === "legal_rule" && s.value.ruleKind !== "substantiation";

/** Every window always open: the verifier can't tell when anything is valid. */
export function timeBlind(r: Registry): Registry {
  return {
    ...r,
    sources: r.sources.map((s) => ({ ...s, publishWindow: ALWAYS, ...(s.bookingWindow ? { bookingWindow: ALWAYS } : {}), ...(s.stayWindow ? { stayWindow: ALWAYS } : {}) }) as Source),
  };
}

/** Every source applies to every brand, hotel and region, and every hotel opted into every campaign. Legal rule sets keep their jurisdiction. */
export function placeBlind(r: Registry): Registry {
  const campaigns = [...new Set(r.sources.flatMap((s) => (s.enterpriseCampaignId ? [s.enterpriseCampaignId] : [])))];
  const template = r.participation[0];
  const participation: CampaignParticipation[] = campaigns.flatMap((campaignId, i) =>
    r.properties.map((p, j) => ({
      ...template,
      id: `OPT-ABLATION-${i}-${j}`,
      campaignId,
      propertyId: p.id,
      status: "opted_in" as const,
      decidedByRole: "Ablation study",
      note: "Ablation: every hotel treated as opted in.",
    })),
  );
  return { ...r, sources: r.sources.map((s) => (isRuleSet(s) ? s : ({ ...s, scope: EVERYWHERE } as Source))), participation };
}

/** Draft and retired sources count as approved: the verifier can't see governance status. */
export function statusBlind(r: Registry): Registry {
  return { ...r, sources: r.sources.map((s) => ({ ...s, status: "approved" }) as Source) };
}

/** No regional legal rule sets: restricted wording and total-price disclosure are not checked. */
export function withoutLegalRules(r: Registry): Registry {
  return { ...r, sources: r.sources.filter((s) => !isRuleSet(s)) };
}

export interface AblationConfig {
  id: string;
  label: string;
  /** What this configuration can no longer see. */
  removes: string;
  registry: (r: Registry) => Registry;
  pipeline?: PipelineOptions;
}

export const ABLATIONS: AblationConfig[] = [
  { id: "full", label: "ClaimCheck (full)", removes: "Nothing: the shipped system.", registry: (r) => r },
  { id: "time", label: "Time-blind", removes: "Publish, booking and stay windows — every source is always in date.", registry: timeBlind },
  { id: "place", label: "Place-blind", removes: "Brand, hotel and region scope and campaign opt-ins — every source applies everywhere (legal rule sets keep their regions).", registry: placeBlind },
  { id: "status", label: "Status-blind", removes: "Draft and retired status — every source counts as approved.", registry: statusBlind },
  { id: "legal", label: "No legal rule sets", removes: "Regional legal rules — restricted wording and total-price disclosure are not checked.", registry: withoutLegalRules },
  { id: "net", label: "No safety net", removes: "The extractor's unreviewed-sentence safety net — claim-like sentences no pattern recognizes pass silently.", registry: (r) => r, pipeline: { safetyNet: false } },
  {
    id: "naive",
    label: "Value-only grounding",
    removes: "Time, place, status and legal rules together — only “does any source anywhere say this value?”",
    registry: (r) => withoutLegalRules(statusBlind(placeBlind(timeBlind(r)))),
  },
];

export type AblationMetrics = Pick<Metrics, "emails" | "plantedTotal" | "caught" | "catchRate" | "caughtCorrectVerdict" | "strictRate" | "correctTotal" | "falsePositives" | "falsePositiveRate">;

export interface AblationRun {
  id: string;
  label: string;
  removes: string;
  pooled: AblationMetrics;
  perSet: Record<string, AblationMetrics>;
  byErrorType: Array<{ errorType: ErrorType; label: string; total: number; caught: number; correctVerdict: number }>;
}

export interface AblationFile {
  generatedAt: string;
  sets: string[];
  runs: AblationRun[];
}

const pick = (m: Metrics): AblationMetrics => ({
  emails: m.emails,
  plantedTotal: m.plantedTotal,
  caught: m.caught,
  catchRate: m.catchRate,
  caughtCorrectVerdict: m.caughtCorrectVerdict,
  strictRate: m.strictRate,
  correctTotal: m.correctTotal,
  falsePositives: m.falsePositives,
  falsePositiveRate: m.falsePositiveRate,
});

/** Score every corpus under every configuration. Sets are scored separately and pooled (each email counted once). */
export function runAblation(sets: Array<{ set: string; items: CorpusItem[] }>, base: Registry, configs: AblationConfig[] = ABLATIONS): AblationFile {
  const runs = configs.map((cfg) => {
    const registry = cfg.registry(base);
    const perSetEmails = sets.map(({ set, items }) => ({ set, emails: items.map((i): EmailResult => scoreEmail(i, registry, [], cfg.pipeline)) }));
    const pooled = summarize(perSetEmails.flatMap((x) => x.emails));
    return {
      id: cfg.id,
      label: cfg.label,
      removes: cfg.removes,
      pooled: pick(pooled),
      perSet: Object.fromEntries(perSetEmails.map(({ set, emails }) => [set, pick(summarize(emails))])),
      byErrorType: pooled.byErrorType,
    };
  });
  return { generatedAt: new Date().toISOString(), sets: sets.map((s) => s.set), runs };
}
