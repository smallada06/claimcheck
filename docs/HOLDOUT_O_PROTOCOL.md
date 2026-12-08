# Holdout O: blind email copy in working-copywriter wording

**Authored November 13, 2026, before any scoring of this set.** Claude Opus 5.5 (medium effort) wrote these emails and their ground truth from the approved registry and the README decision table. The author did not run ClaimCheck, its tests, its build or its evaluator, and saw no results for these emails. This is outcome-blind AI-authored material, not an external or human-authored sample. The folder is `data/corpus/holdout-o/`; email IDs use the prefix `HP-` because `HO-` already belongs to the first holdout set.

## Source boundary

The author read exactly these files:

- `docs/HOLDOUT_N_PROTOCOL.md` (process template)
- `data/sources.ts`, `data/properties.ts`, `data/links.ts`, `data/owners.ts`, `data/participation.ts`, `data/rights.ts` (partner agreements in full; the protected-mark and third-party-brand entries by id and title only), `data/config.ts`
- `data/brand-packs/w-hotels.ts` and `data/brand-packs/courtyard.ts`
- `data/scenarios.ts`, through a text search for the property footer strings. **Disclosure:** the search pattern also matched demo-scenario body lines that interpolate the footer variables, so about twenty scenario body texts were shown in the search output. No other part of the file was opened. The author avoided reusing that wording; one opener close to a scenario line ("grey skies … Lisbon light") was rewritten before the files were written.
- `lib/domain/schemas.ts`, only the `DateWindow`, `BrandId`, `ClaimType`, `Verdict`, `ReasonCode`, `EliteTier`, `AudienceSegment`, `Campaign`, `EmailDraft` and `EmailPart` definitions, and `lib/eval/corpus.ts` (file formats only)
- `data/corpus/holdout-l/emails/HL-01.json` and `data/corpus/holdout-l/truth/HL-01.json` (format example)
- `README.md` (the decision table)

The author did not read checker implementation under `lib/` (including `lib/extract`, `lib/verify`, `lib/llm`, `lib/pipeline.ts`), `data/features.ts`, `data/lexicon.ts`, `tests/`, `e2e/`, `scripts/`, `eval-results/`, `app/`, `components/`, `mcp/`, `research/`, any other corpus email or ground truth (including Holdouts M and N), `DECISIONS.md`, `PROGRESS.md`, `AUDIT_REPORT.md`, the briefs, git history or diffs. No checker, test, evaluator, build, or script importing project code was run. A standalone Python script outside the repository generated the JSON, and a second one verified it. The second script reads only the Holdout O JSON files and checks spans at their stated occurrence, span uniqueness, planted/correct overlap, body length, footers, counts and campaign date order.

## Fixed design

- Sixteen emails, `HP-01` through `HP-16`:
  - W Riverton: HP-01–06
  - Courtyard Riverton Downtown: HP-07–10
  - Courtyard Riverton Airport: HP-11–13
  - Courtyard Lisbon Sample (EU): HP-14–16
- Clean controls (`"kind": "control"`): `HP-06` (W, members), `HP-10` (Downtown) and `HP-13` (Airport). The other thirteen (`"kind": "holdout"`) contain three or four planted mistakes each, **45 in total**.
- Ground truth lists **185 source-backed correct claims**, at least seven per email, for false-alarm measurement. Correct spans never overlap planted spans. Every span occurs verbatim in its stated part at its stated occurrence.
- Every campaign sets an audience segment (all guests, members, or Gold Elite and above) and send, booking and stay windows consistent with the sources relied on. The send date is on or before the booking window's end. Each email ends with the established property footer. Bodies run 120–138 words before the footer.
- The set's purpose is natural copywriter wording: fragments, price lists, headlines, implication, numbers written as words ("Twenty percent"), EU date and spelling conventions ("29 December", "centre"), and hard negatives:
  - true W totals that already include the destination fee, stated in several forms
  - "a week of parking" for a 7-day inclusion
  - "every half hour" and "around the clock" schedules
  - "stay three, pay for two"
  - a Gold-only perk worded for Gold readers
  - Lisbon's "VAT included, tourist tax paid at the hotel"
  - a member bonus qualified with "members" in an all-guests email
  - the registered phone number written in local format
- Several planted mistakes sit beside a true fact in the same sentence; their spans cover only the unsupported words (DJ frequency, free refills after a real welcome cocktail, 4 pm after a real late checkout, one-night free parking after real Park & Stay parking, shuttle frequency next to real hours, "two full weeks" against the preheader's week).
- Planted families (45):

  | Family | Count |
  |---|---:|
  | Offer terms contradicted (minimum nights, inclusions, checkout time, which night is free, parking days, advance-purchase days) | 7 |
  | Facility or service not offered / not free (DJ nightly, free valet, pool at Downtown, airport transfer in Lisbon) | 4 |
  | Wrong price (wrong all-in suite total, wrong EU package price) | 2 |
  | Missing total with the mandatory fee | 1 |
  | False tax statements | 2 |
  | Location / walking-time contradictions | 2 |
  | Hotel fact contradictions (renovation year, shuttle frequency) | 2 |
  | Fabricated facility (no source) | 1 |
  | Booking deadline outside the window | 1 |
  | Expired offer (one day after a flash sale) | 1 |
  | Retired offer | 1 |
  | Draft rate | 1 |
  | Draft partner agreement | 1 |
  | Offer before its publish window (opted-in campaign, sent too early) | 1 |
  | Wrong points multiplier | 1 |
  | Active property exception | 1 |
  | Ineligible audience | 2 |
  | Hotel that declined an enterprise campaign | 1 |
  | Conflicting approved sources | 1 |
  | Other property's offer (out of scope) | 1 |
  | Other brand's exclusive term | 1 |
  | Superlatives / guarantees (US environmental superlative; US-only Best Rate Guarantee used in the EU) | 2 |
  | Review rating (EU) | 1 |
  | Scarcity (US and EU) | 2 |
  | Fictitious former price | 1 |
  | Unknown-domain link | 1 |
  | Invented URL on an approved domain | 1 |
  | URL with an unapproved parameter | 1 |
  | Unregistered phone number | 1 |

- Expected results: 31 ESCALATE (20 CONTRADICTS_SOURCE, 6 LEGAL_RULE, 2 FEE_DISCLOSURE, 2 AUDIENCE_NOT_ELIGIBLE, 1 EXCEPTION_ACTIVE, 1 SOURCE_CONFLICT, 1 UNAPPROVED_LINK) and 14 CLARIFY (3 NOT_YET_VALID, 3 LINK_NOT_REGISTERED, 2 EXPIRED, 2 OUT_OF_SCOPE, 1 NOT_PARTICIPATING, 1 NO_SOURCE).
- The files and this protocol are to be committed **before the first scoring run**. At this author handoff they are staged but uncommitted, as requested. The set is to be scored **once in each mode** (rules-only, and LLM-assisted when available), and each first run saved as-is. Later detector changes cannot be credited to this frozen first-run score.
- `lib/eval/corpus.ts` currently accepts IDs only up to `HN` and does not list `holdout-o`. Wiring this set in is a separate, later step, done by someone other than this author. Structural validation may use a temporary accepted ID in memory; it must leave these `HP` files unchanged.

## Judgment items

Where the decision table has no exact row, the verdict is primary and the reason secondary:

- **Draft sources** (HP-03 Atelier Sol, HP-04 December W rate) are recorded as `NOT_YET_VALID`.
- **Retired offer** (HP-07 Fall Into Savings) is recorded as `EXPIRED`.
- **Wrong all-in total** (HP-02 suite: $689 against $649 + $35 = $684) is recorded as `FEE_DISCLOSURE`, because row 2 precedes row 7. `CONTRADICTS_SOURCE` is equally defensible.
- **Booking deadline after the window** (HP-03, "by December 22" against Dec 18) is recorded as `CONTRADICTS_SOURCE`. `PARTIAL_COVERAGE` (CLARIFY) is arguable.
- **Fictitious former price** (HP-11, "were $169" against the $154 on file) is recorded as `LEGAL_RULE` under the US reference-price rule.
- **Other brand's term** (HP-01, "The Bistro" in a W email) is recorded as CLARIFY `OUT_OF_SCOPE`. ESCALATE would also be reasonable.
- **Rooftop terrace** (HP-07) is recorded as `NO_SOURCE`, since the fact sheet has no entry either way. A reader treating the fact sheet as complete could call it a contradiction.
- **Unregistered phone number** (HP-07) is recorded as `LINK_NOT_REGISTERED`.
- **Audience vs. tier contradiction** (HP-05 4 pm checkout, HP-12 breakfast for Gold readers) is recorded as `AUDIENCE_NOT_ELIGIBLE`. A checker might also call these contradictions; both are ESCALATE.

## Interpretation

This small synthetic set measures performance on fresh wording against a fictional sample registry. It cannot estimate production recall, precision, legal compliance, brand voice quality, or robustness to real guest data. It is independent of checker results, but its author is an AI assistant, and its examples are designed rather than sampled from actual mail. With 45 planted items, a single-set catch rate carries a wide interval (roughly ±13 points at 80%). Several correct claims are deliberately hard negatives, so false alarms on them indicate over-flagging of true facts in unusual wording, not label noise. Human review and an external blind set remain necessary for deployment decisions.
