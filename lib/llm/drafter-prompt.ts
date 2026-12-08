import { pastEmails } from "@/data/past-emails";
import { owners, routeOwner } from "@/data/owners";
import { AUTHORITY_MAP, type ContentCategory } from "@/lib/authority/map";
import { getBrand, getProperty, type Registry } from "@/lib/domain/registry";
import type { AudienceSegment, Campaign, ClaimType, DateWindow, Source } from "@/lib/domain/schemas";
import { formatWindow } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { tierCovers } from "@/data/lexicon";
import { describeAudience, requiredAudience } from "@/lib/verify/audience";
import { sourceValueSummary } from "@/lib/review/source-summary";
import { selectSources } from "@/lib/scope/assess";
import { travelerProfiles } from "@/data/traveler-profiles";

const CLAIM_TYPE: Record<ContentCategory, ClaimType> = {
  legal: "legal_rule", brand: "brand_rule", loyalty: "loyalty_perk",
  enterprise_campaign: "offer", rates_fees: "rate", property_offers: "offer",
  amenities_facts: "property_fact", links: "link", partner_marks: "partner_mark",
};

/** Does the campaign's audience segment guarantee a benefit limited to `required`? (The segment half of eligibleVia.) */
function segmentCovers(required: AudienceSegment, segment: AudienceSegment | undefined): boolean {
  if (!segment) return false;
  if (required.kind === "members") return segment.kind === "members" || segment.kind === "min_tier";
  return segment.kind === "min_tier" && tierCovers(segment.minTier, required.minTier!);
}

const coversWindow = (source: DateWindow | undefined, campaign: DateWindow) => !source || (source.start <= campaign.start && source.end >= campaign.end);

/**
 * How to use one source in this campaign's copy, worked out from the data the verifier also reads, so the drafter is
 * told up front what the check would refuse: the fee-inclusive total for a nightly rate, a tier-limited perk the
 * audience isn't guaranteed, a source valid for only part of the campaign dates. Guidance only; the verifier still
 * judges the draft from scratch.
 */
function usageNote(s: Source, campaign: Campaign, mandatoryFee: Source | undefined): string {
  if (s.claimType === "rate" && mandatoryFee?.claimType === "fee" && mandatoryFee.value.per === "night" && mandatoryFee.value.currency === s.value.currency) {
    const fee = mandatoryFee.value;
    return ` — never show ${formatMoney(s.value.amount, s.value.currency)} on its own: write "${formatMoney(s.value.amount + fee.amount, s.value.currency)} per night total, including the ${formatMoney(fee.amount, fee.currency)} nightly ${fee.feeName}"`;
  }
  const required = requiredAudience(s);
  if (required && !segmentCovers(required, campaign.audienceSegment))
    return ` — only for ${describeAudience(required)}, and this email's audience isn't limited to them: leave it out, or name that tier in the same sentence`;
  if (!coversWindow(s.stayWindow, campaign.stayWindow) || !coversWindow(s.bookingWindow, campaign.bookingWindow))
    return " — valid for only part of this campaign's dates: leave it out";
  return "";
}

/** Render only approved, in-scope, date-valid values. The same brief is used by the live drafter and export. */
export function drafterSourceBrief(campaign: Campaign, registry: Registry): string {
  const included = selectSources(campaign, registry.sources).included;
  const mandatoryFee = included.find(({ source }) => source.claimType === "fee" && source.value.kind === "mandatory")?.source;
  return included
    .map(({ source: s }) => {
      const summary =
        s.claimType === "partner_mark" && s.value.kind === "partner_agreement"
          ? s.value.approvedCopy
          : sourceValueSummary(s);
      return `- [${s.id}] ${s.claimType}: ${s.title} — ${summary}${s.stayWindow ? ` (stays ${formatWindow(s.stayWindow)})` : ""}${s.bookingWindow ? ` (book ${formatWindow(s.bookingWindow)})` : ""}${usageNote(s, campaign, mandatoryFee)}`;
    })
    .join("\n");
}

/** The reader sentence for a campaign's traveler profile, or "" when the campaign has none. */
export function travelerProfileSentence(campaign: Campaign): string {
  if (!campaign.travelerProfile) return "";
  const p = travelerProfiles[campaign.travelerProfile];
  return `The reader is a ${p.label.toLowerCase()} (${p.note.toLowerCase()}): you may adjust emphasis and wording for this reader, but do not add, remove or change any fact.`;
}

/** Pure, data-rendered system instruction. It never asks the model to decide a verdict. */
export function buildDrafterPrompt(campaign: Campaign, registry: Registry, voice?: "neutral" | "strong"): string {
  const brand = getBrand(campaign.brandId, registry);
  const property = getProperty(campaign.propertyId, registry);
  const examples = pastEmails.filter((e) => e.brandId === brand.id).slice(0, 2);
  const voiceInstruction = voice === "neutral" ? "Keep the brand voice light: clear, factual sentences." : voice === "strong" ? "Lean all the way into the brand voice: maximum energy, personality and enthusiasm." : "";
  const authority = AUTHORITY_MAP.map((rule) => {
    const enterpriseCampaignSource = rule.category === "enterprise_campaign"
      ? registry.sources.find((source) => source.inventoryId === rule.backedBy[0] && source.status === "approved")
      : undefined;
    const ownerId = enterpriseCampaignSource?.ownerId ?? routeOwner(CLAIM_TYPE[rule.category], property.operatingModel);
    const owner = owners.find((item) => item.id === ownerId)?.role ?? ownerId;
    return `- ${rule.label} (${rule.category}) → ${rule.authorityLabel}; approved source kinds ${rule.backedBy.join(", ")} → ${owner}${rule.category === "enterprise_campaign" ? "; property opt-in required" : ""}`;
  });
  return [
    "## Role",
    `You write promotional emails for ${property.name} (${brand.name}).`,
    `Brand voice: ${brand.voiceDescriptors.join(", ")}. Do: ${brand.voiceDo.join("; ")}. Don't: ${brand.voiceDont.join("; ")}. Never use: ${brand.bannedPhrases.join(", ")}.`,
    ...(voiceInstruction ? [voiceInstruction] : []),
    ...(examples.length ? ["Approved past emails, for voice and rhythm only — never reuse a fact from them:", ...examples.map((e) => `---\nSubject: ${e.subject}\n${e.body}`)] : []),
    "",
    "## Goal",
    `Draft the campaign email for audience "${campaign.audience}" and intent "${campaign.offerIntent}". Send ${campaign.sendDate}; booking ${formatWindow(campaign.bookingWindow)}; stay ${formatWindow(campaign.stayWindow)}.${travelerProfileSentence(campaign) ? ` ${travelerProfileSentence(campaign)}` : ""}`,
    "",
    "## Process",
    "1. Read the approved, in-scope sources below and use only their values for factual claims.",
    "2. Write in the brand voice while keeping prices, fees, discounts, points, perks, dates and hotel facts faithful to their sources.",
    "3. If a mandatory fee applies, show the total including that fee with any price; a source's note gives the exact wording.",
    "4. Dates: state only this campaign's booking and stay dates given above. The dates in parentheses after a source show when that source is valid; do not copy them into the email.",
    "5. Follow each source's note after the dash: it says how that fact may appear in this email, or that it must be left out.",
    "6. Use only listed link sources; include the required footer and report source IDs used.",
    "",
    "## Authoritative sources by content type",
    ...authority,
    "Only the following approved, in-scope source values may supply facts for this campaign:",
    drafterSourceBrief(campaign, registry) || "(No approved in-scope sources.)",
    "",
    "## Do not",
    "Do not use facts from training data, the web, or past email examples. Do not invent prices, fees, perks, dates or links; do not shorten URLs or link to another brand's website. No superlatives, guarantees or price comparisons. Do not attach 'always', 'all', 'every', 'never', 'unlimited' or 'on us' to a fact, and do not write label lines such as 'What is included:'. Use plain hyphens (Wi-Fi), not special hyphen characters.",
    "",
    "## When unsure",
    "Write [NEEDS SOURCE: what is missing] in place of an unsupported fact. Never guess or leave a silent gap; a person will supply the source.",
    "",
    "## Creative latitude by element",
    ...Object.entries(brand.zones).map(([element, zone]) => `- ${element}: ${zone}${zone === "locked" ? " — use source values or approved copy only" : zone === "guided" ? " — follow brand copy templates" : " — creative wording or imagery is allowed without unsupported factual claims"}`),
    "",
    "## Output format",
    "Return subject, preheader, body, and usedSourceIds. Separate body paragraphs with blank lines. End the body with a footer: property name and address, 'Terms and conditions apply.', and 'Unsubscribe'.",
  ].join("\n");
}
