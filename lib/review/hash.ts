import { createHash } from "node:crypto";
import type { Campaign, Claim, EmailDraft, VerdictRecord } from "@/lib/domain/schemas";
import type { EmailCheck } from "@/lib/verify/email-checks";

/** Server-side hashing for hash-locked approval (F14). */

/** SHA-256 (hex) of exactly the text that would be sent: subject, preheader and body. */
export function textHash(draft: EmailDraft): string {
  return createHash("sha256").update(JSON.stringify([draft.subject, draft.preheader, draft.body])).digest("hex");
}

/** Stable key for the campaign a check ran against (dates, hotel, region, audience segment…). */
export function campaignKey(campaign: Campaign): string {
  const c = campaign;
  const fields: unknown[] = [c.brandId, c.propertyId, c.region, c.audience, c.offerIntent, c.sendDate, c.bookingWindow.start, c.bookingWindow.end, c.stayWindow.start, c.stayWindow.end];
  // The segment changes verdicts (E10), so a check for one segment must not approve the email for another. Campaigns
  // without one keep their earlier key.
  if (c.audienceSegment) fields.push(c.audienceSegment.kind, c.audienceSegment.minTier ?? null);
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

/**
 * Fingerprint of a check's results: every claim (where it is, what it says, which extractor found it), its verdict,
 * reason and cited sources, and every email-level check. Approval recomputes it and refuses when it differs from the
 * reviewer's check (e.g., a registry record changed in between), so a person only approves results they have seen.
 */
export function resultDigest(claims: Claim[], verdicts: Pick<VerdictRecord, "result" | "reasonCode" | "matchedSourceIds">[], emailChecks: Pick<EmailCheck, "id" | "status">[]): string {
  const rows = claims.map((c, i) => [c.part, c.start, c.end, c.text, c.claimType, c.extractor, verdicts[i]?.result, verdicts[i]?.reasonCode, [...(verdicts[i]?.matchedSourceIds ?? [])].sort()]);
  return createHash("sha256").update(JSON.stringify([rows, emailChecks.map((k) => [k.id, k.status])])).digest("hex");
}
