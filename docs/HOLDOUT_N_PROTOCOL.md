# Holdout N: blind email copy in varied marketing wording

**Authored November 12, 2026, before any scoring of this set.** Claude Opus 5.5 (medium effort) wrote these emails and their ground truth from the approved registry and the README decision table. The author did not run ClaimCheck, its tests or its evaluator, and saw no results for these emails. This is outcome-blind AI-authored material, not an external or human-authored sample.

## Source boundary

The author read exactly these files:

- `data/sources.ts`, `data/properties.ts`, `data/links.ts`, `data/owners.ts`, `data/participation.ts`, `data/rights.ts` (partner agreements section), `data/config.ts`
- `data/brand-packs/w-hotels.ts` and `data/brand-packs/courtyard.ts` (the directory listing also showed `enterprise.ts` and `index.ts`, which were not opened)
- `data/scenarios.ts`, only the property footer lines (found by a text search for footer strings)
- `lib/domain/schemas.ts` (the `ClaimType`, `ReasonCode`, `EmailPart`, `AudienceSegment`, `EliteTier`, `Campaign` and `EmailDraft` definitions) and `lib/eval/corpus.ts` (formats only)
- `docs/HOLDOUT_L_PROTOCOL.md`, `data/corpus/holdout-l/emails/HL-01.json`, `data/corpus/holdout-l/truth/HL-01.json`
- `README.md` (the decision table and the three results)

The author did not read checker implementation under `lib/` (including `lib/extract`, `lib/verify`, `lib/pipeline`), `data/features.ts`, `data/lexicon.ts`, `tests/`, `e2e/`, `scripts/`, `eval-results/`, `app/`, `components/`, `mcp/`, `research/`, any other corpus copy or ground truth, or the project logs (`DECISIONS.md`, `PROGRESS.md`, `AUDIT_REPORT.md`, `RELEASE_6_PLAN.md`). No checker, test, evaluator, or script importing the checker was run. Span positions were verified with a standalone script that reads only the Holdout N JSON files.

## Fixed design

- Twelve emails, `HN-01` through `HN-12`: W Riverton (HN-01, 02, 03, 11), Courtyard Riverton Downtown (HN-04, 05, 06), Courtyard Riverton Airport (HN-07, 08, 12) and Courtyard Lisbon Sample (HN-09, 10). `HN-11` (W) and `HN-12` (Airport) are clean controls (`"kind": "control"`). The other ten (`"kind": "holdout"`) contain two or three planted mistakes each, 27 in total.
- Ground truth lists 90 source-backed correct claims, at least three per email, for false-alarm measurement. Correct spans never overlap planted spans.
- Every campaign sets an audience segment (all guests, members, or Gold Elite and above) and send, booking and stay windows, with the send date on or before the booking window's end. Each email ends with the established property footer.
- The set's purpose is wording the checker has not seen: prices, discounts, points, perks, amenities, hours, policies, locations, deadlines, guarantees and links are stated in paraphrase and by implication ("a fifth off your rate", "your phone is your room key", "the fitness studio never closes", "pay for just two"). Several planted mistakes overstate a real, backed thing in the same sentence (DJ nights, shuttle hours, convention-center distance, an environmental superlative next to a real certification, a wrong all-in total for a real room type); their spans cover only the overstated words.
- Planted mistake families: wrong total price, missing total with a mandatory fee, expired and retired offers, a draft perk, a not-yet-publishable rate, an active property exception, a perk promised to an ineligible tier, a hotel that declined an enterprise campaign, offer terms contradicted (weekend nights, parking days, cancellation), a deadline outside the booking window, contradicted facts (valet, DJ schedule, shuttle hours, renovation year, distance), a fabricated facility, unsubstantiated review, environmental and guarantee claims, EU scarcity, an unknown link domain, an invented URL, a URL with an unapproved parameter, and an unregistered contact address.
- The files and this protocol are to be committed **before the first scoring run**. At this author handoff they are staged but uncommitted, as requested. The first run should be saved as-is; later detector changes cannot be credited to this frozen first-run score.
- `lib/eval/corpus.ts` currently accepts IDs only through `HL` and does not list `holdout-n`. Wiring this set is a separate later step. Structural validation may use a temporary accepted ID in memory; it must leave these `HN` files unchanged.

## Interpretation

This small synthetic set measures performance on fresh wording against a fictional sample registry. It cannot estimate production recall, precision, legal compliance, brand voice quality, or robustness to real guest data. It is independent of checker results, but its author is an AI assistant and its examples are designed rather than sampled from actual mail. Some expected reason codes involve judgment where the decision table offers no exact row (for example a draft source, recorded here as `NOT_YET_VALID`; a retired source, recorded as `EXPIRED`); scorers should treat the verdict as primary and the reason as secondary for those items. Human review and an external blind set remain necessary for deployment decisions.
