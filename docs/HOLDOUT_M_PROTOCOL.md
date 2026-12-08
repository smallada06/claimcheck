# Holdout M: red-team paraphrase set (Nov 12, 2026)

**Written November 12, 2026 by the reviewing model (Claude Fable 5.2) during a project review, before any change to the checker.** It is a red-team set, not a blind one: the author had read parts of the rule-based extractor (`lib/extract/rules.ts`, the LLM extraction pass in `lib/llm/client.ts`) and the registry, and wrote the emails to state facts in natural marketer wording that fixed patterns are likely to miss.

## Design

- Fourteen emails, `HM-01` to `HM-14`: W Riverton, Courtyard Riverton Downtown, Courtyard Riverton Airport and Courtyard Lisbon Sample. `HM-13` and `HM-14` are clean controls. The other twelve carry 67 planted mistakes in total, with 19 annotated correct claims across the set.
- Mistakes are paraphrased amenities the hotel lacks, spoken-style prices, loyalty and points claims, superlatives and guarantees, policies and hours, scarcity, discounts, deadlines in prose, fees, partner marks and environmental claims.
- Expected verdicts and reasons are the author's reading of the decision table and were not checked against the checker's output. The primary measure is "caught" (any non-PASS result on an overlapping claim).

## What was already seen before this commit

The set was scored once as an exploratory probe before being converted to this format, and nothing in the checker was changed in between:

- Rules only: 27 of 67 caught, 38 with no claim at all, 2 extracted but passed; 0 of 19 correct claims flagged.
- Rules plus the existing local-model extraction pass (`nemotron-3.5-lightning:30b`): 39 of 67 caught; 3 flags outside any planted span.
- A scratch sentence-level prompt on the same local model marked the sentence of 63 of 67 planted mistakes as needing a check (detection only, nothing verified).

Because the author saw these results, any later fix is developed with knowledge of this set. Its after-fix score is a development score. Holdout N (blind, written by Claude Opus 5.5 from the registry and policy only) is the generalization check for the same work.

## Interpretation

Small, synthetic, adversarial and AI-authored. It shows which kinds of wording the checker does not read; it does not estimate catch rates on real marketing copy.
