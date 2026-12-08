import type { Verdict } from "./schemas";

/** Verdicts ordered by how much attention they need. */
export const SEVERITY: Record<Verdict, number> = { PASS: 0, CLARIFY: 1, ESCALATE: 2 };

/** The most severe verdict in a list (e.g., the email as a whole); PASS for an empty list. */
export function worstOf(results: Verdict[]): Verdict {
  return results.reduce<Verdict>((w, r) => (SEVERITY[r] > SEVERITY[w] ? r : w), "PASS");
}
