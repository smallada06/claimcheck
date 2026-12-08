# Holdout L: blind Release 6 email copy

**Authored November 4, 2026, after the Release 6 checker extensions and before any scoring of this set.** Codex GPT-6 Sol wrote these emails and their ground truth from the approved registry and stated verification policy. The author did not run ClaimCheck or see results for these emails. This is outcome-blind AI-authored material, not an external or human-authored sample.

## Source boundary

The author read `data/sources.ts`, `data/properties.ts`, `data/links.ts`, the brand packs, scenario footers in `data/scenarios.ts`, the formats in `lib/domain/schemas.ts` and `lib/eval/corpus.ts`, `docs/HOLDOUT_J_PROTOCOL.md`, and the verification policy in `RELEASE_6_PLAN.md`. The author also had access to the permitted registry files `data/owners.ts`, `data/participation.ts`, and `data/rights.ts` and `README.md`. The author did not read checker implementation under `lib/`, `tests/`, `eval-results/`, existing corpus copy, or other ground truth beyond `data/corpus/holdout-j/truth/HJ-01.json` for format. No checker, test, evaluator, or script importing the checker was run.

## Fixed design

- Ten emails, `HL-01` through `HL-10`, cover W Riverton, Courtyard Riverton Downtown, Courtyard Riverton Airport, and Courtyard Lisbon Sample. `HL-09` and `HL-10` are clean controls. The other eight contain one to three planted mistakes each, 20 in total.
- Campaigns include explicit audience segments and send, booking, and stay windows. Each email uses the established property footer. Ground truth records verbatim spans, an expected verdict and reason for every planted issue, and source-backed correct claims for false-alarm measurement.
- The set probes Release 6 date, money, offer-condition, property-fact, restricted-marketing, contact, link, and merge-field rules with new marketing wording. Correct claims from the same families appear throughout the set.
- The files and this protocol are to be committed **before the first scoring run**. At this author handoff they are staged but uncommitted, as requested. The first run should be saved as-is; later detector changes cannot be credited to this frozen first-run score.
- `lib/eval/corpus.ts` currently accepts IDs only through `HK` and does not list `holdout-l`. Wiring this set is a separate later step. Structural validation may use a temporary accepted ID in memory; it must leave these `HL` files unchanged.

## Interpretation

This small synthetic set measures performance on fresh wording against a fictional sample registry. It cannot estimate production recall, precision, legal compliance, brand voice quality, or robustness to real guest data. It is independent of checker results, but its author is an AI assistant and its examples are designed rather than sampled from actual mail. Human review and an external blind set remain necessary for deployment decisions.
