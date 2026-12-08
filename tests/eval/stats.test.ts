import { describe, expect, it } from "vitest";
import { clusterBootstrap, formatInterval, mulberry32, pooled, wilson } from "@/lib/eval/stats";

describe("Wilson score interval", () => {
  it("matches hand-computed values", () => {
    // 47/47: the lower bound is n / (n + z²).
    const all = wilson(47, 47);
    expect(all.low).toBeCloseTo(47 / (47 + 1.959963984540054 ** 2), 10);
    expect(all.high).toBe(1);
    // 0/190: the upper bound is z² / (n + z²).
    const none = wilson(0, 190);
    expect(none.low).toBe(0);
    expect(none.high).toBeCloseTo(1.959963984540054 ** 2 / (190 + 1.959963984540054 ** 2), 10);
    // 37/57 ≈ 64.9% (51.9–76.0%).
    const mid = wilson(37, 57);
    expect(mid.p).toBeCloseTo(0.6491, 4);
    expect(mid.low).toBeCloseTo(0.5194, 3);
    expect(mid.high).toBeCloseTo(0.76, 3);
  });

  it("stays inside [0, 1], contains the point estimate, and narrows as n grows", () => {
    for (const [k, n] of [
      [0, 1],
      [1, 1],
      [3, 15],
      [15, 15],
      [117, 117],
      [5, 462],
    ]) {
      const i = wilson(k, n);
      expect(i.low).toBeGreaterThanOrEqual(0);
      expect(i.high).toBeLessThanOrEqual(1);
      expect(i.low <= i.p && i.p <= i.high).toBe(true);
    }
    expect(wilson(15, 15).low).toBeLessThan(wilson(150, 150).low);
    expect(wilson(0, 0)).toMatchObject({ low: 0, high: 1 });
  });

  it("pools parts and formats intervals", () => {
    expect(pooled([{ k: 11, n: 15 }, { k: 8, n: 12 }, { k: 3, n: 15 }, { k: 15, n: 15 }])).toMatchObject({ k: 37, n: 57 });
    expect(formatInterval(wilson(47, 47))).toBe("92.4–100%");
    expect(formatInterval(wilson(0, 190))).toBe("0–2.0%");
  });
});

describe("exact-verdict definitions", () => {
  it("reports policy-reason matches separately from severity matches", async () => {
    const { expectedReasonMatches } = await import("@/lib/eval/harness");
    const planted = (expectedReason: string, actualReasons: string[]) => ({ expectedReason, actualReasons });
    const emails = [
      { planted: [planted("CONTRADICTS_SOURCE", ["AUDIENCE_NOT_ELIGIBLE"]), planted("LEGAL_RULE", ["LEGAL_RULE"])] },
      { planted: [planted("NO_SOURCE", ["PARTIAL_COVERAGE", "NO_SOURCE"])] },
    ];
    expect(expectedReasonMatches(emails)).toBe(2);
  });

  it("counts a planted mistake under 'most severe' only when its worst overlapping verdict is the expected one", async () => {
    const { mostSevereVerdictMatches, summarize } = await import("@/lib/eval/harness");
    type P = Parameters<typeof mostSevereVerdictMatches>[0][number]["planted"][number];
    const planted = (expectedVerdict: P["expectedVerdict"], actual: P["actual"], correctVerdict: boolean, caught = actual !== "PASS" && actual !== "MISSED"): P => ({
      id: "x", errorType: "wrong_price", expectedVerdict, expectedReason: "", note: "", spans: [], extracted: actual !== "MISSED", caught, correctVerdict, actual, actualReasons: [],
    });
    const emails = [
      // Expected CLARIFY; one overlapping claim is CLARIFY, another ESCALATE: exact under "any", not under "most severe".
      { planted: [planted("CLARIFY", "ESCALATE", true), planted("ESCALATE", "ESCALATE", true)] },
      { planted: [planted("CLARIFY", "CLARIFY", true), planted("ESCALATE", "MISSED", false)] },
    ];
    expect(mostSevereVerdictMatches(emails)).toBe(2);
    const full = emails.map((e, i) => ({
      id: `E${i}`,
      kind: "planted",
      brandId: "b",
      subject: "",
      planted: e.planted,
      correct: [],
      claims: 0,
      verdictCounts: { PASS: 0, CLARIFY: 0, ESCALATE: 0 },
      unlabeledFlags: [],
      provenanceComplete: 0,
      provenanceWithSource: 0,
      provenanceNoSourceExplicit: 0,
      sourcedClaims: 0,
    }));
    expect(summarize(full).caughtCorrectVerdict).toBe(3);
  });
});

describe("mulberry32 deterministic PRNG", () => {
  it("produces identical sequences for the same seed", () => {
    const rng1 = mulberry32(12345);
    const rng2 = mulberry32(12345);
    const seq1 = Array.from({ length: 20 }, () => rng1());
    const seq2 = Array.from({ length: 20 }, () => rng2());
    expect(seq1).toEqual(seq2);
    for (const val of seq1) {
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThan(1);
    }
  });

  it("produces different sequences for different seeds", () => {
    const rng1 = mulberry32(12345);
    const rng2 = mulberry32(54321);
    const seq1 = Array.from({ length: 5 }, () => rng1());
    const seq2 = Array.from({ length: 5 }, () => rng2());
    expect(seq1).not.toEqual(seq2);
  });
});

describe("seed-clustered bootstrap", () => {
  it("produces an interval wider than Wilson when clusters are internally correlated", () => {
    // 10 clusters: 5 clusters of 10/10 (all flagged) and 5 clusters of 0/10 (none flagged).
    // Total: 50 / 100 = 50%.
    const correlatedClusters = [
      ...Array.from({ length: 5 }, () => ({ variants: 10, flagged: 10 })),
      ...Array.from({ length: 5 }, () => ({ variants: 10, flagged: 0 })),
    ];
    const w = wilson(50, 100);
    const cb = clusterBootstrap(correlatedClusters, 10_000, 42);

    expect(cb.p).toBe(0.5);
    expect(cb.k).toBe(50);
    expect(cb.n).toBe(100);
    expect(cb.clusters).toBe(10);
    expect(cb.low).toBeGreaterThanOrEqual(0);
    expect(cb.high).toBeLessThanOrEqual(1);

    const wilsonWidth = w.high - w.low;
    const clusterWidth = cb.high - cb.low;
    // Internal correlation within clusters inflates variance, making cluster interval wider than Wilson
    expect(clusterWidth).toBeGreaterThan(wilsonWidth * 1.5);
    // Design effect is substantially > 1 (variance inflation)
    expect(cb.designEffect).toBeGreaterThan(1.5);
  });

  it("handles edge cases (empty clusters, single cluster)", () => {
    const empty = clusterBootstrap([]);
    expect(empty.p).toBe(0);
    expect(empty.low).toBe(0);
    expect(empty.high).toBe(1);

    const single = clusterBootstrap([{ variants: 10, flagged: 8 }]);
    expect(single.p).toBe(0.8);
    expect(single.low).toBe(0.8);
    expect(single.high).toBe(0.8);
    expect(single.clusters).toBe(1);
  });
});

describe("provenance split and sourced claims on fixture", () => {
  it("computes provenance split and sourced-claim share accurately on a fixture", async () => {
    const { summarize } = await import("@/lib/eval/harness");
    const fixtureEmails = [
      {
        id: "E1",
        kind: "test",
        brandId: "b",
        subject: "Test 1",
        planted: [],
        correct: [],
        claims: 10,
        verdictCounts: { PASS: 7, CLARIFY: 3, ESCALATE: 0 },
        unlabeledFlags: [],
        provenanceComplete: 10,
        provenanceWithSource: 8,
        provenanceNoSourceExplicit: 2,
        sourcedClaims: 6,
      },
      {
        id: "E2",
        kind: "test",
        brandId: "b",
        subject: "Test 2",
        planted: [],
        correct: [],
        claims: 5,
        verdictCounts: { PASS: 4, CLARIFY: 1, ESCALATE: 0 },
        unlabeledFlags: [],
        provenanceComplete: 5,
        provenanceWithSource: 5,
        provenanceNoSourceExplicit: 0,
        sourcedClaims: 4,
      },
    ];

    const m = summarize(fixtureEmails);
    expect(m.verdictsTotal).toBe(15);
    expect(m.provenanceComplete).toBe(15);
    expect(m.provenanceWithSource).toBe(13);
    expect(m.provenanceNoSourceExplicit).toBe(2);
    expect(m.provenanceWithSource + m.provenanceNoSourceExplicit).toBe(m.provenanceComplete);
    expect(m.provenanceCoverage).toBe(1);
    expect(m.sourcedClaims).toBe(10);
    expect(m.sourcedClaimShare).toBeCloseTo(10 / 15, 4);
  });
});

describe("mutation score intervals (committed results)", () => {
  it("reports per-variant, seed-resampled and kind-resampled intervals; kind of change dominates", async () => {
    const { mutationIntervals } = await import("@/lib/eval/mutation");
    const file = (await import("@/eval-results/mutation.json")).default as unknown as Parameters<typeof mutationIntervals>[0];
    const mi = mutationIntervals(file);
    expect(mi.k).toBe(file.totals.killed);
    expect(mi.n).toBe(file.totals.dirMutants - file.totals.equivalent);
    expect(mi.bySeed).not.toBeNull();
    expect(mi.byKind).not.toBeNull();
    // Detection depends on the kind of change, so resampling kinds gives a wider interval than per-variant Wilson.
    expect(mi.byKind!.high - mi.byKind!.low).toBeGreaterThan(mi.perVariant.high - mi.perVariant.low);
    for (const iv of [mi.perVariant, mi.bySeed!, mi.byKind!]) {
      expect(iv.low).toBeLessThanOrEqual(mi.k / mi.n);
      expect(iv.high).toBeGreaterThanOrEqual(mi.k / mi.n);
    }
  });
});
