import type { Campaign, Claim, ClaimCategory, LegalRuleValue, Region, Source, SourceOf } from "@/lib/domain/schemas";
import type { Registry } from "@/lib/domain/registry";
import { assessSource, type SourceAssessment } from "@/lib/scope/assess";
import { mandatoryFee, priceComparables, type PriceComparable, type VerifyContext } from "./candidates";
import { roomTypeKey } from "@/lib/extract/rules";
import { formatMoney } from "@/lib/format";
import { claimsInSentence } from "./claim-index";

/**
 * Regional legal rules (sponsor feedback F11). The campaign's region tag selects a legal rule set, and the verifier
 * evaluates these rules before anything else; a legal result overrides every other check (decision-table rows 1–2).
 */

/** Pure: the legal rule set for a region tag — approved legal rules in force on the send date and scoped to that region. */
export function legalRuleSet(region: Region, campaign: Pick<Campaign, "sendDate" | "brandId" | "propertyId" | "bookingWindow" | "stayWindow">, registry: Registry): Array<SourceOf<"legal_rule">> {
  const c: Campaign = { ...campaign, region, audience: "", offerIntent: "" };
  return registry.sources.filter(
    (s): s is SourceOf<"legal_rule"> => s.claimType === "legal_rule" && s.value.ruleKind !== "substantiation" && assessSource(s, c, registry.participation).valid,
  );
}

type Cand = { source: Source; assessment: SourceAssessment; relation: "match" | "mismatch"; sourceValue: string };

export type LegalOutcome =
  | { kind: "none" }
  /** Superlative / guarantee / comparison language. */
  | {
      kind: "restricted";
      category: ClaimCategory;
      /** A rule requiring Legal review in this region (e.g., EU): escalates even with substantiation. */
      reviewRule?: SourceOf<"legal_rule">;
      /** Rules requiring substantiation in this region. */
      rules: Array<SourceOf<"legal_rule">>;
      substantiations: Cand[];
    }
  /** A price at a hotel with a mandatory fee, in a region whose rule set requires the total price. */
  | { kind: "fee"; fee: SourceOf<"fee">; rule: SourceOf<"legal_rule">; disclosed: boolean }
  /** A "from" price no guest can book for the whole stay (E11); `fee` is set where a mandatory fee applies. */
  | { kind: "from_price"; rule: SourceOf<"legal_rule">; reason: FromPriceReason; lowest: PriceComparable & { candidate: Cand }; fee?: SourceOf<"fee"> };

export type FromPriceReason = "from_below_lowest" | "from_not_whole_stay";

const PRICE_ROLES = new Set(["rate", "package"]);
const eq = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * The "from" price test (E11, `from_price_availability`). Runs only when at least one comparable approved price is valid
 * for the whole stay — otherwise the price owner, not Legal, has to act (NOT_YET_VALID, PARTIAL_COVERAGE…). A "from"
 * price fails if it is below the lowest such price, or if it equals only prices that cover part of the stay. A "from"
 * price above the lowest is not misleading and is left to value matching.
 */
function fromPriceTest(claim: Claim, ctx: VerifyContext): { reason: FromPriceReason; lowest: PriceComparable & { candidate: Cand } } | undefined {
  const v = claim.value;
  if (v.kind !== "money") return undefined;
  const assessed = priceComparables(claim, ctx).map((p) => ({ ...p, assessment: assessSource(p.source, ctx.campaign, ctx.registry.participation) }));
  const whole = assessed.filter((p) => p.assessment.valid);
  if (!whole.length) return undefined;
  const lo = whole.reduce((m, p) => (p.amount < m.amount ? p : m));
  const lowest = { ...lo, candidate: { source: lo.source, assessment: lo.assessment, relation: "mismatch" as const, sourceValue: lo.sourceValue } };
  if (v.amount < lo.amount - 0.005) return { reason: "from_below_lowest", lowest };
  const at = (p: PriceComparable) => p.prices.some((x) => eq(x, v.amount));
  const partOnly = assessed.some((p) => p.assessment.approved && p.assessment.inScope && p.assessment.partial && at(p));
  if (partOnly && !whole.some(at)) return { reason: "from_not_whole_stay", lowest };
  return undefined;
}

/** Nights a price claim covers: explicit in the claim, else from a linked package, else one night. */
export function nightsFor(claim: Claim, ctx: VerifyContext): number {
  if (claim.value.kind !== "money") return 1;
  if (claim.value.nights) return claim.value.nights;
  if (claim.value.per === "night") return 1;
  for (const id of claim.subjectRefs) {
    const s = ctx.registry.sources.find((x) => x.id === id);
    if (s?.claimType === "offer" && s.value.packagePrice) return s.value.packagePrice.nights;
  }
  return 1;
}

/**
 * "$294 a night, which is the $259 room plus the $35 destination fee": the sentence names the mandatory fee and states
 * both the price before it and the price with it, so each of the two prices is shown with its total.
 */
function addsFeeInSentence(claim: Claim, money: Extract<Claim["value"], { kind: "money" }>, ctx: VerifyContext, feePerNight: number): boolean {
  const near = claimsInSentence(ctx.claims, claim.sentenceId).filter((c) => c.id !== claim.id && c.extractor !== "llm" && c.sentenceId === claim.sentenceId && c.value.kind === "money" && c.value.currency === money.currency);
  if (!near.some((c) => c.value.kind === "money" && c.value.role === "fee" && Math.abs(c.value.amount - feePerNight) < 0.005)) return false;
  const fee = feePerNight * nightsFor(claim, ctx);
  return near.some(
    (c) => c.value.kind === "money" && PRICE_ROLES.has(c.value.role) && (Math.abs(c.value.amount - (money.amount + fee)) < 0.005 || Math.abs(money.amount - (c.value.amount + fee)) < 0.005),
  );
}

/** Does the email state a total price (including the mandatory fee) for this price claim? */
function statesTotal(claim: Claim, ctx: VerifyContext, feePerNight: number): boolean {
  if (claim.value.kind !== "money") return true;
  if (claim.value.qualifier === "total") return true;
  const claimMoney = claim.value;
  const expected = claimMoney.amount + feePerNight * nightsFor(claim, ctx);
  if (addsFeeInSentence(claim, claimMoney, ctx, feePerNight)) return true;
  return ctx.claims.some(
    (c) =>
      c.id !== claim.id &&
      c.extractor !== "llm" &&
      c.value.kind === "money" &&
      PRICE_ROLES.has(c.value.role) &&
      c.value.qualifier === "total" &&
      !c.value.featureId &&
      c.value.currency === claimMoney.currency &&
      nightsFor(c, ctx) === nightsFor(claim, ctx) &&
      (c.sentenceId === claim.sentenceId || /\b(room|rooms|night|nightly|stay|destination|resort)\b/i.test(c.text)) &&
      Math.abs(c.value.amount - expected) < 0.005,
  );
}

/** Step 1 of every check: apply the region's legal rule set to this claim. */
export function evaluateLegal(claim: Claim, ctx: VerifyContext): LegalOutcome {
  const ruleSet = legalRuleSet(ctx.campaign.region, ctx.campaign, ctx.registry);
  const v = claim.value;
  if (v.kind === "restricted_phrase") {
    const rules = ruleSet.filter((s) => s.value.ruleKind === "claim_restriction" && s.value.categories.includes(v.category));
    const text = claim.text.toLowerCase();
    const substantiations = ctx.registry.sources
      .filter(
        (s) =>
          s.claimType === "legal_rule" &&
          s.value.ruleKind === "substantiation" &&
          s.value.category === v.category &&
          s.matchTerms.some((t) => text.includes(t.toLowerCase())),
      )
      .map((s) => ({ source: s, assessment: assessSource(s, ctx.campaign, ctx.registry.participation), relation: "match" as const, sourceValue: s.title }));
    const reviewRule = rules.find((r) => r.value.ruleKind === "claim_restriction" && r.value.requiresLegalReview);
    return { kind: "restricted", category: v.category, reviewRule, rules, substantiations };
  }
  if (v.kind === "urgency" && v.scarcity) {
    const rules = ruleSet.filter((s) => s.value.ruleKind === "claim_restriction" && s.value.categories.includes("scarcity"));
    const reviewRule = rules.find((r) => r.value.ruleKind === "claim_restriction" && r.value.requiresLegalReview);
    return { kind: "restricted", category: "scarcity", reviewRule, rules, substantiations: [] };
  }
  if (v.kind === "partner_mark") {
    if (v.markKind === "protected_mark") {
      const rules = ruleSet.filter((s) => s.value.ruleKind === "claim_restriction" && s.value.categories.includes("third_party_mark"));
      const markSource = ctx.registry.sources.find(
        (s) =>
          s.claimType === "partner_mark" &&
          s.value.kind === "protected_mark" &&
          (claim.subjectRefs.includes(s.id) ||
            s.value.mark.toLowerCase() === v.name.toLowerCase() ||
            s.matchTerms.some((t) => t.toLowerCase() === v.name.toLowerCase())),
      );
      const substantiations = markSource
        ? ctx.registry.sources
            .filter(
              (s): s is SourceOf<"partner_mark"> =>
                s.claimType === "partner_mark" &&
                s.value.kind === "partner_agreement" &&
                s.value.coversMarkIds.includes(markSource.id) &&
                assessSource(s, ctx.campaign, ctx.registry.participation).valid,
            )
            .map((s) => ({
              source: s,
              assessment: assessSource(s, ctx.campaign, ctx.registry.participation),
              relation: "match" as const,
              sourceValue: (s.value as import("@/lib/domain/schemas").PartnerAgreementValue).approvedCopy,
            }))
        : [];
      return { kind: "restricted", category: "third_party_mark", rules, substantiations };
    }
    if (v.markKind === "affiliation") {
      const rules = ruleSet.filter((s) => s.value.ruleKind === "claim_restriction" && s.value.categories.includes("affiliation"));
      const partnerName = (v.partner ?? v.name).toLowerCase();
      const substantiations = ctx.registry.sources
        .filter(
          (s): s is SourceOf<"partner_mark"> =>
            s.claimType === "partner_mark" &&
            s.value.kind === "partner_agreement" &&
            (claim.subjectRefs.includes(s.id) ||
              s.value.partner.toLowerCase() === partnerName ||
              s.value.aliases.some((a) => a.toLowerCase() === partnerName) ||
              s.matchTerms.some((t) => t.toLowerCase() === partnerName)) &&
            s.value.permittedUses.includes("affiliation") &&
            assessSource(s, ctx.campaign, ctx.registry.participation).valid,
        )
        .map((s) => ({
          source: s,
          assessment: assessSource(s, ctx.campaign, ctx.registry.participation),
          relation: "match" as const,
          sourceValue: (s.value as import("@/lib/domain/schemas").PartnerAgreementValue).approvedCopy,
        }));
      return { kind: "restricted", category: "affiliation", rules, substantiations };
    }
  }
  if (v.kind === "money" && v.role === "reference") {
    const rules = ruleSet.filter((s) => s.value.ruleKind === "claim_restriction" && s.value.categories.includes("reference_price"));
    const substantiations = ctx.registry.sources
      .filter(
        (s): s is SourceOf<"legal_rule"> & { value: Extract<LegalRuleValue, { ruleKind: "substantiation" }> } =>
          s.claimType === "legal_rule" &&
          s.value.ruleKind === "substantiation" &&
          s.value.category === "reference_price",
      )
      .filter((s) => {
        const p = s.value.price;
        if (!p) return false;
        if (p.amount !== v.amount || p.currency !== v.currency) return false;
        if (p.roomType && v.roomType && p.roomType.toLowerCase() !== v.roomType.toLowerCase()) return false;
        return true;
      })
      .map((s) => ({
        source: s,
        assessment: assessSource(s, ctx.campaign, ctx.registry.participation),
        relation: "match" as const,
        sourceValue: s.title,
      }));
    // A "regular" price that is the rate this hotel currently charges for the room (approved, in scope and valid for these
    // dates) is the genuine current price, so it substantiates itself; only other former prices need a record.
    const currentRates = ctx.registry.sources.filter(
      (r): r is SourceOf<"rate"> =>
        r.claimType === "rate" &&
        r.value.currency === v.currency &&
        Math.abs(r.value.amount - v.amount) < 0.005 &&
        (!v.roomType || roomTypeKey(r.value.roomType) === roomTypeKey(v.roomType)) &&
        assessSource(r, ctx.campaign, ctx.registry.participation).valid,
    );
    const asRegularPrice: Cand[] = currentRates.map((r) => ({
      source: r,
      assessment: assessSource(r, ctx.campaign, ctx.registry.participation),
      relation: "match",
      sourceValue: `${formatMoney(r.value.amount, r.value.currency)} per night is the current approved ${r.value.roomType} rate`,
    }));
    const reviewRule = rules.find((r) => r.value.ruleKind === "claim_restriction" && r.value.requiresLegalReview);
    return { kind: "restricted", category: "reference_price", reviewRule, rules, substantiations: [...substantiations, ...asRegularPrice] };
  }
  if (v.kind === "money" && PRICE_ROLES.has(v.role)) {
    const fee = mandatoryFee(ctx);
    const fromRule = v.qualifier === "from" ? ruleSet.find((s) => s.value.ruleKind === "from_price_availability") : undefined;
    const from = fromRule && fromPriceTest(claim, ctx);
    if (fromRule && from) return { kind: "from_price", rule: fromRule, ...from, ...(fee && fee.value.currency === v.currency ? { fee } : {}) };
    const rule = ruleSet.find((s) => s.value.ruleKind === "total_price_disclosure");
    if (fee && rule && v.currency === fee.value.currency) return { kind: "fee", fee, rule, disclosed: statesTotal(claim, ctx, fee.value.amount) };
  }
  return { kind: "none" };
}
