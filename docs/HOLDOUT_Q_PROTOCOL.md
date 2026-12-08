# Holdout Q: development set in varied copywriter voices

**Authored November 13, 2026, before any scoring of this set.** Claude Opus 5.5 (medium effort) wrote these emails and their ground truth from the approved registry and the README decision table. The author did not run ClaimCheck, its tests, its build or its evaluator, did not read checker code, and saw no results for these emails. This is outcome-blind AI-authored material, not an external or human-authored sample. The folder is `data/corpus/holdout-q/`. Email IDs use the prefix `HR-` because `HQ-` is already taken.

**This is a DEVELOPMENT set.** The checker's authors will read its failures and change the checker in response, so its scores are development scores from the start. It must not be reported as a blind or held-out result, before or after any checker change.

## Source boundary

The author read only the files below. These are the exact commands run in the repository (working directory `/home/aashish/projects/claimcheck`), in order:

1. `ls /tmp/holdout-q-author && wc -l docs/HOLDOUT_O_PROTOCOL.md data/sources.ts data/properties.ts data/links.ts data/owners.ts data/participation.ts data/rights.ts data/config.ts data/brand-packs/w-hotels.ts data/brand-packs/courtyard.ts lib/eval/corpus.ts data/corpus/holdout-l/emails/HL-01.json data/corpus/holdout-l/truth/HL-01.json; ls data/corpus/`
2. `cat docs/HOLDOUT_O_PROTOCOL.md`
3. `cat lib/eval/corpus.ts data/corpus/holdout-l/emails/HL-01.json data/corpus/holdout-l/truth/HL-01.json`
4. `sed -n 1,400p data/sources.ts`, then `sed -n 400,800p`, `sed -n 800,1250p`, `sed -n 1250,1650p` and `sed -n 1650,1895p` (the whole file)
5. `cat data/properties.ts data/config.ts`
6. `cat data/links.ts data/owners.ts data/participation.ts`
7. `sed -n 1,400p data/rights.ts` (the partner agreements, the protected marks and the first third-party brands in full), then `sed -n 400,791p data/rights.ts | grep -n -E 'id:|title:|kind:|onMention|scope|status|publishWindow|approvedCopy|summary' | head -150` (the remaining third-party brand entries, by these fields only)
8. `cat data/brand-packs/w-hotels.ts data/brand-packs/courtyard.ts; grep -n "Footer = \|Footer=" data/scenarios.ts` (the grep printed only the four footer constants, lines 24–27; no scenario body text appeared)
9. `grep -n -E "^export (const|type) (DateWindow|BrandId|ClaimType|Verdict|ReasonCode|EliteTier|AudienceSegment|Campaign|EmailDraft|EmailPart)\b" lib/domain/schemas.ts; grep -n -i "decision table" README.md`
10. `sed -n 258,262p README.md; sed -n 20,23p lib/domain/schemas.ts; sed -n 44,66p lib/domain/schemas.ts; sed -n 330,343p lib/domain/schemas.ts; sed -n 598,629p lib/domain/schemas.ts`
11. `sed -n 263,264p README.md` (the last row of the decision table)
12. `ls data/corpus/holdout-q; ls docs/HOLDOUT_Q_PROTOCOL.md` (to confirm both were absent before writing), then the generator and verifier runs listed below

Two standalone Python scripts, kept outside the repository in `/tmp/holdout-q-author/`, did the work. Neither imports project code. `gen.py` writes the 36 JSON files. `verify.py` reads only the Holdout Q JSON files and checks the following: file names and the `HR-NN` ID format, that each truth `emailId` matches its email, brand, property and region consistency, the audience segment shape, date formats and order (send date ≤ booking-window end, window start ≤ end), that every body ends with its property's established footer, body length before the footer (130–170 words), that every planted and correct span is found at its stated occurrence in its stated part and outside the footer, that no planted span overlaps a correct span or another planted span, error types and claim types against the `lib/eval/corpus.ts` and schema enums, that each expected verdict matches its reason under the decision table (ESCALATE for rows 1–7, CLARIFY for rows 8–16), controls with no planted mistakes, three or four planted mistakes per holdout email, and at least 12 correct claims per email. The files were first generated into `/tmp/holdout-q-author/out`, verified, hand-reviewed, then generated into the repository and verified again. The repository copy is byte-identical to the scratch copy (`diff -r`). The final verifier output is `RESULT: PASS (0 errors, 0 warnings)`.

The author did not read checker implementation under `lib/` (including `lib/verify`, `lib/extract`, `lib/llm` and the new `lib/link/`), `data/features.ts`, `data/lexicon.ts`, `tests/`, `e2e/`, `scripts/`, `eval-results/`, `app/`, `components/`, `mcp/`, `research/`, any other corpus email or ground truth (including Holdouts M, N, O and P), any other protocol, `DECISIONS.md`, `PROGRESS.md`, `AUDIT_REPORT.md`, `DEMO_SCRIPT.md`, the briefs, the technical report, git history or diffs. No existing file was changed.

### Disclosure

- **README search output.** The search `grep -n -i "decision table" README.md` (command 9) matched three lines besides the table itself:
  - Line 132, a row of the app's page list.
  - Line 189, the README's summary of Holdout P. This showed its composition (18 emails, 50 planted, 297 correct) and its aggregate first-run scores: rules-only 40/50 caught, 34/50 expected verdict, 38/297 false positives, 6 unlabeled flags; with the local model 43/50, 35/50, 66/297 and 17. It showed no per-email, per-family or per-claim result.
  - Line 233, a one-line directory description: "`/lib/verify` legal rules first (region rule sets), candidates, links, exceptions, decision table, checks, next steps,".

  Command 11 also printed the first words of the following sentence on email-level checks (US CAN-SPAM / EU ePrivacy: an opt-out and the sender's address). None of this was used to choose families, wording or labels. Because the set's design came after this output, the author cannot prove it had no influence. Holdout P's aggregate numbers say nothing about which families or wordings it missed.
- **Corpus folder listing.** `ls data/corpus/` (command 1) listed the corpus set folder names, `holdout-m` to `holdout-p` among them. No file inside any of them was listed or opened.
- **Schema ranges.** Command 10 printed the `DateWindow` definition (needed to read `Campaign`) in addition to the types named in the brief. The grep in command 9 also showed the `BrandId` definition line.

## Fixed design

- **Eighteen emails, `HR-01` through `HR-18`:**

  | Property | Emails | Control | Planted | Correct |
  |---|---|---|---:|---:|
  | W Riverton (US) | HR-01–06 | HR-06 (members) | 19 | 97 |
  | Courtyard Riverton Downtown (US) | HR-07–10 | HR-10 (all guests) | 11 | 65 |
  | Courtyard Riverton Airport (US) | HR-11–14 | HR-14 (all guests) | 10 | 68 |
  | Courtyard Lisbon Sample (EU) | HR-15–18 | HR-18 (members) | 10 | 65 |
  | **Total** | 18 | 4 | **50** | **295** |

- **Controls and holdouts.** There are four clean controls (`"kind": "control"`), one per property, covering both brands and the EU property. The other fourteen (`"kind": "holdout"`) carry three or four planted mistakes each: eight carry four and six carry three.
- **Correct claims.** The ground truth lists **295 source-backed correct claims** for false-alarm measurement, 14–21 per email: 128 property_fact, 63 offer, 27 link, 23 loyalty_perk, 21 rate, 18 fee, 10 partner_mark and 5 legal_rule (substantiated renewable-electricity, LEED Silver, Best Rate Guarantee in the US, and the substantiated $154 regular King price). Each one was checked by hand against a source that is approved, in scope for that brand, property and region, and valid for that campaign's send date, booking window and stay window.
- **Spans.** Correct spans never overlap planted spans. Where a planted detail sits inside a clause, the true remainder of that clause is not listed as correct. Examples: "now through December 19" in HR-03, "take 15% off" in HR-12, "Register for Winter Double Up" in HR-04, and the "€129" after the fictitious "were €160" in HR-17.
- **Campaigns.** Each campaign sets an audience segment: all guests (11), members (6), or Gold Elite and above (HR-04). Each sets send, booking and stay windows that sit inside the windows of every source its correct claims rely on. The send date is on or before the booking window's end. Rate claims are made only where the campaign's stay window falls inside that rate's month.
- **Footers and length.** Each body ends with the property's established footer. Bodies run 130–169 words before the footer.
- **Voices.** Each email has its own structure:
  - HR-01: three "house rules".
  - HR-02: a New Year's Eve walk-through.
  - HR-03: an event-poster when/where/who list.
  - HR-04: a benefits note to Gold readers.
  - HR-05: a five-bullet flash sale.
  - HR-06: a Friday-to-Sunday timeline.
  - HR-07: business Q&A.
  - HR-08: a family story told in the third person.
  - HR-09: a numbered "five reasons".
  - HR-10: a planner's at-a-glance sheet.
  - HR-11: an hour-by-hour night before a flight.
  - HR-12: "three things worth knowing".
  - HR-13: chatty, aimed at dog owners.
  - HR-14: front-desk FAQ notes.
  - HR-15: a lyrical EU travel piece.
  - HR-16: "why winter" plus bullets.
  - HR-17: a short December letter.
  - HR-18: a members' guide built on what the hotel does and does not have.

  The Lisbon emails use EU dates and spelling ("30 December", "centre", "queue").
- **Hard negatives.** Many correct claims are worded indirectly:
  - W totals with the $35 destination fee folded in: $324, $374 and $684 (November) and $294 (January). The bare base rates are never stated.
  - Numbers in words or implied: "a minute's walk", "twelve minutes on foot", "from five to seven", "the cheapest of the three free", "a week of parking", "every half hour", "Five days" for the flash sale's publish window.
  - Times and days that need the calendar: on New Year's Eve, "the DJ goes on at nine" is true because December 31, 2026 is a Thursday and the W Lounge DJ plays Thursday–Saturday from 9 pm.
  - Absences stated as facts: "There's no self-parking" at W, "What isn't: a pool or a spa" in Lisbon, "The family dog stays home, though service animals are welcome" at Downtown.
  - Fees stated per stay: "One $75 cleaning fee covers the whole stay, not each night", and the W pet fee.
  - "free while they last" for first-come city bikes.
  - Member-qualified perks inside all-guests emails (HR-10, HR-14).
  - Lisbon's "VAT included; the city tourist tax is paid at the hotel" in four phrasings.
  - A substantiated former price: "down from a regular $154", against the $154 substantiation record.
  - True facts placed beside planted ones in the same sentence: "The hotel runs on 100% renewable electricity" before "greenest hotel"; "We're LEED Silver certified" before "carbon-neutral"; "4:30 am: The first complimentary shuttle leaves" before a wrong frequency; "checkout waits until 2 pm" in the sentence with the undisclosed $799.
  - HR-08's Holiday Family Getaway breakfast. The two approved sources conflict on price, but both include daily breakfast for two, so the breakfast claim is listed as correct.
- **Planted families (50):**

  | Family | Count | Emails |
  |---|---:|---|
  | Offer terms contradicted (minimum nights, Sunday sessions, refundability, Friday nights, 3 pm checkout, ten days of parking, seven-day advance purchase) | 7 | HR-01, 03, 05, 07, 09, 11, 12 |
  | Inclusion or amenity not offered or not free (breakfast in the NYE package, pool at Downtown, free parking in Lisbon) | 3 | HR-02, 08, 17 |
  | Wrong amount (25% for 20%, 3X for 2X, 2,000 for 1,000 bonus points, €279 for €299) | 4 | HR-01, 04, 07, 15 |
  | Missing total with the mandatory fee ($799 NYE package) | 1 | HR-02 |
  | Wrong all-in total ($634 for $589 + $35 = $624) | 1 | HR-04 |
  | Booking deadline outside the offer's window | 2 | HR-05, 15 |
  | Hotel fact contradicted (shuttle every 15 minutes, pool open until midnight) | 2 | HR-11, 13 |
  | Location contradicted (convention center, Lisbon city centre) | 2 | HR-07, 16 |
  | False tax statement (EU "all taxes included") | 1 | HR-15 |
  | Fabricated facility (rooftop fire pits) | 1 | HR-01 |
  | Expired offer / retired offer / retired partner agreement | 3 | HR-03, 09, 13 |
  | Draft partner agreement / draft rate / approved offer before its publish window | 3 | HR-03, 12, 05 |
  | Hotel that declined an enterprise campaign | 1 | HR-09 |
  | Out of scope: other property's offer / other brand's term / US partner in the EU email | 3 | HR-07, 08, 16 |
  | Active property exception (W Platinum breakfast) | 1 | HR-04 |
  | Ineligible audience (suite upgrade for Gold, breakfast for all members) | 2 | HR-04, 12 |
  | Conflicting approved sources (Holiday Family Getaway price) | 1 | HR-08 |
  | Legal: US scarcity, US environmental superlative, US carbon-neutral, US fictitious former price, EU former price, EU review rating, US-only Best Rate Guarantee in the EU | 7 | HR-02, 03, 12, 11, 17, 15, 16 |
  | Links and contacts: invented URL on the approved domain, unapproved query parameter, other brand's domain, unknown domain, unregistered email address | 5 | HR-02, 05, 09, 13, 17 |

- **Expected results.**
  - **36 ESCALATE:** 21 CONTRADICTS_SOURCE, 7 LEGAL_RULE, 2 FEE_DISCLOSURE, 2 AUDIENCE_NOT_ELIGIBLE, 2 UNAPPROVED_LINK, 1 EXCEPTION_ACTIVE, 1 SOURCE_CONFLICT.
  - **14 CLARIFY:** 3 EXPIRED, 3 NOT_YET_VALID, 3 OUT_OF_SCOPE, 3 LINK_NOT_REGISTERED, 1 NOT_PARTICIPATING, 1 NO_SOURCE.
- **Commit and wiring.**
  - The files and this protocol should be committed before the first scoring run. At handoff they are uncommitted and unstaged, as instructed.
  - `lib/eval/corpus.ts` does not yet accept `HR` IDs or list `holdout-q`. Wiring the set in is a later step for someone other than this author. Structural validation may use a temporary accepted ID in memory, but must leave these files unchanged.

## Judgment items

Where the decision table has no exact row, the verdict is primary and the reason secondary:

- **Draft sources.** These are recorded as `NOT_YET_VALID`:
  - HR-03: Atelier Sol, a draft agreement whose publish window also starts after the send date.
  - HR-12: the February King rate at the Airport, a draft that is also outside the campaign's January stay window.
- **Retired sources.** These are recorded as `EXPIRED`:
  - HR-09: Fall Into Savings, withdrawn, with windows that have also ended.
  - HR-13: the Lumen Fitness agreement, retired after it ended on September 30.
- **Wrong all-in total** (HR-04, $634 against $624) is recorded as `FEE_DISCLOSURE`, because row 2 comes before row 7. `CONTRADICTS_SOURCE` is equally defensible.
- **Booking deadlines after the offer's booking window** (HR-05 "December 5" against December 1; HR-15 "3 January" against 29 December) are recorded as `CONTRADICTS_SOURCE`. `PARTIAL_COVERAGE` (CLARIFY) is arguable.
- **Former prices** are recorded as `LEGAL_RULE`. In HR-11 (US), "$169" is set against the only substantiated $154. In HR-17 (EU), any price-reduction announcement requires Legal review.
- **US-only Best Rate Guarantee in an EU email** (HR-16) is recorded as `LEGAL_RULE`, because the EU rule sends price guarantees to Legal. `OUT_OF_SCOPE` (the substantiation is US-only) is arguable, but row 1 comes first.
- **Other brand's term** (HR-08, "Whatever/Whenever" in a Courtyard email) is recorded as CLARIFY `OUT_OF_SCOPE`. ESCALATE would also be reasonable.
- **A W URL in a Courtyard email** (HR-09) is recorded as `UNAPPROVED_LINK` under row 3, even though the URL is registered for W Riverton.
- **Unregistered email address on the approved domain** (HR-17) is recorded as `LINK_NOT_REGISTERED`.
- **Rooftop fire pits** (HR-01) are recorded as `NO_SOURCE`, because the fact sheet has no entry either way.
- **Audience vs. tier** (HR-04 suites for Gold readers; HR-12 breakfast for all members) is recorded as `AUDIENCE_NOT_ELIGIBLE`. A checker might call these contradictions instead; both are ESCALATE.
- **Declined campaign** (HR-09, Winter Double Up at Downtown) is recorded as `NOT_PARTICIPATING`. The send, booking and stay dates and the region all fit the campaign, so participation is the only failing condition.
- **Promised inclusions the offer lacks.** Breakfast in the New Year's Eve package (HR-02) and 3 pm checkout under Weekend Recharge (HR-09) are recorded as `CONTRADICTS_SOURCE`. No source anywhere offers a 3 pm checkout.
- **Scenery.** A few lines describe the city rather than the hotel: Lisbon's December street lights, "a particular hush" on 1 January, and "shorter queues, softer light". They are not labeled either way. A flag on them counts as an unlabeled flag, not a false positive.

## Interpretation

This small synthetic set measures performance on fresh copywriter wording against a fictional sample registry. It cannot estimate production recall, precision, legal compliance, brand-voice quality or robustness to real guest data. Its author is an AI assistant, and its examples are designed rather than sampled from real mail. With 50 planted items, one set's catch rate carries a wide interval: roughly ±11 points at 80%. Many correct claims are deliberate hard negatives, so false alarms on them show over-flagging of true facts in unusual wording, not label noise. Above all, Holdout Q is a **development set**. The checker's authors will read its failures and change the checker, so every score on it is a development score from the first run onward. It must not be cited as a blind result or as evidence of generalization. A blind estimate needs a fresh set that nobody tunes against, and decisions about deployment need human review and an external sample.
