import { parseSchedule, quantitiesCounting, quantitiesIn, quantityAlternatives, quantityOf, quantityUnit, universalKey, type Schedule } from "@/lib/extract/details";
import type { Claim, ReasonCode, Source } from "@/lib/domain/schemas";
import type { Candidate, VerifyContext } from "./candidates";
import { decide, type DecisionFlags } from "./decision-table";
import { eligibleVia, requiredAudience } from "./audience";
import type { Analysis } from "./verify";
import { claimsInSentence, claimsOverlapping } from "./claim-index";
import { gapFlags } from "@/lib/scope/assess";

/*
 * Unverified detail beside a claim (lib/extract/detail-net.ts proposes the spans). The extractor cannot tell whether a
 * detail is backed, because only verification knows which source a neighbouring claim matched; so the decision is
 * taken here, after that claim's own analysis. A detail is accounted for when a source supporting a claim in its context
 * states it in its own approved text: the fact-sheet entry for that feature, or the offer's or benefit's terms. Where
 * that text states a schedule that the detail clearly departs from (a stated time range against "around the clock",
 * named days against "every night", another interval), the detail contradicts the source. Otherwise it goes to a person.
 */

type Kind = NonNullable<Extract<Claim["value"], { kind: "feature" }>["detail"]>;

/** Rule sources never back a detail; property fact sheets only through the entry the claim matched. */
const NON_BACKING = new Set<Source["claimType"]>(["legal_rule", "brand_rule"]);
const DATE_KEY = /date|window|lastVerified|scope|status|version|provenance|inventory|ownerId|^id$|subjectKey|matchTerms|eligibility/i;

function flatten(v: unknown, key = ""): string[] {
  if (DATE_KEY.test(key)) return [];
  if (typeof v === "string" || typeof v === "number") return [String(v)];
  if (Array.isArray(v)) return v.flatMap((x) => flatten(x, key));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => flatten(x, k));
  return [];
}

/** What a supporting source approves about the claim it matched, as text. */
export function approvedText(c: Candidate): string {
  if (c.source.claimType === "property_fact") return c.sourceValue;
  return [c.sourceValue, c.source.title, ...flatten(c.source.value)].join(" \n ");
}

/**
 * A record's numeric fields with the unit their name gives ("minNights: 2" → "2 minimum nights"), so a quantity stated
 * only as a structured field still counts something.
 */
function keyedNumbers(v: unknown, key = ""): string[] {
  if (DATE_KEY.test(key)) return [];
  if (typeof v === "number" && key) {
    const words = key.replace(/^min(?=[A-Z])/, "minimum").replace(/^max(?=[A-Z])/, "maximum").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
    return [`${v} ${words}`];
  }
  if (Array.isArray(v)) return v.flatMap((x) => keyedNumbers(x, key));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => keyedNumbers(x, k));
  return [];
}

/**
 * Whether a source states the detail's quantity: the same number counting the same unit ("2-night minimum" backs "two
 * nights"; the 20 of "20% off" does not back "20 nights"), or the same span in days for weeks.
 */
function quantityBacked(detail: string, c: Candidate): boolean {
  const count = quantityUnit(detail);
  const n = quantityOf(detail);
  const text = c.source.claimType === "property_fact" ? approvedText(c) : [approvedText(c), ...keyedNumbers(c.source.value)].join(" \n ");
  if (!count || n === undefined) return quantityAlternatives(detail).some((x) => quantitiesIn(text).includes(x));
  if (quantitiesCounting(text, count).includes(n)) return true;
  return count.unit === "week" && quantitiesCounting(text, { ...count, unit: "day" }).includes(n * 7);
}

const usable = (c: Claim) =>
  !(c.value.kind === "feature" && c.value.unreviewed) && c.value.kind !== "date_range" && c.value.kind !== "merge_field" && c.value.kind !== "placeholder";

/**
 * Claims the detail is read against: the claims in its context span (nets, dates and merge fields excepted, as they back
 * no fact), else, when that span holds none, the other claims of its sentence.
 */
export function detailSiblings(claim: Claim, ctx: VerifyContext): Claim[] {
  const v = claim.value;
  if (v.kind !== "feature" || !v.context) return [];
  const { start, end } = v.context;
  const inContext = claimsOverlapping(ctx.claims, claim.part, start, end, usable).filter((c) => c !== claim);
  return inContext.length
    ? inContext
    : claimsInSentence(ctx.claims, claim.sentenceId).filter((c) => c !== claim && c.part === claim.part && usable(c));
}

function scheduleBacked(d: Schedule, s: Schedule, detailText: string, sourceText: string): boolean {
  const any = d.allHours || d.everyDay || d.days.size || d.times.length || d.intervals.length || d.allNight;
  if (!any) return sourceText.toLowerCase().includes(detailText.toLowerCase());
  if ((d.allHours || d.allNight) && !s.allHours) return false;
  if (d.everyDay && !(s.everyDay || s.allHours)) return false;
  if (d.days.size && !(s.everyDay || s.allHours || [...d.days].every((x) => s.days.has(x)))) return false;
  if (d.times.length && !(s.allHours || d.times.every((t) => s.times.includes(t)))) return false;
  if (d.intervals.length && !d.intervals.every((x) => s.intervals.includes(x))) return false;
  return true;
}

/** Only where the source states the schedule plainly: a time range, named days, an interval. */
function scheduleContradicts(d: Schedule, s: Schedule): boolean {
  const range = s.times.length >= 2 && !s.allHours;
  if ((d.allHours || d.allNight) && range) return true;
  if (d.everyDay && !s.everyDay && !s.allHours && s.days.size > 0 && s.days.size < 7) return true;
  if (d.days.size && s.days.size && !s.everyDay && !s.allHours && [...d.days].some((x) => !s.days.has(x))) return true;
  if (d.times.length && range && d.times.some((t) => !s.times.includes(t))) return true;
  if (d.intervals.length && s.intervals.length && d.intervals.some((x) => !s.intervals.includes(x))) return true;
  return false;
}

/** Population words that a hotel-wide fact holds for: its rooms, guests and stays (not its offers or rates). */
const HOTEL_WIDE_NOUNS = new Set(["room", "suite", "guest", "member", "traveler", "traveller", "visitor", "stay", "booking", "reservation", "visit", "check-in", "checkin"]);
/** Population words a per-stay entitlement holds for: each eligible night or stay. */
const PER_STAY_NOUNS = new Set(["stay", "booking", "reservation", "visit"]);
/** Claim values that state a per-night or per-stay earning or saving. */
const EARNING = new Set(["points", "multiplier", "percent"]);

/**
 * Wording accounted for by what a verified claim already is, with no text to compare (see DECISIONS.md):
 * - a fact about the whole hotel (its fact sheet, or a partner agreement for the property) holds for every room, guest
 *   and stay, so "free Wi-Fi in every room" adds nothing the Wi-Fi claim did not check;
 * - a loyalty benefit, or an earning or saving a promotion gives, applies on each eligible night or stay, so "every
 *   morning" or "on every stay" restates it — unless its own text names days (then the schedule check decides).
 */
function structurallyAccounted(kind: Kind, claim: Claim, sib: Claim, a: Analysis): Candidate | undefined {
  if (decide(a.flags).result !== "PASS" || (kind !== "universal" && kind !== "schedule")) return undefined;
  const support = a.matched.filter((m) => m.relation === "match" && m.assessment.valid);
  const key = kind === "universal" ? universalKey(claim.text) : undefined;
  if (key && key.quantifier !== "all") return undefined;
  const sched = kind === "schedule" ? parseSchedule(claim.text) : undefined;
  if (sched && (!sched.everyDay || sched.allHours || sched.days.size || sched.times.length || sched.intervals.length)) return undefined;
  const hotelWide = support.find((m) => m.source.claimType === "property_fact" || m.source.claimType === "partner_mark");
  if (key?.noun && HOTEL_WIDE_NOUNS.has(key.noun) && hotelWide && sib.value.kind !== "money") return hotelWide;
  const entitlement = support.find(
    (m) => (m.source.claimType === "loyalty_perk" || (m.source.claimType === "offer" && EARNING.has(sib.value.kind))) && parseSchedule(approvedText(m)).days.size === 0,
  );
  if (!entitlement) return undefined;
  if (sched) return entitlement;
  if (key?.noun && PER_STAY_NOUNS.has(key.noun) && (entitlement.source.claimType === "loyalty_perk" || EARNING.has(sib.value.kind))) return entitlement;
  return undefined;
}

function universalBacked(detailText: string, sourceText: string): boolean {
  const key = universalKey(detailText);
  const t = sourceText.toLowerCase();
  if (t.includes(detailText.toLowerCase())) return true;
  if (key.quantifier !== "all") return new RegExp(`\\b${key.quantifier}\\b`).test(t);
  if (!key.noun) return false;
  // "One welcome cocktail per hotel guest" is said of every guest.
  return new RegExp(`\\b(?:every|all|any|each|per)\\s+(?:[a-z-]+\\s+)?${key.noun}`).test(t);
}

function backs(kind: Kind, claim: Claim, c: Candidate): boolean {
  const text = approvedText(c);
  switch (kind) {
    case "schedule":
      return scheduleBacked(parseSchedule(claim.text), parseSchedule(text), claim.text, text);
    case "universal":
      return universalBacked(claim.text, text);
    case "quantity":
      return quantityBacked(claim.text, c);
    case "inclusion":
      return text.toLowerCase().includes(claim.text.toLowerCase());
  }
}

/** Flags for a detail backed only by a source that is not valid for this campaign (the sibling claim's own gap). */
function siblingGapFlags(flags: DecisionFlags, c: Candidate) {
  Object.assign(flags, gapFlags(c.assessment));
}

/** Sibling analyses, per verification context: several details in one sentence share their claims. */
const analyses = new WeakMap<VerifyContext, WeakMap<Claim, Analysis>>();
function analyzeOnce(sib: Claim, ctx: VerifyContext, analyze: (c: Claim, ctx: VerifyContext) => Analysis): Analysis {
  let byClaim = analyses.get(ctx);
  if (!byClaim) analyses.set(ctx, (byClaim = new WeakMap()));
  let a = byClaim.get(sib);
  if (!a) byClaim.set(sib, (a = analyze(sib, ctx)));
  return a;
}

export function analyzeDetail(claim: Claim, ctx: VerifyContext, analyze: (c: Claim, ctx: VerifyContext) => Analysis, base: Pick<Analysis, "flags" | "category">): Analysis {
  const { flags, category } = base;
  const v = claim.value;
  const kind = (v.kind === "feature" && v.detail) || "inclusion";
  const support: Candidate[] = [];
  /* Who each backing source is for: a detail stated only by a tier-limited or members-only benefit ("4 pm" from the
     Platinum late checkout) is promised to the reader only if its sentence or the campaign segment makes them entitled
     to that benefit (E10), exactly as for the claim beside it. */
  const segment = ctx.campaign.audienceSegment;
  const ineligible = new Map<Candidate, NonNullable<Analysis["audience"]>>();
  for (const sib of detailSiblings(claim, ctx)) {
    const a = analyzeOnce(sib, ctx, analyze);
    const matched = a.matched.filter((m) => m.relation === "match" && !NON_BACKING.has(m.source.claimType));
    const structural = structurallyAccounted(kind, claim, sib, a);
    if (structural) {
      flags.verified = true;
      return { flags, category, matched: [structural], focus: structural };
    }
    for (const m of matched) {
      const required = requiredAudience(m.source);
      if (segment && required && !eligibleVia(claim, required, segment) && !eligibleVia(sib, required, segment))
        ineligible.set(m, { source: m.source, required, segment, via: null });
    }
    support.push(...matched);
  }
  const valid = support.filter((c) => c.assessment.valid);
  const backed = support.filter((c) => backs(kind, claim, c));
  const backedValid = backed.find((c) => c.assessment.valid && !ineligible.has(c));
  if (backedValid) {
    flags.verified = true;
    return { flags, category, matched: [backedValid], focus: backedValid };
  }
  const backedIneligible = backed.find((c) => c.assessment.valid && ineligible.has(c));
  if (backedIneligible) {
    flags.audienceNotEligible = true;
    return { flags, category, matched: [backedIneligible], focus: backedIneligible, audience: ineligible.get(backedIneligible) };
  }
  if (kind === "schedule") {
    const d = parseSchedule(claim.text);
    const contra = valid.find((c) => scheduleContradicts(d, parseSchedule(approvedText(c))));
    if (contra) {
      flags.contradictsSource = true;
      return { flags, category, matched: [{ ...contra, relation: "mismatch" }], focus: { ...contra, relation: "mismatch" } };
    }
  }
  if (backed.length) {
    siblingGapFlags(flags, backed[0]);
    return { flags, category, matched: [backed[0]], focus: backed[0] };
  }
  flags.noSource = true;
  return { flags, category, matched: [] };
}

const KIND_TEXT: Record<Kind, string> = {
  schedule: "a schedule or opening hours",
  universal: "a universal or exclusive promise",
  inclusion: "something included",
  quantity: "a number",
};

/** Explanation for an unverified-detail verdict; undefined for other claims (the caller's wording applies). */
export function explainDetail(claim: Claim, analysis: Analysis, reason: ReasonCode, ctx: VerifyContext, ownerRole: string): string | undefined {
  const v = claim.value;
  if (v.kind !== "feature" || !v.detail) return undefined;
  const names = [...new Set(detailSiblings(claim, ctx).map((c) => `"${c.text}"`))].slice(0, 3).join(", ") || "the claims in its sentence";
  const c = analysis.focus;
  const said = c ? `"${c.source.title}" (${c.source.version}) says: ${approvedText(c).split(" \n ")[0].replace(/\.+$/, "")}` : "";
  if (reason === "VERIFIED" && c) return `Detail "${claim.text}" (${KIND_TEXT[v.detail]}) is stated in the approved source behind ${names}. ${said}.`;
  if (reason === "CONTRADICTS_SOURCE" && c)
    return `Detail "${claim.text}" (${KIND_TEXT[v.detail]}) sits next to ${names}, but the approved source behind it states otherwise. ${said}. Correct or remove the detail, or ask ${ownerRole}.`;
  if (reason === "NO_SOURCE")
    return `Unverified detail: "${claim.text}" adds ${KIND_TEXT[v.detail]} next to ${names}. That claim was checked, but no approved source behind it states this detail, so nothing backs it. ${ownerRole} must confirm it or it must be removed.`;
  return undefined;
}
