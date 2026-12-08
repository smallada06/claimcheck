import type { Campaign, SourceOf } from "@/lib/domain/schemas";
import { getOwner, type Registry } from "@/lib/domain/registry";
import { assessSource } from "@/lib/scope/assess";
import { checkEmail } from "@/lib/pipeline";
import {
  type ClaimCategory,
  type CandidateBlock,
  formatRateBlock,
  formatOfferBlock,
  formatLoyaltyBlock,
  formatAmenityBlock,
  formatFeeBlock,
  formatLinkBlock,
} from "@/data/claim-library";

export interface ClaimBlock {
  id: string;
  category: ClaimCategory;
  label: string;
  text: string;
  sourceIds: string[];
  ownerRole: string;
}

export function buildClaimLibrary(campaign: Campaign, registry: Registry): ClaimBlock[] {
  const candidates: Array<{ block: CandidateBlock; ownerId: string }> = [];
  const validSources = registry.sources.filter(
    (s) => assessSource(s, campaign, registry.participation).valid,
  );

  // 1. Rates (with all-in nightly total where a mandatory fee applies)
  const fee = validSources.find(
    (s): s is SourceOf<"fee"> => s.claimType === "fee" && s.value.kind === "mandatory",
  );
  const rates = validSources.filter((s): s is SourceOf<"rate"> => s.claimType === "rate");
  for (const r of rates) {
    candidates.push({ block: formatRateBlock(r, fee), ownerId: r.ownerId });
  }

  // 2. Offers
  const offers = validSources.filter((s): s is SourceOf<"offer"> => s.claimType === "offer");
  for (const o of offers) {
    candidates.push({ block: formatOfferBlock(o), ownerId: o.ownerId });
  }

  // 3. Loyalty perks
  const perks = validSources.filter(
    (s): s is SourceOf<"loyalty_perk"> =>
      s.claimType === "loyalty_perk" || (s.claimType as string) === "property_exception",
  );
  for (const p of perks) {
    const formatted = formatLoyaltyBlock(p);
    if (formatted) candidates.push({ block: formatted, ownerId: p.ownerId });
  }

  // 4. Amenities
  const propFacts = validSources.filter(
    (s): s is SourceOf<"property_fact"> => s.claimType === "property_fact" && Boolean(s.value.amenities),
  );
  for (const f of propFacts) {
    for (const a of f.value.amenities ?? []) {
      const feature = registry.features.find((feat) => feat.id === a.featureId);
      const formatted = formatAmenityBlock(f, a, feature);
      if (formatted) candidates.push({ block: formatted, ownerId: f.ownerId });
    }
  }

  // 5. Fees (no-fee statements and optional fees)
  const fees = validSources.filter((s): s is SourceOf<"fee"> => s.claimType === "fee");
  for (const fe of fees) {
    const formatted = formatFeeBlock(fe);
    if (formatted) candidates.push({ block: formatted, ownerId: fe.ownerId });
  }

  // 6. Registered links and contact points
  const links = validSources.filter((s): s is SourceOf<"link"> => s.claimType === "link");
  for (const l of links) {
    candidates.push({ block: formatLinkBlock(l), ownerId: l.ownerId });
  }

  // Filter: Each block is checked on its own with the deterministic checker (checkEmail on a draft containing just that block, same campaign)
  // and kept only if it yields at least one claim and every claim passes.
  const library: ClaimBlock[] = [];
  for (const { block, ownerId } of candidates) {
    const checkDraft = { subject: "Approved Claim Library", preheader: "", body: block.text };
    const res = checkEmail(checkDraft, campaign, registry);
    if (res.claims.length > 0 && res.verdicts.every((v) => v.result === "PASS")) {
      library.push({
        id: block.id,
        category: block.category,
        label: block.label,
        text: block.text,
        sourceIds: block.sourceIds,
        ownerRole: getOwner(ownerId, registry).role,
      });
    }
  }

  return library;
}
