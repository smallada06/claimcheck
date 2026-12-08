import { inventory } from "@/data/inventory";
import { pastEmails } from "@/data/past-emails";
import { owners, OWNER_ROUTING, routeOwner } from "@/data/owners";
import { SCQ, SME_QUESTIONS } from "@/data/scq";
import { SAMPLE_DISCLAIMER } from "@/data/config";
import { AUTHORITY_MAP, authorityFor, inDisplayOrder, isCheckedFirst, type ContentCategory } from "@/lib/authority/map";
import { routeVerdictOwner } from "@/lib/authority/routing";
import { formatDate, formatWindow } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { CLAIM_TYPE_LABEL, REASON_LABEL, VERDICT_LABEL } from "@/lib/domain/labels";
import { staticRegistry, type Registry } from "@/lib/domain/registry";
import { ClaimType, type InventoryLevel, type OperatingModel, type ReasonCode, type Source, type Verdict } from "@/lib/domain/schemas";
import { sourceValueSummary } from "@/lib/review/source-summary";
import type { SourceOverride } from "@/lib/runtime/types";
import { buildControlMatrix, CONNECTION_PROPOSAL_NOTE } from "@/lib/sme/control-matrix";
import { committedRoadmapMetrics, evaluateRoadmapGate, REVIEW_GATE_POLICY } from "@/lib/sme/review-roadmap";

export const LEVELS_META: Array<{
  level: InventoryLevel;
  step: string;
  title: string;
  blurb: string;
  badgeCls: string;
}> = [
  {
    level: "enterprise",
    step: "Tier 1 · Enterprise",
    title: "Enterprise sources",
    blurb: "Set once for the company or brand and shared across hotels — loyalty terms, regional legal rule sets, brand voice, IP rules, link repository and campaign calendar.",
    badgeCls: "bg-accent-soft text-accent ring-accent/25",
  },
  {
    level: "property",
    step: "Tier 2 · Property",
    title: "Property sources",
    blurb: "Specific to one hotel — rates, fees, local packages, amenity fact sheets, campaign opt-ins and property exceptions. At franchised hotels, local teams maintain these.",
    badgeCls: "bg-pass-soft text-pass ring-pass-line",
  },
  {
    level: "governance",
    step: "Tier 3 · Governance",
    title: "Governance & evidence",
    blurb: "Dated substantiation files (certificates, contracts, rate-guarantee backing) and the ownership index (RACI, SLAs, escalation paths) that routes every non-PASS claim.",
    badgeCls: "bg-clarify-soft text-clarify ring-clarify-line",
  },
];

/**
 * SME briefing pack and data-sources analytics (sponsor feedback F3, F8, F11, F12, F13):
 * - Inventory record counts and full per-entry record breakdowns (all 6 record types)
 * - Property portfolio matrix (operating model, fees, rate status, campaign opt-ins, exceptions, substantiations)
 * - Interactive governance trace simulator (content category × hotel × scenario → authority, sources, verdict, owner)
 * - Markdown and CSV exports for /api/sme-pack
 */

const mdCell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
const role = (id: string) => owners.find((o) => o.id === id)?.role ?? id;

export interface InspectableRecord {
  id: string;
  kind: "source" | "brand" | "property" | "owner" | "participation" | "past_email";
  kindLabel: string;
  title: string;
  summary: string;
  scopeLabel: string;
  windowLabel: string;
  status: "approved" | "draft" | "retired" | "opted_in" | "declined" | "active";
  statusLabel: string;
  provenanceKind: "PUBLIC" | "SAMPLE";
  provenanceDetail: string;
  citationUrl?: string;
  overridden?: boolean;
}

export interface InventoryBreakdown {
  entryId: string;
  totalRecords: number;
  registrySourceCount: number;
  nonSourceCount: number;
  nonSourceLabel: string | null;
  approvedCount: number;
  draftCount: number;
  retiredCount: number;
  optedInCount: number;
  declinedCount: number;
  publicCount: number;
  sampleCount: number;
  overrideCount: number;
  authorityBacks: Array<{ category: ContentCategory; label: string; checkedFirst: boolean; authorityLabel: string; direction: string }>;
  authorityModifies: Array<{ category: ContentCategory; label: string; checkedFirst: boolean; authorityLabel: string; direction: string }>;
  records: InspectableRecord[];
}

function formatSourceScope(s: Source, reg: Registry): string {
  const props = s.scope.propertyIds.map((id) => reg.properties.find((p) => p.id === id)?.name ?? id);
  const brs = s.scope.brandIds.map((id) => reg.brands.find((b) => b.id === id)?.shortName ?? id);
  const where = props.length ? props.join(", ") : brs.length ? `All ${brs.join(", ")} hotels` : "All brands & hotels";
  const regPart = s.scope.regions.length ? `${s.scope.regions.join("/")} region` : "All regions";
  return `${where} · ${regPart}`;
}

function formatSourceWindows(s: Source): string {
  const parts = [`Pub ${formatWindow(s.publishWindow)}`];
  if (s.bookingWindow) parts.push(`Book ${formatWindow(s.bookingWindow)}`);
  if (s.stayWindow) parts.push(`Stay ${formatWindow(s.stayWindow)}`);
  return parts.join(" · ");
}

/** How many registry records link to each inventory entry. */
export function inventoryRecordCounts(reg: Registry = staticRegistry): Map<string, number> {
  const counts = new Map<string, number>();
  const records: Array<{ inventoryId: string }> = [...reg.sources, ...reg.brands, ...reg.properties, ...reg.owners, ...reg.participation, ...pastEmails];
  for (const r of records) counts.set(r.inventoryId, (counts.get(r.inventoryId) ?? 0) + 1);
  return counts;
}

/** Rich per-inventory-entry breakdown across all 6 data collections, including inspectable records. */
export function inventoryBreakdowns(
  reg: Registry = staticRegistry,
  overrides: Record<string, SourceOverride> = {},
): Map<string, InventoryBreakdown> {
  const map = new Map<string, InventoryBreakdown>();

  for (const entry of inventory) {
    const authorityBacks = AUTHORITY_MAP.filter((r) => r.backedBy.includes(entry.id)).map((r) => ({
      category: r.category,
      label: r.label,
      checkedFirst: isCheckedFirst(r),
      authorityLabel: r.authorityLabel,
      direction: r.direction,
    }));
    const authorityModifies = AUTHORITY_MAP.filter((r) => r.modifiedBy.includes(entry.id)).map((r) => ({
      category: r.category,
      label: r.label,
      checkedFirst: isCheckedFirst(r),
      authorityLabel: r.authorityLabel,
      direction: r.direction,
    }));

    const records: InspectableRecord[] = [];
    let registrySourceCount = 0;
    let approvedCount = 0;
    let draftCount = 0;
    let retiredCount = 0;
    let optedInCount = 0;
    let declinedCount = 0;
    let publicCount = 0;
    let sampleCount = 0;
    let overrideCount = 0;
    const nonSourceKinds = new Map<string, number>();

    for (const b of reg.brands.filter((x) => x.inventoryId === entry.id)) {
      nonSourceKinds.set("brand pack", (nonSourceKinds.get("brand pack") ?? 0) + 1);
      sampleCount += 1;
      records.push({
        id: b.id,
        kind: "brand",
        kindLabel: "Brand pack",
        title: `${b.name} — voice & identity pack`,
        summary: `${b.positioning} · Signature terms: ${b.exclusiveTerms.join(", ")} · Domains: ${b.domains.join(", ")}`,
        scopeLabel: `All ${b.shortName} properties`,
        windowLabel: "Active brand configuration",
        status: "active",
        statusLabel: "Active config",
        provenanceKind: "SAMPLE",
        provenanceDetail: b.groundedIn,
      });
    }

    for (const p of reg.properties.filter((x) => x.inventoryId === entry.id)) {
      nonSourceKinds.set("hotel profile", (nonSourceKinds.get("hotel profile") ?? 0) + 1);
      sampleCount += 1;
      const avail = p.amenities.filter((a) => a.available).length;
      const feeText = p.mandatoryFee ? `${formatMoney(p.mandatoryFee.amount, p.mandatoryFee.currency)}/${p.mandatoryFee.per} ${p.mandatoryFee.name}` : "No mandatory fee";
      records.push({
        id: p.id,
        kind: "property",
        kindLabel: "Hotel profile",
        title: `${p.name} (${p.operatingModel === "managed" ? "Marriott-managed" : "Franchised"})`,
        summary: `${p.region} region · ${p.currency} · ${feeText} · ${avail} amenities offered`,
        scopeLabel: `${p.city} · ${p.region}`,
        windowLabel: `Status: ${p.status}`,
        status: "active",
        statusLabel: p.operatingModel === "managed" ? "Managed" : "Franchised",
        provenanceKind: "SAMPLE",
        provenanceDetail: p.groundedIn,
      });
    }

    for (const pe of pastEmails.filter((x) => x.inventoryId === entry.id)) {
      nonSourceKinds.set("voice example", (nonSourceKinds.get("voice example") ?? 0) + 1);
      sampleCount += 1;
      const br = reg.brands.find((b) => b.id === pe.brandId);
      records.push({
        id: pe.id,
        kind: "past_email",
        kindLabel: "Past email",
        title: `“${pe.subject}” (${br?.shortName ?? pe.brandId})`,
        summary: `${pe.preheader} — Voice note: ${pe.voiceNotes}`,
        scopeLabel: `${br?.name ?? pe.brandId} (voice example only — never a fact source)`,
        windowLabel: `Approved ${formatDate(pe.approvedOn)}`,
        status: "approved",
        statusLabel: "Approved example",
        provenanceKind: "SAMPLE",
        provenanceDetail: pe.groundedIn,
      });
    }

    for (const part of reg.participation.filter((x) => x.inventoryId === entry.id)) {
      nonSourceKinds.set("opt-in decision", (nonSourceKinds.get("opt-in decision") ?? 0) + 1);
      sampleCount += 1;
      if (part.status === "opted_in") optedInCount += 1;
      else declinedCount += 1;
      const prop = reg.properties.find((p) => p.id === part.propertyId);
      const campaignSource = reg.sources.find((s) => s.enterpriseCampaignId === part.campaignId);
      records.push({
        id: part.id,
        kind: "participation",
        kindLabel: "Campaign opt-in",
        title: `${prop?.name ?? part.propertyId} × ${campaignSource?.title ?? part.campaignId}`,
        summary: `${part.note} (Decided by ${part.decidedByRole})`,
        scopeLabel: `${prop?.name ?? part.propertyId} (${prop?.operatingModel === "franchised" ? "Franchised" : "Managed"})`,
        windowLabel: `Decided ${formatDate(part.decidedOn)}`,
        status: part.status,
        statusLabel: part.status === "opted_in" ? "Opted in" : "Declined",
        provenanceKind: "SAMPLE",
        provenanceDetail: part.groundedIn,
      });
    }

    for (const o of reg.owners.filter((x) => x.inventoryId === entry.id)) {
      nonSourceKinds.set("owner role", (nonSourceKinds.get("owner role") ?? 0) + 1);
      sampleCount += 1;
      const modelScope =
        o.operatingModels.length === 0
          ? "All hotels (Enterprise)"
          : o.operatingModels.includes("franchised")
            ? "Franchised hotels"
            : "Marriott-managed hotels";
      records.push({
        id: o.id,
        kind: "owner",
        kindLabel: "Owner role",
        title: o.role,
        summary: `${o.description} · Owns: ${o.owns.map((c) => CLAIM_TYPE_LABEL[c]).join(", ")} · Escalates to ${o.escalatesTo}`,
        scopeLabel: `${o.team} · ${modelScope}`,
        windowLabel: `SLA: ${o.slaHours} business hrs · ${o.helpline.replace(/\s*\(sample\)$/, "")}`,
        status: "active",
        statusLabel: modelScope,
        provenanceKind: "SAMPLE",
        provenanceDetail: o.groundedIn,
      });
    }

    for (const s of reg.sources.filter((x) => x.inventoryId === entry.id)) {
      registrySourceCount += 1;
      if (s.status === "approved") approvedCount += 1;
      else if (s.status === "draft") draftCount += 1;
      else retiredCount += 1;

      const isOverridden = Boolean(overrides[s.id]);
      if (isOverridden) overrideCount += 1;

      if (s.provenance.kind === "PUBLIC") {
        publicCount += 1;
      } else {
        sampleCount += 1;
      }

      records.push({
        id: s.id,
        kind: "source",
        kindLabel: CLAIM_TYPE_LABEL[s.claimType],
        title: s.title,
        summary: sourceValueSummary(s),
        scopeLabel: formatSourceScope(s, reg),
        windowLabel: formatSourceWindows(s),
        status: s.status,
        statusLabel: s.status === "approved" ? "Approved" : s.status === "draft" ? "Draft" : "Retired",
        provenanceKind: s.provenance.kind,
        provenanceDetail: s.provenance.kind === "PUBLIC" ? s.provenance.citation : s.provenance.groundedIn,
        citationUrl: s.provenance.kind === "PUBLIC" ? s.provenance.url : undefined,
        overridden: isOverridden,
      });
    }

    const nonSourceParts = [...nonSourceKinds.entries()].map(([k, n]) => `${n} ${k}${n === 1 ? "" : "s"}`);

    map.set(entry.id, {
      entryId: entry.id,
      totalRecords: records.length,
      registrySourceCount,
      nonSourceCount: records.length - registrySourceCount,
      nonSourceLabel: nonSourceParts.length ? nonSourceParts.join(", ") : null,
      approvedCount,
      draftCount,
      retiredCount,
      optedInCount,
      declinedCount,
      publicCount,
      sampleCount,
      overrideCount,
      authorityBacks,
      authorityModifies,
      records,
    });
  }

  return map;
}

export interface PropertyPortfolioRow {
  id: string;
  name: string;
  brandId: string;
  brandShortName: string;
  city: string;
  region: string;
  currency: string;
  operatingModel: OperatingModel;
  mandatoryFeeLabel: string;
  hasMandatoryFee: boolean;
  amenitiesAvailable: number;
  amenitiesComplimentary: number;
  amenitiesExcluded: number;
  ratesApproved: number;
  ratesDraft: number;
  offersApproved: number;
  offersDraftOrRetired: number;
  campaigns: Array<{
    id: string;
    campaignId: string;
    campaignTitle: string;
    status: "opted_in" | "declined";
    decidedByRole: string;
    decidedOn: string;
    note: string;
  }>;
  exceptions: Array<{
    id: string;
    title: string;
    summary: string;
    windowLabel: string;
  }>;
  substantiations: Array<{
    id: string;
    title: string;
    summary: string;
    windowLabel: string;
  }>;
  routedOwners: {
    ratesFees: string;
    offersOptIns: string;
    propertyFacts: string;
  };
}

/** Summary of each hotel property's operating model, local sources, campaign opt-ins, exceptions and routed owners. */
export function portfolioMatrix(reg: Registry = staticRegistry): PropertyPortfolioRow[] {
  return reg.properties.map((p) => {
    const brand = reg.brands.find((b) => b.id === p.brandId);
    const propSources = reg.sources.filter((s) => s.scope.propertyIds.includes(p.id));
    const rates = propSources.filter((s) => s.claimType === "rate");
    const offers = propSources.filter((s) => s.claimType === "offer");
    const exceptions = propSources
      .filter((s) => s.claimType === "loyalty_perk" && s.value.kind === "property_exception")
      .map((s) => ({
        id: s.id,
        title: s.title,
        summary: sourceValueSummary(s),
        windowLabel: s.stayWindow ? `Stays ${formatWindow(s.stayWindow)}` : `Publish ${formatWindow(s.publishWindow)}`,
      }));
    const substantiations = propSources
      .filter((s) => s.claimType === "legal_rule" && s.value.ruleKind === "substantiation")
      .map((s) => ({
        id: s.id,
        title: s.title,
        summary: sourceValueSummary(s),
        windowLabel: `Valid ${formatWindow(s.publishWindow)}`,
      }));
    const campaigns = reg.participation
      .filter((part) => part.propertyId === p.id)
      .map((part) => {
        const campSource = reg.sources.find((s) => s.enterpriseCampaignId === part.campaignId);
        return {
          id: part.id,
          campaignId: part.campaignId,
          campaignTitle: campSource?.title ?? part.campaignId,
          status: part.status,
          decidedByRole: part.decidedByRole,
          decidedOn: formatDate(part.decidedOn),
          note: part.note,
        };
      });

    return {
      id: p.id,
      name: p.name,
      brandId: p.brandId,
      brandShortName: brand?.shortName ?? p.brandId,
      city: p.city,
      region: p.region,
      currency: p.currency,
      operatingModel: p.operatingModel,
      mandatoryFeeLabel: p.mandatoryFee
        ? `${formatMoney(p.mandatoryFee.amount, p.mandatoryFee.currency)}/${p.mandatoryFee.per} ${p.mandatoryFee.name}`
        : "No mandatory fee ($0 verified)",
      hasMandatoryFee: Boolean(p.mandatoryFee),
      amenitiesAvailable: p.amenities.filter((a) => a.available).length,
      amenitiesComplimentary: p.amenities.filter((a) => a.available && a.complimentary).length,
      amenitiesExcluded: p.amenities.filter((a) => !a.available).length,
      ratesApproved: rates.filter((r) => r.status === "approved").length,
      ratesDraft: rates.filter((r) => r.status === "draft").length,
      offersApproved: offers.filter((o) => o.status === "approved").length,
      offersDraftOrRetired: offers.filter((o) => o.status !== "approved").length,
      campaigns,
      exceptions,
      substantiations,
      routedOwners: {
        ratesFees: role(routeOwner("rate", p.operatingModel)),
        offersOptIns: role(routeOwner("offer", p.operatingModel)),
        propertyFacts: role(routeOwner("property_fact", p.operatingModel)),
      },
    };
  });
}

export type TraceSituation = "verified" | "gap" | "contradiction" | "modifier";

export interface GovernanceTraceResult {
  category: ContentCategory;
  categoryLabel: string;
  /** Legal: checked first on every claim and overrides everything. Other categories are peers. */
  checkedFirst: boolean;
  authorityLabel: string;
  direction: string;
  ruleText: string;
  claimType: ClaimType;
  claimTypeLabel: string;
  propertyName: string;
  operatingModel: OperatingModel;
  region: string;
  verdict: Verdict;
  verdictLabel: string;
  reasonCode: ReasonCode;
  reasonLabel: string;
  scenarioExplanation: string;
  backedByEntries: Array<{ id: string; name: string; level: string; productionAnalog: string; refreshCadence: string; matchingRecords: number }>;
  modifiedByEntries: Array<{ id: string; name: string; level: string; productionAnalog: string; refreshCadence: string; matchingRecords: number }>;
  ownerId: string;
  ownerRole: string;
  ownerTeam: string;
  ownerSplitsByModel: boolean;
  routedBecause: string;
  slaHours: number;
  escalatesTo: string;
  helpline: string;
  faqUrl: string;
}

const CATEGORY_DEFAULT_CLAIM_TYPE: Record<ContentCategory, ClaimType> = {
  legal: "legal_rule",
  brand: "brand_rule",
  loyalty: "loyalty_perk",
  enterprise_campaign: "loyalty_perk",
  rates_fees: "rate",
  property_offers: "offer",
  amenities_facts: "property_fact",
  links: "link",
  partner_marks: "partner_mark",
};

/**
 * Pure simulation of how ClaimCheck resolves authority, inventory sources, verdict and owner routing
 * for any (content category × hotel property × scenario condition).
 */
export function simulateGovernanceTrace(
  category: ContentCategory,
  propertyId: string,
  situation: TraceSituation,
  reg: Registry = staticRegistry,
): GovernanceTraceResult {
  const authRule = authorityFor(category);
  const prop = reg.properties.find((p) => p.id === propertyId) ?? reg.properties[0];
  const claimType = CATEGORY_DEFAULT_CLAIM_TYPE[category];

  let verdict: Verdict = "PASS";
  let reasonCode: ReasonCode = "VERIFIED";
  let scenarioExplanation = "An approved, in-scope source covers the send, booking and stay dates and matches the stated claim.";

  if (situation === "verified") {
    verdict = "PASS";
    reasonCode = "VERIFIED";
    if (category === "legal") {
      scenarioExplanation =
        prop.region === "EU"
          ? "Email meets EU ePrivacy opt-out/address rules and avoids restricted superlatives or unsubstantiated comparisons."
          : "Total price including any mandatory fee is disclosed, CAN-SPAM elements are present, and any guarantee/green claim has an in-date substantiation on file.";
    } else if (category === "enterprise_campaign") {
      scenarioExplanation = `${prop.name} has an 'opted_in' record in INV-OPTINS for the enterprise promotion, and the campaign windows cover the email dates.`;
    } else if (category === "loyalty") {
      scenarioExplanation = "Matches enterprise Marriott Bonvoy terms (or the active property exception's approved substitute wording).";
    }
  } else if (situation === "gap") {
    verdict = "CLARIFY";
    if (category === "links") {
      reasonCode = "LINK_NOT_REGISTERED";
      scenarioExplanation = "The URL uses an approved brand domain, but the specific landing page is not registered in INV-LINKS for this hotel or campaign.";
    } else if (category === "rates_fees") {
      reasonCode = "NOT_YET_VALID";
      scenarioExplanation = `The matching rate or fee record for ${prop.name} is still in 'draft' status (e.g., December rates not yet approved) or outside its validity window.`;
    } else if (category === "enterprise_campaign") {
      reasonCode = "NOT_PARTICIPATING";
      scenarioExplanation = `The enterprise campaign is approved, but ${prop.name} declined participation in INV-OPTINS.`;
    } else {
      reasonCode = "EXPIRED";
      scenarioExplanation = "A matching source exists in the registry, but its publish, booking or stay window has ended (or no source covers these dates yet).";
    }
  } else if (situation === "contradiction") {
    verdict = "ESCALATE";
    if (category === "legal") {
      reasonCode = prop.mandatoryFee ? "FEE_DISCLOSURE" : "LEGAL_RULE";
      scenarioExplanation = prop.mandatoryFee
        ? `${prop.name} charges a mandatory ${formatMoney(prop.mandatoryFee.amount, prop.mandatoryFee.currency)}/night ${prop.mandatoryFee.name}; showing a room rate without the total price violates the US FTC fee rule.`
        : `Restricted guarantee, superlative or environmental claim triggered ${prop.region} legal rules without valid substantiation.`;
    } else if (category === "links") {
      reasonCode = "UNAPPROVED_LINK";
      scenarioExplanation = "The email links to another brand's domain or an unknown external domain outside the approved domain policy.";
    } else {
      reasonCode = "CONTRADICTS_SOURCE";
      scenarioExplanation = `An approved, in-scope source for ${prop.name} directly contradicts the claim (wrong rate/discount, amenity the hotel lacks, or another brand's exclusive term).`;
    }
  } else {
    // modifier
    if (category === "loyalty") {
      verdict = "ESCALATE";
      reasonCode = "EXCEPTION_ACTIVE";
      scenarioExplanation = `An active record in the Property Exception Register (INV-EXCEPTIONS) temporarily replaces the standard enterprise perk at ${prop.name}.`;
    } else if (category === "enterprise_campaign") {
      verdict = "CLARIFY";
      reasonCode = "NOT_PARTICIPATING";
      scenarioExplanation = `Enterprise campaign is live in INV-CAMPAIGN-CAL, but ${prop.name}'s enrollment record in INV-OPTINS is 'declined'.`;
    } else if (category === "legal") {
      verdict = "ESCALATE";
      reasonCode = "LEGAL_RULE";
      scenarioExplanation = `Region tag (${prop.region}) selects the regional legal rule set first (Precedence #1), overriding any lower-level offer or brand copy.`;
    } else if (category === "rates_fees") {
      verdict = "ESCALATE";
      reasonCode = "SOURCE_CONFLICT";
      scenarioExplanation = `Two approved, in-scope sources with the same subjectKey disagree on the price or package amount at ${prop.name}.`;
    } else {
      verdict = "CLARIFY";
      reasonCode = "OUT_OF_SCOPE";
      scenarioExplanation = `The source backing this claim belongs to a different property or brand, so ${prop.name}'s own owner must review it.`;
    }
  }

  const routing = routeVerdictOwner({
    reasonCode,
    claimType,
    operatingModel: prop.operatingModel,
  });
  const owner = reg.owners.find((o) => o.id === routing.ownerId) ?? reg.owners[0];
  const faq = reg.sources.find((s) => s.id === owner.faqLinkId);
  const routingRow = OWNER_ROUTING[claimType];
  const ownerSplitsByModel = routingRow.managed !== routingRow.franchised && reasonCode !== "LEGAL_RULE" && reasonCode !== "FEE_DISCLOSURE";

  const countMatching = (invId: string) => {
    const srcCount = reg.sources.filter(
      (s) =>
        s.inventoryId === invId &&
        (s.scope.brandIds.length === 0 || s.scope.brandIds.includes(prop.brandId)) &&
        (s.scope.propertyIds.length === 0 || s.scope.propertyIds.includes(prop.id)) &&
        (s.scope.regions.length === 0 || s.scope.regions.includes(prop.region)),
    ).length;
    const partCount = reg.participation.filter((p) => p.inventoryId === invId && p.propertyId === prop.id).length;
    const brandCount = reg.brands.filter((b) => b.inventoryId === invId && b.id === prop.brandId).length;
    const propCount = reg.properties.filter((p) => p.inventoryId === invId && p.id === prop.id).length;
    const peCount = pastEmails.filter((pe) => pe.inventoryId === invId && pe.brandId === prop.brandId).length;
    return srcCount + partCount + brandCount + propCount + peCount;
  };

  const mapEntry = (invId: string) => {
    const e = inventory.find((x) => x.id === invId)!;
    return {
      id: e.id,
      name: e.name,
      level: e.level,
      productionAnalog: e.productionAnalog,
      refreshCadence: e.refreshCadence,
      matchingRecords: countMatching(invId),
    };
  };

  return {
    category,
    categoryLabel: authRule.label,
    checkedFirst: isCheckedFirst(authRule),
    authorityLabel: authRule.authorityLabel,
    direction: authRule.direction,
    ruleText: authRule.rule,
    claimType,
    claimTypeLabel: CLAIM_TYPE_LABEL[claimType],
    propertyName: prop.name,
    operatingModel: prop.operatingModel,
    region: prop.region,
    verdict,
    verdictLabel: VERDICT_LABEL[verdict],
    reasonCode,
    reasonLabel: REASON_LABEL[reasonCode],
    scenarioExplanation,
    backedByEntries: authRule.backedBy.map(mapEntry),
    modifiedByEntries: authRule.modifiedBy.map(mapEntry),
    ownerId: owner.id,
    ownerRole: owner.role,
    ownerTeam: owner.team,
    ownerSplitsByModel,
    routedBecause: routing.because,
    slaHours: owner.slaHours,
    escalatesTo: owner.escalatesTo,
    helpline: owner.helpline.replace(/\s*\(sample\)$/, ""),
    faqUrl: faq?.claimType === "link" ? faq.value.url : "",
  };
}

export function smePackMarkdown(generatedOn: string, reg: Registry = staticRegistry): string {
  const counts = inventoryRecordCounts(reg);
  const levels = ["enterprise", "property", "governance"] as const;
  return [
    "# ClaimCheck — SME briefing pack (data governance)",
    "",
    `> ${SAMPLE_DISCLAIMER} Generated ${generatedOn}. Every source below is sample data modeled on public information; role names only.`,
    "",
    "## 1. Situation → Complication → Question",
    "",
    `**Situation.** ${SCQ.situation}`,
    "",
    "**Complication.**",
    ...SCQ.complication.map((c) => `- **${c.title}:** ${c.body}`),
    "",
    `**Question.** ${SCQ.question}`,
    "",
    "## 2. Data source inventory",
    "",
    "Every record ClaimCheck uses links to one of these entries. *Why needed* says what goes wrong without it.",
    "",
    ...levels.flatMap((level) => [
      `### ${level[0].toUpperCase()}${level.slice(1)} level`,
      "",
      "| Source | Owner | Scope | Refresh | Backs | Why it's needed | Connection (proposal) | Production analog (proposal) | Public basis of the sample | Records |",
      "|---|---|---|---|---|---|---|---|---|---|",
      ...inventory
        .filter((e) => e.level === level)
        .map(
          (e) =>
            `| ${mdCell(e.name)} | ${mdCell(e.ownerRole)} | ${mdCell(e.scope)} | ${mdCell(e.refreshCadence)} | ${mdCell(e.backs.join("; "))} | ${mdCell(e.whyNeeded)} | ${e.connection.toUpperCase()} | ${mdCell(e.productionAnalog)} | ${mdCell(e.publicBasis)} | ${counts.get(e.id) ?? 0} |`,
        ),
      "",
    ]),
    "## 3. Content authority map",
    "",
    "The region's legal rules are checked first on every claim, and a legal result overrides everything else. The other categories are not ranked: each claim belongs to exactly one of them, and only that category's sources decide it.",
    "",
    "| Content | Authority | Direction | Changed only through | Rule |",
    "|---|---|---|---|---|",
    ...inDisplayOrder().map(
      (r) =>
        `| ${mdCell(r.label)} | ${mdCell(r.authorityLabel)} | ${mdCell(r.direction)} | ${mdCell(r.modifiedBy.map((id) => inventory.find((e) => e.id === id)?.name ?? id).join(", ") || "—")} | ${mdCell(r.rule)} |`,
    ),
    "",
    "## 4. Ownership index",
    "",
    "| Content type | Marriott-managed hotel | Franchised hotel |",
    "|---|---|---|",
    ...ClaimType.options.map((ct) => `| ${CLAIM_TYPE_LABEL[ct]} | ${mdCell(role(OWNER_ROUTING[ct].managed))} | ${mdCell(role(OWNER_ROUTING[ct].franchised))} |`),
    "",
    "| Owner role | Team | Response SLA (sample) | Escalates to | Helpline (sample) |",
    "|---|---|---|---|---|",
    ...reg.owners.map((o) => `| ${mdCell(o.role)} | ${mdCell(o.team)} | ${o.slaHours} business hours | ${mdCell(o.escalatesTo)} | ${mdCell(o.helpline)} |`),
    "",
    "## 5. Architecture and control matrix",
    "",
    CONNECTION_PROPOSAL_NOTE,
    "",
    "```text",
    "Marketer → Drafter (optional LLM) → Registry (proposed connector) → Final draft",
    "  → Extractor → Deterministic verifier → Human approval gate",
    "  - - → Email platform (proposed handoff; not built)",
    "```",
    "",
    "ClaimCheck never sends email. The public website shows what is live today; an approved future rate may not yet be published. Use the site as a cross-check for live property facts, and approved dated records for future send, booking, and stay dates.",
    "",
    "Rows show a representative failure route for a managed hotel. Franchised property content routes to the corresponding franchisee role; actual verdicts come from the decision table.",
    "",
    "| Content type | System of record (proposal) | Connection (proposal) | Refresh / maxAgeDays | Owner | Control | Failure behavior |",
    "|---|---|---|---|---|---|---|",
    ...buildControlMatrix().map((r) => `| ${mdCell(r.contentType)} (${r.inventoryId}) | ${mdCell(r.systemOfRecord)} | ${r.connection.toUpperCase()} | ${mdCell(r.refresh)} | ${mdCell(r.owner)} | ${mdCell(r.control)} | ${mdCell(r.failureBehavior)} |`),
    "",
    "## 6. Review roadmap (S13) — policy proposal",
    "",
    "Phase 1 (today): a person approves every email. Phase 2: sample all-PASS emails from approved templates; ESCALATE always goes to its owner. Phase 3: low-risk categories auto-clear with drift monitoring. Legal escalation always stays with people. ClaimCheck itself never sends.",
    "",
    `Held-out first runs (${committedRoadmapMetrics.heldOutSets} sets): catch ${committedRoadmapMetrics.caught}/${committedRoadmapMetrics.plantedTotal} (${committedRoadmapMetrics.catchRate === null ? "not yet measured" : `${(committedRoadmapMetrics.catchRate * 100).toFixed(1)}%`}); false positives ${committedRoadmapMetrics.falsePositives}/${committedRoadmapMetrics.correctTotal} (${committedRoadmapMetrics.falsePositiveRate === null ? "not yet measured" : `${(committedRoadmapMetrics.falsePositiveRate * 100).toFixed(1)}%`}); agreement with human reviewers: ${committedRoadmapMetrics.humanAgreement === null ? "not measured" : `${(committedRoadmapMetrics.humanAgreement * 100).toFixed(1)}%` }.`,
    "",
    ...(["phase2", "phase3"] as const).map((phase) => {
      const p = REVIEW_GATE_POLICY[phase];
      return `- ${phase === "phase2" ? "Phase 2" : "Phase 3"} gate: catch ≥ ${(p.catchRate * 100).toFixed(0)}%, false positives ≤ ${(p.maxFalsePositiveRate * 100).toFixed(0)}%, human agreement ≥ ${(p.humanAgreement * 100).toFixed(0)}% across ≥ ${p.minHumanJudgments} judgments. ${evaluateRoadmapGate(committedRoadmapMetrics, phase) ? "Metrics gate met; policy approval required." : "Metrics gate not met."}`;
    }),
    "",
    "## 7. Open questions for a data-governance expert",
    "",
    ...SME_QUESTIONS.map((q, i) => `${i + 1}. ${q}`),
    "",
  ].join("\n");
}

const csvCell = (s: string | number) => {
  const t = String(s);
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/** One CSV of the inventory (one row per entry) — the table SMEs annotate. */
export function smePackCsv(reg: Registry = staticRegistry): string {
  const counts = inventoryRecordCounts(reg);
  const header = ["id", "level", "name", "owner_role", "scope", "refresh_cadence", "backs", "why_needed", "connection_proposal", "production_analog_proposal", "public_basis", "records", "authority_categories"];
  const rows = inventory.map((e) => [
    e.id,
    e.level,
    e.name,
    e.ownerRole,
    e.scope,
    e.refreshCadence,
    e.backs.join("; "),
    e.whyNeeded,
    e.connection,
    e.productionAnalog,
    e.publicBasis,
    counts.get(e.id) ?? 0,
    AUTHORITY_MAP.filter((r) => r.backedBy.includes(e.id) || r.modifiedBy.includes(e.id))
      .map((r) => r.label)
      .join("; "),
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}
