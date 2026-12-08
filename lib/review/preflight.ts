import type { CheckResponse } from "@/lib/api/v1";
import { EmailPart, type Campaign, type EmailDraft } from "@/lib/domain/schemas";
import { SEVERITY } from "@/lib/domain/severity";

/**
 * Live pre-flight while drafting (Step 3): a compact view of the dry-run check (`POST /api/v1/check` with the
 * send-window analysis off). It uses the same deterministic rules as the full check and records nothing, so it can never
 * approve anything; the recorded check in Step 4 is the one that counts, and in LLM mode that check can find claims the
 * rules miss. It runs through the Route Handler rather than a Server Action because it is a read: Next.js dispatches
 * Server Actions one at a time per client, so a check fired on every typing pause would queue ahead of real actions.
 */

/** Wait this long after the last keystroke before checking. */
export const PREFLIGHT_DEBOUNCE_MS = 600;
/** Issues listed in the panel; the rest are counted. */
export const PREFLIGHT_MAX_ISSUES = 6;

/** The request body the panel sends: the dry-run check without the send-window sweep (Step 4 shows that). */
export const preflightRequest = (campaign: Campaign, draft: EmailDraft) => ({ campaign, draft, options: { sendWindow: false } });

type ApiClaim = CheckResponse["claims"][number];

export type PreflightIssue = Pick<ApiClaim, "id" | "part" | "start" | "end" | "text" | "verdict" | "reason"> & { ownerRole: string };

export interface Preflight {
  summary: CheckResponse["summary"];
  /** Claims that don't pass, most severe first, then in reading order (subject, preheader, body); capped. */
  issues: PreflightIssue[];
  /** Claims that don't pass and aren't listed. */
  more: number;
  /** Required email elements that are missing (labels). */
  missing: string[];
}

const PART_ORDER: readonly string[] = EmailPart.options;

export function preflightView(res: CheckResponse, max = PREFLIGHT_MAX_ISSUES): Preflight {
  const open = res.claims
    .filter((c) => c.verdict !== "PASS")
    .sort((a, b) => SEVERITY[b.verdict] - SEVERITY[a.verdict] || PART_ORDER.indexOf(a.part) - PART_ORDER.indexOf(b.part) || a.start - b.start);
  return {
    summary: res.summary,
    issues: open.slice(0, max).map(({ id, part, start, end, text, verdict, reason, owner }) => ({ id, part, start, end, text, verdict, reason, ownerRole: owner.role })),
    more: Math.max(0, open.length - max),
    missing: res.emailChecks.filter((c) => c.status === "fail").map((c) => c.label),
  };
}

/**
 * Where an issue is in the current text: its own offsets if the text there is unchanged, otherwise the first occurrence
 * of the claim text (the draft may have moved on since the check). Null when it is no longer there.
 */
export function locate(value: string, issue: Pick<PreflightIssue, "start" | "end" | "text">): { start: number; end: number } | null {
  if (value.slice(issue.start, issue.end) === issue.text) return { start: issue.start, end: issue.end };
  const at = value.indexOf(issue.text);
  return at < 0 ? null : { start: at, end: at + issue.text.length };
}
