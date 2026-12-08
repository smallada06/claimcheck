import type { BrandId, EmailDraft } from "@/lib/domain/schemas";
import type { Registry } from "@/lib/domain/registry";
import { staticRegistry } from "@/lib/domain/registry";
import { scoreVoice } from "@/lib/voice/heuristic";
import { generateDraft } from "@/lib/generate/template";
import { pastEmails } from "@/data/past-emails";
import { scenarios } from "@/data/scenarios";
import { voiceExamples } from "@/data/voice-examples";
import { ALL_CORPUS_SETS, BLIND_CORPUS_SET, type CorpusItem, type CorpusSet } from "./corpus";

/**
 * Voice separation: does the voice score tell a brand's own drafts apart from the same drafts scored against another
 * brand's profile? For each draft whose brand is known, `own` is its score on its own brand's profile and `other` the
 * highest score on any other registered brand's profile. A useful "on brand" floor is one that most drafts reach on
 * their own profile and few reach on another's. The result holds counts and means only (no email ids, no per-email rows).
 *
 * Pure: the caller loads the drafts (scripts/voice-separation.ts); tests/eval/voice-separation.test.ts checks that the
 * committed eval-results/voice-separation.json reproduces.
 */

export const SEPARATION_FLOORS = [3, 3.5, 4, 4.5] as const;

export interface SeparationDraft { brandId: BrandId; draft: EmailDraft }
export interface SeparationGroupInput {
  /** Group key, e.g. "demo", "development", "blind". */
  id: string;
  /** Where the drafts came from (corpus set names, or data files for the demo group). */
  sets: string[];
  drafts: SeparationDraft[];
}

export interface SeparationCounts {
  n: number; ownHigher: number; tie: number; otherHigher: number; meanOwn: number; meanOther: number;
}
export interface SeparationGroup {
  sets: string[];
  total: SeparationCounts;
  byBrand: Record<string, SeparationCounts>;
  sweep: Array<{ floor: number; ownPass: number; otherPass: number }>;
}
export interface VoiceSeparationFile {
  scorer: "heuristic";
  floor: number;
  brands: string[];
  groups: Record<string, SeparationGroup>;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function counts(pairs: Array<{ own: number; other: number }>): SeparationCounts {
  const n = pairs.length;
  const mean = (xs: number[]) => (n ? round2(xs.reduce((s, x) => s + x, 0) / n) : 0);
  return {
    n,
    ownHigher: pairs.filter((p) => p.own > p.other).length,
    tie: pairs.filter((p) => p.own === p.other).length,
    otherHigher: pairs.filter((p) => p.own < p.other).length,
    meanOwn: mean(pairs.map((p) => p.own)),
    meanOther: mean(pairs.map((p) => p.other)),
  };
}

export function voiceSeparation(
  groups: SeparationGroupInput[],
  brandIds: BrandId[],
  floor: number,
  registry: Registry = staticRegistry,
): VoiceSeparationFile {
  if (brandIds.length < 2) throw new Error("Voice separation needs at least two registered brands");
  const out: Record<string, SeparationGroup> = {};
  for (const g of groups) {
    const pairs = g.drafts.map(({ brandId, draft }) => {
      if (!brandIds.includes(brandId)) throw new Error(`Draft brand ${brandId} is not registered`);
      const own = scoreVoice(draft, brandId, registry).overall;
      const other = Math.max(...brandIds.filter((b) => b !== brandId).map((b) => scoreVoice(draft, b, registry).overall));
      return { brandId, own, other };
    });
    const byBrand: Record<string, SeparationCounts> = {};
    for (const b of brandIds) {
      const mine = pairs.filter((p) => p.brandId === b);
      if (mine.length) byBrand[b] = counts(mine);
    }
    out[g.id] = {
      sets: g.sets,
      total: counts(pairs),
      byBrand,
      sweep: SEPARATION_FLOORS.map((f) => ({
        floor: f,
        ownPass: pairs.filter((p) => p.own >= f).length,
        otherPass: pairs.filter((p) => p.other >= f).length,
      })),
    };
  }
  return { scorer: "heuristic", floor, brands: [...brandIds], groups: out };
}


/**
 * The four groups the separation is reported for: `demo` (demo scenarios, their template drafts, the approved past
 * emails and the own-voice version of each voice example), `examples_other_voice` (the voice examples written on purpose
 * in another brand's voice, scored against the campaign's brand), `development` (every corpus set but the blind one) and
 * `blind`. The caller passes the corpus loader so this stays free of disk reads.
 */
export function voiceSeparationInputs(load: (set: CorpusSet) => CorpusItem[]): SeparationGroupInput[] {
  const corpusGroup = (id: string, sets: CorpusSet[]): SeparationGroupInput => ({
    id, sets, drafts: sets.flatMap((s) => load(s).map((item) => ({ brandId: item.email.brandId, draft: item.email.email }))),
  });
  const draftOf = (d: EmailDraft): EmailDraft => ({ subject: d.subject, preheader: d.preheader, body: d.body });
  return [
    {
      id: "demo",
      sets: ["data/scenarios.ts (drafts)", "data/scenarios.ts (template drafts)", "data/past-emails.ts", "data/voice-examples.ts (own voice)"],
      drafts: [
        ...scenarios.map((s) => ({ brandId: s.campaign.brandId, draft: draftOf(s.draft) })),
        ...scenarios.map((s) => ({ brandId: s.campaign.brandId, draft: draftOf(generateDraft(s.campaign).draft) })),
        ...pastEmails.map((e) => ({ brandId: e.brandId, draft: draftOf(e) })),
        ...voiceExamples.map((x) => ({ brandId: x.campaign.brandId, draft: draftOf(x.ownVoice) })),
      ],
    },
    {
      id: "examples_other_voice",
      sets: ["data/voice-examples.ts (other voice)"],
      drafts: voiceExamples.map((x) => ({ brandId: x.campaign.brandId, draft: draftOf(x.otherVoice) })),
    },
    corpusGroup("development", ALL_CORPUS_SETS.filter((s) => s !== BLIND_CORPUS_SET)),
    corpusGroup("blind", [BLIND_CORPUS_SET]),
  ];
}
