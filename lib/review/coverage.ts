import { findBrand, findProperty, staticRegistry, type Registry } from "@/lib/domain/registry";
import type { Campaign, Claim, EmailDraft, EmailPart, Property, Region, RequiredElement } from "@/lib/domain/schemas";
import { NET_FOOTER, NET_QUALIFIER, PARTS } from "@/lib/extract/rules";
import { escapeRegExp, splitSentences } from "@/lib/extract/text";
import { isPlausibleAddress, isPropertyAddress } from "@/lib/verify/email-checks";

/**
 * Coverage: which sentences of the checked text contain at least one checked claim. A sentence with no claim was never
 * examined by ClaimCheck, so the review screen must not make it look verified. Pure and deterministic: the same draft
 * and claims always give the same result. It reads only the text and the claims (and, for footer lines, the brand's
 * required elements and the property's address); it never changes a claim, a verdict or a fix.
 *
 * - `checked`: at least one claim overlaps the sentence.
 * - `boilerplate`: a footer line the email-level checks already cover (the opt-out line, the sender name/address
 *   line, the terms line), or an empty or punctuation-only fragment.
 * - `not_examined`: everything else.
 *
 * Footer recognition errs towards `not_examined`: a sentence counts as a footer line only when a footer signal matches
 * and almost nothing else is left once the footer wording is removed, so "Dinner is delivered to your room, terms
 * apply." stays not examined.
 */
export type CoverageStatus = "checked" | "not_examined" | "boilerplate";

export interface CoverageSentence {
  part: EmailPart;
  start: number;
  end: number;
  text: string;
  status: CoverageStatus;
}

export interface CoverageTotals {
  /** Content sentences (checked + not examined); footer lines and empty fragments are not counted. */
  sentences: number;
  checked: number;
  notExamined: number;
  /** Footer lines and empty fragments, reported separately. */
  boilerplate: number;
}

export interface Coverage {
  parts: Record<EmailPart, CoverageSentence[]>;
  totals: CoverageTotals;
}

export interface CoverageContext {
  /** The brand's required elements (opt-out, terms, sender footer); their patterns recognise footer lines. */
  requiredElements?: RequiredElement[];
  region?: Region;
  property?: Property;
}

/** At most this many words may remain in a footer line once its footer wording is removed. */
const FOOTER_LEFTOVER_WORDS = 4;

const blank = (s: string) => " ".repeat(s.length);

function isBoilerplate(text: string, ctx: CoverageContext): boolean {
  // Empty or punctuation-only fragments ("|", "—", "***").
  if (!/[\p{L}\p{N}]/u.test(text)) return true;
  // Opt-out lines: the extractor's safety net skips these whole, so coverage does too.
  if (NET_FOOTER.test(text)) return true;

  const patterns = (ctx.requiredElements ?? []).flatMap((e) => e.patterns.map((p) => new RegExp(p, "gi")));
  let rest = text.replace(NET_QUALIFIER, blank);
  let signal = rest !== text;
  for (const re of patterns) {
    const next = rest.replace(re, blank);
    if (next !== rest) signal = true;
    rest = next;
  }
  const region = ctx.region ?? "US";
  if (isPropertyAddress(text, ctx.property) || isPlausibleAddress(text, region)) {
    signal = true;
    for (const phrase of [ctx.property?.name, ctx.property?.addressLine]) {
      if (phrase) rest = rest.replace(new RegExp(escapeRegExp(phrase), "gi"), blank);
    }
  }
  if (!signal) return false;
  const leftover = rest.match(/[^\s.,;:!?|·•()"“”'‘’–—-]*\p{L}[^\s.,;:!?|·•()"“”'‘’–—-]*/gu) ?? [];
  return leftover.length <= FOOTER_LEFTOVER_WORDS;
}

export function emailCoverage(draft: EmailDraft, claims: Claim[], ctx: CoverageContext = {}): Coverage {
  const parts = { subject: [], preheader: [], body: [] } as Record<EmailPart, CoverageSentence[]>;
  const totals: CoverageTotals = { sentences: 0, checked: 0, notExamined: 0, boilerplate: 0 };
  for (const part of PARTS) {
    const inPart = claims.filter((c) => c.part === part);
    for (const s of splitSentences(draft[part])) {
      const status: CoverageStatus = inPart.some((c) => c.start < s.end && s.start < c.end)
        ? "checked"
        : isBoilerplate(s.text, ctx)
          ? "boilerplate"
          : "not_examined";
      parts[part].push({ part, start: s.start, end: s.end, text: s.text, status });
      if (status === "checked") totals.checked += 1;
      else if (status === "not_examined") totals.notExamined += 1;
      else totals.boilerplate += 1;
    }
  }
  totals.sentences = totals.checked + totals.notExamined;
  return { parts, totals };
}

/** Coverage for a checked campaign: footer lines are recognised with the campaign's brand, region and property. */
export function coverageForCampaign(draft: EmailDraft, claims: Claim[], campaign: Campaign, registry: Registry = staticRegistry): Coverage {
  return emailCoverage(draft, claims, {
    requiredElements: findBrand(campaign.brandId, registry)?.requiredElements ?? [],
    region: campaign.region,
    property: findProperty(campaign.propertyId, registry),
  });
}

/** The ranges of not-examined text in one part, for highlighting. */
export function notExaminedRanges(coverage: Coverage, part: EmailPart): Array<{ start: number; end: number }> {
  return coverage.parts[part].filter((s) => s.status === "not_examined").map(({ start, end }) => ({ start, end }));
}

/** What else is in a claim's sentence, for the PASS card's scope note. */
export interface ClaimSentenceScope {
  /** Other claims in the same sentence (each has its own card). */
  otherClaims: number;
  /** Words in the sentence that no claim covers. */
  uncheckedWording: boolean;
}

/** Words of a sentence outside every claim span; connecting punctuation and numbers alone don't count. */
export function claimSentenceScope(claim: Claim, claims: Claim[], coverage: Coverage): ClaimSentenceScope {
  const sentence = coverage.parts[claim.part].find((s) => claim.start < s.end && s.start < claim.end);
  if (!sentence) return { otherClaims: 0, uncheckedWording: false };
  const inside = claims.filter((c) => c.part === claim.part && c.start < sentence.end && sentence.start < c.end);
  let rest = sentence.text;
  for (const c of inside) {
    const [from, to] = [Math.max(0, c.start - sentence.start), Math.min(sentence.text.length, c.end - sentence.start)];
    rest = rest.slice(0, from) + " ".repeat(Math.max(0, to - from)) + rest.slice(to);
  }
  return { otherClaims: inside.filter((c) => c.id !== claim.id).length, uncheckedWording: /\p{L}/u.test(rest) };
}

/**
 * One sentence for a PASS card: what the pass confirms and what it does not, built only from the claim's own text and
 * the matched source's title.
 */
export function passScopeNote(claimText: string, sourceTitle: string | undefined, scope: ClaimSentenceScope): string {
  const confirms = `Confirms “${claimText}”${sourceTitle ? ` against ${sourceTitle}` : ""}.`;
  if (!scope.uncheckedWording) return scope.otherClaims ? `${confirms} The rest of this sentence is covered by its other claim cards.` : confirms;
  return scope.otherClaims
    ? `${confirms} Other claims in this sentence have their own cards; the remaining wording was not checked.`
    : `${confirms} Other wording in this sentence was not checked.`;
}
