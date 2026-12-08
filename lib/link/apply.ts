import { findProperty, getOwner, type Registry } from "@/lib/domain/registry";
import { type Campaign, type LinkProposal, type Check, type Claim, type EmailDraft, type Property, type Source, type SourceOf, type VerdictRecord } from "@/lib/domain/schemas";
import { splitSentences } from "@/lib/extract/text";
import { formatDate, formatWindow } from "@/lib/dates";
import { assessSource, scopeOk } from "@/lib/scope/assess";
import { isStaleOn } from "@/lib/temporal/staleness";
import { authorityFor, categoryOf } from "@/lib/authority/map";
import { routeVerdictOwner } from "@/lib/authority/routing";
import { describeAudience, eligibleVia, requiredAudience } from "@/lib/verify/audience";
import { nextStepsFor } from "@/lib/verify/next-steps";
import { describeScope, temporalProblem, windowCheck } from "@/lib/verify/verify";
import { factCatalog, findEntry, type CatalogEntry } from "./catalog";
import { decideLink, type LinkDecision, type ProposedEntry } from "./decide";

/**
 * Source linking, applied: turn the model's stored answers into adjusted verdicts. Deterministic and replayable: the
 * review check stores each answer with the check (`CheckRecord.links`), and approval, the review queue, bulk fixes, the
 * send-window and audience sweeps and post-approval monitoring replay them through this one function instead of calling
 * the model again, so every place computed from verdicts sees the same results.
 *
 * Only a CLARIFY / NO_SOURCE verdict can change. A PASS, an ESCALATE and a CLARIFY with any other reason are returned as
 * they are, and no claim is ever removed.
 */

export { LinkProposal, LinkRef } from "@/lib/domain/schemas";

export interface LinkCounts {
  passed: number;
  sourceStatus: number;
  contradiction: number;
  closestRecord: number;
}

/** Claim values whose NO_SOURCE result linking may revisit (not merge fields, links, placeholders or impossible dates). */
function linkable(c: Claim): boolean {
  const v = c.value;
  if (v.kind === "merge_field" || v.kind === "link" || v.kind === "placeholder") return false;
  if (v.kind === "date_range" && v.invalid) return false;
  return true;
}

export interface LinkTarget {
  index: number;
  claim: Claim;
  /** The full sentence the claim is in (what the model reads for context). */
  sentence: string;
  /** What the guards read: the sentence, with the claims there that already passed blanked out (they were checked). */
  guardText: string;
}

/** The claims linking may revisit: CLARIFY / NO_SOURCE verdicts on linkable claims, each with its sentence. */
export function linkTargets(draft: EmailDraft, claims: Claim[], verdicts: VerdictRecord[]): LinkTarget[] {
  const out: LinkTarget[] = [];
  claims.forEach((claim, index) => {
    const v = verdicts[index];
    if (!v || v.result !== "CLARIFY" || v.reasonCode !== "NO_SOURCE" || !linkable(claim)) return;
    const text = draft[claim.part];
    const s = splitSentences(text).find((x) => claim.start >= x.start && claim.start < x.end);
    const start = s?.start ?? claim.start;
    const end = Math.max(s?.end ?? claim.end, claim.end);
    // UTF-16 code units, as claim offsets are: spreading into code points would shift every blank after an emoji.
    const chars = text.slice(start, end).split("");
    claims.forEach((other, j) => {
      if (j === index || other.part !== claim.part || verdicts[j]?.result !== "PASS") return;
      if (other.start < claim.end && claim.start < other.end) return;
      for (let i = Math.max(other.start, start); i < Math.min(other.end, end); i++) chars[i - start] = " ";
    });
    out.push({ index, claim, sentence: text.slice(start, end).trim(), guardText: chars.join("") });
  });
  return out;
}

/** What a catalog entry says, as quoted in explanations (it names whose fact it is). */
const factText = (e: CatalogEntry) => e.statement;

function activeExceptionFor(sourceId: string, campaign: Campaign, registry: Registry): SourceOf<"loyalty_perk"> | undefined {
  return registry.sources.find(
    (s): s is SourceOf<"loyalty_perk"> =>
      s.claimType === "loyalty_perk" && s.value.exception?.replacesSourceId === sourceId && assessSource(s, campaign, registry.participation).valid,
  );
}

function proposedEntry(claim: Claim, entry: CatalogEntry, source: Source, campaign: Campaign, registry: Registry): ProposedEntry {
  const assessment = assessSource(source, campaign, registry.participation);
  const required = requiredAudience(source);
  const segment = campaign.audienceSegment;
  const exception = activeExceptionFor(source.id, campaign, registry);
  const blocked =
    segment && required && !eligibleVia(claim, required, segment)
      ? `"${source.title}" is for ${describeAudience(required)}, and neither the sentence nor the campaign's audience (${describeAudience(segment)}) limits the promise to them`
      : exception
        ? `an approved exception at this hotel replaces it: ${exception.value.exception!.substitute.description} (${exception.value.exception!.reason})`
        : undefined;
  return { entry, assessment, stale: isStaleOn(source, campaign.sendDate, "person"), ...(blocked ? { blocked } : {}) };
}

function sourceChecks(claim: Claim, d: LinkDecision, p: ProposedEntry, source: Source, campaign: Campaign, registry: Registry): Check[] {
  const a = p.assessment;
  const property = findProperty(campaign.propertyId, registry);
  const value: Check =
    d.outcome === "contradiction"
      ? { id: "value_match", label: "Value matches", status: "fail", detail: `Rules found a difference: ${d.guard!.mismatches.join("; ")}.` }
      : {
          id: "value_match",
          label: "Value matches",
          status: "pass",
          detail: "Every figure, time, day and date in the sentence is in the record, and free or charged agrees. The match in meaning was judged by the AI reading.",
        };
  return [
    { id: "approved", label: "Approved source", status: a.approved ? "pass" : "fail", detail: `${source.id} ${source.version} is ${source.status}.` },
    {
      id: "property_scope",
      label: "Applies to this hotel",
      status: a.brandInScope && a.propertyInScope ? "pass" : "fail",
      detail: a.brandInScope && a.propertyInScope ? `Applies to ${property?.name ?? campaign.propertyId}.` : `Scoped to ${describeScope(source, registry)}, not ${property?.name ?? campaign.propertyId}.`,
    },
    {
      id: "region_scope",
      label: "Applies to this region",
      status: a.regionInScope ? "pass" : "fail",
      detail: a.regionInScope ? `Valid in ${campaign.region}${source.scope.regions.length ? "" : " (all regions)"}.` : `Valid only in ${source.scope.regions.join(", ")}, not ${campaign.region}.`,
    },
    windowCheck("publish_window", "Publish window covers send date", "publish", a.publish, source.publishWindow, `send ${formatDate(campaign.sendDate)}`),
    windowCheck("booking_window", "Booking window covers campaign", "booking", a.booking, source.bookingWindow, `booking ${formatWindow(campaign.bookingWindow)}`),
    windowCheck("stay_window", "Stay window covers campaign", "stay", a.stay, source.stayWindow, `stay ${formatWindow(campaign.stayWindow)}`),
    value,
  ];
}

/** Why a proposed record is not usable, in the words of the verifier's own explanations. */
function statusProblem(reason: string, p: ProposedEntry, source: Source, campaign: Campaign, registry: Registry): string {
  const property = findProperty(campaign.propertyId, registry);
  switch (reason) {
    case "EXPIRED":
      return source.status === "retired" ? "it was retired and can't back this claim" : `it is no longer valid: ${temporalProblem(p.assessment, source, campaign)}`;
    case "NOT_YET_VALID":
      return source.status === "draft" ? "it is still a draft and not approved for use" : `it is not valid yet: ${temporalProblem(p.assessment, source, campaign)}`;
    case "NOT_PARTICIPATING":
      return `it belongs to an enterprise campaign ${property?.name ?? campaign.propertyId} has not opted into`;
    case "OUT_OF_SCOPE":
      return `it applies to ${describeScope(source, registry)}, not ${property?.name ?? campaign.propertyId} (${campaign.region})`;
    case "PARTIAL_COVERAGE":
      return `it covers only part of the campaign dates: ${temporalProblem(p.assessment, source, campaign)}`;
    case "STALE_SOURCE":
      return `it was last verified on ${formatDate(source.lastVerified)}, longer ago than its data's freshness limit allows for a send on ${formatDate(campaign.sendDate)}`;
    default:
      return "it is not valid for this campaign";
  }
}

const quoteTitles = (ps: ProposedEntry[], bySource: Map<string, Source>) =>
  [...new Set(ps.map((p) => p.entry.sourceId))].map((id) => `"${bySource.get(id)!.title}" (${bySource.get(id)!.version})`).join(" and ");

export const LINKED_PASS_NOTE =
  "The AI reading proposed this record. Rules confirmed that the record is approved, in scope and valid on the campaign dates and that every figure in the sentence appears in it. The match in meaning was judged by the model, not by rules.";

function linkedVerdict(base: VerdictRecord, claim: Claim, d: LinkDecision, proposal: LinkProposal, campaign: Campaign, registry: Registry): VerdictRecord {
  const bySource = new Map(registry.sources.map((s) => [s.id, s]));
  const keys = proposal.refs.map((r) => r.key);
  const sourceIds = [...new Set(d.focus.map((p) => p.entry.sourceId))];
  const link = { by: "model" as const, keys, sourceIds, relation: proposal.relation as "same" | "conflicts", guards: d.guards, outcome: d.outcome as Exclude<LinkDecision["outcome"], "unchanged"> };
  if (d.outcome === "closest_record") {
    const first = d.focus[0];
    const s = bySource.get(first.entry.sourceId)!;
    return {
      ...base,
      explanation: `${base.explanation} The AI reading pointed to "${s.title}" (${s.version}) as the closest record: ${factText(first.entry)} Rules could not confirm it: ${d.why}. Start from that record.`,
      link,
    };
  }
  const reasonCode = d.reasonCode!;
  // The record whose status decided (for a status result), else the first proposed record.
  const focus =
    d.outcome === "source_status"
      ? (d.focus.find((p) => decideLinkReasonOf(p) === reasonCode) ?? d.focus[0])
      : d.focus[0];
  const source = bySource.get(focus.entry.sourceId)!;
  const property = findProperty(campaign.propertyId, registry);
  const category = categoryOf({ claimType: source.claimType, value: claim.value, subjectRefs: claim.subjectRefs }, registry.sources);
  const auth = authorityFor(category);
  const routing = routeVerdictOwner({
    reasonCode,
    claimType: claim.claimType,
    operatingModel: property?.operatingModel,
    focus: { source, inScopeForHotel: scopeOk(focus.assessment) },
    category,
  });
  const facts = d.focus.map((p) => factText(p.entry)).join(" ");
  const titles = quoteTitles(d.focus, bySource);
  const explanation =
    d.outcome === "passed"
      ? `${titles} says: ${facts} ${LINKED_PASS_NOTE}`
      : d.outcome === "contradiction"
        ? `The email says "${claim.text}", but ${titles} says: ${facts} The AI reading matched the sentence to this record and judged that it says something different; rules confirmed the difference: ${d.guard!.mismatches.join("; ")}. Correct the sentence to the approved fact, or ask ${getOwner(routing.ownerId, registry).role}.`
        : `The AI reading proposed ${titles} for this statement: ${facts} But ${statusProblem(reasonCode, focus, source, campaign, registry)}. Rules confirmed that every figure in the sentence appears in the record; the match in meaning was judged by the model.`;
  const fix = d.outcome === "passed" ? ({ kind: "none", description: "No change needed." } as const) : base.fix;
  const nextSteps = nextStepsFor(reasonCode, routing.ownerId, fix, registry);
  const { nextSteps: _drop, ...rest } = base;
  void _drop;
  return {
    ...rest,
    result: d.result!,
    reasonCode,
    explanation,
    matchedSourceIds: sourceIds,
    ownerId: routing.ownerId,
    routedBecause: routing.because,
    authority: { category: auth.category, label: auth.label, authorityLabel: auth.authorityLabel },
    checks: sourceChecks(claim, d, focus, source, campaign, registry),
    fix,
    ...(nextSteps ? { nextSteps } : {}),
    decision: { rule: d.rule!, flags: d.flags ?? [] },
    link,
  };
}

/** The status reason one proposed record alone would give (to pick the record a status result is about). */
function decideLinkReasonOf(p: ProposedEntry): string | undefined {
  const a = p.assessment;
  if (a.valid) return p.stale ? "STALE_SOURCE" : undefined;
  if (a.expired) return "EXPIRED";
  if (a.notYetValid) return "NOT_YET_VALID";
  if (scopeOk(a) && !a.participating) return "NOT_PARTICIPATING";
  if (!scopeOk(a)) return "OUT_OF_SCOPE";
  if (a.partial) return "PARTIAL_COVERAGE";
  return undefined;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text: string, name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "iu").test(text);

/**
 * Whether a sentence names another property: its full name, or its name without the brand's name in front
 * ("Riverton Airport" for "Courtyard Riverton Airport") when that shorter name is not also part of this hotel's name or
 * just the other hotel's city.
 */
export function namesProperty(text: string, other: Property, own: Property | undefined, registry: Registry): boolean {
  const brand = registry.brands.find((b) => b.id === other.brandId)?.name;
  const short = brand && other.name.toLowerCase().startsWith(`${brand.toLowerCase()} `) ? other.name.slice(brand.length).trim() : undefined;
  const usable = short && !(own && mentions(own.name, short)) && short.toLowerCase() !== other.city.toLowerCase();
  return mentions(text, other.name) || Boolean(usable && mentions(text, short));
}

/**
 * The same fact at this hotel. The model often points a sentence about this hotel's facility at the same facility on a
 * sister hotel's fact sheet; when this hotel's own fact sheet has an entry at the same path (the same amenity, the
 * pricing fact, the renovation fact), that entry is the one the sentence relies on, unless the sentence names the other
 * hotel. Locations are matched by place, not path, so they are never swapped; neither is anything that is not a fact
 * sheet (offers, rates, fees, partner agreements, other brands' rules), so quoting another hotel's offer is still caught.
 */
function sameFactHere(entry: CatalogEntry, sentence: string, catalog: CatalogEntry[], bySource: Map<string, Source>, campaign: Campaign, registry: Registry): CatalogEntry | undefined {
  if (entry.claimType !== "property_fact" || !entry.path || entry.path.startsWith("location.")) return undefined;
  const source = bySource.get(entry.sourceId)!;
  if (!source.scope.propertyIds.length || source.scope.propertyIds.includes(campaign.propertyId)) return undefined;
  const own = findProperty(campaign.propertyId, registry);
  for (const id of source.scope.propertyIds) {
    const other = findProperty(id, registry);
    if (other && namesProperty(sentence, other, own, registry)) return undefined;
  }
  const here = catalog.filter((e) => e.claimType === "property_fact" && e.path === entry.path && bySource.get(e.sourceId)!.scope.propertyIds.includes(campaign.propertyId));
  return here.find((e) => assessSource(bySource.get(e.sourceId)!, campaign, registry.participation).valid) ?? here[0];
}

const sameStatement = (p: LinkProposal, t: LinkTarget) => p.part === t.claim.part && p.text === t.claim.text && p.sentence === t.sentence;

/**
 * Apply stored link answers to a check's verdicts. Pure and deterministic; with no proposals the verdicts are returned
 * unchanged (rules-only checks never get here with any). The catalog is rebuilt from `registry`, and each stored record
 * reference is resolved by source id and path, so a record removed since the check is simply dropped.
 */
export function applyLinks(
  draft: EmailDraft,
  campaign: Campaign,
  registry: Registry,
  claims: Claim[],
  verdicts: VerdictRecord[],
  proposals: LinkProposal[],
): { verdicts: VerdictRecord[]; counts: LinkCounts } {
  const counts: LinkCounts = { passed: 0, sourceStatus: 0, contradiction: 0, closestRecord: 0 };
  if (!proposals.length) return { verdicts, counts };
  const targets = linkTargets(draft, claims, verdicts);
  if (!targets.length) return { verdicts, counts };
  const catalog = factCatalog(campaign, registry);
  const bySource = new Map(registry.sources.map((s) => [s.id, s]));
  const out = [...verdicts];
  for (const t of targets) {
    const proposal = proposals.find((p) => sameStatement(p, t));
    if (!proposal) continue;
    const proposed: ProposedEntry[] = [];
    for (const r of proposal.refs) {
      const found = findEntry(catalog, r);
      if (!found || !bySource.get(found.sourceId)) continue;
      const here = sameFactHere(found, t.sentence, catalog, bySource, campaign, registry);
      const entry = here ?? found;
      if (proposed.some((p) => p.entry === entry)) continue;
      proposed.push({ ...proposedEntry(t.claim, entry, bySource.get(entry.sourceId)!, campaign, registry), ...(here ? { replaces: found } : {}) });
    }
    const d = decideLink({ text: t.guardText, reference: campaign.sendDate, relation: proposal.relation, proposed });
    if (d.outcome === "unchanged") continue;
    out[t.index] = linkedVerdict(verdicts[t.index], t.claim, d, proposal, campaign, registry);
    if (d.outcome === "passed") counts.passed += 1;
    else if (d.outcome === "source_status") counts.sourceStatus += 1;
    else if (d.outcome === "contradiction") counts.contradiction += 1;
    else counts.closestRecord += 1;
  }
  return { verdicts: out, counts };
}
