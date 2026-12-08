import { MERGE_FIELD_SAFE_LIST } from "@/data/lexicon";
import { PRIORITY } from "./priorities";
import type { RawClaim } from "./families";

const SAFE_SET = new Set(MERGE_FIELD_SAFE_LIST.map((s) => s.toLowerCase()));

// Matches {{x}}, *|X|*, %%x%%
const MERGE_FIELD_RE = /\{\{([^{}]+?)\}\}|\*\|([^|*]+?)\|\*|%%([^%]+?)%%/g;

/**
 * Extracts merge fields that are NOT on the safe list as brand_rule claims.
 * Safe-listed fields (first_name, hotel_name, etc.) are ignored.
 */
export function extractMergeFields(text: string): RawClaim[] {
  const claims: RawClaim[] = [];
  for (const m of text.matchAll(MERGE_FIELD_RE)) {
    const rawMatch = m[0];
    const name = (m[1] ?? m[2] ?? m[3] ?? "").trim();
    if (!name) continue;
    if (SAFE_SET.has(name.toLowerCase())) continue;
    claims.push({
      start: m.index!,
      end: m.index! + rawMatch.length,
      claimType: "brand_rule",
      value: { kind: "merge_field", name },
      confidence: 1,
      priority: PRIORITY.placeholder,
    });
  }
  return claims;
}
