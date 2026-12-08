# Holdout K: red-team regression set

**Preregistered November 4, 2026, before any Release 6 checker change.** This set was written by the auditor (Claude
Opus 5.5) from the probe emails of the Nov 4 end-to-end audit. The author had read the checker's code and had seen how
it handled the probes, so this is an adversarial regression set built around known weak spots. It is **not** a blind
or independent estimate of how the checker generalizes; Holdout L (written later by a different model, before scoring)
plays that role.

## Fixed design

- 24 emails `HK-01` … `HK-24`: 20 with one to three planted issues (32 in total) and 4 clean controls (`HK-21` …
  `HK-24`). 100 correct, source-backed claims are labeled for extraction and false-positive measurement.
- Hotels: W Riverton (7 emails), Courtyard Riverton Downtown (12), Courtyard Riverton Airport (3) and Courtyard Lisbon
  Sample (2). Most campaigns send on Oct 20, 2026 for November stays; `HK-11` sends on Nov 27 for the Black Friday
  sale.
- Planted issues: deadlines already past on the send date or before an offer opens, a wrong year, an impossible date,
  savings amounts no deal supports, unsubstantiated former ("was") prices in the US and the EU, offer-term violations
  (nights of the week, advance purchase, refundability, blackout dates), a false tax statement, false urgency and
  scarcity, an unsubstantiated ranking, award and review rating, a named-competitor price comparison, a dated
  renovation claim, wrong and unknown walking times, an unapproved email domain and phone number, and unsafe links
  (http, a redirect parameter, an unapproved promo parameter).
- The controls and the labeled correct claims cover the same families used correctly, plus phrasing the Nov 4 audit
  found misread: an all-in total after a comma, two per-stay prices joined by an em dash, a substantiated former price
  and a matching savings amount.
- Expected verdicts and reasons follow `RELEASE_6_PLAN.md`; the registry data they rely on (offer conditions, fact-sheet
  pricing, locations and renovations, contact points and the one former-price substantiation) was fixed in that plan
  before these emails were written.
- The set and its ground truth are committed before the first evaluator call. The first result is saved as-is to
  `eval-results/first-run-k.json` even though it is expected to miss most planted issues. Later scores on this set are
  development results.

## Interpretation

Holdout K shows whether the Release 6 fixes close the specific gaps the audit found, phrased as the audit phrased them.
Because its author designed both the probes and the fixes, a high post-fix score here is weak evidence of general
robustness. All hotels, prices, phone numbers and policies are samples.
