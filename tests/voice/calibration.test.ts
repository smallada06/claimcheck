import { describe, expect, it } from "vitest";
import { agreement } from "@/lib/eval/calibration";

describe("quadratic weighted Cohen kappa", () => {
  it("matches a hand-computed four-pair example", () => {
    // Observed squared distance = 2/4; expected = 2.5, so kappa = 0.8.
    const result = agreement([1, 2, 3, 4], [1, 2, 4, 3]);
    expect(result).toMatchObject({ n: 4, exact: 0.5, within1: 1 });
    expect(result.quadraticKappa).toBeCloseTo(0.8);
  });
  it("handles perfect agreement and no variance", () => {
    expect(agreement([2, 2], [2, 2]).quadraticKappa).toBe(1);
    expect(agreement([1, 1], [5, 5]).quadraticKappa).toBe(0);
    expect(agreement([], [])).toEqual({ n: 0, exact: null, within1: null, quadraticKappa: null });
  });
});
