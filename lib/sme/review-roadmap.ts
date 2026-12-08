import firstRuns from "@/eval-results/first-runs.json";

export interface FirstRunSet {
  set: string;
  label?: string;
  kind: string;
  metrics: { caught: number; plantedTotal: number; falsePositives: number; correctTotal: number };
}
export interface HumanStudyResult {
  agreed: number;
  total: number;
}
export interface RoadmapMetrics {
  heldOutSets: number;
  /** Display names of the pooled sets, in file order (the set key when a set has no label). */
  heldOutNames: string[];
  caught: number;
  plantedTotal: number;
  falsePositives: number;
  correctTotal: number;
  catchRate: number | null;
  falsePositiveRate: number | null;
  humanAgreement: number | null;
  humanTotal: number;
}

/** Weighted by examples across first-run held-out sets, including new error types. Null means no denominator. */
export function computeRoadmapMetrics(sets: readonly FirstRunSet[], study: HumanStudyResult | null = null): RoadmapMetrics {
  const heldOut = sets.filter((set) => set.set.startsWith("holdout"));
  const sum = (key: keyof FirstRunSet["metrics"]) => heldOut.reduce((n, set) => n + set.metrics[key], 0);
  const caught = sum("caught");
  const plantedTotal = sum("plantedTotal");
  const falsePositives = sum("falsePositives");
  const correctTotal = sum("correctTotal");
  return {
    heldOutSets: heldOut.length,
    heldOutNames: heldOut.map((set) => set.label ?? set.set),
    caught,
    plantedTotal,
    falsePositives,
    correctTotal,
    catchRate: plantedTotal ? caught / plantedTotal : null,
    falsePositiveRate: correctTotal ? falsePositives / correctTotal : null,
    humanAgreement: study?.total ? study.agreed / study.total : null,
    humanTotal: study?.total ?? 0,
  };
}

/** Policy proposals for review, not empirically validated deployment criteria. */
export const REVIEW_GATE_POLICY = {
  phase2: { catchRate: 0.95, maxFalsePositiveRate: 0.02, humanAgreement: 0.9, minHumanJudgments: 30 },
  phase3: { catchRate: 0.98, maxFalsePositiveRate: 0.01, humanAgreement: 0.95, minHumanJudgments: 100 },
} as const;

export function evaluateRoadmapGate(metrics: RoadmapMetrics, phase: keyof typeof REVIEW_GATE_POLICY): boolean {
  const policy = REVIEW_GATE_POLICY[phase];
  return metrics.catchRate !== null && metrics.catchRate >= policy.catchRate
    && metrics.falsePositiveRate !== null && metrics.falsePositiveRate <= policy.maxFalsePositiveRate
    && metrics.humanAgreement !== null && metrics.humanAgreement >= policy.humanAgreement
    && metrics.humanTotal >= policy.minHumanJudgments;
}

/** Committed result files are the only input. Study data is absent until a result is committed. */
export const committedRoadmapMetrics = computeRoadmapMetrics(firstRuns.sets);
