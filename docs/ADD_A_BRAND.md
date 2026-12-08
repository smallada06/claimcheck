# Adding a brand to ClaimCheck

Brands are **brand packs**: configuration under `data/`, not code. Adding one needs no change under `lib/`, `app/` or
`components/`. The test `tests/brand-packs/third-brand.test.ts` proves it with a fictional, test-only brand
("Example Stays", `tests/fixtures/example-brand.ts`), and it fails if any logic file hard-codes a registered brand id.

Everything below is SAMPLE data for the POC. Use role names only, text wordmarks only (never a logo), and add a
`groundedIn` note to every sample record that says what it is modeled on.

## 1. Write the brand pack — `data/brand-packs/<brand-id>.ts`

Copy `data/brand-packs/courtyard.ts` and change every brand-specific field. The pack is a `BrandPack` resolved with
`data/brand-packs/enterprise.ts` into the effective `Brand` used by the registry. The enterprise layer is sample team
interpretation, not a Marriott standard. A pack adds rules; `resolveBrand` rejects removal or override of enterprise
rules. Retired names are displayed from the existing approved source in the registry, which remains authoritative for
verification. Property overrides stay in the registry. The enterprise layer currently adds the SAMPLE banned phrases
`guaranteed best price` and `unlimited complimentary upgrades` to the voice score; it does not change verifier
verdicts. `tests/brand-packs/hierarchy.test.ts` checks the inheritance and no-removal rule.

| Field | What it drives |
|---|---|
| `id`, `name`, `shortName` | Brand id (lower-case, dashes), the full name and the short chip label |
| `domains` | Web domains this brand's emails may link to (link domain policy). A link to another brand's domain escalates |
| `theme.accent`, `theme.accentSoft` | Chip colors (text wordmark). Keep text/background contrast ≥ 4.5:1 |
| `positioning`, `voiceDescriptors`, `voiceDo`, `voiceDont`, `bannedPhrases`, `style` | The voice profile on `/brand`, the heuristic voice rubric and the LLM drafting/voice prompts |
| `exclusiveTerms` | Signature vocabulary. It is flagged if it appears in another brand's email, and another brand's terms are flagged in this one's |
| `requiredElements` | Additional email elements checked by the compliance gate. The enterprise layer already supplies unsubscribe, terms and footer; leave this array empty if the brand adds none |
| `zones` | Optional tighter creative zones for an element. `locked` allows source values or approved copy, `guided` follows brand copy templates, and `free` allows creative wording or imagery while factual claims still need sources. A brand can tighten `free → guided → locked`, never loosen |
| `toneTargets` | Exactly four target positions (1–5), each with a one-line rationale and `groundedIn`: `funny_serious`, `formal_casual`, `respectful_irreverent`, `enthusiastic_matter_of_fact`. These are team interpretations of public positioning, not official brand standards. See [Kate Moran's NN/g tone dimensions](https://www.nngroup.com/articles/tone-of-voice-dimensions/). |
| `ipRules`, `voiceNote` | Shown on `/brand`; the voice note says whose interpretation the profile is |
| `registerWords` | Words that signal the brand's register (voice rubric) |
| `copy` | The template drafter's copy (subject, preheader, opener, offer/amenity lines, CTA label, amenity order). `{placeholders}` are filled only from approved sources: `{offer}`, `{stay}`, `{parts}`, `{includes}`, `{amenities}`, `{signature}`, `{city}`, `{property}`, `{percent}`, `{bookBy}`, `{otherTerm}`. Optional `copy.profiles` (`business`, `leisure`) overrides the subject, preheader, opener, amenities line and CTA label for that reader, and `amenityLead` reorders the amenities already chosen. Profile copy must carry no claim of its own; `tests/generate/traveler-profiles.test.ts` checks that it never changes a claim or verdict |
| `inventoryId`, `groundedIn` | Link to the data source inventory (`INV-VOICE`) and what the profile is modeled on |

For the four tone targets, **1 is the first pole** (funny, formal, respectful, enthusiastic) and 5 is the second.
The current SAMPLE targets are W 2/5/4/1 and Courtyard 4/3/2/3 in that order. The mock score is a labeled
heuristic estimate from cue words, and a scale with no cue words is not assessed and does not count; a configured LLM
supplies all four tone positions, while the six mechanics dimensions stay deterministic. Keep `registerWords` to words
that signal the brand's register, not words that occur in plain facts (such as "per night"), or every factual line
counts as brand voice. After adding a brand, run `npm run eval:voice-separation` and commit
`eval-results/voice-separation.json`; its test fails until the file is regenerated.
Required email elements are checked by the compliance gate and do not enter the voice score. Brand Standards should
review any extracted voice-profile proposal before editing a pack: `npm run voice:extract -- <brandId> <samples…>`
creates proposal files only and never writes `/data`.

## 2. Register it — `data/brand-packs/index.ts`

Add the pack to `brandPacks`. Every page, the review workspace's brand picker, the blind test and the voice rubric
pick it up from there.

## 3. Add its hotels — `data/properties.ts`

One `Property` per hotel: `brandId`, `region` (`US` or `EU`, which selects the legal rule set), currency, amenities
(what exists, what is complimentary, what is **not** offered), any mandatory fee, and `operatingModel`. The
operating model decides who answers questions: `managed` routes to Marriott teams, `franchised` to the owner's staff
(`data/owners.ts`, `OWNER_ROUTING`). No owner changes are needed.

## 4. Add its sources — `data/sources.ts` and `data/links.ts`

Each with an `inventoryId`, an owner routed for the hotel's operating model (a data test checks this), scope, publish /
booking / stay windows, status, and SAMPLE provenance with `groundedIn`:

- **Rates and fees** (`INV-RATES`), including an explicit "no mandatory fee" source if there is none, so "no resort
  fees" can be verified.
- **Property offers** (`INV-PROMOS`) with their `matchTerms` (offer names as written in copy).
- **Brand rules** (`INV-BRAND-ASSETS`): one `exclusive_terms` rule whose `terms` equal the pack's `exclusiveTerms` (a
  data test checks this), and optionally a `voice_and_assets` rule (`INV-VOICE`).
- **Links** (`INV-LINKS`): the hotel's home and booking pages and any offer pages, on the pack's `domains`. URLs not
  registered here can't pass.
- A **fact sheet** is generated per property by `factSheet()` in `data/sources.ts` — add the property's id there.

Enterprise content (Marriott Bonvoy terms, legal rules, enterprise campaigns) already applies to every brand through
empty scopes. To join an enterprise campaign, add an `opted_in` record to `data/participation.ts`.

## 5. Optional: voice examples, scenarios, corpus

- Approved past emails (`data/past-emails.ts`, voice examples only, no prices or dated offers).
- One-click demo scenarios (`data/scenarios.ts`).
- Test emails with ground truth in a new `data/corpus/<set>/` folder (written before any extractor change, per the
  anti-overfitting rules in `BUILD_BRIEF.md`).

## 6. Check it

```bash
npm test          # data tests validate every record, ownership routing, inventory links, groundedIn, link domains
npm run typecheck
npm run build
```

Then open `/review`, pick the new brand and hotel, and generate a draft: every claim in it should pass, and it should
link only to registered pages.
