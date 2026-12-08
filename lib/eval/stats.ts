/**
 * Small-sample uncertainty for the evaluation's proportions (catch rate, false-positive rate, coverage).
 *
 * With 15 planted mistakes, "15/15 = 100%" says much less than it seems: the Wilson score interval (Wilson, 1927) is the
 * standard interval for a binomial proportion that stays well-behaved at 0% and 100% and with small n, where the
 * textbook normal ("Wald") interval collapses to [100%, 100%]. Reported at 95% confidence.
 */

/** z for a two-sided 95% interval. */
export const Z95 = 1.959963984540054;

export interface Interval {
  /** Point estimate k / n (0 when n = 0). */
  p: number;
  low: number;
  high: number;
  k: number;
  n: number;
}

/** Wilson score interval for k successes out of n trials. With n = 0 the interval is the whole [0, 1]. */
export function wilson(k: number, n: number, z: number = Z95): Interval {
  if (n === 0) return { p: 0, low: 0, high: 1, k, n };
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { p, low: Math.max(0, center - half), high: Math.min(1, center + half), k, n };
}

/** One decimal, except a whole 0% or 100% (after rounding, so 0.99999… prints as 100%). */
const pct1 = (x: number) => {
  const r = Math.round(x * 1000) / 10;
  return `${r === 0 || r === 100 ? r : r.toFixed(1)}%`;
};

/** "92.4–100%" */
export function formatInterval(i: Interval): string {
  return `${pct1(i.low).replace("%", "")}–${pct1(i.high)}`;
}

/** Pool several k/n results (e.g., first runs of four fresh holdouts) into one proportion with its interval. */
export function pooled(parts: Array<{ k: number; n: number }>): Interval {
  return wilson(
    parts.reduce((s, x) => s + x.k, 0),
    parts.reduce((s, x) => s + x.n, 0),
  );
}

/** Small deterministic 32-bit PRNG (Mulberry32). Returns numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEFAULT_BOOTSTRAP_SEED = 42;

export interface ClusterItem {
  variants: number;
  flagged: number;
}

export interface ClusteredInterval extends Interval {
  clusters: number;
  resamples: number;
  clusterVariance: number;
  binomialVariance: number;
  designEffect: number;
}

/**
 * Cluster (seed-level) bootstrap for ratio estimation (e.g. mutation variants flagged / total across seed emails).
 *
 * Variants generated from the same seed email are correlated. Resampling seed emails with replacement 10,000 times
 * with a fixed deterministic seed produces an honest confidence interval and quantifies the variance inflation
 * via the design effect (cluster-bootstrap variance ÷ binomial variance).
 */
export function clusterBootstrap(
  clusters: ClusterItem[],
  draws = 10_000,
  seed = DEFAULT_BOOTSTRAP_SEED,
): ClusteredInterval {
  const m = clusters.length;
  const k = clusters.reduce((s, c) => s + c.flagged, 0);
  const n = clusters.reduce((s, c) => s + c.variants, 0);
  const p = n > 0 ? k / n : 0;
  const binomialVariance = n > 0 ? (p * (1 - p)) / n : 0;

  if (m === 0 || n === 0) {
    return {
      p: 0,
      low: 0,
      high: 1,
      k,
      n,
      clusters: m,
      resamples: draws,
      clusterVariance: 0,
      binomialVariance: 0,
      designEffect: 1,
    };
  }

  if (m === 1) {
    return {
      p,
      low: p,
      high: p,
      k,
      n,
      clusters: 1,
      resamples: draws,
      clusterVariance: 0,
      binomialVariance,
      designEffect: 1,
    };
  }

  const rng = mulberry32(seed);
  const samples = new Float64Array(draws);
  let sumR = 0;

  for (let b = 0; b < draws; b++) {
    let sumK = 0;
    let sumN = 0;
    for (let i = 0; i < m; i++) {
      const idx = Math.floor(rng() * m);
      sumK += clusters[idx].flagged;
      sumN += clusters[idx].variants;
    }
    const ratio = sumN > 0 ? sumK / sumN : 0;
    samples[b] = ratio;
    sumR += ratio;
  }

  samples.sort();
  const lowIndex = Math.floor(0.025 * (draws - 1));
  const highIndex = Math.ceil(0.975 * (draws - 1));
  const low = samples[lowIndex];
  const high = samples[highIndex];

  const mean = sumR / draws;
  let sumSqDiff = 0;
  for (let b = 0; b < draws; b++) {
    const diff = samples[b] - mean;
    sumSqDiff += diff * diff;
  }
  const clusterVariance = draws > 1 ? sumSqDiff / (draws - 1) : 0;
  const designEffect = binomialVariance > 0 ? clusterVariance / binomialVariance : 1;

  return {
    p,
    low,
    high,
    k,
    n,
    clusters: m,
    resamples: draws,
    clusterVariance,
    binomialVariance,
    designEffect,
  };
}

