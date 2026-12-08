/** Pairwise ordinal agreement for scores on the same items. Null means no comparable pairs. */
export interface Agreement { n: number; exact: number | null; within1: number | null; quadraticKappa: number | null }
export function agreement(a: number[], b: number[]): Agreement {
  if (a.length !== b.length) throw new Error("Raters must score the same items");
  const n = a.length;
  if (!n) return { n: 0, exact: null, within1: null, quadraticKappa: null };
  const exact = a.filter((v, i) => v === b[i]).length / n;
  const within1 = a.filter((v, i) => Math.abs(v - b[i]) <= 1).length / n;
  const observed = a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0) / n;
  let expected = 0;
  for (let scoreA = 1; scoreA <= 5; scoreA++) {
    for (let scoreB = 1; scoreB <= 5; scoreB++) {
      expected += (scoreA - scoreB) ** 2 * a.filter((x) => x === scoreA).length * b.filter((x) => x === scoreB).length / (n * n);
    }
  }
  return { n, exact, within1, quadraticKappa: expected === 0 ? 1 : 1 - observed / expected };
}
