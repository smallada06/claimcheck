import { extractClaims, LLM_SENTENCE_VALUE, UNREVIEWED_LLM_VALUE } from "@/lib/extract";
import { formatApprovedWindow, formatDate, formatWindow, isValidCoverage, type Coverage } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { CLAIM_TYPE_LABEL } from "@/lib/domain/labels";
import { defaultOwnerFor, findProperty, getOwner, staticRegistry, type Registry } from "@/lib/domain/registry";
import type { AudienceSegment, Campaign, CampaignParticipation, Check, Claim, EmailDraft, NormalizedValue, Source, SourceOf, SuggestedFix, VerdictRecord } from "@/lib/domain/schemas";
import { assessSource, gapFlags, scopeOk, type SourceAssessment } from "@/lib/scope/assess";
import { authorityFor, categoryOf, type ContentCategory } from "@/lib/authority/map";
import { routeVerdictOwner } from "@/lib/authority/routing";
import { routeOwner } from "@/data/owners";
import { findCandidates, withClaimCampaign, type Candidate, type VerifyContext } from "./candidates";
import { decide, NO_FLAGS, type DecisionFlags } from "./decision-table";
import { suggestFix, verifyCandidateFix } from "./fix";
import { evaluateLegal, type FromPriceReason } from "./legal";
import { freshnessPolicy, isStaleOn } from "@/lib/temporal/staleness";
import { assessWebLinkPolicy, classifyDomain, formatPhoneNumber, linkSources, registeredLinks, suggestLink, type DomainVerdict } from "./links";
import { normalizeUrl } from "@/lib/extract/families";
import { nextStepsFor } from "./next-steps";
import { analyzeDetail, explainDetail } from "./detail";
import { claimsInSentence } from "./claim-index";
import { describeAudience, eligibleVia, promisesBenefit, requiredAudience, type EligibleVia } from "./audience";

export type { VerifyContext } from "./candidates";

/** Internal result before it is turned into a VerdictRecord. */
export interface Analysis {
  flags: DecisionFlags;
  /** Content category of the claim (authority map). */
  category: ContentCategory;
  /** Sources the verdict is based on, most relevant first. */
  matched: Candidate[];
  /** The source whose checks are displayed (first matched), if any. */
  focus?: Candidate;
  feeSource?: SourceOf<"fee">;
  legalSource?: Source;
  conflictValues?: string[];
  legalReason?: "requires_review" | "no_substantiation" | FromPriceReason;
  /** A failed "from" price (E11): the lowest approved price valid for the whole stay, as a guest pays it before fees. */
  fromPrice?: { lowest: Candidate; amount: number; nights: number };
  /**
   * Rows 7–11: no candidate is valid for the dates or scope, so the verdict rests on the best non-valid source. Set so
   * the explanation can also say when that source's value differs from the claim (C16); the verdict does not change.
   */
  fallback?: boolean;
  /** Link claims: how the domain was classified (F5). */
  link?: DomainVerdict & { registered: boolean };
  /** An approved, active property exception that replaces the entitlement the claim promises (F9). */
  exception?: SourceOf<"loyalty_perk">;
  /**
   * A deadline with no offer, rate or perk in its own sentence (a bare "book by <date>") that reaches past the
   * campaign's own booking or stay window: the email's prices and offers were checked only for that window (Nov 18 audit).
   */
  beyondCampaign?: { role: "booking" | "stay"; window: { start: string; end: string } };
  /**
   * Audience eligibility (E10): the limited benefit behind the claim, who it is for, the campaign's segment (absent:
   * not checked) and how the claim is eligible (null: it isn't).
   */
  audience?: { source: Source; required: AudienceSegment; segment?: AudienceSegment; via: EligibleVia | null };
}

function rankForFallback(c: Candidate, ctx?: VerifyContext): number {
  const a = c.assessment;
  const baseAssess = ctx && c.source ? assessSource(c.source, ctx.campaign, ctx.registry.participation) : a;
  return (scopeOk(baseAssess) ? 8 : 0) + (baseAssess.stayOverlaps ? 4 : 0) + (c.relation === "match" ? 2 : 0) + (a.approved ? 1 : 0);
}

/**
 * A date claim ("book by November 30") states its own dates, and the candidate's relation already checks them against
 * the source's window. The source only has to be approved, in scope and publishable on the send date: whether the
 * campaign's booking and stay dates fit the offer is the offer claim's question, not the date's.
 */
function usableForDateClaim(a: SourceAssessment): boolean {
  return a.approved && a.inScope && isValidCoverage(a.publish);
}

/** Flags for the most relevant source that is not valid for this campaign (decision-table rows 7–11). */
function fallbackFlags(flags: DecisionFlags, a: SourceAssessment) {
  Object.assign(flags, gapFlags(a));
}

/** Approved, in-date property exceptions in scope for this campaign's hotel. */
function activeExceptions(ctx: VerifyContext): Array<SourceOf<"loyalty_perk">> {
  return ctx.registry.sources.filter(
    (s): s is SourceOf<"loyalty_perk"> =>
      s.claimType === "loyalty_perk" && s.value.kind === "property_exception" && Boolean(s.value.exception) && assessSource(s, ctx.campaign, ctx.registry.participation).valid,
  );
}

/** Links: contact points and web-link policies, then the approved link repository (F5, R6.7). */
function analyzeLink(claim: Claim, v: Extract<NormalizedValue, { kind: "link" }>, ctx: VerifyContext, flags: DecisionFlags, category: ContentCategory): Analysis {
  const asCand = (s: SourceOf<"link">, relation: "match" | "mismatch"): Candidate => ({
    source: s,
    assessment: assessSource(s, ctx.campaign, ctx.registry.participation),
    relation,
    sourceValue: `${s.value.url} (${s.value.label})`,
  });

  // 1. Phone numbers (tel:)
  if (v.url.startsWith("tel:")) {
    const registered = registeredLinks(v.url, ctx.registry);
    const hotelPhone = ctx.registry.sources.find(
      (s): s is SourceOf<"link"> =>
        s.claimType === "link" &&
        s.value.purpose === "contact" &&
        s.value.url.startsWith("tel:") &&
        assessSource(s, ctx.campaign, ctx.registry.participation).inScope,
    );
    if (!registered.length) {
      flags.linkNotRegistered = true;
      const matched = hotelPhone ? [asCand(hotelPhone, "mismatch")] : [];
      return { flags, category, matched, focus: matched[0], link: { cls: "brand", host: "", approved: [], registered: false } };
    }
    const cands = registered.map((s) => asCand(s, "match"));
    const valid = cands.filter((c) => c.assessment.valid);
    if (valid.length) {
      flags.verified = true;
      return { flags, category, matched: valid, focus: valid[0], link: { cls: "brand", host: "", approved: [], registered: true } };
    }
    const primary = [...cands].sort((a, b) => rankForFallback(b) - rankForFallback(a))[0];
    fallbackFlags(flags, primary.assessment);
    const matched = hotelPhone && primary.source.id !== hotelPhone.id ? [primary, asCand(hotelPhone, "mismatch")] : [primary];
    return { flags, category, matched, focus: primary, link: { cls: "brand", host: "", approved: [], registered: true } };
  }

  // 2. Email addresses (mailto:)
  if (v.url.startsWith("mailto:")) {
    const domain = classifyDomain(v.host, ctx.campaign.brandId, ctx.registry);
    const registered = registeredLinks(v.url, ctx.registry);
    const approvedDomain = domain.cls === "brand" || domain.cls === "enterprise";
    const hotelEmail = ctx.registry.sources.find(
      (s): s is SourceOf<"link"> =>
        s.claimType === "link" &&
        s.value.purpose === "contact" &&
        s.value.url.startsWith("mailto:") &&
        assessSource(s, ctx.campaign, ctx.registry.participation).inScope,
    );
    if (!approvedDomain || !registered.length) {
      if (approvedDomain) flags.linkNotRegistered = true;
      else flags.unapprovedLink = true;
      const matched = hotelEmail ? [asCand(hotelEmail, "mismatch")] : [];
      return { flags, category, matched, focus: matched[0], link: { ...domain, registered: registered.length > 0 } };
    }
    const cands = registered.map((s) => asCand(s, "match"));
    const valid = cands.filter((c) => c.assessment.valid);
    if (valid.length) {
      flags.verified = true;
      return { flags, category, matched: valid, focus: valid[0], link: { ...domain, registered: true } };
    }
    const primary = [...cands].sort((a, b) => rankForFallback(b) - rankForFallback(a))[0];
    fallbackFlags(flags, primary.assessment);
    return { flags, category, matched: [primary], focus: primary, link: { ...domain, registered: true } };
  }

  // 3. Web links
  const policy = assessWebLinkPolicy(v.url, ctx.campaign.brandId, ctx.registry);
  const domain = classifyDomain(v.host, ctx.campaign.brandId, ctx.registry);

  if (policy.escalateUnapproved) {
    flags.unapprovedLink = true;
    const suggestion = suggestLink(v.url, ctx.campaign, ctx.registry);
    const matched = suggestion ? [asCand(suggestion, "mismatch")] : [];
    return { flags, category, matched, focus: matched[0], link: { ...domain, registered: false } };
  }

  if (policy.hasPolicyViolation) {
    flags.linkNotRegistered = true;
    let matchedCand: Candidate | undefined;
    if (policy.cleanUrl) {
      const cleanCand = linkSources(ctx.registry).find(
        (s) =>
          normalizeUrl(s.value.url)?.key === normalizeUrl(policy.cleanUrl!)?.key &&
          assessSource(s, ctx.campaign, ctx.registry.participation).valid,
      );
      if (cleanCand) matchedCand = asCand(cleanCand, "mismatch");
    }
    if (!matchedCand) {
      const suggestion = suggestLink(v.url, ctx.campaign, ctx.registry);
      if (suggestion) matchedCand = asCand(suggestion, "mismatch");
    }
    const matched = matchedCand ? [matchedCand] : [];
    return { flags, category, matched, focus: matched[0], link: { ...domain, registered: false } };
  }

  const registered = registeredLinks(policy.cleanUrl ?? v.url, ctx.registry);
  const approvedDomain = domain.cls === "brand" || domain.cls === "enterprise";
  if (!approvedDomain || !registered.length) {
    if (approvedDomain) flags.linkNotRegistered = true;
    else flags.unapprovedLink = true;
    const suggestion = suggestLink(v.url, ctx.campaign, ctx.registry);
    const matched = suggestion ? [asCand(suggestion, "mismatch")] : [];
    return { flags, category, matched, focus: matched[0], link: { ...domain, registered: registered.length > 0 } };
  }
  const cands = registered.map((s) => asCand(s, "match"));
  const valid = cands.filter((c) => c.assessment.valid);
  if (valid.length) {
    flags.verified = true;
    return { flags, category, matched: valid, focus: valid[0], link: { ...domain, registered: true } };
  }
  const primary = [...cands].sort((a, b) => rankForFallback(b) - rankForFallback(a))[0];
  fallbackFlags(flags, primary.assessment);
  return { flags, category, matched: [primary], focus: primary, link: { ...domain, registered: true } };
}

export function analyzeClaim(claim: Claim, emailCtx: VerifyContext): Analysis {
  // A period the claim's own sentence states replaces the wider campaign window for its date check.
  const ctx = withClaimCampaign(claim, emailCtx);
  const flags: DecisionFlags = { ...NO_FLAGS };
  const category = categoryOf(claim, ctx.registry.sources);
  if (claim.value.kind === "feature" && claim.value.detail) return analyzeDetail(claim, ctx, analyzeClaim, { flags, category });
  const assess = (s: Source) => assessSource(s, ctx.campaign, ctx.registry.participation);

  /* Step 1 — the region's legal rule set, always first; a legal result overrides everything (rows 1–2, F11). */
  const legal = evaluateLegal(claim, ctx);
  if (legal.kind === "restricted") {
    const { reviewRule, rules, substantiations } = legal;
    const validSubst = substantiations.filter((c) => c.assessment.valid);
    if (reviewRule) {
      flags.legalRule = true;
      const c = { source: reviewRule, assessment: assess(reviewRule), relation: "mismatch" as const, sourceValue: reviewRule.title };
      return { flags, category, matched: [c], focus: c, legalSource: reviewRule, legalReason: "requires_review" };
    }
    if (validSubst.length) {
      flags.verified = true;
      const ruleCands = rules.map((r) => ({ source: r, assessment: assess(r), relation: "match" as const, sourceValue: r.title }));
      return { flags, category, matched: [...validSubst, ...ruleCands], focus: validSubst[0] };
    }
    if (rules.length) {
      flags.legalRule = true;
      const c = { source: rules[0], assessment: assess(rules[0]), relation: "mismatch" as const, sourceValue: rules[0].title };
      return { flags, category, matched: [c], focus: c, legalSource: rules[0], legalReason: "no_substantiation" };
    }
    if (substantiations.length) {
      const best = substantiations[0];
      fallbackFlags(flags, best.assessment);
      return { flags, category, matched: [best], focus: best };
    }
    flags.noSource = true;
    return { flags, category, matched: [] };
  }
  if (legal.kind === "from_price") {
    flags.legalRule = true;
    const c = { source: legal.rule, assessment: assess(legal.rule), relation: "mismatch" as const, sourceValue: legal.rule.title };
    return {
      flags,
      category,
      matched: [c, legal.lowest.candidate],
      focus: c,
      legalSource: legal.rule,
      legalReason: legal.reason,
      fromPrice: { lowest: legal.lowest.candidate, amount: legal.lowest.amount, nights: legal.lowest.nights },
      feeSource: legal.fee,
    };
  }
  let feeSource: SourceOf<"fee"> | undefined;
  let legalSource: Source | undefined;
  if (legal.kind === "fee") {
    feeSource = legal.fee;
    legalSource = legal.rule;
    if (!legal.disclosed) flags.feeDisclosure = true;
  }

  /* A [NEEDS SOURCE: …] placeholder: the drafter refused to guess, so a person must supply the fact (F6a). */
  if (claim.value.kind === "placeholder") {
    flags.unresolvedPlaceholder = true;
    return { flags, category, matched: [] };
  }
  if (claim.value.kind === "merge_field") {
    flags.noSource = true;
    return { flags, category, matched: [] };
  }
  if (claim.value.kind === "date_range" && claim.value.invalid) {
    flags.noSource = true;
    return { flags, category, matched: [] };
  }
  /* Links are judged by the link repository alone (authority map). */
  if (claim.value.kind === "link") return analyzeLink(claim, claim.value, ctx, flags, category);

  /* Step 2 — sources for this claim, judged under the content category's authority. */
  const candidates = findCandidates(claim, ctx);
  const valid = candidates.filter((c) => (claim.value.kind === "date_range" ? usableForDateClaim(c.assessment) : c.assessment.valid));
  const support = valid.filter((c) => c.relation === "match");
  const contra = valid.filter((c) => c.relation === "mismatch");

  /* A price that equals an approved room rate plus the mandatory fee is already the total: the arithmetic shows it,
     whatever words surround it. Only when every source backing the price backs it as rate plus fee, so an amount that
     is also an approved rate on its own keeps the disclosure check. */
  if (flags.feeDisclosure && feeSource && support.length && support.every((c) => c.inputSources?.some((s) => s.id === feeSource.id))) {
    flags.feeDisclosure = false;
  }
  /* An amount backed only as an optional charge (parking, a pet fee) is not a room price, so the total-price rule does
     not apply to it. */
  if (flags.feeDisclosure && support.length && support.every((c) => c.source.claimType === "fee" && c.source.value.kind === "optional")) {
    flags.feeDisclosure = false;
  }

  /* Rule 3 — approved sources disagree */
  const groups = new Map<string, Candidate[]>();
  for (const c of valid) {
    if (c.compareKey === undefined) continue;
    const g = groups.get(c.source.subjectKey) ?? [];
    g.push(c);
    groups.set(c.source.subjectKey, g);
  }
  let conflictGroup: Candidate[] | undefined;
  for (const g of groups.values()) {
    if (new Set(g.map((c) => c.compareKey)).size > 1) conflictGroup = g;
  }
  if (conflictGroup) flags.sourceConflict = true;

  const isPastDeadline =
    claim.value.kind === "date_range" &&
    !claim.value.invalid &&
    claim.value.end < ctx.campaign.sendDate;

  /* Rows 6 and 15 */
  if (support.length) {
    if (isPastDeadline) flags.contradictsSource = true;
    else flags.verified = true;
  } else if (contra.length) {
    if (claim.value.kind === "date_range" && claim.value.vague) flags.partialCoverage = true;
    else flags.contradictsSource = true;
  }
  /* A deadline that no offer, rate or perk in its own sentence anchors (a bare "book by <date>" sentence) reads as
     the whole email's: it promises the email's prices and offers until that date. Every one of them was checked
     against the campaign's own booking and stay windows, so a deadline past that window is not covered by the check,
     whichever record would allow it (Nov 18 audit). Only the deadline form ("by", "through", "until" a date, no start)
     makes that promise: a month or a range ("<month> nights", "<date> – <date>") says when, not until when, and a
     date tied to an offer in its sentence keeps that offer's own window. */
  let beyondCampaign: Analysis["beyondCampaign"];
  if (
    claim.value.kind === "date_range" &&
    !claim.value.invalid &&
    !claim.value.vague &&
    claim.value.start === null &&
    claim.value.role !== "unknown" &&
    !isPastDeadline &&
    !claim.subjectRefs.length &&
    claimsInSentence(ctx.claims, claim.sentenceId).every((o) => o.value.kind === "date_range")
  ) {
    const own = ctx.emailCampaign ?? ctx.campaign;
    const window = claim.value.role === "booking" ? own.bookingWindow : own.stayWindow;
    if (claim.value.end > window.end) {
      flags.partialCoverage = true;
      beyondCampaign = { role: claim.value.role, window };
    }
  }

  /* Row 13 — every source backing the claim was last verified too long before the send date (E12, person-attested). */
  if (support.length && support.every((c) => isStaleOn(c.source, ctx.campaign.sendDate, "person"))) flags.staleSource = true;

  /* Row 5 — loyalty entitlements change only through the exception register: if every source backing the claim is an
     entitlement that an active exception at this hotel replaces, the claim promises something the hotel won't deliver. */
  let exception: SourceOf<"loyalty_perk"> | undefined;
  if (support.length) {
    const active = activeExceptions(ctx);
    const replaced = support.filter((c) => active.some((e) => e.value.exception!.replacesSourceId === c.source.id));
    if (replaced.length === support.length) {
      exception = active.find((e) => replaced.some((r) => r.source.id === e.value.exception!.replacesSourceId));
      flags.exceptionActive = true;
    }
  }

  /* Row 6 — audience eligibility (E10). A perk backed only by members-only or tier-limited benefits needs a qualifier
     in its sentence or a segment that guarantees it. Checked only when the campaign sets a segment; without one the
     result is recorded as "not checked" (legacy corpora and old API callers). */
  let audience: Analysis["audience"];
  if (support.length && promisesBenefit(claim)) {
    const segment = ctx.campaign.audienceSegment;
    const limited = support.flatMap((c) => {
      const required = requiredAudience(c.source);
      return required ? [{ c, required, via: segment ? eligibleVia(claim, required, segment) : null }] : [];
    });
    // Something every guest gets (a fact-sheet entry, a named offer's inclusion) also backing it: nothing to check.
    const unlimitedSupport = support.some((c) => !requiredAudience(c.source));
    if (limited.length && !unlimitedSupport) {
      const eligible = limited.find((x) => x.via !== null);
      const shown = eligible ?? limited[0];
      audience = { source: shown.c.source, required: shown.required, segment, via: shown.via };
      if (segment && !eligible) flags.audienceNotEligible = true;
    }
  }

  let matched: Candidate[];
  let fallback = false;
  if (conflictGroup) matched = conflictGroup;
  else if (exception) matched = [{ source: exception, assessment: assessSource(exception, ctx.campaign, ctx.registry.participation), relation: "mismatch", sourceValue: `${exception.value.exception!.substitute.description} (approved exception)` }, ...support];
  else if (flags.audienceNotEligible && audience) matched = [...support.filter((c) => c.source.id === audience.source.id), ...support.filter((c) => c.source.id !== audience.source.id)];
  else if (support.length) matched = support;
  else if (contra.length) matched = contra;
  else if (candidates.length) {
    /* Rows 7–11: the most relevant non-valid source explains why the claim cannot pass yet */
    const primary = [...candidates].sort((a, b) => rankForFallback(b, ctx) - rankForFallback(a, ctx))[0];
    matched = [primary];
    fallbackFlags(flags, primary.assessment);
    fallback = true;
  } else {
    matched = [];
    flags.noSource = true;
  }

  return {
    flags,
    category,
    matched,
    focus: matched[0],
    feeSource,
    legalSource,
    conflictValues: conflictGroup?.map((c) => c.sourceValue),
    exception,
    audience,
    ...(beyondCampaign ? { beyondCampaign } : {}),
    ...(fallback ? { fallback } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Checks and explanations                                             */
/* ------------------------------------------------------------------ */

/** Drop a trailing period so a value can be embedded mid-sentence. */
const bare = (s: string) => s.replace(/\.+$/, "");

const COVERAGE_TEXT: Record<Coverage, string> = {
  covers: "covers the campaign dates",
  partial: "covers only part of the campaign dates",
  ended: "ended before the campaign dates",
  not_started: "starts after the campaign dates",
  unbound: "not date-bound",
};

export function windowCheck(
  id: "publish_window" | "booking_window" | "stay_window",
  label: string,
  dimension: string,
  cov: Coverage,
  sourceWindow: { start: string; end: string } | undefined,
  campaignText: string,
): Check {
  const status = cov === "covers" ? "pass" : cov === "unbound" ? "na" : "fail";
  const detail = sourceWindow
    ? `Source ${formatWindow(sourceWindow)} ${COVERAGE_TEXT[cov]} (${campaignText}).`
    : `Source is not bound to ${dimension} dates.`;
  return { id, label, status, detail };
}

/** Date claims are checked against their own dates (see usableForDateClaim), so the window checks say so. */
function dateClaimChecks(
  v: Extract<NormalizedValue, { kind: "date_range" }>,
  c: Candidate,
  campaign: Campaign,
): Check[] {
  const isBooking = v.role === "booking";
  const w = isBooking ? c.source.bookingWindow : c.source.stayWindow;
  const claimed = v.start ? formatWindow({ start: v.start, end: v.end }) : `by ${formatDate(v.end)}`;
  const own: Check = {
    id: isBooking ? "booking_window" : "stay_window",
    label: isBooking ? "Booking window contains the stated dates" : "Stay window contains the stated dates",
    status: c.relation === "match" ? "pass" : "fail",
    detail: w ? `Source ${formatWindow(w)} ${c.relation === "match" ? "contains" : "does not contain"} the stated dates (${claimed}).` : "Source is not date-bound.",
  };
  const other: Check = {
    id: isBooking ? "stay_window" : "booking_window",
    label: isBooking ? "Stay window" : "Booking window",
    status: "na",
    detail: "A date claim is checked against its own dates; whether the campaign dates fit the offer is checked on the offer's own claim.",
  };
  const deadlinePass = v.end >= campaign.sendDate;
  const deadlineCheck: Check = {
    id: "send_date_deadline",
    label: "Deadline is on or after the send date",
    status: deadlinePass ? "pass" : "fail",
    detail: deadlinePass
      ? `Stated deadline (${formatDate(v.end)}) is on or after the send date (${formatDate(campaign.sendDate)}).`
      : `Stated deadline (${formatDate(v.end)}) is before the send date (${formatDate(campaign.sendDate)}).`,
  };
  return isBooking ? [own, other, deadlineCheck] : [other, own, deadlineCheck];
}

function linkDomainCheck(link: NonNullable<Analysis["link"]>, campaign: Campaign, reg: Registry): Check {
  const brand = reg.brands.find((b) => b.id === campaign.brandId);
  const ok = link.cls === "brand" || link.cls === "enterprise";
  return {
    id: "link_domain",
    label: "Approved domain for this brand",
    status: ok ? "pass" : "fail",
    detail: ok
      ? `${link.host} is approved for ${brand?.name ?? campaign.brandId} emails.`
      : link.cls === "other_brand"
        ? `${link.host} belongs to ${link.domainBrand?.name}, not ${brand?.name ?? campaign.brandId}.`
        : `${link.host} is not an approved domain (approved: ${link.approved.join(", ")}).`,
  };
}

function participationRecord(source: Source, campaign: Campaign, reg: Registry): CampaignParticipation | undefined {
  return reg.participation.find((p) => p.campaignId === source.enterpriseCampaignId && p.propertyId === campaign.propertyId);
}

function buildChecks(claim: Claim, analysis: Analysis, campaign: Campaign, reg: Registry): Check[] {
  const c = analysis.focus;
  const property = findProperty(campaign.propertyId, reg);
  const checks: Check[] = [];
  if (analysis.link && (analysis.flags.unapprovedLink || analysis.flags.linkNotRegistered)) {
    if (claim.value.kind === "link" && claim.value.url.startsWith("tel:")) {
      checks.push({
        id: "approved",
        label: "Registered in the link repository",
        status: "fail",
        detail: analysis.link.registered
          ? "Registered for another brand or hotel, not this email."
          : "This phone number is not in the approved contact list.",
      });
      checks.push({
        id: "value_match",
        label: "Registered alternative",
        status: "na",
        detail: c?.source.claimType === "link"
          ? `Suggested registered number: ${formatPhoneNumber(c.source.value.url)}.`
          : "No registered phone number in scope for this hotel.",
      });
      return checks;
    }
    checks.push(linkDomainCheck(analysis.link, campaign, reg));
    checks.push({
      id: "approved",
      label: "Registered in the link repository",
      status: "fail",
      detail: analysis.link.registered ? "Registered for another brand or hotel, not this email." : "This exact page is not in the approved link repository.",
    });
    checks.push({
      id: "value_match",
      label: "Registered alternative",
      status: "na",
      detail: c?.source.claimType === "link"
        ? (c.source.value.url.startsWith("mailto:")
            ? `Suggested registered email: ${c.source.value.url.replace(/^mailto:/, "")}.`
            : `Suggested registered page: ${c.source.value.url}.`)
        : "No registered page in scope for this hotel.",
    });
    return checks;
  }
  if (!c) {
    checks.push({ id: "approved", label: "Approved source", status: "fail", detail: "No source in the registry mentions this claim." });
    for (const [id, label] of [
      ["property_scope", "Applies to this hotel"],
      ["region_scope", "Applies to this region"],
      ["publish_window", "Publish window covers send date"],
      ["booking_window", "Booking window covers campaign"],
      ["stay_window", "Stay window covers campaign"],
      ["value_match", "Value matches"],
    ] as const) {
      checks.push({ id, label, status: "na", detail: "No source to check against." });
    }
    if (claim.value.kind === "date_range") {
      const deadlinePass = !claim.value.invalid && claim.value.end >= campaign.sendDate;
      checks.push({
        id: "send_date_deadline",
        label: "Deadline is on or after the send date",
        status: claim.value.invalid ? "na" : deadlinePass ? "pass" : "fail",
        detail: claim.value.invalid
          ? "Invalid date."
          : deadlinePass
            ? `Stated deadline (${formatDate(claim.value.end)}) is on or after the send date (${formatDate(campaign.sendDate)}).`
            : `Stated deadline (${formatDate(claim.value.end)}) is before the send date (${formatDate(campaign.sendDate)}).`,
      });
    }
  } else {
    const a: SourceAssessment = c.assessment;
    const s = c.source;
    checks.push({
      id: "approved",
      label: "Approved source",
      status: a.approved ? "pass" : "fail",
      detail: `${s.id} ${s.version} is ${s.status}.`,
    });
    checks.push({
      id: "property_scope",
      label: "Applies to this hotel",
      status: a.brandInScope && a.propertyInScope ? "pass" : "fail",
      detail:
        a.brandInScope && a.propertyInScope
          ? `Applies to ${property?.name ?? campaign.propertyId}.`
          : `Scoped to ${describeScope(s, reg)}, not ${property?.name ?? campaign.propertyId}.`,
    });
    checks.push({
      id: "region_scope",
      label: "Applies to this region",
      status: a.regionInScope ? "pass" : "fail",
      detail: a.regionInScope
        ? `Valid in ${campaign.region}${s.scope.regions.length ? "" : " (all regions)"}.`
        : `Valid only in ${s.scope.regions.join(", ")}, not ${campaign.region}.`,
    });
    checks.push(windowCheck("publish_window", "Publish window covers send date", "publish", a.publish, s.publishWindow, `send ${formatDate(campaign.sendDate)}`));
    if (claim.value.kind === "date_range") checks.push(...dateClaimChecks(claim.value, c, campaign));
    else {
      checks.push(windowCheck("booking_window", "Booking window covers campaign", "booking", a.booking, s.bookingWindow, `booking ${formatWindow(campaign.bookingWindow)}`));
      checks.push(windowCheck("stay_window", "Stay window covers campaign", "stay", a.stay, s.stayWindow, `stay ${formatWindow(campaign.stayWindow)}`));
    }
    const isLegal =
      claim.value.kind === "restricted_phrase" ||
      (claim.value.kind === "partner_mark" && (claim.value.markKind === "protected_mark" || claim.value.markKind === "affiliation")) ||
      (claim.value.kind === "money" && claim.value.role === "reference") ||
      (claim.value.kind === "urgency" && claim.value.scarcity);
    const valueMatchPass =
      claim.value.kind === "date_range"
        ? c.relation === "match" && claim.value.end >= campaign.sendDate
        : c.relation === "match";
    checks.push({
      id: "value_match",
      label: "Value matches",
      status: isLegal ? "na" : valueMatchPass ? "pass" : "fail",
      detail: isLegal ? "Not a value claim." : `Source says: ${bare(c.sourceValue)}.`,
    });
  }
  if (analysis.beyondCampaign) {
    const b = analysis.beyondCampaign;
    checks.push({
      id: "campaign_window",
      label: "Campaign window covers the stated dates",
      status: "fail",
      detail: `The campaign's ${b.role} window is ${formatWindow(b.window)}; "${claim.text}" goes beyond it, and the email's prices and offers were checked only for the campaign's dates.`,
    });
  }
  if (analysis.link) checks.push(linkDomainCheck(analysis.link, campaign, reg));
  if (c?.source.enterpriseCampaignId) {
    const rec = participationRecord(c.source, campaign, reg);
    checks.push({
      id: "participation",
      label: "Hotel opted into this enterprise campaign",
      status: c.assessment.participating ? "pass" : "fail",
      detail: rec
        ? `${rec.status === "opted_in" ? "Opted in" : "Declined"} by ${rec.decidedByRole} on ${formatDate(rec.decidedOn)}: ${bare(rec.note)}.`
        : `No opt-in on record for ${property?.name ?? campaign.propertyId}.`,
    });
  }
  if (analysis.exception?.value.exception) {
    const e = analysis.exception;
    const x = e.value.exception!;
    checks.push({
      id: "exception",
      label: "No property exception replaces it",
      status: "fail",
      detail: `${e.id}: ${x.substitute.description} instead${e.stayWindow ? ` for stays ${formatWindow(e.stayWindow)}` : ""} (approved by ${x.approverRole}).`,
    });
  }
  if (analysis.audience) {
    const a = analysis.audience;
    checks.push({
      id: "audience_eligibility",
      label: "Audience is eligible for this benefit",
      status: !a.segment ? "na" : a.via ? "pass" : "fail",
      detail: !a.segment
        ? `Audience segment not set: ${a.source.id} is for ${describeAudience(a.required)}, and eligibility was not checked.`
        : a.via === "sentence"
          ? `For ${describeAudience(a.required)} (${a.source.id}); the sentence limits it to them.`
          : a.via === "segment"
            ? `For ${describeAudience(a.required)} (${a.source.id}); this email goes to ${describeAudience(a.segment)}.`
            : `For ${describeAudience(a.required)} (${a.source.id}), but this email goes to ${describeAudience(a.segment)} and the sentence doesn't limit it.`,
    });
  }
  if (
    claim.value.kind === "restricted_phrase" ||
    (claim.value.kind === "partner_mark" && (claim.value.markKind === "protected_mark" || claim.value.markKind === "affiliation")) ||
    (claim.value.kind === "money" && claim.value.role === "reference") ||
    (claim.value.kind === "urgency" && claim.value.scarcity)
  ) {
    const isAffiliation = claim.value.kind === "partner_mark" && claim.value.markKind === "affiliation";
    const isProtectedMark = claim.value.kind === "partner_mark" && claim.value.markKind === "protected_mark";
    const categoryName = isAffiliation
      ? "commercial affiliation"
      : isProtectedMark
        ? "protected mark"
        : claim.value.kind === "restricted_phrase"
          ? claim.value.category
          : claim.value.kind === "urgency"
            ? "scarcity"
            : "reference price";
    checks.push({
      id: "legal",
      label: "Legal rule for region",
      status: analysis.flags.legalRule ? "fail" : "pass",
      detail: analysis.flags.legalRule
        ? analysis.legalReason === "requires_review"
          ? `Legal review is required for ${categoryName} claims in ${campaign.region}.`
          : `No approved substantiation for this ${categoryName} claim in ${campaign.region}.`
        : "An approved substantiation covers this phrase in this region.",
    });
  }
  if (analysis.feeSource) {
    const f = analysis.feeSource.value;
    checks.push({
      id: "fee_disclosure",
      label: "Total price incl. mandatory fee shown",
      status: analysis.flags.feeDisclosure ? "fail" : "pass",
      detail: analysis.flags.feeDisclosure
        ? `No total price including the ${formatMoney(f.amount, f.currency)}/night ${f.feeName} appears in the email.`
        : `Total price including the ${formatMoney(f.amount, f.currency)}/night ${f.feeName} is stated.`,
    });
  }
  const isOfferCondition =
    claim.value.kind === "stay_days" ||
    claim.value.kind === "min_stay" ||
    claim.value.kind === "blackout" ||
    claim.value.kind === "refund" ||
    claim.value.kind === "advance_purchase" ||
    (claim.value.kind === "date_range" && Boolean(c?.blackoutOverlap));

  if (isOfferCondition) {
    checks.push({
      id: "offer_terms",
      label: "Offer terms allow this",
      status: !c ? "na" : c.relation === "match" ? "pass" : "fail",
      detail: offerTermsConditionDetail(claim, c),
    });
  }
  return checks;
}

function offerTermsConditionDetail(claim: Claim, c: Candidate | undefined): string {
  if (!c) return "No offer source to check terms against.";
  const s = c.source;
  if (s.claimType !== "offer") return "Source is not an offer.";
  const v = claim.value;
  switch (v.kind) {
    case "date_range": {
      const bo = s.value.conditions?.blackout ?? [];
      const boDates = bo.map((w) => formatApprovedWindow(w)).join(", ");
      return `Offer has blackout dates (${boDates}) (${s.title}).`;
    }
    case "stay_days": {
      if (c.relation === "match") {
        return `Offer terms allow ${claim.text} (${s.title}).`;
      }
      return `Offer requires ${s.value.terms}, not ${claim.text} (${s.title}).`;
    }
    case "min_stay": {
      const minNights = s.value.minNights ?? 1;
      if (c.relation === "match") {
        return `Offer terms allow ${claim.text} (${s.title}).`;
      }
      return `Offer requires a minimum stay of ${minNights} night${minNights === 1 ? "" : "s"} (${s.title}).`;
    }
    case "blackout": {
      const bo = s.value.conditions?.blackout ?? [];
      if (c.relation === "match") {
        return `Offer explicitly has no blackout periods (${s.title}).`;
      }
      const boDates = bo.map((w) => formatApprovedWindow(w)).join(", ");
      return `Offer excludes blackout dates: ${boDates} (${s.title}).`;
    }
    case "refund": {
      const ref = s.value.conditions?.refundable;
      if (c.relation === "match") {
        return `Cancellation terms match offer (${ref ? "refundable" : "prepaid and non-refundable"}) (${s.title}).`;
      }
      return `Offer is ${ref ? "refundable" : "prepaid and non-refundable"}, not ${v.refundable ? "refundable" : "non-refundable"} (${s.title}).`;
    }
    case "advance_purchase": {
      const adv = s.value.conditions?.advancePurchaseDays ?? 0;
      if (c.relation === "match") {
        return `Advance purchase requirement (${adv} days) matches offer (${s.title}).`;
      }
      return `Offer requires booking at least ${adv} days in advance (${s.title}).`;
    }
    default:
      return `Offer terms check for ${s.title}.`;
  }
}

export function describeScope(s: Source, reg: Registry): string {
  const parts: string[] = [];
  if (s.scope.propertyIds.length) parts.push(s.scope.propertyIds.map((id) => findProperty(id, reg)?.name ?? id).join(", "));
  else if (s.scope.brandIds.length) parts.push(s.scope.brandIds.map((b) => reg.brands.find((x) => x.id === b)?.name ?? b).join(", "));
  else parts.push("all properties");
  if (s.scope.regions.length) parts.push(`(${s.scope.regions.join(", ")})`);
  return parts.join(" ");
}

export function temporalProblem(a: SourceAssessment, s: Source, campaign: Campaign): string {
  const bits: string[] = [];
  const dims: Array<[Coverage, { start: string; end: string } | undefined, string, string]> = [
    [a.publish, s.publishWindow, "publish window", `send date ${formatDate(campaign.sendDate)}`],
    [a.booking, s.bookingWindow, "booking window", `booking ${formatWindow(campaign.bookingWindow)}`],
    [a.stay, s.stayWindow, "stay window", `stay ${formatWindow(campaign.stayWindow)}`],
  ];
  for (const [cov, w, name, against] of dims) {
    if (w && cov !== "covers" && cov !== "unbound") bits.push(`its ${name} (${formatWindow(w)}) ${COVERAGE_TEXT[cov]} — ${against}`);
  }
  return bits.join("; ");
}

/**
 * The explanation. When the verdict rests on a source that is not valid for the dates or scope (rows 7–11) and that
 * source's value also differs from the claim, a second sentence says so: fixing the dates alone would not make the claim
 * pass (C16). The verdict and reason stay those of the date or scope gap.
 */
function explain(claim: Claim, analysis: Analysis, reasonCode: VerdictRecord["reasonCode"], ctx: VerifyContext): string {
  const text = explainReason(claim, analysis, reasonCode, ctx);
  const c = analysis.focus;
  if (!analysis.fallback || !c || c.relation !== "mismatch") return text;
  return `${text.trimEnd()} The value also differs: the record says ${bare(c.sourceValue)}.`;
}

function explainReason(claim: Claim, analysis: Analysis, reasonCode: VerdictRecord["reasonCode"], ctx: VerifyContext): string {
  const { campaign } = ctx;
  const reg = ctx.registry;
  const property = findProperty(campaign.propertyId, reg);
  const c = analysis.focus;
  const s = c?.source;
  const label = CLAIM_TYPE_LABEL[claim.claimType].toLowerCase();
  const detail = explainDetail(claim, analysis, reasonCode, ctx, getOwner(s?.ownerId ?? defaultOwnerFor(claim.claimType, property?.operatingModel), reg).role);
  if (detail) return detail;
  switch (reasonCode) {
    case "VERIFIED":
      if (claim.value.kind === "date_range")
        return `The stated dates fall inside "${s!.title}" (${s!.version}): ${bare(c!.sourceValue)}. The source is approved, applies to ${property?.name} and may be published on the send date.`;
      return `Matches "${s!.title}" (${s!.version}): ${bare(c!.sourceValue)}. Approved, applies to ${property?.name}, and valid for the send, booking and stay dates.`;
    case "LEGAL_RULE": {
      const rule = analysis.legalSource;
      const summary = rule?.claimType === "legal_rule" && "summary" in rule.value ? rule.value.summary : "";
      if (analysis.fromPrice) {
        const lo = analysis.fromPrice.lowest;
        const lowestText = `${bare(lo.sourceValue)} ("${lo.source.title}")`;
        return analysis.legalReason === "from_below_lowest"
          ? `"${claim.text}" is a "from" price below the lowest approved price for it valid for stays ${formatWindow(campaign.stayWindow)} at ${property?.name}: ${lowestText}. ${summary} Use the lowest approved price, or ask ${getOwner(rule!.ownerId, reg).role}.`
          : `"${claim.text}" is a "from" price that matches only an approved price covering part of the stay dates (${formatWindow(campaign.stayWindow)}), so not every advertised date can be booked at it. ${summary} The lowest price valid for the whole stay is ${lowestText}.`;
      }
      return analysis.legalReason === "requires_review"
        ? `"${claim.text}" is restricted language in ${campaign.region}. ${summary} A person in Legal & Compliance must decide.`
        : `"${claim.text}" needs substantiation in ${campaign.region} and no approved substantiating source exists. ${summary}`;
    }
    case "FEE_DISCLOSURE": {
      const f = analysis.feeSource!.value;
      return `${property?.name} charges a mandatory ${formatMoney(f.amount, f.currency)}/night ${f.feeName}. Under the US FTC fee rule an ad that shows a price must show the total price including mandatory fees — this email shows "${claim.text}" without a total.`;
    }
    case "SOURCE_CONFLICT":
      return `Approved, current sources disagree: ${(analysis.conflictValues ?? []).join(" vs. ")}. ClaimCheck will not pick one — the owner must reconcile the sources.`;
    case "CONTRADICTS_SOURCE": {
      if (claim.value.kind === "date_range" && !claim.value.invalid && claim.value.end < campaign.sendDate) {
        const w = s && (claim.value.role === "booking" ? s.bookingWindow : s.stayWindow);
        const validThrough = w ? ` The approved source "${s!.title}" is valid through ${formatDate(w.end)}.` : s ? ` Approved source: "${s.title}".` : "";
        return `The stated deadline (${formatDate(claim.value.end)}) is before the send date (${formatDate(campaign.sendDate)}).${validThrough}`;
      }
      if (claim.value.kind === "brand_term" && claim.value.entity?.kind === "brand") {
        const here = reg.brands.find((b) => b.id === campaign.brandId)?.name ?? campaign.brandId;
        return `"${claim.text}" is the name of another brand. A ${here} email speaks for ${here} only, so another brand's name in it is off-brand copy, often left over from another hotel's template (rule: "${s!.title}").`;
      }
      return `The email says "${claim.text}", but the approved source "${s!.title}" says: ${bare(c!.sourceValue)}.`;
    }
    case "EXPIRED":
      if (c?.failingInput) {
        const f = c.failingInput.source;
        return `"${claim.text}" is derived from "${f.title}", but "${f.title}" is no longer valid: ${temporalProblem(c.failingInput.assessment, f, campaign)}.`;
      }
      return s!.status === "retired"
        ? `"${s!.title}" was retired (${s!.provenance.kind === "SAMPLE" ? bare(s!.provenance.note) : "no longer approved"}). It can't back this claim.`
        : `"${s!.title}" is no longer valid: ${temporalProblem(c!.assessment, s!, campaign)}.`;
    case "NOT_YET_VALID":
      if (c?.failingInput) {
        const f = c.failingInput.source;
        return `"${claim.text}" is derived from "${f.title}", but "${f.title}" is not valid yet: ${temporalProblem(c.failingInput.assessment, f, campaign)}.`;
      }
      return s!.status === "draft"
        ? `"${s!.title}" is still a draft and not approved for use${s!.provenance.kind === "SAMPLE" ? ` (${bare(s!.provenance.note)})` : ""}.`
        : `"${s!.title}" is not valid yet: ${temporalProblem(c!.assessment, s!, campaign)}.`;
    case "OUT_OF_SCOPE":
      if (claim.value.kind === "brand_term" && claim.value.entity?.kind === "property") {
        const otherId = claim.value.entity.id;
        const other = reg.properties.find((p) => p.id === otherId);
        const otherBrand = other && reg.brands.find((b) => b.id === other.brandId)?.name;
        return `"${claim.text}" is another hotel${otherBrand ? ` (${otherBrand})` : ""}. This campaign is for ${property?.name} only, so nothing this email says about another hotel was checked against that hotel's records. Remove it, or check that copy as the other hotel's own campaign.`;
      }
      if (c?.failingInput) {
        const f = c.failingInput.source;
        return `"${claim.text}" is derived from "${f.title}", but "${f.title}" applies to ${describeScope(f, reg)}, not ${property?.name} (${campaign.region}).`;
      }
      return `"${s!.title}" applies to ${describeScope(s!, reg)}, not ${property?.name} (${campaign.region}).`;
    case "PARTIAL_COVERAGE":
      if (analysis.beyondCampaign) {
        const b = analysis.beyondCampaign;
        return `No offer, rate or perk is named in this sentence, so "${claim.text}" reads as the whole email's ${b.role === "booking" ? "booking deadline" : "stay period"}. This campaign's ${b.role} window is ${formatWindow(b.window)}, and every price and offer in the email was checked only for those dates, so the stated dates go beyond what was checked. Widen the ${b.role} window in Step 1 and re-check, or change the date.`;
      }
      if (claim.value.kind === "date_range") {
        const w = s && (claim.value.role === "booking" ? s.bookingWindow : s.stayWindow);
        return `"${s?.title ?? "The approved source"}" covers only part of the stated period: ${w ? `its ${claim.value.role === "booking" ? "booking" : "stay"} window (${formatWindow(w)}) does not fully cover "${claim.text}"` : "not date-bound"}.`;
      }
      return `"${s!.title}" covers only part of the campaign dates: ${temporalProblem(c!.assessment, s!, campaign)}.`;
    case "STALE_SOURCE":
      return `Matches "${s!.title}" (${s!.version}), but it was last verified on ${formatDate(s!.lastVerified)}, and its data must be re-verified at least every ${freshnessPolicy(s!)?.maxAgeDays} days — too long ago for a send on ${formatDate(campaign.sendDate)}. Re-verify this record before send.`;
    case "UNAPPROVED_LINK": {
      const L = analysis.link!;
      const brand = reg.brands.find((b) => b.id === campaign.brandId)?.name ?? campaign.brandId;
      const alt = s?.claimType === "link" ? ` Registered alternative: ${s.value.url}.` : "";
      return L.cls === "other_brand"
        ? `"${claim.text}" points to ${L.domainBrand?.name}'s website (${L.host}). A ${brand} email may link only to registered ${brand} or enterprise pages.${alt}`
        : `${L.host} is not an approved domain for ${brand} emails (approved: ${L.approved.join(", ")}). An unknown link can be broken, off-brand or unsafe, so a person must decide.${alt}`;
    }
    case "LINK_NOT_REGISTERED": {
      const alt = s?.claimType === "link" ? ` Registered alternative: ${s.value.url}.` : "";
      return `${analysis.link!.host} is an approved domain, but this exact page is not in the link repository, so ClaimCheck can't confirm it exists or is current.${alt} If the page is real, Brand Digital can register it.`;
    }
    case "EXCEPTION_ACTIVE": {
      const e = analysis.exception!;
      const x = e.value.exception!;
      const replaced = reg.sources.find((r) => r.id === x.replacesSourceId);
      return `"${claim.text}" promises the standard ${replaced?.title ?? "entitlement"}, but ${property?.name} has an approved exception: ${x.reason} ${e.stayWindow ? `For stays ${formatWindow(e.stayWindow)}, ` : ""}${e.value.tier ? `${e.value.tier} Elite ` : ""}members get ${x.substitute.description} instead (approved by ${x.approverRole}).`;
    }
    case "AUDIENCE_NOT_ELIGIBLE": {
      const a = analysis.audience!;
      return `"${claim.text}" is backed only by "${a.source.title}", which is for ${describeAudience(a.required)}. This email goes to ${describeAudience(a.segment!)}, and the sentence doesn't limit the promise, so some readers would be promised a benefit they can't receive. Add the approved qualifier, send to an eligible segment, or ask ${getOwner(a.source.ownerId, reg).role}.`;
    }
    case "NOT_PARTICIPATING": {
      if (c?.failingInput) {
        const f = c.failingInput.source;
        return `"${claim.text}" is derived from "${f.title}", but ${property?.name} has not opted into "${f.title}".`;
      }
      const rec = participationRecord(s!, campaign, reg);
      return `"${s!.title}" is an enterprise campaign, and ${property?.name} ${rec?.status === "declined" ? `declined it (${rec.decidedByRole}, ${formatDate(rec.decidedOn)}: ${bare(rec.note)})` : "has not opted in"}. It can't be advertised here unless the hotel opts in.`;
    }
    case "UNRESOLVED_PLACEHOLDER": {
      const need = claim.value.kind === "placeholder" ? claim.value.need : claim.text;
      return `The draft still contains "${claim.text}": no approved source was found for "${need}", so the drafter left a placeholder instead of guessing. ${getOwner(defaultOwnerFor(claim.claimType, property?.operatingModel), reg).role} must supply an approved value (then re-check), or the sentence must go.`;
    }
    case "NO_SOURCE":
      if (claim.value.kind === "merge_field")
        return "content inserted at send time can't be checked; replace it with approved copy or ask Brand Standards to add it to the safe list";
      if (claim.value.kind === "date_range" && claim.value.invalid)
        return `"${claim.text}" is not a valid calendar date. Correct the date, then re-check it against the approved offer window.`;
      if (claim.value.kind === "feature" && claim.value.unreviewed && claim.value.name === LLM_SENTENCE_VALUE)
        return `An AI reading flagged this sentence as stating a fact, and no approved source was matched to it, so nothing here was checked against the registry. Confirm it against a source, reword it, or ask ${getOwner(defaultOwnerFor(claim.claimType, property?.operatingModel), reg).role}.`;
      if (claim.value.kind === "feature" && claim.value.unreviewed && claim.value.name === UNREVIEWED_LLM_VALUE)
        return "The AI extraction pass read a value that isn't written in this text, so nothing was checked against the registry. A person must confirm it or it must be removed.";
      if (claim.value.kind === "feature" && claim.value.unreviewed && claim.value.name === "unreviewed wording")
        return `Unreviewed wording: "${claim.text}" promises something (free or included, a guarantee, a superlative, a price or one of "our" facilities) that none of the checked claims in its sentence covers, so nothing backs it. ${getOwner(defaultOwnerFor(claim.claimType, property?.operatingModel), reg).role} must confirm it or it must be removed.`;
      if (claim.value.kind === "feature" && claim.value.unreviewed)
        return `Unreviewed sentence: it uses claim-like language (a price, "free/included", a superlative, a guarantee or one of "our" facilities) that ClaimCheck could not map to a known claim, so nothing here was checked against the registry. ${getOwner(defaultOwnerFor(claim.claimType, property?.operatingModel), reg).role} must confirm it or it must be removed.`;
      return `No source in the authority registry backs this ${label} claim. ClaimCheck never invents facts — ${getOwner(defaultOwnerFor(claim.claimType, property?.operatingModel), reg).role} must confirm it or it must be removed.`;
  }
}

export function verifyClaim(claim: Claim, emailCtx: VerifyContext): VerdictRecord {
  // The checks and explanation describe the campaign as this claim sees it, the same one its sources were judged by.
  const ctx = withClaimCampaign(claim, emailCtx);
  const analysis = analyzeClaim(claim, ctx);
  const decision = decide(analysis.flags);
  const reg = ctx.registry;
  const auth = authorityFor(analysis.category);

  const focus = analysis.focus;
  const routing = routeVerdictOwner({
    reasonCode: decision.reasonCode,
    claimType: claim.claimType,
    operatingModel: findProperty(ctx.campaign.propertyId, reg)?.operatingModel,
    focus: focus && { source: focus.source, inScopeForHotel: scopeOk(focus.assessment) },
    legalOwnerId: analysis.legalSource?.ownerId,
    category: analysis.category,
  });
  const entity = claim.value.kind === "brand_term" ? claim.value.entity : undefined;
  if (entity && decision.reasonCode !== "VERIFIED") {
    routing.ownerId = routeOwner("brand_rule", findProperty(ctx.campaign.propertyId, reg)?.operatingModel ?? "managed");
    routing.because = `It names ${entity.kind === "property" ? "another hotel" : "another brand"}, and brand naming is decided by the brand's standards owner.`;
  }
  const ownerId = routing.ownerId;

  const matchedSourceIds = [
    ...analysis.matched.flatMap((m) => (m.inputSources?.length ? m.inputSources.map((s) => s.id) : [m.source.id])),
    ...(analysis.feeSource ? [analysis.feeSource.id] : []),
    ...(analysis.legalSource && decision.reasonCode !== "VERIFIED" ? [analysis.legalSource.id] : []),
  ].filter((id, i, arr) => arr.indexOf(id) === i);

  let fix = suggestFix(claim, analysis, decision.reasonCode, ctx) satisfies SuggestedFix;
  if (claim.value.kind === "date_range" && fix.kind === "replace") {
    fix = verifyCandidateFix(claim, fix, ctx);
  }
  let nextSteps = nextStepsFor(decision.reasonCode, ownerId, fix, reg);
  if (nextSteps && entity && decision.reasonCode !== "VERIFIED") {
    nextSteps = {
      ...nextSteps,
      action:
        entity.kind === "property"
          ? `Remove the other hotel from this email, or check that copy as the other hotel's own campaign. Ask ${nextSteps.ownerRole} if both hotels must appear.`
          : `Remove the other brand's name: this email speaks for ${reg.brands.find((b) => b.id === ctx.campaign.brandId)?.name ?? "this brand"} only. Ask ${nextSteps.ownerRole} if a joint mention is approved.`,
    };
  }
  if (nextSteps && analysis.beyondCampaign && decision.reasonCode === "PARTIAL_COVERAGE") {
    const b = analysis.beyondCampaign;
    nextSteps = {
      ...nextSteps,
      action: `Widen the campaign's ${b.role} window in Step 1 to cover "${claim.text}" and re-check every claim, or change the date to fall within ${formatWindow(b.window)}. Ask ${nextSteps.ownerRole} if the offer runs longer.`,
    };
  }

  if (claim.value.kind === "date_range" && claim.value.vague && decision.reasonCode === "PARTIAL_COVERAGE") {
    const best = analysis.matched.find((m) => m.assessment.valid) ?? analysis.focus;
    const w = best && (claim.value.role === "booking" ? best.source.bookingWindow : best.source.stayWindow);
    if (best && w) {
      const approvedDates = formatApprovedWindow(w);
      const cand: SuggestedFix = {
        kind: "replace",
        replacement: approvedDates,
        sourceIds: [best.source.id],
        description: `Use the approved ${claim.value.role === "booking" ? "booking" : "stay"} dates from "${best.source.title}".`,
      };
      fix = verifyCandidateFix(claim, cand, ctx);
      const owner = reg.owners.find((o) => o.id === ownerId);
      const role = owner?.role ?? "the offer owner";
      const fixHint = fix.kind === "replace" ? " A suggested fix that uses only approved values is ready to apply." : "";
      if (nextSteps) {
        nextSteps = {
          ...nextSteps,
          action: `State the approved dates (${approvedDates}) or ask ${role} to extend the source.${fixHint}`,
        };
      }
    }
  }
  return {
    claimId: claim.id,
    result: decision.result,
    reasonCode: decision.reasonCode,
    explanation: explain(claim, analysis, decision.reasonCode, ctx),
    matchedSourceIds,
    ownerId,
    routedBecause: routing.because,
    authority: { category: auth.category, label: auth.label, authorityLabel: auth.authorityLabel },
    checks: buildChecks(claim, analysis, ctx.campaign, reg),
    fix,
    ...(nextSteps ? { nextSteps } : {}),
    decision: { rule: decision.rule, flags: (Object.keys(analysis.flags) as Array<keyof DecisionFlags>).filter((k) => analysis.flags[k]) },
  };
}

const DATABLE_TYPES = new Set(["offer", "loyalty_perk", "rate"]);

/**
 * One verification pass, one claim at a time and on demand: `verdictAt(i)` is the verdict of `claims[i]`. A non-date
 * claim depends only on the context. A date claim is checked against the offer, loyalty and rate sources matched by the
 * other claims of its own sentence (`sentenceSources`, read in candidates.ts), so those claims are verified first.
 * Fix verification (lib/verify/fix.ts) often needs only a few verdicts of an edited email, which is why this is lazy.
 */
function lazyPass(claims: Claim[], ctx: VerifyContext): (index: number) => VerdictRecord {
  // A verdict is stored under its claim's id: the last date claim with that id, else the last other claim with it
  // (ids are spans, so they are unique in practice).
  const lastDate = new Map<string, Claim>();
  const lastOther = new Map<string, Claim>();
  for (const c of claims) (c.value.kind === "date_range" ? lastDate : lastOther).set(c.id, c);
  const done = new Map<Claim, VerdictRecord>();
  const sentenceSources = new Map<string, string[]>();
  const dateCtx: VerifyContext = { ...ctx, sentenceSources };
  const nonDate = (c: Claim) => {
    let v = done.get(c);
    if (!v) done.set(c, (v = verifyClaim(c, ctx)));
    return v;
  };
  return (index) => {
    const id = claims[index].id;
    const c = lastDate.get(id) ?? lastOther.get(id)!;
    if (c.value.kind !== "date_range") return nonDate(c);
    let v = done.get(c);
    if (v) return v;
    if (!sentenceSources.has(c.sentenceId)) {
      const ids: string[] = [];
      for (const o of claimsInSentence(claims, c.sentenceId)) {
        if (o.value.kind === "date_range") continue;
        for (const id of nonDate(o).matchedSourceIds) {
          const t = ctx.registry.sources.find((s) => s.id === id)?.claimType;
          if (t && DATABLE_TYPES.has(t)) ids.push(id);
        }
      }
      sentenceSources.set(c.sentenceId, [...new Set(ids)]);
    }
    done.set(c, (v = verifyClaim(c, dateCtx)));
    return v;
  };
}

/** Every verdict of one pass, index-aligned with `claims`. */
function verifyPass(claims: Claim[], ctx: VerifyContext): VerdictRecord[] {
  const verdictAt = lazyPass(claims, ctx);
  return claims.map((_, i) => verdictAt(i));
}

/**
 * Verify every claim of one email. Dates are verified after the other claims, so a date ("book by Dec 15") is checked
 * against the sources matched by the claims in its own sentence. When the draft is given, every suggested fix is then
 * re-checked: it is applied to the text and the edited email is verified again (no fixes computed in that re-check),
 * and a fix that wouldn't pass, or would create a new problem, is withdrawn (lib/verify/fix.ts).
 */
export function verifyClaims(
  claims: Claim[],
  campaign: Campaign,
  registry: Registry = staticRegistry,
  draft?: EmailDraft,
  options?: { skipFixVerification?: boolean },
): VerdictRecord[] {
  const base: VerifyContext = { campaign, registry, claims, draft, skipFixVerification: true };
  const raw = verifyPass(claims, base);
  if (options?.skipFixVerification || !draft) return raw;
  // The same result as `verifyClaims(editedClaims, campaign, registry, edited, { skipFixVerification: true })`, one
  // verdict at a time: fix verification often needs only a few of them (lib/verify/fix.ts).
  const recheck = (edited: EmailDraft) => {
    const editedClaims = extractClaims(edited, { registry, campaign });
    return { claims: editedClaims, verdictAt: lazyPass(editedClaims, { campaign, registry, claims: editedClaims, draft: edited, skipFixVerification: true }) };
  };
  // `verdicts` stays index-aligned with `claims` (every claim, dates included), so the re-check can tell new problems
  // from ones the email already had.
  return verifyPass(claims, { ...base, skipFixVerification: false, verdicts: raw, recheck });
}
