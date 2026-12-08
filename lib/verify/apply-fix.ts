import type { Claim, EmailDraft, SuggestedFix } from "@/lib/domain/schemas";
import { splitSentences } from "@/lib/extract/text";

/**
 * Apply a suggested fix to the draft text. Replacements come only from approved sources (see lib/verify/fix.ts);
 * "replace_sentence" swaps the claim's sentence for approved copy; "remove_sentence" deletes the sentence containing
 * the claim. Returns a new draft; the caller re-checks it.
 */
export function applyFix(draft: EmailDraft, claim: Claim, fix: SuggestedFix): EmailDraft {
  const text = draft[claim.part];
  if (text.slice(claim.start, claim.end) !== claim.text) return draft; // stale claim; caller must re-check first
  if (fix.kind === "replace") {
    return { ...draft, [claim.part]: text.slice(0, claim.start) + fix.replacement + text.slice(claim.end) };
  }
  if (fix.kind === "replace_sentence") {
    const s = splitSentences(text).find((x) => claim.start >= x.start && claim.start < x.end);
    if (!s) return draft;
    return { ...draft, [claim.part]: text.slice(0, s.start) + fix.replacement + text.slice(s.end) };
  }
  if (fix.kind === "remove_sentence") {
    const s = splitSentences(text).find((x) => claim.start >= x.start && claim.start < x.end);
    if (!s) return draft;
    let end = s.end;
    while (end < text.length && text[end] === " ") end++;
    const start = s.start;
    // Removing the only sentence of a paragraph: also drop the blank line it leaves behind.
    if ((start === 0 || text[start - 1] === "\n") && (end === text.length || text[end] === "\n")) {
      while (end < text.length && text[end] === "\n") end++;
    }
    const next = (text.slice(0, start) + text.slice(end)).replace(/[ \t]+\n/g, "\n");
    return { ...draft, [claim.part]: next };
  }
  return draft;
}
