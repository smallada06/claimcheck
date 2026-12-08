# Holdout J: fresh AI-authored email copy

**Preregistered November 4, 2026, before any check of these emails.** This set was written by Codex (GPT-6 Sol) after the Release 5 checker changes. The author used the static source registry, campaign schema and the stated verification policy to write eight new emails and their ground truth. The author did not inspect checker results for these emails while writing them. This is outcome-blind AI-authored material, not a human-authored or independent external test.

## Fixed design

- Eight November 2026 emails: six with one planted mistake each and two clean controls.
- W Riverton and Courtyard Riverton Downtown each appear four times. The same send, booking and stay windows are used for each property, so source validity can be checked against a fixed period.
- The six planted issues cover a wrong room price, an unavailable parking service, an unlicensed event mark, included breakfast that the standard rate does not provide, a false free-valet promise, and an invented URL on an approved domain.
- Every planted issue has a text span, expected verdict, expected reason and source-based note. The ground truth also lists independently correct, source-backed claims for extraction and false-positive measurement.
- IDs use `HJ-01` through `HJ-08`. The set and truth files are committed before the first evaluator call. The first result is saved as-is even if it misses mistakes or flags correct claims. No detector changes will be attributed to this first-run score.

## Interpretation

This is a small synthetic stress test of fresh wording after the current checker was built. It does not establish production recall, precision, brand voice quality, legal compliance or real-world robustness. The source records, hotel identities and addresses are samples. An external blind set and human study are still required for deployment decisions.
