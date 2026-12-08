import { coverage, isValidCoverage, overlaps, pointCoverage, type Coverage } from "@/lib/dates";
import { participation as staticParticipation } from "@/data/participation";
import type { Campaign, CampaignParticipation, Source } from "@/lib/domain/schemas";

/** How one registry source relates to one campaign: scope, status and each date window. */
export interface SourceAssessment {
  sourceId: string;
  brandInScope: boolean;
  propertyInScope: boolean;
  regionInScope: boolean;
  /** False only for an enterprise-campaign source at a property that did not opt in (F13). */
  participating: boolean;
  /** Brand, property and region in scope, and participating when the source belongs to an enterprise campaign. */
  inScope: boolean;
  approved: boolean;
  publish: Coverage;
  booking: Coverage;
  stay: Coverage;
  /** Approved, in scope, and every window covers the campaign dates. */
  valid: boolean;
  /** Retired, or any window ended before the campaign dates. */
  expired: boolean;
  /** Draft, or any window starts after the campaign dates. */
  notYetValid: boolean;
  /** Some campaign dates fall outside a window (and nothing ended / not started). */
  partial: boolean;
  /** The source's stay window (if any) overlaps the campaign stay window. */
  stayOverlaps: boolean;
}

/** Did this property opt into the enterprise campaign? Sources outside any campaign always "participate". */
export function isParticipating(source: Source, propertyId: string, participation: CampaignParticipation[] = staticParticipation): boolean {
  if (!source.enterpriseCampaignId) return true;
  return participation.some((p) => p.campaignId === source.enterpriseCampaignId && p.propertyId === propertyId && p.status === "opted_in");
}

/** Brand, property and region in scope. Opt-in is judged separately: NOT_PARTICIPATING is more specific than OUT_OF_SCOPE. */
export function scopeOk(a: Pick<SourceAssessment, "brandInScope" | "propertyInScope" | "regionInScope">): boolean {
  return a.brandInScope && a.propertyInScope && a.regionInScope;
}

/** Decision-table flags (rows 7–11) for the most relevant source that is not valid for this campaign. */
export interface GapFlags {
  expired: boolean;
  notYetValid: boolean;
  notParticipating: boolean;
  outOfScope: boolean;
  partialCoverage: boolean;
}

export function gapFlags(a: SourceAssessment): GapFlags {
  const inScope = scopeOk(a);
  return { expired: a.expired, notYetValid: a.notYetValid, notParticipating: inScope && !a.participating, outOfScope: !inScope, partialCoverage: a.partial };
}

export function assessSource(source: Source, campaign: Campaign, participation: CampaignParticipation[] = staticParticipation): SourceAssessment {
  const { scope } = source;
  const brandInScope = scope.brandIds.length === 0 || scope.brandIds.includes(campaign.brandId);
  const propertyInScope = scope.propertyIds.length === 0 || scope.propertyIds.includes(campaign.propertyId);
  const regionInScope = scope.regions.length === 0 || scope.regions.includes(campaign.region);
  const participating = isParticipating(source, campaign.propertyId, participation);
  const inScope = brandInScope && propertyInScope && regionInScope && participating;
  const approved = source.status === "approved";

  const publish = pointCoverage(source.publishWindow, campaign.sendDate);
  const booking = coverage(source.bookingWindow, campaign.bookingWindow);
  const stay = coverage(source.stayWindow, campaign.stayWindow);
  const windows = [publish, booking, stay];

  const expired = source.status === "retired" || windows.includes("ended");
  const notYetValid = source.status === "draft" || windows.includes("not_started");
  const partial = windows.includes("partial");
  const valid = inScope && approved && windows.every(isValidCoverage);
  const stayOverlaps = !source.stayWindow || overlaps(source.stayWindow, campaign.stayWindow);

  return {
    sourceId: source.id,
    brandInScope,
    propertyInScope,
    regionInScope,
    participating,
    inScope,
    approved,
    publish,
    booking,
    stay,
    valid,
    expired,
    notYetValid,
    partial,
    stayOverlaps,
  };
}

export type ExclusionReason = "restricted_mark" | "out_of_scope" | "not_participating" | "retired" | "expired" | "draft" | "not_yet_valid" | "partial_coverage";

export const EXCLUSION_LABEL: Record<ExclusionReason, string> = {
  restricted_mark: "Restricted mark: drafts never use it",
  out_of_scope: "Out of scope",
  not_participating: "Hotel did not opt in",
  retired: "Retired",
  expired: "Expired",
  draft: "Draft (not approved)",
  not_yet_valid: "Not yet valid",
  partial_coverage: "Partial date coverage",
};

export function exclusionReasons(a: SourceAssessment, source: Source): ExclusionReason[] {
  const reasons: ExclusionReason[] = [];
  // A protected or third-party mark is a restriction, not a fact a draft may use: it is always listed as excluded, with
  // its own reason (it applies everywhere, so "out of scope" would be wrong).
  if (source.claimType === "partner_mark" && source.value.kind === "protected_mark") reasons.push("restricted_mark");
  if (!scopeOk(a)) reasons.push("out_of_scope");
  else if (!a.participating) reasons.push("not_participating");
  if (source.status === "retired") reasons.push("retired");
  if ([a.publish, a.booking, a.stay].includes("ended")) reasons.push("expired");
  if (source.status === "draft") reasons.push("draft");
  if ([a.publish, a.booking, a.stay].includes("not_started")) reasons.push("not_yet_valid");
  if ([a.publish, a.booking, a.stay].includes("partial")) reasons.push("partial_coverage");
  return reasons;
}

export interface ScopedSources {
  included: Array<{ source: Source; assessment: SourceAssessment }>;
  excluded: Array<{ source: Source; assessment: SourceAssessment; reasons: ExclusionReason[] }>;
}

/**
 * Step 2 of the review flow: pull only the approved sources that match this hotel, region and dates.
 * Everything else is returned with the reasons it was excluded (this visualizes temporal authority).
 */
export function selectSources(campaign: Campaign, sources: Source[], participation: CampaignParticipation[] = staticParticipation): ScopedSources {
  const out: ScopedSources = { included: [], excluded: [] };
  for (const source of sources) {
    const isProtectedMark = source.claimType === "partner_mark" && source.value.kind === "protected_mark";
    const assessment = assessSource(source, campaign, participation);
    if (assessment.valid && !isProtectedMark) out.included.push({ source, assessment });
    else out.excluded.push({ source, assessment, reasons: exclusionReasons(assessment, source) });
  }
  return out;
}
