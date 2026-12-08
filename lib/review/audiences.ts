import { extractClaims } from "@/lib/extract";
import { mergeClaims } from "@/lib/pipeline";
import { verifyClaims } from "@/lib/verify/verify";
import { describeAudience, requiredAudience } from "@/lib/verify/audience";
import { staticRegistry, type Registry } from "@/lib/domain/registry";
import type { AudienceSegment, Campaign, Claim, EmailDraft, LinkProposal, ReasonCode, Verdict } from "@/lib/domain/schemas";
import { applyLinks } from "@/lib/link/apply";

/**
 * Recipient segments evaluated during an audience sweep, ordered from broadest to narrowest:
 * all guests -> Marriott Bonvoy members -> Silver -> Gold -> Platinum -> Titanium -> Ambassador.
 */
export const SWEEP_SEGMENTS: AudienceSegment[] = [
  { kind: "all_guests" },
  { kind: "members" },
  { kind: "min_tier", minTier: "Silver" },
  { kind: "min_tier", minTier: "Gold" },
  { kind: "min_tier", minTier: "Platinum" },
  { kind: "min_tier", minTier: "Titanium" },
  { kind: "min_tier", minTier: "Ambassador" },
];

export interface AudienceBlockingClaim {
  claimId: string;
  text: string;
  requiredAudience: string;
}

export interface AudienceSegmentSweep {
  segment: AudienceSegment;
  label: string;
  ok: boolean;
  blocking: AudienceBlockingClaim[];
}

export interface AudienceIndependentClaim {
  claimId: string;
  text: string;
  result: Verdict;
  reasonCode: ReasonCode;
  explanation: string;
}

export interface AudienceSweepResult {
  segments: AudienceSegmentSweep[];
  independent: AudienceIndependentClaim[];
  safeFrom: AudienceSegment | null;
  summary: string;
}

/**
 * Audience sweep (R6.11): extract claims once and re-verify them across all recipient segments
 * (all guests, members, Silver ... Ambassador) without draft so fix verification is skipped.
 * Returns the audience blockers per segment, non-PASS claims that are independent of audience,
 * and the broadest segment for which the email has no audience blockers.
 */
export function audienceSweep(
  draft: EmailDraft,
  campaign: Campaign,
  registry: Registry = staticRegistry,
  extraClaims: Claim[] = [],
  /** An LLM-mode check's source-linking answers (lib/link), replayed for every segment. */
  links: LinkProposal[] = [],
): AudienceSweepResult {
  const baseClaims = extractClaims(draft, { registry, campaign });
  const claims = mergeClaims(baseClaims, extraClaims);

  const segmentRuns = SWEEP_SEGMENTS.map((segment) => {
    const segmentCampaign: Campaign = { ...campaign, audienceSegment: segment };
    const checked = verifyClaims(claims, segmentCampaign, registry);
    const verdicts = links.length ? applyLinks(draft, segmentCampaign, registry, claims, checked, links).verdicts : checked;
    return { segment, verdicts };
  });

  const segments: AudienceSegmentSweep[] = segmentRuns.map(({ segment, verdicts }) => {
    const blocking: AudienceBlockingClaim[] = [];
    verdicts.forEach((v, i) => {
      if (v.reasonCode === "AUDIENCE_NOT_ELIGIBLE") {
        const claim = claims[i];
        let reqAudienceDesc = "Loyalty perk";
        for (const sid of v.matchedSourceIds) {
          const s = registry.sources.find((x) => x.id === sid);
          if (s) {
            const req = requiredAudience(s);
            if (req) {
              reqAudienceDesc = describeAudience(req);
              break;
            }
          }
        }
        blocking.push({
          claimId: claim.id,
          text: claim.text,
          requiredAudience: reqAudienceDesc,
        });
      }
    });

    return {
      segment,
      label: describeAudience(segment),
      ok: blocking.length === 0,
      blocking,
    };
  });

  // Non-PASS claims whose problem is not audience eligibility, collected over every segment: a claim blocked for broad
  // audiences can hide another problem (e.g. a stale source) that only shows once the audience is eligible. Listed once.
  const independent: AudienceIndependentClaim[] = [];
  const seen = new Set<string>();
  for (const { verdicts } of segmentRuns) {
    verdicts.forEach((v, i) => {
      const claim = claims[i];
      if (!v || v.result === "PASS" || v.reasonCode === "AUDIENCE_NOT_ELIGIBLE" || seen.has(claim.id)) return;
      seen.add(claim.id);
      independent.push({ claimId: claim.id, text: claim.text, result: v.result, reasonCode: v.reasonCode, explanation: v.explanation });
    });
  }

  const safeEntry = segments.find((s) => s.ok);
  const safeFrom = safeEntry ? safeEntry.segment : null;
  const others = independent.length;
  const summary = !safeFrom
    ? "No audience segment is free of audience blockers"
    : others
      ? `No audience blockers for ${describeAudience(safeFrom)}, but ${others} other claim${others === 1 ? " needs" : "s need"} attention for every audience`
      : `Safe to send to ${describeAudience(safeFrom)}`;

  return {
    segments,
    independent,
    safeFrom,
    summary,
  };
}
