import { AFFILIATION_CUES, MEMBER_TIERS, UNREGISTERED_THIRD_PARTY_BRANDS } from "@/data/lexicon";
import type { PartnerAgreementValue, ProtectedMarkValue, SourceOf } from "@/lib/domain/schemas";
import type { Registry } from "@/lib/domain/registry";
import type { RawClaim } from "./families";
import { PRIORITY } from "./priorities";
import { escapeRegExp } from "./text";

const key = (s: string) => s.normalize("NFKC").toLowerCase().trim();
const CAPITALIZED_ENTITY = /^\p{Lu}[\p{L}\p{M}\d'’.-]*(?:[ \t]+(?:(?:&|and)[ \t]+)?\p{Lu}[\p{L}\p{M}\d'’.-]*)*/u;
const ATTRIBUTED_ENTITY = /\b(?:by|with|featuring|courtesy of|powered by)[ \t]+(\p{Lu}[\p{L}\p{M}\d'’.-]*(?:[ \t]+(?:(?:&|and)[ \t]+)?\p{Lu}[\p{L}\p{M}\d'’.-]*){1,3})\b/gu;
const PARTNER_USE_PREFIX = /(?:\b[\p{L}\p{M}\d-]+[ \t]+){1,5}(?:by|with|from)[ \t]+$/iu;

/**
 * Rule-based extraction for partner agreements, protected marks, listed third-party brands,
 * and commercial affiliation wording (IP_POLICY.md).
 */
export function extractPartnerMarks(text: string, registry: Registry): RawClaim[] {
  const out: RawClaim[] = [];
  const sources = registry.sources;
  const rights = sources.filter((s): s is SourceOf<"partner_mark"> => s.claimType === "partner_mark");

  // Collect generic approved alternatives from protected marks (e.g. "game day", "tournament season", "awards season")
  const approvedAlternatives: string[] = [];
  for (const s of rights) {
    if (s.value.kind === "protected_mark" && s.value.approvedAlternative) {
      approvedAlternatives.push(s.value.approvedAlternative.toLowerCase());
    }
  }

  // Spans of approved alternatives that should NEVER be extracted as IP claims
  const alternativeSpans: Array<{ start: number; end: number }> = [];
  for (const alt of approvedAlternatives) {
    const re = new RegExp(`\\b${escapeRegExp(alt)}\\b`, "gi");
    for (const m of text.matchAll(re)) {
      alternativeSpans.push({ start: m.index!, end: m.index! + m[0].length });
    }
  }

  const isInsideAlternative = (start: number, end: number) =>
    alternativeSpans.some((a) => start < a.end && a.start < end);

  // 1. Commercial affiliation wording:
  // Cues: "official hotel partner of", "in partnership with", etc.
  // Matched span: from cue start to end of partner/entity name.
  const knownEntities: string[] = [];
  for (const s of rights) {
    if (s.value.kind === "partner_agreement") {
      knownEntities.push(s.value.partner, ...s.value.aliases, ...s.matchTerms);
    } else if (s.value.kind === "protected_mark") {
      knownEntities.push(s.value.mark, ...s.value.variants, ...s.matchTerms);
    }
  }
  for (const b of UNREGISTERED_THIRD_PARTY_BRANDS) {
    knownEntities.push(b);
  }
  const uniqueEntities = [...new Set(knownEntities.filter(Boolean))].sort((a, b) => b.length - a.length);
  const knownKeys = new Set(uniqueEntities.map(key));
  const selfNames = new Set([
    "Marriott",
    "Marriott Bonvoy",
    ...MEMBER_TIERS.map((tier) => `${tier} Elite`),
    ...registry.brands.map((b) => b.name),
    ...registry.properties.flatMap((p) => [p.name, `${p.city} International`]),
    ...sources.filter((s) => s.claimType !== "partner_mark").flatMap((s) => s.matchTerms),
    ...sources.filter((s) => s.claimType === "rate").map((s) => s.value.roomType),
    // The hotel's own amenities, by the names the feature lexicon gives them ("with Mobile Key" names no partner).
    ...registry.features.flatMap((f) => f.synonyms),
  ].map(key));

  const cuePattern = AFFILIATION_CUES.map((c) => escapeRegExp(c).replace(/ +/g, "\\s+")).join("|");
  const cueRe = new RegExp(`\\b(${cuePattern})\\s+`, "gi");

  for (const cm of text.matchAll(cueRe)) {
    const cueStart = cm.index!;
    const afterCueIndex = cueStart + cm[0].length;
    const remainder = text.slice(afterCueIndex);

    let entity: string | undefined;
    let matchedSourceIds: string[] = [];

    // Check if remainder starts with a known entity
    for (const ent of uniqueEntities) {
      const entRe = new RegExp(`^${escapeRegExp(ent)}(?![\\w])`, "i");
      const em = remainder.match(entRe);
      if (em) {
        entity = em[0];
        matchedSourceIds = rights
          .filter((s) => {
            if (s.value.kind === "partner_agreement") {
              return (
                s.value.partner.toLowerCase() === ent.toLowerCase() ||
                s.value.aliases.some((a) => a.toLowerCase() === ent.toLowerCase()) ||
                s.matchTerms.some((t) => t.toLowerCase() === ent.toLowerCase())
              );
            }
            if (s.value.kind === "protected_mark") {
              return (
                s.value.mark.toLowerCase() === ent.toLowerCase() ||
                s.value.variants.some((v) => v.toLowerCase() === ent.toLowerCase()) ||
                s.matchTerms.some((t) => t.toLowerCase() === ent.toLowerCase())
              );
            }
            return false;
          })
          .map((s) => s.id);
        break;
      }
    }

    // Otherwise match capitalized words
    if (!entity) {
      const capMatch = remainder.match(CAPITALIZED_ENTITY);
      if (capMatch && capMatch[0].length > 0) {
        entity = capMatch[0];
      }
    }

    if (!entity || selfNames.has(key(entity))) continue;

    const start = cueStart;
    const end = afterCueIndex + entity.length;
    if (isInsideAlternative(start, end)) continue;

    out.push({
      start,
      end,
      claimType: "partner_mark",
      value: {
        kind: "partner_mark",
        name: entity,
        markKind: "affiliation",
        partner: entity,
        cue: cm[1],
      },
      refs: matchedSourceIds,
      confidence: 0.95,
      priority: PRIORITY.affiliation,
    });
  }

  const isHolidayOrDate = (entity: string) =>
    /\b(?:New\s+Year|Christmas|Thanksgiving|Black\s+Friday|Valentine|Labor\s+Day|Memorial\s+Day|Independence\s+Day|January|February|March|April|May|June|July|August|September|October|November|December)\b/i.test(
      entity,
    );

  // Commercial attribution to an unfamiliar multiword proper name still needs
  // a rights check. This catches names absent from the finite rights register
  // without memorizing the names in a test email.
  for (const m of text.matchAll(ATTRIBUTED_ENTITY)) {
    const entity = m[1];
    if (knownKeys.has(key(entity)) || selfNames.has(key(entity))) continue;
    const preMatch = text.slice(Math.max(0, m.index! - 15), m.index!);
    if (/\b(?:book|reserve)\s+$/i.test(preMatch)) continue;
    if (isHolidayOrDate(entity)) continue;
    const start = m.index! + m[0].length - entity.length;
    const end = start + entity.length;
    if (isInsideAlternative(start, end)) continue;
    out.push({
      start,
      end,
      claimType: "partner_mark",
      value: { kind: "partner_mark", name: entity, markKind: "brand" },
      refs: [],
      confidence: 0.65,
      priority: PRIORITY.partnerMark - 5,
    });
  }

  // 2. Partner agreements: approvedCopy and partner mentions
  for (const s of rights) {
    if (s.value.kind !== "partner_agreement") continue;
    const val = s.value as PartnerAgreementValue;
    // Exact approvedCopy
    if (val.approvedCopy) {
      const re = new RegExp(`(?<![\\w])${escapeRegExp(val.approvedCopy)}(?![\\w])`, "gi");
      for (const m of text.matchAll(re)) {
        const start = m.index!;
        const end = start + m[0].length;
        if (isInsideAlternative(start, end)) continue;
        out.push({
          start,
          end,
          claimType: "partner_mark",
          value: {
            kind: "partner_mark",
            name: val.partner,
            markKind: "partner",
            partner: val.partner,
          },
          refs: [s.id],
          confidence: 0.95,
          priority: PRIORITY.partnerMark,
        });
      }
    }

    // Also match partner name if not in approvedCopy
    const partnerTerms = [val.partner, ...val.aliases, ...s.matchTerms]
      .filter((t, i, arr) => arr.indexOf(t) === i)
      .sort((a, b) => b.length - a.length);

    for (const pTerm of partnerTerms) {
      const re = new RegExp(`(?<![\\w])${escapeRegExp(pTerm)}(?![\\w])`, "gi");
      for (const m of text.matchAll(re)) {
        const start = m.index!;
        const end = start + m[0].length;
        if (isInsideAlternative(start, end)) continue;
        const prefixStart = Math.max(0, start - 80);
        const use = PARTNER_USE_PREFIX.exec(text.slice(prefixStart, start));
        if (use) {
          const phraseStart = prefixStart + use.index;
          const phrase = text.slice(phraseStart, end);
          if (!phrase.toLowerCase().includes(val.approvedCopy.toLowerCase())) {
            out.push({
              start: phraseStart,
              end,
              claimType: "partner_mark",
              value: { kind: "partner_mark", name: val.partner, markKind: "partner", partner: val.partner },
              refs: [s.id],
              confidence: 0.8,
              priority: PRIORITY.partnerMark - 1,
            });
          }
        }
        out.push({
          start,
          end,
          claimType: "partner_mark",
          value: {
            kind: "partner_mark",
            name: val.partner,
            markKind: "partner",
            partner: val.partner,
          },
          refs: [s.id],
          confidence: 0.85,
          priority: PRIORITY.partnerMark - 5,
        });
      }
    }
  }

  // 3. Protected marks (event, league, award marks)
  for (const s of rights) {
    if (s.value.kind !== "protected_mark" || s.value.onMention !== "legal_review") continue;
    const val = s.value as ProtectedMarkValue;
    const terms = [val.mark, ...val.variants, ...s.matchTerms]
      .filter((t, i, arr) => arr.indexOf(t) === i)
      .sort((a, b) => b.length - a.length);

    for (const term of terms) {
      const re = new RegExp(`(?<![\\w])${escapeRegExp(term)}(?![\\w])`, "gi");
      for (const m of text.matchAll(re)) {
        const start = m.index!;
        const end = start + m[0].length;
        if (isInsideAlternative(start, end)) continue;
        out.push({
          start,
          end,
          claimType: "partner_mark",
          value: {
            kind: "partner_mark",
            name: val.mark,
            markKind: "protected_mark",
          },
          refs: [s.id],
          confidence: 0.95,
          priority: PRIORITY.partnerMark,
        });
      }
    }
  }

  // 4. Listed third-party brands
  for (const s of rights) {
    if (s.value.kind !== "protected_mark" || s.value.onMention !== "rights_check") continue;
    const val = s.value as ProtectedMarkValue;
    const terms = [val.mark, ...val.variants, ...s.matchTerms]
      .filter((t, i, arr) => arr.indexOf(t) === i)
      .sort((a, b) => b.length - a.length);

    for (const term of terms) {
      const re = new RegExp(`(?<![\\w])${escapeRegExp(term)}(?![\\w])`, "gi");
      for (const m of text.matchAll(re)) {
        const start = m.index!;
        const end = start + m[0].length;
        if (isInsideAlternative(start, end)) continue;
        out.push({
          start,
          end,
          claimType: "partner_mark",
          value: {
            kind: "partner_mark",
            name: val.mark,
            markKind: "brand",
          },
          refs: [s.id],
          confidence: 0.95,
          priority: PRIORITY.partnerMark,
        });
      }
    }
  }

  // 5. Unregistered third-party consumer brands
  for (const brand of UNREGISTERED_THIRD_PARTY_BRANDS) {
    const re = new RegExp(`(?<![\\w])${escapeRegExp(brand)}(?![\\w])`, "gi");
    for (const m of text.matchAll(re)) {
      const start = m.index!;
      const end = start + m[0].length;
      if (isInsideAlternative(start, end)) continue;
      out.push({
        start,
        end,
        claimType: "partner_mark",
        value: {
          kind: "partner_mark",
          name: brand,
          markKind: "brand",
        },
        refs: [],
        confidence: 0.9,
        priority: PRIORITY.partnerMark,
      });
    }
  }

  return out;
}
