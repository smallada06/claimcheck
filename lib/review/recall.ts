import { MEMBER_TIERS } from "@/data/lexicon";
import { remediationFor, type MemberTier } from "@/data/remediation";
import { csvRows } from "@/lib/eval/csv";
import { REASON_LABEL } from "@/lib/domain/labels";
import type { AudienceSegment } from "@/lib/domain/schemas";
import type { Registry } from "@/lib/domain/registry";
import type { AuditRecord } from "@/lib/runtime/types";
import { driftReport } from "./drift";
import { stayTiming } from "./timing";
import type { RecallSeverity } from "./severity";

export const RECALL_HEADER = ["emailId", "emailSubject", "claim", "change", "severity", "segment", "timing", "recommendedResponse", "whoActs"] as const;

function segmentLabel(segment?: AudienceSegment): string {
  if (!segment || segment.kind === "all_guests") return "All guests";
  if (segment.kind === "members") return "Members";
  return `${segment.minTier} Elite and above`;
}

function tierFor(segment?: AudienceSegment): MemberTier {
  // The base Member row is the sample matrix's default for a general audience; the CSV retains "All guests".
  if (segment?.kind === "min_tier" && MEMBER_TIERS.includes(segment.minTier as MemberTier)) return segment.minTier as MemberTier;
  return "Member";
}

/** One row for every worsened approved claim, including repeated occurrences in distinct email parts. */
export function recallRows(audits: AuditRecord[], registry: Registry, today: string) {
  return audits.flatMap((audit) => {
    const report = driftReport(audit, registry);
    const timing = stayTiming(audit.campaign.stayWindow, today);
    const segment = segmentLabel(audit.campaign.audienceSegment);
    const tier = tierFor(audit.campaign.audienceSegment);
    return report.claims.flatMap((claim, index) => {
      if (claim.change !== "worse" || !claim.after?.result || !claim.severity) return [];
      const sourceIds = new Set(audit.claims[index]?.sources.map((s) => s.id) ?? []);
      const sourceChanges = report.sources.filter((s) => sourceIds.has(s.id)).flatMap((s) => s.changes);
      const change = `${claim.before.result}/${REASON_LABEL[claim.before.reasonCode]} → ${claim.after.result}/${REASON_LABEL[claim.after.reasonCode]}${sourceChanges.length ? `; ${sourceChanges.join("; ")}` : ""}`;
      const guidance = remediationFor(claim.severity, tier, timing);
      return [{ emailId: audit.id, emailSubject: audit.draft.subject, claim: claim.text, change, severity: claim.severity as RecallSeverity, segment, timing, recommendedResponse: guidance.recommendedResponse, whoActs: guidance.whoActs.join("; ") }];
    });
  });
}

export function recallCsv(audits: AuditRecord[], registry: Registry, today: string): string {
  const rows = recallRows(audits, registry, today);
  return csvRows([ [...RECALL_HEADER], ...rows.map((r) => RECALL_HEADER.map((key) => r[key])) ]);
}
