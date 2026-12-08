import { extractPart } from "@/lib/extract";
import type { ExtractOptions } from "@/lib/extract";

/**
 * Reject a proposed rewrite if it adds any deterministically extractable claim. Both sentences are extracted with the
 * same reference date, so the answer does not depend on which date it is; without a context it uses today's date.
 */
export function filterSuggestion(
  originalSentence: string,
  suggestion: string,
  ctx: ExtractOptions = { referenceDate: new Date().toISOString().slice(0, 10) },
): string | undefined {
  const original = extractPart(originalSentence, "body", ctx);
  const proposed = extractPart(suggestion, "body", ctx);
  const key = (c: (typeof original)[number]) => `${c.claimType}:${JSON.stringify(c.value)}`;
  const available = new Map<string, number>();
  for (const c of original) available.set(key(c), (available.get(key(c)) ?? 0) + 1);
  for (const c of proposed) {
    const k = key(c);
    const count = available.get(k) ?? 0;
    if (!count) return undefined;
    available.set(k, count - 1);
  }
  return suggestion;
}
