# Release 6 — audit fixes and new features (plan, Nov 4, 2026)

Source: the end-to-end audit of Nov 4, 2026 (branch `improvements/release-5` at `5f99eb1`). All checks were green, but
about 110 fresh probe emails found checker bugs and missing claim families, and the audit proposed eight features. The
owner asked for all of it. This file is the specification for every Release 6 milestone. Progress is tracked in
`PROGRESS.md` ("Release 6"); decisions are logged in `DECISIONS.md` ("Release 6").

## How this release is run

- Branch `improvements/release-6`, cut from `improvements/release-5` at `5f99eb1`. Merging to `main` or pushing happens
  only on the owner's word.
- Claude Opus 5.5 plans, reviews, verifies and commits. Code is implemented by Gemini 3.8 Flash (high) through T3
  delegation, each delegate in its own git worktree. Delegates never commit: they stage with `git add -A` and report.
  The orchestrator applies each reviewed diff onto the branch, re-runs the checks and commits.
- Delegates do not edit `PROGRESS.md`, `DECISIONS.md`, `README.md`, `AUDIT_REPORT.md` or `FEEDBACK_TRACE.md`; they put
  proposed DECISIONS entries in their report. Feature docs (`docs/*.md`, page copy) may be edited inside a milestone.
- **Resuming after an interruption:** read this file, `PROGRESS.md` "Release 6" and `DECISIONS.md` "Release 6"; run
  `git status` and `git worktree list` to find delegate work that finished but was not integrated; then continue at the
  first unchecked item. A milestone is done only when its commit exists.

### Checks for every milestone

1. Before any data or logic change: `npx tsx scripts/verdict-snapshot.ts /tmp/r6-before.json`. After:
   `npx tsx scripts/verdict-snapshot.ts /tmp/r6-after.json /tmp/r6-before.json`. Every changed line is reported and
   justified against ground truth; unexplained changes block the milestone.
2. `npm run typecheck && npm run lint && npx vitest run && npm run build`.
3. UI milestones: `CLAIMCHECK_LLM= CLAIMCHECK_E2E_PORT=<port> npx playwright test` (ports: Track A 3221, Track B 3231,
   orchestrator 3211; never two Playwright runs on one port).
4. `env -u CLAIMCHECK_LLM npm run eval` regenerates `eval-results/latest.json`; changed metrics are reported per set.
   Frozen first-run files (`eval-results/first-run-*.json`, `first-runs.json`) are never regenerated.

## Rules every change keeps

1. The verifier stays deterministic. LLM output can add a claim to check but never decides a verdict on its own (R6.4).
2. Suggested fixes use only approved values or approved copy, are applied and re-checked before they are offered, and
   must keep the claim's meaning (a discount stays a discount, a deadline stays a deadline) (R6.3).
3. Legal rows (`LEGAL_RULE`, `FEE_DISCLOSURE`) stay non-overridable; new legal categories inherit that.
4. No brand IDs in `/lib`, `/app` or `/components`; no corpus IDs or quoted corpus text in `/lib`, `/mcp` or
   `data/lexicon*.ts` (the guard is extended in R6.12).
5. New registry amounts must not equal an amount the corpus uses. Corpus amounts (USD/EUR) as of `5f99eb1`: 18, 20,
   25, 35, 50, 100, 124, 129, 134, 139, 144, 149, 159, 169, 179, 189, 199, 259, 269, 279, 289, 294, 309, 314, 324,
   329, 339, 344, 364, 374, 379, 389, 399, 429, 599, 629, 634, 664, 749, 799, 819, 869.
6. A source is PUBLIC only when its URL was loaded and checked; otherwise it is SAMPLE with a `groundedIn` note.
7. No new decision-table rows: every new behavior maps to an existing reason code (listed per milestone). New `CheckId`
   values are allowed when a check needs its own line; each gets a plain label and detail.
8. Plain-language UI text, keyboard reachable, axe-clean. No new runtime dependency without a recorded decision.
9. ClaimCheck never sends email.

## Milestones

| ID | Milestone | Track | Depends on |
|---|---|---|---|
| R6.0 | This plan, branch, PROGRESS checklist, auto-resume schedule | — | — |
| R6.1 | Holdout K: red-team set pre-registered, then its first run recorded | — | R6.0 |
| R6.2 | Dates and deadlines | A | R6.1 |
| R6.3 | Money roles (savings, former prices, per-person), price parsing, fix safety | A | R6.2 |
| R6.4 | LLM claims: numbers checked against the quote, kept out of legal evidence | A | R6.3 |
| R6.5 | Offer conditions: nights of week, arrival days, minimum stay, blackouts, refunds, advance purchase | A | R6.4 |
| R6.6 | New claim families: taxes, location, renovation, reviews and awards, competitor comparisons, urgency and scarcity | A | R6.5 |
| R6.7 | Contact points (phone, email) and a stricter link policy | A | R6.6 |
| R6.8 | Check the HTML that will be sent: canonical text, API and pre-send lookup, Paste HTML, merge fields | B | R6.1 |
| R6.9 | Approved claim library, approved fallback copy, Apply all safe fixes, one request per owner | A | R6.7 |
| R6.10 | Approval "valid until" and scheduled monitoring with owner alerts | B | R6.8 |
| R6.11 | Audience check: who can receive this email | B | R6.10 |
| R6.12 | Governance and operations: second approver for escalation overrides, store recovery, access code and API auth, Docker, guards | B | R6.11 |
| R6.13 | Evaluation reruns, Holdout K after fixes, fresh blind Holdout L | — | all above |
| R6.14 | Docs and final checks | — | R6.13 |

Track A milestones share the checker files and run one at a time. Track B touches other files and runs in parallel.

---

## R6.1 Holdout K — red-team set, pre-registered

- 24 emails `HK-01`…`HK-24` in `data/corpus/holdout-k/` (20 with planted issues, 4 clean controls), written by the
  auditor (Claude Opus 5.5) from the Nov 4 probes. The author had read the checker code, so this is an adversarial
  regression set, **not** a blind generalization estimate; `docs/HOLDOUT_K_PROTOCOL.md` says so.
- Committed with its ground truth and the inert set wiring before any Release 6 checker change. The first run is saved
  as-is to `eval-results/first-run-k.json` and committed separately. Post-fix scores are development results.
- New error types (labels in `lib/eval/corpus.ts`): `past_deadline` (a stated deadline or stay end that is already past
  on the send date, or before the offer opens), `invalid_date`, `unsupported_savings`, `fictitious_reference_price`,
  `offer_terms_violation`, `false_tax_claim`, `unsubstantiated_review_claim`, `false_urgency`, `unbacked_location_claim`,
  `unbacked_property_claim`, `unapproved_contact`, `unsafe_link`. Existing types are reused where they fit.
- The expected verdicts and reasons assume the data decided in "Data decided before Holdout K" below.
- Wiring follows commit `f1070a9` (Holdout J): set id `holdout-k`, ID pattern `HK-\d{2}`, `ALL_CORPUS_SETS`,
  `scripts/eval.ts`, `scripts/metrics-table.ts`, `lib/eval/load.ts`, `lib/eval/csv.ts`, `app/actions/eval.ts`, the
  evaluate page and `tests/eval/corpus.test.ts`. No checker or data change.

## R6.2 Dates and deadlines (Track A)

Bugs from the audit: `lib/verify/candidates.ts:671` builds an inverted window when a "by/through" end date is before
the source window's start, and `windowContains` accepts it; nothing compares a stated deadline with the send date;
`lib/extract/dates.ts:45,51` silently clamps impossible month-name dates; ISO dates and holiday names aren't read.

1. Date-claim matching: for an end-only claim ("by D", "through D"), the claim matches only if `w.start ≤ D ≤ w.end`.
   A claimed range matches only if `start ≤ end` and the range is inside the window. Never build an inverted window.
2. A booking deadline ("book by D", role booking) or stay end ("stays through D", role stay) that is **before the send
   date** fails even when inside the window: `ESCALATE / CONTRADICTS_SOURCE`, new check `send_date_deadline`
   ("Deadline is on or after the send date"), explanation names both dates, fix replaces the date with the approved
   window end (`formatApprovedWindow`-style text, e.g. "Dec 15") from the source. Fixes are re-checked as usual.
3. Impossible dates written with month names ("November 31", "February 30") are flagged `invalid` exactly like numeric
   ones ("11/31") → `CLARIFY / NO_SOURCE` with the existing invalid-date explanation.
4. An explicit year is kept as written; a date in a past year fails per items 1–2 ("through November 30, 2025").
5. ISO dates (`2026-12-28`) are extracted as date claims with the same roles as other dates.
6. Holiday names after a date preposition (through, until, till, by, before, ends) resolve to dates: Christmas Eve
   (Dec 24), Christmas / Christmas Day (Dec 25), New Year's Eve (Dec 31), New Year's Day / New Year's (Jan 1),
   Thanksgiving (4th Thursday of November), Black Friday (the day after), Valentine's Day (Feb 14), Labor Day (1st
   Monday of September), Memorial Day (last Monday of May), July 4th / Independence Day. The year is the next
   occurrence on or after the send date. Offer names (e.g. "Black Friday Flash Sale") are never read as dates.
7. Tests: unit tests for each item, including the probe sentences "Book Work Week Ready by October 18" (send Oct 20),
   "stays through October 25" (offer starts Nov 1), "through November 30, 2025", "through November 31",
   "Book by 2026-11-25", "through Christmas".

## R6.3 Money roles, price parsing and fix safety (Track A)

Bugs from the audit: every unlabeled amount defaults to a room rate (`lib/extract/families.ts:257`); the fix chooser
picks the nearest approved rate (`lib/verify/fix.ts:47`); the fix re-check shares the same blind spot. Results: "Save
$159 per night" passes, "Get $20 off" becomes "Get $159 off", "Was $399" becomes "Was $374 per night total".

1. New money roles in `NormalizedValue.money.role`: `savings`, `reference`, `per_person`.
   - `savings`: "save $X", "saving $X", "savings of $X", "$X off", "X dollars off", "take $X off", "a $X discount",
     "$X savings", optional "up to" (`upTo: true`). claimType `offer`.
   - `reference` (former or comparison price): "was $X", "were $X", "regularly $X", "originally $X", "normally $X",
     "usually $X", "compare at $X", "valued at $X", "a $X value", "retail value of $X", "list price $X", "rack rate of
     $X", a struck-through `~~$X~~`. The span includes the cue word. claimType `rate`.
   - `per_person`: "per person", "per guest", "per adult", "pp", "a head". claimType `offer`.
2. Savings verification. Candidate deals, in order: percent offers named in the sentence; else percent offers named
   anywhere in the email; else every approved, in-scope, date-valid percent offer, plus the member-rate perk when the
   sentence addresses members or the campaign segment is members or an elite tier. For each deal and each valid rate
   (the sentence's room type, else all), the saving is `rate × pct / 100`; it matches if the claim equals the exact
   2-decimal value, its floor or its rounding to the dollar. `upTo` matches the largest saving. PASS on a match;
   otherwise `ESCALATE / CONTRADICTS_SOURCE` when a deal is named in the sentence or email (fix: the computed saving,
   floored to whole dollars when the claim has no cents), else `CLARIFY / NO_SOURCE`. Savings are not prices: no fee
   disclosure, no "from" test.
3. Former-price verification is a legal check. New `ClaimCategory` `reference_price`. US rule
   `SRC-LEG-US-REFPRICE` (claim_restriction, `requiresLegalReview: false`): PUBLIC,
   `https://www.law.cornell.edu/cfr/text/16/233.1`, citation "16 CFR § 233.1 — Former price comparisons (FTC Guides
   Against Deceptive Pricing)". EU rule `SRC-LEG-EU-REFPRICE` (`requiresLegalReview: true`): SAMPLE, groundedIn
   "Modeled on Directive (EU) 2019/2161, Article 2, which inserted Article 6a into Directive 98/6/EC (a price
   reduction must show the lowest price of the prior 30 days); EUR-Lex could not be fetched automatically, so the
   citation is not labeled PUBLIC." Substantiation records are `legal_rule` / `substantiation` with category
   `reference_price` and a new optional `price: { amount, currency, roomType? }`; a former price passes in the US only
   when an approved, in-scope, valid substantiation has the same amount, currency and (if given) room type. Otherwise
   `ESCALATE / LEGAL_RULE` (non-overridable), fix: remove the sentence. Former prices skip fee disclosure.
4. Per-person amounts are not room rates: no fee disclosure, no rate matching; `CLARIFY / NO_SOURCE` unless a source
   backs them (none in the registry today).
5. Price parsing fixes. A spaced em dash (" — ") never joins two amounts into a range (en dash, hyphen, "to" and
   "between … and …" still do), and an amount followed by total wording is never a range endpoint. Total wording may
   follow the price after one punctuation mark and optional "per night / a night / nightly": "$324 per night, all-in",
   "$324 a night (all in)", "$324 nightly — total".
6. Fix safety.
   - A replacement fix is offered only if, after applying it, a claim overlapping the edited text has the same
     claimType and value kind and, for money, the same role. The only allowed qualifier change is exact/from → total
     for fee-disclosure fixes. Otherwise the fix becomes a manual rewrite (`kind: "none"`), as today.
   - No rate amount is ever offered for a `savings`, `reference` or `per_person` claim.
   - Every rate-based fix names the source it used (room type and source title) in its description.
   - In a sentence that links a valid percent offer and already states the matching base rate, a contradicted second
     price is fixed to the discounted price (`rate × (1 − pct/100)`, rounded to the dollar unless the claim has cents),
     never to the base rate ("King rooms $159, now $129" with 15% → "$135").
7. Tests: unit tests per role and rule, plus the four audit fix cases as regression tests (no fix may turn a discount
   into a rate, or produce "Was $374…"), and the two false positives from the audit.

## R6.4 LLM claims (Track A)

Bug from the audit: LLM-extracted values are used without checking them against the quoted text
(`lib/llm/client.ts:183`), and `statesTotal` (`lib/verify/legal.ts:77`) counts LLM claims, so a misread total can
clear the non-overridable fee-disclosure rule.

1. For LLM claims of kind money, percent, multiplier or points, the model's number must be written in its quote
   (digits, with commas or decimals, or number words parsed like the rule extractor; multipliers also accept
   double/triple/quadruple and "2X"). For date claims the rule date parser must read the quote and agree on the end
   date. A claim that fails becomes an unreviewed claim (`feature`, `unreviewed: true`, `name: "unreviewed wording"`)
   → `CLARIFY / NO_SOURCE`, explanation: the model read a value that isn't written in the text.
2. Legal evidence uses rule-extracted claims only: `statesTotal`, the "from" price test and any other check that reads
   `ctx.claims` as proof ignore `extractor: "llm"` claims.
3. When the quote appears more than once in the part, use the first occurrence that does not overlap a rule claim.
4. Tests: the audit's simulated case ("Your all-in nightly price is shown at checkout" read as $324 total) must leave
   "$289 per night" at `ESCALATE / FEE_DISCLOSURE`.

## R6.5 Offer conditions (Track A)

Bug from the audit: offer terms are free text (`lib/domain/schemas.ts:282`), so "save 15% on Friday and Saturday
stays" passes for a Sunday–Thursday offer.

1. `OfferValue.conditions` (optional): `stayNights?: DayOfWeek[]`, `arrivalDays?: DayOfWeek[]`,
   `advancePurchaseDays?: number`, `blackout?: DateWindow[]` (an empty array means "explicitly none"),
   `refundable?: boolean`. `DayOfWeek` = sun…sat. `minNights` stays where it is.
2. Data (decided before Holdout K, see below). Offers without a condition keep today's behavior.
3. New claim kinds, all claimType `offer`, linked to an offer named in the sentence, else to the only offer the email
   names; with no linked offer they are not emitted (except refund claims, which keep today's `NO_SOURCE`):
   - `stay_days`: "Sunday–Thursday (night) stays", "Sun–Thu", "weeknight(s)", "weekday stays" (= Sun–Thu nights),
     "weekend(s) / weekend stays / weekend nights" (= Fri, Sat), "Friday and Saturday nights/stays", "Saturday
     night(s)", "any night", "every night", "seven nights a week". A day phrase is a claim only when followed within two
     words by stay(s), night(s), nightly, rate(s), room(s) or getaway(s), and never inside an offer name or an event
     phrase ("Saturday's … Sessions"). Only emitted when the linked offer has `stayNights` or `arrivalDays`. PASS when
     the claimed nights are within `stayNights`, or the claimed days are within `arrivalDays` for arrival-based
     offers; else `ESCALATE / CONTRADICTS_SOURCE`, fix: the offer's approved day wording built from its data
     ("Sunday–Thursday night stays").
   - `min_stay`: "no minimum stay", "no minimum night stay", "N-night minimum", "minimum (stay of) N nights",
     "minimum N-night stay", "stays of N nights or more", "N+ nights". Compared with `minNights` (absent = 1). PASS on
     agreement, else `ESCALATE / CONTRADICTS_SOURCE`.
   - `blackout`: "no blackout dates" → PASS if `blackout` is `[]`, `ESCALATE / CONTRADICTS_SOURCE` if non-empty (fix:
     the blackout dates from the data), `CLARIFY / NO_SOURCE` if absent.
   - `refund`: "free cancellation", "fully refundable", "cancel anytime", "cancel for free", "flexible cancellation" →
     refundable claim; "non-refundable", "prepaid" → non-refundable claim. Compared with `refundable`;
     `ESCALATE / CONTRADICTS_SOURCE` on disagreement, `CLARIFY / NO_SOURCE` when absent or no offer is linked.
   - `advance_purchase`: "book (at least) N days ahead / in advance", "N-day advance purchase", "no advance purchase
     required". Compared with `advancePurchaseDays`.
4. The offer's checks list shows the condition that decided (`offer_terms` check).
5. Tests: one per kind and outcome; the corpus phrases "knock 15% off weeknight stays", "Sunday–Thursday stays",
   "Weekend rooms" and "Saturday's Winter WET Deck Sessions" must not change verdicts.

## R6.6 New claim families (Track A)

1. **Tax statements** (claimType `property_fact`, kind `tax_statement { included }`): "taxes included", "tax(es)
   inclusive", "including (all) taxes", "no taxes", "tax-free" → included; "plus tax(es)", "+ tax", "taxes extra",
   "excluding taxes", "before taxes", "taxes not included", "prices exclude … tax" → not included. Checked against the
   fact sheet's `pricing.taxesIncluded`; fix uses the fact sheet's approved `pricing.approvedPhrase`. Absent →
   `CLARIFY / NO_SOURCE`. "including the $35 nightly destination fee" is not a tax statement.
2. **Location** (claimType `property_fact`, kind `location { place, minutes?, mode: walk|drive|any, vague? }`):
   "N minutes (from|to) P", "a N-minute walk/drive (from|to) P", "P is (just) (a) N-minute walk/drive (away)",
   "N miles from P", "steps from P", "next door to P", "across (the street) from P" (steps/next door/across = walk ≤ 2).
   Not a location claim: "every N minutes", "N minutes before/after", times of day ("from 4:30 am"). Checked against
   the fact sheet's `location` entries by place name or alias: PASS when the claimed time is at least the recorded
   time for that mode (`any` = the smallest recorded), else `ESCALATE / CONTRADICTS_SOURCE` (fix: the recorded
   minutes). Unknown place → `CLARIFY / NO_SOURCE`.
3. **Renovation and newness** (claimType `property_fact`, kind `renovation`): "newly / recently / freshly / just
   renovated|refreshed|redesigned|remodeled|updated", "brand-new rooms|hotel|lobby|look", "all-new". Not: "while our
   restaurant is renovated", "during the renovation". Backed when the fact sheet's `renovation.completedOn` is within
   `claimPolicies.renovationClaimMonths` (enterprise brand pack, SAMPLE 24) before the send date; older →
   `ESCALATE / CONTRADICTS_SOURCE`; no record → `CLARIFY / NO_SOURCE`.
4. **Reviews and ratings** (new `ClaimCategory` `review_rating`): "rated N(.N) (stars|out of 5|/5)", "N-star
   reviews/rating", ★★★, "five-star reviews", "top-rated", "highly rated", "guest favorite", "Travelers' Choice",
   "(Tripadvisor|Google|Yelp|Booking.com|Expedia) rating/reviews". US rule `SRC-LEG-US-REVIEWS`
   (`requiresLegalReview: false`; passes only with a matching substantiation): PUBLIC,
   `https://www.law.cornell.edu/cfr/text/16/part-465`, citation "16 CFR Part 465 — Rule on the Use of Consumer Reviews
   and Testimonials (89 FR 68077, Aug. 22, 2024)". EU: added to the categories of `SRC-LEG-EU-UCPD` (requires Legal
   review). No substantiation is seeded, so rating claims escalate.
5. **Awards and rankings** (category `superlative`): "award-winning", "voted (the) best/#1/top", "winner of … award",
   "#1 / number one / No. 1" followed within three words by hotel, choice, pick, stay, destination or spot, "Riverton's
   / the city's / town's best|#1|top …". Not: "awards season".
6. **Competitor comparisons** (category `comparison`): "cheaper / lower / less / better than (on / at / via / through /
   with) (the) <competitor>", "beats <competitor>", "(save|pay less) … (vs.|versus|compared to|than) <competitor>",
   with `COMPETITOR_NAMES` in `data/lexicon.ts`: Expedia, Booking.com, Hotels.com, Priceline, Kayak, Trivago, Agoda,
   Airbnb, Vrbo, Hotwire, Orbitz, Travelocity, Tripadvisor, plus "third-party sites", "online travel agencies",
   "OTAs". Expedia, Booking.com, Hotels.com, Priceline, Kayak, Tripadvisor and Airbnb are added to the third-party
   brand marks in `data/rights.ts` (same treatment as the existing third-party brands).
7. **Urgency and scarcity** (claimType `offer`, kind `urgency { end: ISODate | null, scarcity: boolean }`):
   - Scarcity: "only N rooms left/remaining", "(rooms|dates) are (going|selling) fast", "selling out", "almost / nearly
     sold out", "last few rooms", "few rooms left" → new category `scarcity`: US rule `SRC-LEG-US-URGENCY`
     (claim_restriction, `requiresLegalReview: false`, no substantiation exists, so it always escalates): PUBLIC,
     `https://www.law.cornell.edu/uscode/text/15/45`, citation "15 U.S.C. § 45(a)(1) — unfair or deceptive acts or
     practices (FTC Act § 5)"; EU: added to `SRC-LEG-EU-UCPD` categories (Annex I point 7 is in the original 2005 text).
     Result `ESCALATE / LEGAL_RULE`, fix: remove the sentence.
   - Time limits: "today only", "tonight only", "this weekend only", "this week only", "N hours only", "N days only",
     "ends today / tonight / tomorrow / <weekday> / at midnight", "last chance", "ends soon", "final hours", "limited
     time (only)". Resolve against the send date: today/tonight = send date; tomorrow = +1; weekday = next occurrence on
     or after the send date; this weekend = the coming Sunday; this week = the coming Sunday; N hours = send date +
     ceil(N/24); N days = send date + N. The linked deal is the offer named in the sentence, else the only offer named
     in the email, else the rate the sentence names. PASS when the deal's booking window (else publish window) ends on
     or before the resolved date + 1 day; for unresolvable phrases ("last chance", "ends soon", "limited time"), PASS
     when it ends within 7 days of the send date. Otherwise `ESCALATE / CONTRADICTS_SOURCE` (fix: "Book by <approved
     end>"). No linked deal → `CLARIFY / NO_SOURCE`.
   - Never a claim: "subject to availability", "limited availability" in terms lines, "book today", "book now".
8. **Safety net**: sentences with rating, award, ranking, location, newness, tax, cancellation, minimum-stay, blackout,
   urgency or scarcity wording that no family recognized become unreviewed claims, like today's net.
9. Tests per family; no new false positive on the existing corpus (any is reported and justified).

## R6.7 Contact points and link policy (Track A)

1. `LinkValue.url` accepts `https://…`, `mailto:<address>` and `tel:+<digits>`; `LinkPurpose` gains `contact`.
2. Extraction: email addresses → `mailto:` (lowercased); phone numbers → `tel:+<E.164 digits>` (US numbers without a
   country code get +1): US forms `(312) 555-0152`, `312-555-0152`, `312.555.0152`, `+1 312 555 0152`,
   `1-800-555-0101`; international `+CC …` with 8–15 digits. Never a phone: prices, dates (incl. ISO), ranges of years,
   points ("1,000"), postal codes, room numbers.
3. Verification reuses the link pipeline: `mailto:` hosts go through the domain policy (brand or enterprise domain →
   registered? → PASS / `LINK_NOT_REGISTERED`; other brand or unknown → `ESCALATE / UNAPPROVED_LINK`); `tel:` numbers
   must be registered for this hotel (registered for another hotel → `CLARIFY / OUT_OF_SCOPE`; unknown →
   `CLARIFY / LINK_NOT_REGISTERED`, fix: the hotel's registered number).
4. Link policy for web links: only `https`; an explicit non-default port, an `http` link or a query parameter outside
   the allow-list → `CLARIFY / LINK_NOT_REGISTERED` (fix: the registered https URL without the extra parameters). The
   allow-list lives in `data/links.ts`: `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`,
   `utm_id`. A parameter whose decoded value is an absolute URL to a host that isn't approved, or a `javascript:`,
   `data:` or `file:` link → `ESCALATE / UNAPPROVED_LINK`. Fragments are ignored.
5. Data: the contact records below (owner and inventory as for the existing link records).
6. Tests per case, including every audit probe (http, port 8443, `?next=https%3A%2F%2Fevil.example`, `?promo=…`, utm
   parameters pass).

## R6.8 Check the HTML that will be sent (Track B)

1. `lib/extract/html.ts` `canonicalizeHtmlEmail({ subject, preheader?, html }) → EmailDraft`, deterministic and
   dependency-free:
   - Remove comments, `head`, `script`, `style`, `template`, `noscript`, and images with width or height ≤ 1.
   - Preheader: when none is given, the text of the first hidden element (inline `display:none`, `max-height:0`,
     `opacity:0`, `font-size:0` or `mso-hide:all`) before any visible text. Other hidden text is kept in the body as
     `[hidden text: …]` so it is checked.
   - Blocks (`p`, `div`, `h1`–`h6`, `li`, `tr`, `table`, `section`, `article`, `header`, `footer`, `blockquote`)
     end a line; `p`, headings, `li`, `table` and `blockquote` end a paragraph; `br` ends a line; `li` starts with "• ".
   - Links render as `text <href>`, or just the URL when the visible text is the same URL; images with alt text render
     as `[image: alt]`.
   - Named and numeric entities are decoded; NBSP becomes a space; runs of whitespace collapse; lines are trimmed; at
     most one blank line between paragraphs. Merge fields are kept verbatim.
2. Merge fields (`{{x}}`, `*|X|*`, `%%x%%`): the safe list in `data/lexicon.ts` (first_name, last_name, full_name, city,
   hotel_name, unsubscribe_url, preferences_url, view_in_browser_url, member_number) is ignored; any other field is a
   claim (kind `merge_field`, claimType `brand_rule`) → `CLARIFY / NO_SOURCE`: content inserted at send time can't be
   checked. Applies to plain-text drafts too.
3. API: `POST /api/v1/check` accepts `draft` as `{ subject, preheader, body }` or `{ subject, preheader?, html }`; with
   HTML the response adds `canonical` and hashes the canonical text. New `POST /api/v1/approvals/lookup` takes the same
   draft plus the send intent and answers like `GET /api/v1/approvals/{sha}`. OpenAPI and `/api-docs` updated; the MCP
   `claimcheck_check_draft` tool accepts `html`.
4. Review, Step 3: "Paste HTML" converts HTML to the canonical text in the editor and says what was found (links,
   image alt texts, hidden text, merge fields). The approval covers the canonical text; the pre-send lookup
   canonicalizes the same HTML the same way.
5. Tests: fixtures for every rule above; the visible-URL-vs-href case flags the href; identical HTML hashes the same.

## R6.9 Workflow features (Track A)

1. **Approved claim library** (`lib/generate/claim-library.ts`): for the campaign, build blocks from approved,
   in-scope, date-valid sources — rates (all-in total where a mandatory fee applies), offers (approved discount, dates
   and conditions), loyalty perks (with the perk's approved `audienceCopy` when limited), complimentary or available
   amenities, no-fee statements, optional fees, registered links and contact points. Each block is checked alone with
   the deterministic checker and kept only if it has at least one claim and every claim passes. Step 3 shows the library
   (grouped, searchable, "Insert" at the cursor) with each block's source.
2. **Approved fallback copy**: brand packs gain `fallbacks` (enterprise defaults, brands may override) per claim type
   — approved wording with no claims, e.g. "Find current rates for your dates on our booking page." For a CLARIFY gap
   (NOT_YET_VALID, EXPIRED, PARTIAL_COVERAGE, OUT_OF_SCOPE, NOT_PARTICIPATING, NO_SOURCE, UNRESOLVED_PLACEHOLDER) whose
   fix would otherwise be removal or none, the fix becomes `replace_sentence` with the fallback (source: the brand
   standard), offered only if the re-check passes. STALE_SOURCE keeps its re-verify step.
3. **Apply all safe fixes**: applies every `replace` and `replace_sentence` fix (not removals), last offset first,
   re-checking after each round (at most 5 rounds); returns the edited draft, what changed and what still needs a
   person. A button in the Check step summary bar; the result marks the check stale and re-checks.
4. **One request per owner**: tickets gain optional `items[]` (claim text, type, result, reason, explanation,
   sources). "Request all from owners" creates one ticket per owner with every open item for that owner; the inbox
   shows the items; resolving approves the draft sources of every item. Single-claim tickets work as before.
5. Tests: library blocks all pass for each scenario campaign; fallbacks pass for each brand; apply-all never applies a
   removal and never makes a passing claim fail; batch tickets resolve all items. e2e: insert a library block; apply
   all on the destination-fee scene.

## R6.10 Approval "valid until" and scheduled monitoring (Track B)

1. Every new audit record stores `validUntil` (the end of the send window that contains the planned send date, or
   null). The approval result, `/approved`, the printable audit and `GET /api/v1/approvals/{sha}` show it; the pre-send
   check states "Approval expired on <date>: re-check and re-approve" after it.
2. `lib/review/monitor.ts` `runMonitoring(state, registry, today)`: for approved emails whose send date or valid-until
   date is today or later, re-run the drift report and freshness gate; raise alerts `drift` (a claim no longer passes),
   `expiring` (valid until within 3 days), `expired`, `stale` (the pre-send gate would block today). Alerts are deduped
   by audit, kind and detail and routed to the owners of the affected sources (expiry alerts go to the approver).
   State gains `alerts[]` and `monitorRuns[]` (last 20).
3. Triggers: "Run monitoring now" on `/approved`; `npm run monitor` (for cron); `POST /api/v1/monitor/run` (API-key
   guarded, rate-limited); optional `CLAIMCHECK_MONITOR_INTERVAL_MIN` starts an in-process timer from
   `instrumentation.ts` `register()` (Node runtime only). Reset demo clears alerts.
4. `/approved` shows alerts per email; `/inbox` shows "Monitoring alerts" grouped by owner with Acknowledge.
5. Tests: monitoring is deterministic for a fixed `today`; dedupe; each alert kind; the cron script and route.

## R6.11 Audience check (Track B)

1. `lib/review/audiences.ts` `audienceSweep(draft, campaign, registry, extraClaims)`: re-check the email for every
   segment (all guests, members, Silver … Ambassador) and return, per segment, the claims that block it on audience
   grounds; other non-PASS claims are listed once as independent of audience. Summary: the broadest segment the email
   is safe for.
2. Step 4 card "Who can receive this email?" with the per-segment table and a one-click "Use this segment"; the v1 check
   response gains `audiences`.
3. Tests: the W elite-perks scene is safe for Gold Elite and above only; a clean email is safe for all guests.

## R6.12 Governance and operations (Track B)

1. **Second approver for escalation overrides.** New reviewer persona `rev-lead` ("Brand marketing lead"). When an
   override would waive any non-legal ESCALATE item, approval creates an override request (state `overrideRequests[]`)
   instead of sealing. A different reviewer co-signs in `/queue`; co-signing re-runs the hash lock, results lock and gate
   and then seals the audit with both reviewers (`overrideCosignedBy`). Requests can be rejected. Overrides that waive
   only CLARIFY items or brand elements keep the single-reviewer rule. Franchise submissions follow the same rule.
2. **Runtime store recovery.** If `.runtime/state.json` exists but fails to parse, it is moved to
   `.runtime/state.corrupt-<timestamp>.json` before a fresh state is used, and `/api/health` reports it; every write
   first keeps the previous file as `state.prev.json`.
3. **Access code and API auth.** Optional `CLAIMCHECK_ACCESS_CODE`: `proxy.ts` requires a signed `cc_access` cookie on
   every route except `/login`, `/api/health`, `/_next/*` and the favicon; `/login` sets it after a constant-time code
   check (HttpOnly, SameSite=Lax, Secure on https, 12 h). API requests may present the API key instead. The
   `Sec-Fetch-Site` header exemption is removed: with `CLAIMCHECK_API_KEY` set, browser calls need a valid signed
   cookie (`cc_access`, or when no access code is set, a `cc_session` cookie the proxy issues on page loads — a
   local-demo convenience, documented as such). The rate limiter trusts `X-Forwarded-For` only with
   `CLAIMCHECK_TRUST_PROXY=1`. Server actions keep their persona checks.
4. **Docker.** Prune dev dependencies after the build, run as the `node` user, own `.runtime` and `.study`, add a
   `HEALTHCHECK` on `/api/health`; build and run the image to verify.
5. **Guards.** The verbatim-text anti-overfitting test also covers `data/lexicon*.ts`; lexicon comments that quote
   corpus sentences are replaced with generic examples.
6. **Local env.** `.env.local` keeps `CLAIMCHECK_LLM=ollama` commented out with a note (the service is stopped by
   default). The README's Docker lines say the image was built and run.
7. Tests: co-sign flow (same reviewer refused, results-changed refused, rejection), store recovery, proxy decisions,
   API auth without the header exemption, rate-limit keying.

## R6.13 Evaluation

1. Regenerate `latest.json`, `ablation.json` and `mutation.json`; report every metric change per set.
2. Holdout K after fixes, reported next to its frozen first run.
3. **Holdout L**, a fresh blind set written by GPT-6 Sol (Codex) after all Release 6 fixes: 10 emails across the four
   hotels exercising the Release 6 families with new phrasing, at least 2 controls, authored from the registry data
   files, campaign schema and verification policy only (no checker runs, no `/lib` reading beyond schemas); committed
   before scoring; first run saved to `eval-results/first-run-l.json` as-is; `docs/HOLDOUT_L_PROTOCOL.md`.
4. Optional, if the machine is free: a local Ollama rerun of `latest-llm.json` and a local-model fabrication run,
   labeled as local.

## R6.14 Docs and final checks

README, PROGRESS, DECISIONS, AUDIT_REPORT (§6: Nov 4 audit findings and fixes), FEEDBACK_TRACE (Release 6 map),
DEMO_SCRIPT, `/how-it-works`, `/research`, `docs/TECHNICAL_REPORT.md`, `/api-docs`. Final checks: typecheck, lint,
Vitest, build, Playwright, `npm run eval` reproduces `latest.json`, Docker build and run, every route renders.

---

## Data decided before Holdout K

Written on Nov 4 before the Holdout K emails. Amounts avoid the corpus amounts above.

**Offer conditions**
- `SRC-OFF-CYR-BIZ` Work Week Ready: `stayNights` sun, mon, tue, wed, thu.
- `SRC-OFF-CYR-WEEKEND` Weekend Recharge: `arrivalDays` fri, sat.
- `SRC-OFF-WRV-BLACKFRI` Black Friday Flash Sale: `blackout` 2026-12-30 – 2027-01-01; `refundable` false.
- `SRC-OFF-CYA-ADVANCE` Advance Purchase Saver: `advancePurchaseDays` 14; `refundable` false.
- `SRC-OFF-CYL-WINTER` Winter City Break: `minNights` 2 (its terms already say "stays of 2+ nights").

**Property fact sheets** (`PropertyFactValue` gains optional `pricing`, `location`, `renovation`; SAMPLE)
- W Riverton (`SRC-FACT-WRV`): pricing not tax-inclusive, approved phrase "plus taxes"; Riverton Harbor waterfront
  (aliases "the waterfront", "the harbor") walk 1; Riverton Convention Center (alias "the convention center") walk 18,
  drive 6; Riverton International Airport (alias "the airport") drive 25; renovation completed 2026-04-15 (all guest
  rooms and suites).
- Courtyard Riverton Downtown (`SRC-FACT-CYR`): pricing not tax-inclusive, "plus taxes"; Riverton Convention Center
  walk 7, drive 3; Riverton International Airport drive 20; renovation completed 2019-06-30 (guest rooms and The
  Bistro).
- Courtyard Riverton Airport (`SRC-FACT-CYA`): pricing not tax-inclusive, "plus taxes"; Riverton International Airport
  drive 5; Riverton Convention Center drive 22; renovation completed 2023-09-30 (guest rooms).
- Courtyard Lisbon Sample (`SRC-FACT-CYL`): pricing not tax-inclusive (VAT included, city tourist tax paid at the
  hotel), approved phrase "VAT included; the city tourist tax is paid at the hotel"; Lisbon city center (alias "the
  city center") walk 12; Lisbon Airport (alias "the airport") drive 20; no renovation record.
- Enterprise brand pack: `claimPolicies.renovationClaimMonths` 24 (SAMPLE policy).

**Contact points** (link repository, `purpose: "contact"`, SAMPLE, fictional 555-01xx numbers)
- W Riverton: `tel:+13125550141`, `mailto:riverton.reservations@w-hotels.example`.
- Courtyard Riverton Downtown: `tel:+13125550152`, `mailto:riverton.downtown@courtyard.example`.
- Courtyard Riverton Airport: `tel:+13125550163`, `mailto:riverton.airport@courtyard.example`.
- Courtyard Lisbon Sample: `tel:+351210000174`, `mailto:lisbon.sample@courtyard.example`.

**Former-price substantiation** (SAMPLE)
- `SRC-LEG-SUBST-CYA-REFPRICE`: Courtyard Riverton Airport, King, USD 154 — the documented regular King rate before
  the November promotion; approved; publish window 2026-10-01 – 2026-11-30; owner Legal & Compliance.

**Legal rules**: `SRC-LEG-US-REFPRICE` (PUBLIC, LII 16 CFR § 233.1), `SRC-LEG-EU-REFPRICE` (SAMPLE, modeled on
Directive (EU) 2019/2161 Art. 2), `SRC-LEG-US-REVIEWS` (PUBLIC, LII 16 CFR Part 465), `SRC-LEG-US-URGENCY` (PUBLIC, LII
15 U.S.C. § 45). `SRC-LEG-EU-UCPD` gains categories `review_rating` and `scarcity` (version bump). All three US URLs
were loaded and checked on Nov 4; EUR-Lex refused automated access, hence SAMPLE for the EU price rule.

**Link policy**: allowed query parameters `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`,
`utm_id`.
