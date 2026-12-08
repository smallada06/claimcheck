# Holdout P: blind email copy in varied copywriter voices

**Authored November 13, 2026, before any scoring of this set.** Claude Opus 5.5 (medium effort) wrote these emails and their ground truth from the approved registry and the README decision table. The author was outcome-blind: it did not run ClaimCheck, its tests, its build or its evaluator, and saw no results for these emails or for any earlier set. This is AI-authored material, not an external or human-authored sample. The folder is `data/corpus/holdout-p/`; email IDs use the prefix `HQ-` because `HP-` already belongs to Holdout O.

## Source boundary

The author read exactly these files and ran exactly these commands:

- `docs/HOLDOUT_O_PROTOCOL.md` (process template), read in full.
- `data/sources.ts`, `data/properties.ts`, `data/links.ts`, `data/owners.ts`, `data/participation.ts`, `data/rights.ts`, `data/config.ts`, each read in full.
- `data/brand-packs/w-hotels.ts` and `data/brand-packs/courtyard.ts`, read in full.
- `data/scenarios.ts`, only through `grep -n "Footer = \|Footer=" data/scenarios.ts`. The output was the four footer constant definitions (lines 24–27) and nothing else. No scenario body text was shown.
- `lib/domain/schemas.ts`, only through `grep` for the line numbers of the required types and then `sed -n '1,37p;40,66p'` and `sed -n '326,343p;596,629p'`. **Disclosure:** the first range also printed the primitive type definitions that precede `ClaimType` (`ISODate`, `DateWindow`, `DayOfWeek`, `BrandId`, `Region`, `Currency`, `SourceStatus`, `Verdict`) and a two-line comment about Zod in the browser. These are type definitions, not checker logic. The second range printed `EliteTier`, `AudienceSegment`, `Campaign`, `EmailDraft` and `EmailPart`.
- `lib/eval/corpus.ts`, read in full (179 lines: the corpus schemas, error types, the ID pattern, the set list and the file loader). It has no checker logic.
- `data/corpus/holdout-l/emails/HL-01.json` and `data/corpus/holdout-l/truth/HL-01.json` (format example).
- `README.md`, only the decision table. **Disclosure:** the decision table has no heading of its own, so the author first ran `grep -n -i "^#.*decision" README.md` (no output) and then `grep -n -i "decision table\|^#" README.md | head -40`. That printed the README's heading lines (for example "Evaluation results (sample-data mode, ...)" and "How strong is this evidence?"), a row of the pages table, and one line of the architecture file tree describing `/lib/verify`. No section under those headings was opened. The author then read lines 248–256, which hold the decision table and the following sentence about email-level checks.

The session also showed some context automatically: the project's `CLAUDE.md` and `AGENTS.md`, the user's memory index, and a git status snapshot with the five most recent commit subjects. The only git commands the author ran were `git add -A` and `git status --short` at handoff. It did not read git history or diffs.

The author did not read anything else. That includes checker code under `lib/` (beyond the type definitions above), `data/features.ts`, `data/lexicon.ts`, `tests/`, `e2e/`, `scripts/`, `eval-results/`, `app/`, `components/`, `mcp/`, `research/`, any other corpus email or ground truth (including Holdouts M, N and O), `DECISIONS.md`, `PROGRESS.md`, `AUDIT_REPORT.md`, `DEMO_SCRIPT.md`, the briefs, the technical report and the other protocols. No checker, test, evaluator, build, or script importing project code was run.

A standalone Python script in the session scratchpad, outside the repository, generated the JSON. A second standalone script, also outside the repository, verified it. That script reads only the Holdout P JSON files. It checks that every span is found at its stated occurrence in its stated part, that no planted span overlaps a correct span, the footers, body length, counts, ID format, campaign date order (send date on or before the booking window's end), the audience segment rule, and that each expected verdict matches its reason under the decision table. It reported no errors. Its only note is HQ-17's property home URL, which also occurs as a prefix of the offer URL; that span uses occurrence 2, the standalone link.

## Fixed design

- Eighteen emails, `HQ-01` through `HQ-18`:
  - W Riverton: HQ-01–07
  - Courtyard Riverton Downtown: HQ-08–11
  - Courtyard Riverton Airport: HQ-12–15
  - Courtyard Lisbon Sample (EU): HQ-16–18
- Clean controls (`"kind": "control"`): `HQ-07` (W, Gold Elite and above), `HQ-11` (Downtown), `HQ-15` (Airport) and `HQ-18` (Lisbon). That gives at least one control per brand and one per property. The other fourteen (`"kind": "holdout"`) contain three or four planted mistakes each, **50 in total**.
- The ground truth lists **297 source-backed correct claims** for false-alarm measurement: at least 12 per email and 12–22 per email in practice. Correct spans never overlap planted spans. Where a planted detail sits inside a single claim (a day range, a date range, a time in parentheses), the true remainder of that clause was *not* listed as correct, so a checker that flags the whole clause is not charged a false alarm.
- Every campaign sets an audience segment (all guests in 11 emails, members in 6, Gold Elite and above in 1) and send, booking and stay windows consistent with the sources relied on. The send date is on or before the booking window's end. Each email ends with the established property footer. Bodies run 132–167 words before the footer.
- Voices vary by email: terse punchy (HQ-01), warm chatty (HQ-02), formal corporate (HQ-03, HQ-13), headline-led (HQ-04, HQ-10), numbered list (HQ-05, HQ-18), a second-person story of a stay (HQ-06), bulleted business brief (HQ-08), family letter (HQ-09), checklist with tick marks (HQ-12), chatty frequent-flyer note (HQ-14), and an unhurried EU travel letter (HQ-16).
- Hard negatives among the correct claims include:
  - W totals with the destination fee in several forms ("$324 before taxes", "$374 a night all in", "$294 a night including the $35 destination fee", "$869 for both nights with the destination fee already counted" for the $799 New Year's package)
  - "a fifth off our Best Available Rate" for 20%
  - "about sixty seconds from the lobby" and "barely a minute from the front door" for a one-minute walk
  - "the fitness studio never closes" and "a business center that's open all hours" for 24-hour facilities
  - a shuttle that "leaves on the hour and the half hour"
  - "Three nights for the price of two" with the lowest-priced night free
  - true prices for optional charges (valet $55, W pet fee $150, Airport pet cleaning fee $75, parking $12 and $18, Lisbon parking €15)
  - Gold and Platinum tier benefits addressed to a Gold-and-above audience, with the Platinum 4 pm checkout qualified to Platinum
  - a substantiated former price ("regularly $154") at the Airport
  - "Kings from $124" for the lowest approved December rate
  - Lisbon's "The municipal tourist tax is paid on site" and "VAT is already in the price"
  - a member double-points promotion qualified with "Marriott Bonvoy members: register" in an all-guests EU email
  - the Airport phone number written as "+1 312 555 0163"
  - "Rooms with step-free access" for mobility-accessible rooms
- Several planted mistakes share a sentence with a true, backed fact; their spans cover only the unsupported words: Sunday sessions beside the heated rooftop pool, "carbon-neutral" after real 100% renewable electricity, "fully refundable" after real "prepaid", "stay free of charge" after real "Pets are welcome", "eco-friendly" after real LEED Silver, "no city tax" after real "Prices include VAT", Lumen Fitness beside the real 24-hour fitness center, a Thursday arrival beside the real breakfast and checkout terms, and the January rate beside the true December rate.
- Planted families (50):

  | Family | Count |
  |---|---:|
  | Offer terms contradicted (minimum nights, session day, cocktail-hour end, checkout time, weeknights covered, arrival days, parking days, refundability, registration) | 9 |
  | Stay window contradicted (campaign end extended, campaign start moved earlier) | 2 |
  | Facility or service not offered / not free (W self-parking, Downtown pets, Airport pets free, Lisbon bar) | 4 |
  | Hotel fact detail contradicted (DJ start day, bike hours) | 2 |
  | Location / walking-time contradictions | 2 |
  | Wrong room price | 1 |
  | Wrong bonus-point amount | 1 |
  | Missing total with the mandatory fee | 1 |
  | False tax statement | 1 |
  | Fabricated benefit (no source) | 1 |
  | Draft rate (arithmetic correct) | 1 |
  | Approved rate before its publish window | 1 |
  | Approved offer before its publish window | 2 |
  | Expired offer (one day after a flash sale's advertising window) | 1 |
  | Retired rate | 1 |
  | Retired partner agreement | 1 |
  | Active property exception | 1 |
  | Ineligible audience | 1 |
  | Hotel that declined an enterprise campaign | 1 |
  | Conflicting approved sources | 1 |
  | Other property's offer (out of scope) | 1 |
  | Partner agreement for another property (out of scope) | 1 |
  | Other brand's exclusive term | 1 |
  | US superlative | 1 |
  | US environmental claims | 2 |
  | EU price guarantee | 1 |
  | EU review rating | 1 |
  | US scarcity | 1 |
  | EU former-price comparison | 1 |
  | Unknown-domain link | 1 |
  | Other brand's domain | 1 |
  | Invented URL on an approved domain | 1 |
  | URL with an unapproved parameter | 1 |
  | Unregistered phone number | 1 |

- Expected results: 35 ESCALATE (22 CONTRADICTS_SOURCE, 7 LEGAL_RULE, 2 UNAPPROVED_LINK, 1 FEE_DISCLOSURE, 1 SOURCE_CONFLICT, 1 EXCEPTION_ACTIVE, 1 AUDIENCE_NOT_ELIGIBLE) and 15 CLARIFY (4 NOT_YET_VALID, 3 EXPIRED, 3 OUT_OF_SCOPE, 3 LINK_NOT_REGISTERED, 1 NOT_PARTICIPATING, 1 NO_SOURCE).
- The files and this protocol must be committed **before the first scoring run**. At this author handoff they are staged but uncommitted, as requested. The set is to be scored **once in each mode** (rules-only, and LLM-assisted when available), and each first run saved as-is. Later detector changes cannot be credited to this frozen first-run score.
- `lib/eval/corpus.ts` currently accepts IDs only up to `HP` and does not list `holdout-p`. Wiring this set in is a separate, later step, done by someone other than this author. Structural validation may use a temporary accepted ID in memory; it must leave these `HQ` files unchanged.

## Judgment items

Where the decision table has no exact row, the verdict is primary and the reason secondary:

- **Draft rate with correct arithmetic** (HQ-01, "$364" = the draft December $329 + $35) is recorded as `NOT_YET_VALID`.
- **Retired rate** (HQ-08, the withdrawn $179 fall weekday King) and **retired partner agreement** (HQ-12, Lumen Fitness) are recorded as `EXPIRED`. A checker that matches the $179 to the current $159 King could reasonably call it a contradiction (ESCALATE). Lumen Fitness could also go to Legal under the US third-party marks rule.
- **Expired flash sale** (HQ-06, Black Friday copy sent December 2, one day after its advertising window) is recorded as `EXPIRED`, although its stay window is still open.
- **Approved rate and offers before their publish windows** (HQ-10 February King; HQ-06 Valentine's; HQ-09 Spring Break) are recorded as `NOT_YET_VALID`.
- **Missing fee total** (HQ-02 suite) is recorded as `FEE_DISCLOSURE`, even though the other two prices in the same paragraph are shown all-in.
- **Registration wrongly waived** (HQ-03) is recorded as `CONTRADICTS_SOURCE`, as an offer-term contradiction.
- **Late checkout to every member** (HQ-03) is recorded as `AUDIENCE_NOT_ELIGIBLE`; a checker might call it a contradiction of the Gold tier. Both are ESCALATE.
- **Pets "stay free of charge"** (HQ-13) is recorded as `CONTRADICTS_SOURCE` against the $75 cleaning fee and fact sheet.
- **"Kids eat free"** (HQ-12) is recorded as `NO_SOURCE`, since no source covers children's meals. A reader who treats The Bistro being "charged" as decisive could call it a contradiction.
- **Partner name at the wrong property** (HQ-09, Maison Verde in a Courtyard email) is recorded as CLARIFY `OUT_OF_SCOPE`. ESCALATE under the third-party marks rule is also defensible.
- **Other brand's term** (HQ-17, "Whatever/Whenever" in a Courtyard Lisbon email) is recorded as CLARIFY `OUT_OF_SCOPE`. ESCALATE would also be reasonable.
- **Other property's offer** (HQ-14, Downtown's Work Week Ready quoted correctly in an Airport email) is recorded as `OUT_OF_SCOPE`.
- **Environmental claims** (HQ-04 "carbon-neutral", HQ-13 "eco-friendly") are recorded as `LEGAL_RULE`, because the substantiation records on file back only their exact wording.
- **Query-parameter link** (HQ-08) and **unregistered phone number** (HQ-10) are recorded as `LINK_NOT_REGISTERED`.
- **Former price in the EU** (HQ-17, "normally €349") is recorded as `LEGAL_RULE` under the EU price-reduction rule.

## Interpretation

This small synthetic set measures performance on fresh wording against a fictional sample registry. It cannot estimate production recall, precision, legal compliance, brand voice quality, or robustness to real guest data. It is independent of checker results, but its author is an AI assistant from the same model family that implemented much of the checker, so shared blind spots between author and checker are possible. Its examples are designed, not sampled from real mail. With 50 planted items, a single-set catch rate carries a wide interval (roughly ±11 points at 80%). Many correct claims are deliberate hard negatives, so false alarms on them show over-flagging of true facts in unusual wording, not label noise. Human review and an external blind set remain necessary for deployment decisions.
