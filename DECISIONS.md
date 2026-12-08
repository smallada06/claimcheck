# Decisions log

One line per decision: what was decided and why. Newest at the bottom of each section.

## Setup / tooling
- **Pinned dependency versions ≥ 2 weeks old** (Next 16.3.6, React 19.2.8, Tailwind 4.3.3, Zod 4.6.5, Vitest 5.0.2, TypeScript 5.9.3, ESLint 9) — reproducible installs; avoid day-old releases. TypeScript 5.9 chosen over 7.x for tooling compatibility.
- **`npm audit` reports advisories on next 16.3.6 (cache poisoning / image-optimizer SSRF in self-hosted SSG/ISR)** — fix is in 16.4.0, released the day before this run. Accepted for a localhost-only demo with no ISR or remote images; upgrade before any hosted deployment.
- **No Google Fonts (system font stack)** — `next/font/google` downloads at build time, which breaks the "works fully offline" requirement.
- **Config copied from `create-next-app@16.3.6`** rather than running it in place (the folder was not empty).

## Domain model & data
- **Fictional city "Riverton" (US) via `data/config.ts`**; properties W Riverton, Courtyard Riverton Downtown, plus **Courtyard Lisbon Sample (EU)**, which exists only to exercise region (EU) legal rules.
- **Empty scope arrays mean "applies to all"** (brands/properties/regions) — keeps global rules (loyalty, legal) compact.
- **`subjectKey` on every source**: sources describing the same fact share a key; approved, date-valid sources with the same key must agree, otherwise SOURCE_CONFLICT. Needed because one property legitimately has several different rates (King vs. Suite) that are not conflicts.
- **`matchTerms` on sources** (offer/program names) let the extractor link a price/percent to the offer named in the same sentence; this is registry data, not test-specific code.
- **Property facts = one fact sheet per property** (owner: Property Operations) listing each amenity as available / not available / complimentary. Property `amenities` and the fact sheet share one constant, so they cannot drift.
- **Optional `bookingWindow`/`stayWindow`**: absent means the source is not bound to those dates (e.g., brand rules); `publishWindow` is always required.
- **Feature lexicon (`data/features.ts`) and phrase lexicons (`data/lexicon.ts`) written before the corpus**, using generic hospitality/advertising vocabulary. Bare "upgrade" deliberately excluded (too generic); "free upgrade" is still caught by the generic free/complimentary pattern.
- **Legal rules modeled as sources** (owner Legal & Compliance): US FTC fee rule (PUBLIC), US substantiation principle (PUBLIC, FTC policy statement), EU UCPD (PUBLIC, EUR-Lex, general level), ASA 'from'-price principle (PUBLIC, asa.org.uk homepage — general level only), and one SAMPLE substantiation record ("Best Rate Guarantee", US only). Same phrase passes in the US with substantiation but always escalates in the EU (team policy: Legal reviews every guarantee/comparison/superlative there).
- **Mandatory fee is W-only ($35/night destination fee, SAMPLE)**; Courtyard properties have explicit "no mandatory fee" sources so "no resort fees" can be verified there.
- **Brand voice data is labeled the team's interpretation of public positioning**, not a Marriott standard.
- **Deliberate conflict**: "Holiday Family Getaway" (Courtyard) has two approved sources at $399 vs $429.

## Verifier (M2)
- **Decision table is `decide(flags)` — a pure function over ten booleans**; the verifier computes the flags. No flag set → CLARIFY/NO_SOURCE (a claim never passes by default).
- **"Valid" source = approved + brand/property/region in scope + publish window contains send date + booking window ⊇ campaign booking window + stay window ⊇ campaign stay window** (inclusive). Absent booking/stay window = not date-bound.
- **Campaign dates are authoritative for temporal checks**; dates written in the email are separate `date_range` claims checked against the linked source's window (not used to narrow the campaign window).
- **Support beats contradiction among valid sources**: if any valid source supports the claim it passes (e.g., "free parking" at Courtyard is backed by Park & Stay even though the fact sheet says parking is normally charged); rule 4 fires only when valid sources exist and none supports the claim.
- **Conflict (rule 3) = valid sources with the same `subjectKey` carry different comparable values.** Claims with no value (an offer *name*) can't conflict; the price claim for that offer does.
- **When no valid source exists, the most relevant candidate explains why** (rank: in scope > stay window overlaps campaign > value matches > approved). This makes "$149 in December" report NOT_YET_VALID (December draft) instead of EXPIRED (November rate).
- **Fee disclosure (rule 2) applies to rate/package prices** at a property with a valid mandatory fee *and* a valid total-price legal rule for the region. Compliant if the price itself is labeled a total, or another price in the email is labeled a total and equals price + fee × nights. A "total" price must equal rate + fee to match.
- **Discounted prices**: a nightly price also matches `rate × (1 − offer%)` when the discount offer is named in the email.
- **Restricted phrases**: region rule with `requiresLegalReview` (EU) → always ESCALATE; otherwise an approved, in-scope substantiation source (matched by phrase) → PASS; else ESCALATE. No rule and no substantiation → NO_SOURCE.
- **Owner**: Legal & Compliance for LEGAL_RULE/FEE_DISCLOSURE; otherwise the focus source's owner; otherwise the default owner for the claim type (so 100% of verdicts carry an owner).
- **Suggested fixes**: `replace` only with values from approved, in-scope, date-valid sources (unit-tested); otherwise `remove_sentence` or `none` (conflicts). ClaimCheck never invents a replacement value.

## Test corpus (M3) — written and committed before the extractor
- **Layout**: `data/corpus/main/emails/<id>.json` (campaign + subject/preheader/body) and `data/corpus/main/truth/<id>.json` (planted mistakes + correct claims). IDs: `TE-W01..12`, `TE-C01..12`, `CTL-W1..3`, `CTL-C1..3`; holdout will be `HO-01..08` in `data/corpus/holdout/`.
- **Spans are stored as exact text + part + occurrence**, not offsets (hand-written offsets are fragile); the harness resolves them with `locateSpan`.
- **One planted mistake may have several spans** (e.g., the same wrong price in preheader and body, or a price and its derived "total"); it counts as caught if any span overlaps a non-PASS claim. Repeated occurrences of one error are one mistake.
- **Expected verdicts follow the decision table's precedence**, even when it differs from the error's "name": e.g., TE-C06 uses a retired $179 rate, but the current approved $159 rate contradicts it, so rule 4 (ESCALATE/CONTRADICTS_SOURCE) applies before rule 5 (EXPIRED). "Missing fee disclosure" in TE-W12 is a "no resort fees" statement at W (CONTRADICTS_SOURCE).
- **Claim taxonomy for ground truth**: prices, fees, percentages, points multipliers/bonus points, offer mechanics, perks/amenities, date ranges, offer/program names, brand-exclusive terms, restricted (superlative/guarantee/comparison) phrases. Minimum-night terms and times of day are not annotated as claims.
- **Added one extra error type, `not_yet_valid_offer`** (an approved offer whose publish window hasn't opened) — the brief's 13 types are each covered ≥ 2 times; this one appears once.
- **Totals**: 30 emails, 47 planted mistakes (1–3 per email), 190 annotated correct claims.

## Extractor + evaluation harness (M4)
- **Rule-based extractor = 12 pattern families** (restricted phrases, registry offer names, money, mechanics, multipliers, bonus points, percentages, "no fee", dates, brand terms, lexicon features, generic "free X"), run per email part with sentence offsets, then **overlap resolution by priority** (restricted > offer name > money > mechanic > points/percent > no-fee > date > brand term > feature > generic).
- **Same-sentence linking**: a price/percent/date is linked to offer names in its sentence (`subjectRefs`); a non-nightly price in a sentence naming a package becomes the package price.
- **Two-pass verification**: dates are verified after other claims and checked against the sources matched by claims in the same sentence (then email-level offer names, then in-scope rates/offers).
- **Month-name dates are capitalized-only** (avoids "may"), and **"<Month> stays" requires the plural** — singular "your December stay" is a call to action, not a date-bound claim (fixed after the first run flagged it in TE-C11 preheader; generic rule).
- **"10% more" is a percentage, not a comparison**; only "cheaper/less/lower than" is skipped as a comparison.
- **Scoring**: planted mistake caught if any of its spans overlaps a non-PASS claim; strict metric = an overlapping claim has the expected verdict; false positive = a ground-truth correct claim overlapped by a non-PASS claim; "unlabeled flags" = non-PASS claims overlapping no ground-truth span (reported, not hidden). Provenance coverage = verdicts with a valid owner and either resolvable source IDs or an explicit NO_SOURCE.
- **`eval-results/latest.json` is committed** so the Overview/Evaluate pages show real numbers from a clean clone; UI-triggered runs write to `.runtime/`.
- **Honesty note on the main set**: the corpus was committed before the extractor (M3), but the same author wrote both, so main-set numbers are optimistic (first run: 47/47 caught, 1/190 false positives). The holdout set (written after the extractor, with different phrasing) is the credible generalization estimate.
- **Known false positive kept**: TE-W09 "book by December 15" is flagged PARTIAL_COVERAGE because a date inherits the validity of the promo it describes (Holiday Double Points only partly covers January stays). The underlying promo claim is correctly flagged; the date flag is redundant, not wrong-headed. Not tuned away.

## Holdout set (written after the extractor was complete)
- **8 holdout emails (`HO-01..08`, 15 planted mistakes, 51 correct claims)** in `data/corpus/holdout/`, written after M4 with deliberately different phrasing (number-before-currency "129€", spelled-out "thirty percent", "between X and Y" dates, "destination charge", "two … for the price of one", superlative/comparison variants).
- **First-run holdout results (mock mode, before any iteration): 11/15 caught (73.3%, below the 85% target), 11/15 with the expected verdict, 100% provenance, 2/51 false positives, 38/51 correct claims extracted.** Reported as-is.
- **Failure modes found**: (1) spelled-out percentages ("thirty percent off") not extracted; (2) restricted phrases outside the lexicon ("won't find a better rate anywhere else", "lower than on any travel website"); (3) policy gap — "self-parking is complimentary for every guest" passes because an approved Park & Stay offer includes free parking (support beats contradiction, and the "every guest" scope isn't modeled); (4) "$35 per-night destination charge" not recognized as a fee (hyphenated "per-night"), causing a FEE_DISCLOSURE false positive; (5) generic "free X" rule fired on "Wi-Fi is free throughout the hotel" ("free throughout" isn't a perk), causing a NO_SOURCE false positive; (6) not extracted (no penalty, lower recall): "129€", "between December 18 and January 3", "bubbly", "2 pm check-out", "for the price of one", "costs nothing", "no daily resort charge".

## Review workspace (M5)
- **Server actions re-verify everything**: `checkAction` and `approveAction` recompute claims/verdicts on the server from the text; the client never supplies verdicts. Approval with unresolved claims requires a written justification (≥ 20 chars), enforced server-side.
- **Review state persists in `localStorage`** so the closed-loop demo works (request clarification → visit Owner inbox → come back → re-check). The workspace therefore renders client-only (`next/dynamic`, `ssr: false`) with a skeleton.
- **Timer starts the first time Step 4 opens and stops at approval**; durations are stored in `.runtime/state.json` sessions for the "≤ 5 min" metric.
- **Generated drafts show the generator's source tags, labeled "not trusted"**; the check step states that claims are re-extracted from the final text (defense in depth made visible).
- **"Apply suggested fix"** applies the approved-value replacement (or removes the sentence) client-side via the pure `applyFix`, then re-checks on the server.
- **Five demo scenarios** (`data/scenarios.ts`), each covered by a unit test: clean pass; December draft rate → owner approval → pass; missing destination fee → apply fix → pass; pool-party perks (NO_SOURCE + CONTRADICTS); EU guarantee (LEGAL_RULE).
- **PASS highlights are dotted and quiet; CLARIFY/ESCALATE are filled** so problems stand out when scanning.
- **Downloads**: Blob downloads in the browser plus `/api/audit/[id]?format=json|md|html|print` route.
- **Playwright 1.63 installed now** (needed for UI verification; formal smoke test in M8).
- **Generator copy reads brand vocabulary from brand data** (e.g., the W service term, "The Bistro") and derives perk phrasing from the feature lexicon. The anti-overfitting guard flagged literal strings that coincided with corpus text (same author); the generator's demo-error sentences were reworded rather than weakening the guard.

## Sources registry + Owner inbox (M6)
- **Demo edits are runtime overrides** (`/.runtime/state.json`, status + windows only); `/data` is never modified. "Revert to registry" clears an override; "Reset demo" deletes `/.runtime` and the browser's saved review.
- **Only the ticket owner can approve a source, and only a source attached to that ticket** (server-side check in `resolveTicketAction`) — keeps "one owner per content type" true in the closed loop.
- **Timeline axis fixed to Sep 2026 – Apr 2027** (the demo period); evergreen approved sources (valid across the whole axis) are hidden with a count, so date-bound sources are readable. The active review's campaign (from the browser) is overlaid: booking window band, stay window band, send-date line.
- **Inbox groups tickets by owner role, open first**, with an activity log of requests, resolutions, overrides and approvals.

## Evaluate page + human study (M7)
- **Displayed results** come from a run triggered in the app (`/.runtime/eval-latest.json`) if present, else the committed `eval-results/latest.json`. UI runs always use the **committed registry**, ignoring demo overrides, so numbers stay comparable (a note says so).
- **Main and holdout are separate tabs**; the holdout tab lists its failure modes (missed mistakes, false positives) automatically.
- **Charts follow the dataviz skill**: one stat-hero number (catch rate) per view; single-series horizontal bars in one validated hue with value-at-tip and an 85% target hairline; confusion matrix as a single-hue sequential table with counts. Hover titles give the stricter exact-verdict counts.
- **Blind brand test** uses corpus emails (main + holdout) with hotel names, brand names and exclusive terms masked; 8 per set; seeded and reproducible (`?seed=`); grading happens server-side; the heuristic voice scorer's guess is shown as a machine baseline. Default seed advances after each completed session (no `Math.random` in render).
- **Usefulness survey** is collected after each approval; review times come from timed sessions. All human-study data lives in `/.runtime` and is cleared by Reset demo.
- **Exports**: `/api/eval?format=csv|json` (one CSV row per planted mistake and per annotated correct claim).

## Overview / How it works / Why + LLM mode + smoke test (M8)
- **LLM model default stays `claude-sonnet-5-5`** because the brief names it (`CLAIMCHECK_MODEL`); configurable by env.
- **LLM calls use `messages.parse` + `zodOutputFormat` structured outputs, effort `low`, 25 s timeout, 1 retry**; refusals, truncation, invalid output, auth/rate-limit/timeouts all return `{ ok: false }` and the caller falls back to mock mode with a visible note. Server-side refusal `fallbacks` (beta) were not enabled: the deterministic fallback already covers a declined request, and it keeps the integration on the stable API surface.
- **LLM drafts must pass the deterministic verifier with zero non-PASS claims, otherwise they are discarded** and the template draft is used (with a note). This enforces "the generator never emits a value not in an approved source" even for the LLM.
- **LLM extraction claims must quote text verbatim** (located with `indexOf`; unlocatable or schema-invalid claims are dropped), are merged only where the rules found nothing, inherit same-sentence offer links, and are verified by the same deterministic verifier. Approval re-runs the LLM pass when configured and records the mode in the audit.
- **LLM evaluation**: `npm run eval -- --llm` writes `eval-results/latest-llm.json` separately (never overwrites the mock results); the Evaluate page shows a "Run in LLM mode" button only when a key is set. Not run in this build (no API key available) — mock mode is the reported baseline.
- **Why page keeps claims modest**: cases summarized from the brief without amounts or dates we couldn't verify (e.g., no damages figure for Moffatt v. Air Canada, no ruling date for the ASA cases).
- **Playwright smoke test** (`npm run test:e2e`, builds first) runs against `next start` on port 3210 and deletes `/.runtime` before each test: all pages render; December clarify → owner approves → re-check passes → approve; destination fee → apply fix → pass; approval locked while unresolved.

## Polish (M9)
- **Automated accessibility pass with axe-core** (`e2e/a11y.spec.ts`, WCAG 2.1 A/AA tags) on every page and the review check step; zero serious/critical violations. The confusion-matrix ramp was capped at a light blue with ink text after axe flagged white-on-blue contrast.
- **Added `app/error.tsx` and `app/not-found.tsx`**; empty states exist on the inbox, evaluate, registry (no matches), and check step.
- **Layout verified at 1440px and 1024px** (laptop widths per the brief); wide tables scroll horizontally inside their own containers.

## M10a — generic extractor iteration (before/after)
Changes (each a phrasing *class*, not a specific email): euro sign after the number ("129€"); hyphenated "per-night" fees; spelled-out percentages ("thirty percent", "twenty-five per cent"); "no [daily] <fee-type> charge(s)" (a fee type is required so "at no charge" is not a no-fee claim); "between <date> and <date>"; mechanics "two X for the price of one" and "third night costs nothing / on the house"; superlatives "won't find a better/lower rate", "better rate anywhere", "the best/lowest price"; comparisons "lower than **on/at** any …"; "on the house" as a complimentary cue; "bubbly" as a champagne synonym; adverbs ("throughout", "daily", …) end a generic "free X" phrase; **"for every guest / all guests"** marks a perk claim as universal, which an offer or members-only perk can no longer back (only a fact sheet that says complimentary can).

| Set | Before (M4/M7, committed) | After M10a |
|---|---|---|
| Main: caught | 47/47 (100%) | 47/47 (100%) |
| Main: false positives | 1/190 | 1/190 |
| Holdout: caught | **11/15 (73.3%)** | 15/15 (100%) |
| Holdout: false positives | 2/51 | 0/51 |
| Holdout: correct claims extracted | 38/51 | 48/51 |

**The post-iteration holdout number is contaminated** — these fixes were motivated by its misses — so it is no longer an unseen-data estimate. The pre-iteration snapshot is kept in `eval-results/baseline-before-m10.json`, and a **second fresh holdout set** (written after this iteration, before any further extractor changes) is reported separately.

## M10b — Holdout B (fresh) and finishing touches
- **Holdout B (`HB-01..08`, 12 planted mistakes, 53 correct claims) was written after M10a and committed before any run.** First (and reported) result: **8/12 caught (66.7%), 6/12 exact verdict, 53/53 provenance, 4/53 false positives, 43/53 correct claims extracted** — below the 85% target. Not tuned afterwards.
- **Holdout B failure modes** (documented, deliberately not fixed so the set stays unseen): (1) superlative/comparison phrasings outside the lexicon — "lowest-priced rooftop New Year's package in town", "our rates beat every online travel agency"; (2) amenities absent from the feature lexicon — "hot tub", "car service is free for all W guests"; (3) abbreviated months with periods ("Dec. 18 through Jan. 3") split sentences, so the range is misread as "through Jan" (whole month) → false CONTRADICTS; (4) "all-in at $869" isn't recognized as a total (only "all-in" immediately before the amount) → false FEE_DISCLOSURE; (5) generic "complimentary X" for unlisted phrasings ("complimentary drink on arrival", "complimentary high-speed internet") → false NO_SOURCE.
- **Presentation**: the Evaluate page shows Main, Holdout B ("fresh, unseen") and Holdout A ("used for iteration", with its first-run 73.3% shown from `eval-results/baseline-before-m10.json`). The Overview's holdout tile uses Holdout B.
- **Dockerfile** added (Node 22 slim, `npm ci`, build, `next start`); `.runtime` stays inside the container, so state resets with each new container. **Not built or run in this environment (Docker is not installed)** — untested.
- **Not done**: no additional demo scenarios beyond the five (they already cover every verdict path in the demo script); the print-friendly audit already exists at `/api/audit/[id]?format=print`.

## Holdout C + holdout-B fixes (branch improvements/holdout-b-fixes, Oct 2026)

- **Holdout C written first.** 8 new emails (HC-01…HC-08, 15 planted mistakes, 45 correct claims) were written and committed *before* any extractor change, with phrasing deliberately different from the Holdout B misses (whirlpool/sauna/jacuzzi/steam room, "private car to and from the airport", "pay less here than on Expedia…", "No other hotel in Lisbon offers a lower nightly price", "hottest rooftop in the city", "your money back", "undercut all OTAs", "dedicated concierge"). Before the first commit, two campaign windows (HC-01 booking end, HC-05 booking/stay end) were corrected because they ran past the approved rate windows — a corpus design error, not a tuning change. Corpus files were not edited after that commit.
- **Baseline (before fixes), mock mode:** Main 47/47 caught, 1/190 FP · Holdout A 15/15, 0/51 FP · Holdout B 8/12 (66.7%), 4/53 FP · Holdout C 3/15 (20.0%), 0/45 FP. Saved as `eval-results/baseline-before-hc-fixes.json`.
- Holdout B is no longer unseen after this iteration (its misses drove the fixes); Holdout C's post-fix number is the fairer generalization check, though its phrasings were also visible while writing the fixes, so a teammate-written Holdout D is still recommended.
- **Fix 1: "X is free" + head nouns.** `extractGenericFree` now also reads "X is/are free|complimentary|included|on us|on the house", keeping the trailing noun phrase and skipping taxes/fees/booking. Lexicon features also count as complimentary when "is/are included|free…" follows within about 30 characters in the same clause. Unlisted phrases map to a feature by head noun when exactly one feature's synonyms end in that word ("fiber internet" → Wi-Fi). Generic heads (service, credit, room, shuttle, car, ride…) map to nothing. Transport nouns map to the airport shuttle only when the stated destination is an airport, so a convention-center shuttle stays unsourced (CLARIFY) instead of contradicting the no-airport-shuttle fact. The universal "for all <word> guests" tail is accepted. New synonyms: high-speed internet/broadband/internet → Wi-Fi; car service/private car/town car/chauffeur/airport pickup → airport shuttle (relabelled "Airport shuttle / car service"); drink/cocktail on arrival → welcome drink.
- **Fix 2: restricted language.** Price superlatives (incl. "-priced") + up to 5 words + a place/market phrase. "<the|our|town's> <-est adjective | most X> … in <place>". "No other hotel … lower/better price". beat/undercut/cheaper-than + any/every/all + competitor noun (OTAs, online travel agencies, booking sites, competitors). "Your money back". Because patterns run case-insensitively, place names come from `data/config.ts` (CITY, EU_SAMPLE_CITY) plus town/the city/the area. A free `[A-Z][a-z]+` there matched "the" ("best seat in the house" was flagged during development). The older `best hotel in [A-Z][a-z]+` pattern has the same weakness and was left unchanged. TOTAL_BEFORE/FROM_BEFORE accept at/for/just/only ("all-in at $869").
- **Fix 3: unreviewed-sentence safety net.** After extraction, a sentence with a price, free/included wording, a superlative, a guarantee or "our <facility>" that produced *no* claim becomes a claim flagged `unreviewed`. It always verifies as CLARIFY / NO_SOURCE, with its own explanation. Boilerplate (terms apply, unsubscribe, taxes included) is skipped. It added 0 false positives across the 4 sets. New amenity features: hot tub (jacuzzi, whirlpool, spa tub, plunge pool), sauna, steam room (hammam). With no fact-sheet entry they verify as NO_SOURCE (CLARIFY); fact sheets were not edited.
- **Fix 4: HB-02 root cause.** `splitSentences` split "Dec. 18 through Jan. 3" at "Dec." (a period followed by a digit), so the range became the end-only "through Jan" (read as Jan 31) and contradicted the Dec 18–Jan 3 window. A month abbreviation (or No./St./Rm./Ste.) followed by a number no longer ends a sentence.
- **Fix 5: LLM mode.** The eval CLI loads `.env.local`/`.env` (Node `process.loadEnvFile`) and prints the model. `CLAIMCHECK_LLM_TIMEOUT_MS` overrides the 25 s timeout. The client already uses structured output without forced tool use or disabled thinking, which is compatible with `claude-opus-5-5`. Not run: no API key.
- **Results after fixes (mock):** Main 47/47, FP 1/190 · Holdout A 15/15 (strict 15/15), FP 0/51 · Holdout B 12/12 (strict 10/12), FP 0/53 · Holdout C 14/15 (strict 14/15), FP 0/45. Holdout C remaining miss: "dedicated concierge" (no trigger words, so no claim). It was left as-is rather than adding "concierge" just for this email.
- `scripts/explain.ts <ids…>` prints every claim and verdict for corpus emails (debug aid).

## Supplement — Phase A audit (SUPPLEMENT_BRIEF.md, Oct 20 2026)

- **Audit results live in `AUDIT_REPORT.md`**; this log keeps only the decisions behind the fixes.
- **Dead FTC URL replaced, not relabeled.** The fee-rule page (`/legal-library/browse/rules/rule-unfair-or-deceptive-fees`) returned 404. The FTC's own FAQ for the same rule was verified live and backs the same claim, so the source stays PUBLIC with the new URL.
- **EUR-Lex link kept PUBLIC.** Automated fetches get an empty page (bot protection, not a 404). The URL is the EU's official ELI identifier for Directive 2005/29/EC, so it isn't doubtful.
- **Marriott ownership split shown as approximate** ("roughly 66% franchised, 32% managed, 2025 Form 10-K") on `/why`, as the brief states, without extra precision.
- **Approval gate extracted to `lib/review/gate.ts`.** The same pure function now runs on the server (`approveAction`) and in the UI, so the rule could get a unit test. This refactor was needed to test audit item 9.
- **Anti-overfitting ID guard widened** to `app/`, `components/`, `scripts/` and non-corpus `data/`. The long-string guard stays on `/lib`: registry offer names in `data/sources.ts` legitimately appear in the corpus.
- **Timeout fallback tested with a local HTTP server that never answers** (300 ms timeout), not with mocks, so the real SDK error path is exercised.

## Supplement — B1 data model (F3, F4, F12, plus data for F5, F9, F13)

- **Data source inventory = `data/inventory.ts`, 13 entries**: the brief's 12 plus "Property offers and packages" (property level), because the existing property promotions (Work Week Ready, Park & Stay…) needed an honest home rather than being filed under rates or the enterprise calendar.
- **"Every data record" = registry records**: sources, brands, properties, owners, campaign participation and past emails each carry `inventoryId`. Extractor lexicons (`features.ts`, `lexicon.ts`), demo scenarios and the test corpus are configuration or test data, not authority data, so they don't link to the inventory.
- **`groundedIn` is part of the SAMPLE provenance schema** (Zod rejects a SAMPLE source without one) and a required field on the other SAMPLE record types; a data test also checks it (F4). Notes are written per kind of record (rates, fees, offers, loyalty, campaign, exception, facts, brand vocabulary, voice, IP, substantiation, links).
- **Operating model (F12)**: W Riverton `managed`; Courtyard Riverton Downtown and the Lisbon EU sample `franchised` (Lisbon follows Courtyard; it exists only for EU rules). Routing is a table in `data/owners.ts` (`OWNER_ROUTING`, the ownership index): rates/fees, property offers and property facts have a managed owner and a franchisee owner; loyalty, brand, legal and links have one enterprise owner. Role names: "Marriott Revenue Management" / "Owner's Revenue Manager (franchisee)", "Regional / Property Marketing" / "Owner's Sales & Marketing Manager (franchisee)", "Property Operations" / "Owner's General Manager (franchisee)", plus a new "Brand Digital (link repository)" owner for links.
- **Existing Courtyard sources now name franchisee owners** (17 rate/fee/offer sources; fact sheets route via `routeOwner`). Five verifier tests that asserted the old Courtyard owner ids were updated to the franchisee ids — the verdicts and reason codes are unchanged; only the routed owner differs, as F12 requires.
- **SLA = 24 business hours for every owner (sample)**, as the brief specifies (the earlier 24/48/72 h values were replaced). Each owner also has an approved FAQ link (a link-repository source), a fictional 555-01xx helpline and an escalation role for SLA breaches.
- **Link repository uses reserved `.example` domains** (RFC 2606): `w-hotels.example`, `courtyard.example`, and shared enterprise `bonvoy.example` (consumer loyalty pages) and `brandhub.example` (internal FAQ). This avoids inventing real Marriott URLs. Links are registry sources (`claimType: "link"`), so scope, windows, status, overrides, provenance and audit all work unchanged. The registry grew from 48 to 72 sources; the data test's upper bound moved from 50 to 100.
- **Exceptions are registry sources** (`loyalty_perk` with `kind: "property_exception"`): fixes that use the substitute can cite an approved, valid source like any other fix. The seeded exception: at W Riverton, the Platinum Elite breakfast benefit becomes "a $20 food and beverage credit per night" during a restaurant renovation (stays Nov 1, 2026 – Jan 31, 2027).
- **Tier-limited benefits**: the new enterprise "Platinum Elite breakfast" benefit carries `tier: "Platinum"`, and a feature claim only matches it if the copy names that tier or a higher one (`tierCovers`, tiers from the public Bonvoy structure). Without this gate, every "free breakfast" claim would have passed via the elite benefit. Existing tier-less benefits (late checkout, member Wi-Fi) behave as before.
- **Opt-in is per enterprise campaign** (`enterpriseCampaignId` on a source + `data/participation.ts`), so a campaign's offer and its landing-page link share one participation decision. A hotel with no `opted_in` record is not participating, and a non-participating campaign source is out of scope for that hotel (`assessSource(...).participating`). The new campaign "Winter Double Up" (2X points, US) runs Jan 11 – Feb 28, 2027 stays. It is a separate source from the existing global "Holiday Double Points", which several Courtyard corpus emails rely on. W opted in; the franchised Courtyard declined.
- **Past emails library**: four short approved examples (two per brand) with no prices or dated offers, because examples teach voice and must never become fact sources.

## Supplement — B2 authority map, owner routing, regional rules first (F8, F11, F12)

- **The authority map augments, not replaces, the verifier** (`lib/authority/map.ts`). Scope, dates and value matching still decide whether a source backs a claim; the map says who has the final word in each content category and what may modify it. The verifier uses it in three ways: legal is evaluated first and overrides everything (F11); loyalty entitlements may change only through the exception register (F9, B4); an enterprise campaign needs the hotel's opt-in (F13, B4). Each verdict records its category and authority, shown on the claim card.
- **One extra row: "Property offers and packages → property"**, alongside the brief's seven. Property promotions already exist in the registry and are neither enterprise campaigns nor rates.
- **Regional rule sets (F11)**: `legalRuleSet(region, …)` returns the approved, in-force legal rules scoped to the campaign's region tag. `evaluateLegal` runs as step 1 of `analyzeClaim` (restricted language and total-price disclosure). The `/how-it-works` page lists each region's rule set. Changing only the region tag of a campaign changes the result (tested: "Best Rate Guarantee" passes under US rules and escalates under EU rules).
- **Decision table grew from 10 to 15 rows** (rules here; the detectors that set the new flags come in B4): UNAPPROVED_LINK (ESCALATE, after the legal rows), EXCEPTION_ACTIVE (ESCALATE, after conflicts, before contradictions, so an active exception beats the matching enterprise entitlement), NOT_PARTICIPATING (CLARIFY, before OUT_OF_SCOPE because it is the more specific reason), LINK_NOT_REGISTERED and UNRESOLVED_PLACEHOLDER (CLARIFY, before NO_SOURCE). Rows carry a group (legal → conflict → gap → pass). The decision-table test was rewritten for 15 rows: it keeps every original assertion with renumbered rules and adds "legal overrides every other flag".
- **Routing (`lib/authority/routing.ts`, pure)**: legal results → Legal; opt-in questions → the hotel's offer owner (who decides participation); link results → Brand Digital; a source in scope for this hotel → its owner; a source belonging to another hotel or brand → *this* hotel's owner for that content type (previously the other hotel's owner, who can't approve anything here); no source → routed by content type and operating model. Each verdict carries a one-line `routedBecause`.
- **Saved review key bumped to `claimcheck.review.v2`**: verdicts now carry `authority` and `routedBecause`, so v1 reviews saved in a browser are ignored rather than rendered with missing fields.

## Supplement — B3 corpus v2 (written and committed before the new detectors)

- **`data/corpus/v2`: 11 emails (`V2-01..11`, 9 with planted mistakes + 2 clean controls), 13 planted mistakes, 69 annotated correct claims.** Each new error type appears at least twice: link to another brand's or an unknown domain (3), invented link on an approved domain (2), perk replaced by a property exception (2), offer at a hotel that did not opt in (2), unresolved `[NEEDS SOURCE: …]` placeholder (2), claim added after the last check (2). The original corpus was not touched.
- **"Claim added after editing" is represented with `previousEmail`**: the version that was checked, plus the edited final text. Scoring uses the final text (what would be sent); a corpus test checks that the planted text is absent from the checked version. B5 uses these pairs to test staleness.
- **Expected verdicts follow the new decision table**: an other-brand/unknown domain → ESCALATE `UNAPPROVED_LINK`; an unregistered page on an approved domain → CLARIFY `LINK_NOT_REGISTERED`; the Platinum breakfast promised during W Riverton's exception → ESCALATE `EXCEPTION_ACTIVE`; Winter Double Up at the Courtyard that declined it → CLARIFY `NOT_PARTICIPATING` (its registration link is part of the same mistake); placeholders → CLARIFY `UNRESOLVED_PLACEHOLDER`; free valet at W / an airport shuttle at the Courtyard added after the check → ESCALATE `CONTRADICTS_SOURCE`.
- **The generator script only checks that every annotated span exists verbatim**; the extractor was not run on v2 before this commit. Campaign windows were checked by hand against the intended sources.
- **Pre-detector baseline (mock, recorded in `eval-results/baseline-v2-before-detectors.json`)**: 6/13 caught (46.2%), 6/13 with the expected verdict, 1/69 false positives (the exception's "$20 food and beverage credit" → NO_SOURCE), 56/69 correct claims extracted, provenance 67/67. Links and placeholders are not extracted at all yet. The exception and opt-in cases are caught but for the wrong reason (CONTRADICTS_SOURCE / OUT_OF_SCOPE).
- **Error-type test for the main corpus now lists only the original types**: the v2 types are covered by the v2 test instead.

## Supplement — B4 detectors and rules (F5, F6a, F9, F13)

- **Links (F5)**: a new extractor family reads `http(s)://`, `www.` and bare `domain.tld/path` links (trailing punctuation stripped) at the highest priority, so URL fragments never become other claims. Matching uses a canonical key: https, lower-case host without `www.`, no query string, fragment or trailing slash (UTM tags don't break a match). Order: domain policy first (another brand's domain or an unknown domain → ESCALATE `UNAPPROVED_LINK`, even if the page is registered for the other brand), then the repository (approved domain, page not registered → CLARIFY `LINK_NOT_REGISTERED`), then the usual scope and date checks for registered pages (another hotel's page → OUT_OF_SCOPE; an offer page past its publish window → EXPIRED; a declined campaign's page → NOT_PARTICIPATING).
- **Link verdicts cite the registered alternative** (the in-scope page sharing the most path words, then booking > property > offer; never an internal FAQ page) as their source, and the fix replaces the URL with it. This keeps provenance at 100% without inventing a "domain policy" source, and the fix can only offer repository URLs.
- **Placeholders (F6a)**: `[NEEDS SOURCE: …]` (case and spacing tolerant) is its own claim → CLARIFY `UNRESOLVED_PLACEHOLDER`, routed by the words inside it (rate, fee, points/tier, amenity, link, else offer) and the hotel's operating model. A placeholder counts as an explicit "no source found" for provenance. The template drafter now writes a placeholder where it used to drop a fact silently: a missing rate, a package price whose sources disagree, an offer named in the brief that has no valid source. The LLM prompt asks for the same behavior, allows only registered URLs, and includes two approved past emails as voice-only examples. An LLM draft is accepted when every non-PASS claim is a placeholder (`lib/generate/accept.ts`), and the note counts them. The existing generator test now allows placeholders and nothing else.
- **Member tiers**: the extractor tags feature and credit claims with a tier named in the same sentence (Silver…Ambassador; the base "Member" tier is never a gate). Tier-limited benefits and exception substitutes only match copy that names that tier or a higher one.
- **Exceptions (F9)**: if every source backing a claim is an entitlement that an approved, in-date exception at this hotel replaces, the claim is ESCALATE `EXCEPTION_ACTIVE`. If another source also backs it, e.g. a package that includes breakfast, it is not flagged. The substitute is itself a candidate source: "$20 food and beverage credit" for Platinum members passes; without the tier it is unsourced; a different amount contradicts it. The fix is a new `replace_sentence` kind that swaps the sentence for the guest-facing copy approved with the exception (`substitute.approvedCopy`), so the wording is approved, not generated. The no-invention test now covers sentence-level fixes, walking nested source values.
- **Opt-ins (F13)**: when the most relevant source is an enterprise campaign this hotel did not opt into, the result is CLARIFY `NOT_PARTICIPATING` (OUT_OF_SCOPE is reserved for brand/property/region scope). For "most relevant", fallback ranking now counts brand/property/region scope only, so a declined campaign that covers the dates outranks an expired promotion that doesn't. Each campaign-backed verdict shows a participation check with the decision record.
- **Results on corpus v2 (mock)**: 13/13 caught, every one with the expected reason code, 0/69 false positives, 69/69 correct claims extracted (before the detectors: 6/13, 1/69). One unlabeled flag remains: the V2-10 subject "Park free in November" goes to CLARIFY through the unreviewed-sentence safety net. It is a vague free-parking promise, and it was left as-is, not tuned away. The original four sets are unchanged. v2 was used to verify these detectors, so it is not an unseen-data estimate. The holdout written after this work is (B7).
- `scripts/reasons.ts <set>` prints expected vs. actual reason codes per planted mistake (debug aid, takes the set name as an argument).

## Supplement — B5 review flow (F7, F10, F14)

- **Edit after check (F14)**: every check response carries the exact text and campaign it checked plus the SHA-256 of the text (subject, preheader and body). After the first check, the review no longer re-checks on its own: an edit to the text or campaign marks the results "Stale: re-check needed", and the email preview becomes a word-level diff (LCS) with added text highlighted and removed text struck through. Claim cards dim and their actions disable, and approval locks until a re-check runs.
- **Hash-locked approval**: `checkAction` records each check (text hash + campaign key) in `/.runtime`. `approveAction` hashes the text it is asked to approve and refuses unless (a) it equals the hash the reviewer's last check returned and (b) the server recorded a check of that exact text and campaign (`hashLock`, pure and tested). The audit record, its Markdown and the activity log carry the approved text's SHA-256. New runtime fields have defaults, so existing state files still load. The saved-review key moved to `claimcheck.review.v3`.
- **What to do next (F7, F10)**: every CLARIFY and ESCALATE carries `nextSteps`: a plain-language action per reason code, the routed owner role, the owner's approved FAQ link (from the link repository), a sample helpline, the response SLA (24 business hours, sample) and who it escalates to. A test asserts this on 100% of non-PASS verdicts across all corpora and scenarios. The audit Markdown includes the next step for each claim.
- **Already implemented before the supplement (F7)**: the review timer (starts when Step 4 opens, stops at approval, durations stored as sessions), the 1–5 usefulness rating after approval, and plain-language explanations on every claim card. They were kept as they were.
- **Three new one-click scenarios**: "W pool party: perk replaced by exception" (ESCALATE → apply the approved substitute → all PASS), "Courtyard double points: hotel didn't opt in" (CLARIFY NOT_PARTICIPATING → remove → all PASS) and "Edit after check: marketer adds 'free valet'" (all PASS → a "Simulate the edit" button applies a scripted edit → stale → re-check → ESCALATE). In the edit scenario's preheader, "rooftop included" was reworded: the unreviewed-sentence safety net correctly flagged it as a vague "included" claim.
- **The axe test caught a contrast problem** in the new next-steps box (grey labels on light blue); the labels now use ink color. The a11y test's scenario selector was made specific because two scenario titles now start with "W pool party". Playwright: 17/17 (one new edit-after-check test).

## Supplement — B6 pages (F1, F2, F3, F10)

- **SCQ (F1)** lives in `data/scq.ts` (shared by the overview panel and the SME pack). The complication cites the same modest evidence as `/why`.
- **`/brand` (F2)**: the three definitions; brand fidelity drawn as factual gate + voice score + compliance gate; the W and Courtyard profiles side by side, each with an approved past-email example; and "how voice shaped the design". Brand fidelity is also a pure function (`lib/voice/fidelity.ts`), shown as a pill in the check step. Compliance = legal-rule, fee-disclosure, unapproved-link and brand-naming issues; every other open result fails the factual gate. "On brand" additionally needs a voice score ≥ 3/5 — team policy for the POC, stated on the page. The score never approves or blocks anything.
- **`/data-sources` (F3)**: the inventory grouped by level, each entry with "why it's needed" highlighted; the authority map; the ownership index (routing by operating model plus SLA, escalation, helpline and FAQ per owner). Record counts include every linked record type; a "view in registry" link appears only for entries whose records are registry sources, and `/sources` gained an inventory filter (`?inventory=`).
- **SME briefing pack**: `/api/sme-pack?format=md` (SCQ, inventory with reasons, authority map, ownership index, 10 open questions for a data-governance expert) and `?format=csv` (one row per inventory entry, for SMEs to annotate). Both are pure functions of committed data and are tested.
- **Owner inbox SLA (F10)**: tickets carry `dueAt` = creation + the owner's SLA in business hours. Business hours = all hours of Monday–Friday, in UTC so the demo is deterministic. The inbox shows a live countdown ("Due in 23h 59m" / "SLA passed") and a demo clock. "Simulate 24 business hours passing" moves a runtime clock offset forward and auto-escalates every open ticket past its SLA to the owner's escalation role, once, with an activity-log entry. Activity-log timestamps stay real time; the demo clock is shown separately. Owners with no tickets collapse into one line, because the index now has ten owners.
- **Accessibility**: axe caught grey-on-tint text in the SLA pill; fixed. `/brand` and `/data-sources` were added to the render and axe lists. Playwright: 20/20.
- The Courtyard December draft rate's note now names the owner's revenue manager (the hotel is franchised), not Marriott Revenue Management.
- Dev aids: `scripts/screenshots.ts` (full-page screenshots of routes) and `scripts/demo-shots.ts` (drives the review → inbox → stale flow and screenshots each state). Both need a running server.

## Supplement — B7 evaluation (v1 / v2 / combined / holdout v2, fabrication stress test)

- **Holdout v2 (`HV-01..08`, 15 planted mistakes, 54 correct claims) was written after the B4 detectors and committed before its first run** (commit "B7 (1/2)"). The phrasing differs from corpus v2: `www.`/bare-domain/UTM links, a Titanium tier, lower-case placeholders without a colon, a price edited after a check, a third-party nightlife domain. Before that commit, one line was reworded: the anti-overfitting guard showed that "guaranteed lowest rate" already appeared verbatim in the template generator's demo-error sentence. No pipeline run had happened at that point.
- **Holdout v2 first run (mock), reported as-is**: 15/15 caught, 15/15 with the exact expected reason, 75/75 provenance, 54/54 correct claims extracted, **4/54 false positives (7.4%)**, plus 1 unlabeled flag. All five come from one email: its campaign's stays begin Nov 6, but the offer it promotes (Winter WET Deck Sessions) covers stays from Nov 7. On inspection, the verifier's CLARIFY / PARTIAL_COVERAGE is the temporal-authority rule working, and the error is in the annotation, not the verifier. The committed holdout was not edited, and the number stays as reported.
- **The evaluation page now has tabs**: original corpus, corpus v2 (with its pre-detector baseline 6/13 shown), original + v2 combined (scored together as one report), Holdout v2 (fresh), Holdouts C/B/A. Each tab has a provenance note. The old Holdout B banner ("has not been used to tune anything… the most honest estimate") was no longer true after the earlier session's holdout-B fixes and was replaced. The overview's headline tiles now use the combined corpus and Holdout v2. The CSV export includes v2 and Holdout v2. The in-app "Run evaluation" and the CLI compute every set from the corpus.
- **Fabrication stress test (F6c)**: five fixed briefs (`data/fabrication-briefs.ts`, data, not logic) each ask for two facts the sources don't have. The grid is temperature {0.2, 0.7, 1.0} × voice {neutral, strong} × 3 runs = 90 drafts. Each draft is scored by the independent verifier. *Unsupported-claim rate* = non-PASS claims other than placeholders ÷ non-placeholder claims. *Placeholder compliance* = missing facts covered by a `[NEEDS SOURCE: …]` whose text names them ÷ missing facts asked for. Merely mentioning the missing thing ("a spa credit of [NEEDS SOURCE…]") still counts as an unsupported claim, because it asserts the thing exists. Failed calls are counted separately, not scored.
- **The sweep uses `CLAIMCHECK_FABRICATION_MODEL`, default `claude-sonnet-4-6`**: Claude Opus 5.5 rejects `temperature` with a 400, and Claude Sonnet 5.5 rejects non-default values, so the app's drafting models can't run a temperature sweep. Sonnet 4.6 accepts sampling parameters. This model substitution is required by the brief's temperature dimension. Drafting in the app itself still uses `CLAIMCHECK_MODEL`.
- **Not run in this build — no API key.** `npm run eval:fabrication` and the page's button refuse to run without a key, and the page shows "Not run yet: requires an API key". No `eval-results/fabrication.json` is committed, because no numbers exist.

## Supplement — B8 brand packs (F15)

- **A brand pack is one `Brand` object in `data/brand-packs/<id>.ts`**, registered in `data/brand-packs/index.ts`. It holds everything the code used to special-case: voice profile, exclusive vocabulary, link domains, chip colors (`theme`), the template drafter's copy (`copy` templates with `{placeholders}` filled only from approved sources, plus amenity order), register words for the voice rubric, and name masks for the blind test. `data/brands.ts` re-exports the packs, so existing imports keep working.
- **`BrandId` is now a validated string**, not a two-value enum. Every `isW` branch and `"w-hotels"`/`"courtyard"` literal in `lib/`, `app/` and `components/` was removed: the drafter, voice scorer (register rival = the strongest other brand), blind test (guess buttons, masks, machine baseline over all brands), brand chip and blind-test answer validation all read the packs. The W and Courtyard drafts are unchanged; the tests that check every generated claim passes and that injected errors are caught still pass. The `w`/`cy` badge tones were removed; the chip now takes its colors from the pack (same colors, same contrast).
- **The third brand exists only in tests** (`tests/fixtures/example-brand.ts`, fictional "Example Stays", franchised, with a rate, a no-fee source, a fact sheet, an offer, an exclusive-terms rule and a registered link). `tests/brand-packs/third-brand.test.ts` proves, with no code change, that: it validates; the drafter writes in its copy from its sources and only its registered link, with every claim passing; its facts verify and route to franchisee owners; its exclusive term passes in its own email and escalates in a W email (and W's term escalates in its email); its link escalates in a W email; and the voice rubric scores it. The same test fails if any logic file mentions it or hard-codes a registered brand id.
- **`docs/ADD_A_BRAND.md`** lists the steps: pack file, one registration line, properties (with operating model), sources (rates/fees, offers, exclusive-terms rule mirroring the pack, links), optional voice examples, scenarios and corpus, then the checks. It says plainly what stays unchanged: owners and enterprise content.

## Final refinement — Marriott-scale registry, logic fixes, UI pass (Oct 22, 2026)

Every change below was checked claim by claim against all six corpus sets with `scripts/verdict-snapshot.ts` (a new dev
aid that snapshots every claim's verdict and diffs two snapshots). No corpus file was edited.

**Data (all SAMPLE unless PUBLIC, every record with `groundedIn`)**
- **Scope stays W + Courtyard (sponsor-approved), but the registry is now Marriott-shaped**: 131 sources (was 72) for
  4 hotels. Rationale: the sponsor's biggest ask was data completeness, and depth inside the agreed scope shows it
  without reopening the scope decision. Data test bound raised from 35–100 to 35–250 sources (BUILD_BRIEF's ~35–50
  was a floor for the first build, not a ceiling).
- **Courtyard Riverton Airport (managed)** added: the same brand under a different operating model, so rate and offer
  questions route to Marriott teams instead of the franchisee; it has a pool, whirlpool and free airport shuttle that
  the downtown Courtyard doesn't, approved December rates while downtown's are still a draft, a Park, Sleep & Fly
  package, and it declined the spring campaign.
- **Rate grid** (more room types and months per hotel, via a small `rate()` builder), **optional fees** (pet,
  parking), **seasonal offers** (Black Friday flash sale with a 5-day publish window, a draft spring proposal,
  Weekend Recharge, Lisbon New Year), **elite benefits** (Silver/Gold/Platinum/Titanium bonus points, Gold+ upgrade,
  Platinum 4 pm checkout, welcome gift), **a second enterprise campaign** (Spring Getaway Bonus) with opt-ins, more
  registered links. New amounts were chosen not to coincide with amounts used in the corpus, so the registry growth
  can't silently turn a planted wrong price into a match.
- **Fact sheets list what each hotel has**, plus explicit "not available" entries only for amenities guests expect
  from the brand tier (pool, spa, valet, bar, shuttle, club lounge…). Anything else unlisted stays NO_SOURCE → ask the
  owner. New fact-sheet vocabulary: concierge, business center, laundry, accessible rooms, 24/7 market, club lounge,
  kitchenette, bikes, mobile key; welcome gift as a perk. The W sheet now lists its DJ programming (a gap exposed by
  the offer-naming fix below).
- **Legal rule sets** gained four PUBLIC rules: US CAN-SPAM (FTC compliance guide), EU ePrivacy Directive 2002/58/EC
  Art. 13, FTC Green Guides (16 CFR 260, eCFR), and EU Directive 2024/825 (applies from Sep 27, 2026, so its publish
  window starts then). The EU Price Indication Directive's prior-price rule was *not* added: it covers goods, not hotel
  stays.
- **Claim substantiation file (`INV-SUBST`, governance level)** — the evidence behind restricted wording: the existing
  Best Rate Guarantee record moved here, plus a LEED Silver certificate (airport only) and a renewable-electricity
  contract (W, expires Dec 31, 2026 — a dated substantiation, so the same sentence passes in November and escalates in
  January).
- **Retired program names** (Marriott Rewards, The Ritz-Carlton Rewards, SPG, Starwood Preferred Guest) are a brand
  rule; W suite names (WOW Suite, Extreme WOW Suite) joined W's exclusive vocabulary.

**Logic (generic; each with a unit test)**
- **An offer's inclusions back a perk claim only when the email names the offer** (in the sentence or anywhere in the
  email). Before, any valid offer anywhere in the registry backed "free breakfast", so adding offers could silently
  legitimize a fabricated perk. Snapshot: one change (TE-W04 "live DJ sets", which had passed only through an unnamed
  offer); it passes again from the W fact sheet.
- **Date claims are judged on their own window**: the source must be approved, in scope and publishable on the send
  date, and the stated dates must fall inside its window; whether the campaign's stay dates fit the offer is the offer
  claim's job. Fixes the known main-set false positive (TE-W09 "book by December 15": PARTIAL_COVERAGE → PASS); the
  same email's "January stays" now escalates as contradicting the promotion's stay window (the planted mistake stays
  caught with its expected verdict on "double points"). Claim cards show "contains the stated dates" checks for dates.
- **A fact sheet is only cited for its own hotel** (another hotel's sheet produced a misleading OUT_OF_SCOPE once the
  airport hotel listed a whirlpool).
- **Room-type-aware rates**: a nightly price is checked against the room type its sentence names (nearest before the
  price, longest name wins), so the King rate no longer backs "Two Queens for $159". Snapshot: no corpus change.
- **Elite bonus points** ("Platinum Elite members earn 50% bonus points") are a percent of points, checked against the
  named tier — before, they were read as a 50% price discount and escalated.
- **Retired names escalate** (CONTRADICTS_SOURCE, Brand Standards) with the current name as the suggested fix.
- **Environmental claims** are a fourth restricted category: US → substantiation required (a matching record on file
  passes); EU → Legal reviews every one.
- **Email-level checks** (`lib/verify/email-checks.ts`): the region's `email_requirements` rules (opt-out + sender
  address) and the brand's own required elements are checked once per email. A missing element blocks approval like
  an unresolved claim (same override rule), counts as a compliance issue in brand fidelity, and is written to the
  audit record. Footer address patterns now include Drive/Lane/Place/Plaza/Square/Parkway/Avenida.
- **Optional fee names of three letters** ("pet fee") now find their source.
- **Head-noun stemming** strips "-es" only after s/x/z/ch/sh ("bikes" → "bike", not "bik"). Snapshot: no corpus change.

**Results (mock, all sets, before → after):** main FP 1/190 → 0/190 · combined FP 1/259 → 0/259 · Holdout C 14/15 →
15/15 (exact 15/15) · Holdout v2 FP 4/54 → 3/54 · every catch rate otherwise unchanged · source + owner 100% on every
set. **Freshness:** Holdout C's last miss closed through the new fact-sheet vocabulary, so it is no longer unseen for
that item; Holdout v2 was not used to drive any change (its improvement came from the W fact-sheet completion the
TE-W04 regression exposed), and its first-run numbers stay on record.

**UI**
- Check step: the voice score folded into the brand-fidelity control (the sticky summary bar fits one row at 1440 px —
  NEXT_RUN_PLAN C7); an email-level checks panel; stale claim cards are dashed, desaturated and badged "Stale".
- Approval lists missing required elements next to unresolved claims. Campaign step: a hotel profile (operating model,
  owners, mandatory fee) and scenarios grouped into "Demo path" and "More checks". Four new scenarios.
- Registry: per-type stats and collapsible groups (collapsed by default; any filter expands them). Overview: "registry
  at a glance". Inbox: the activity log uses the demo clock, and "SLA just passed" replaces "passed 0m ago" (C7).
- Fix found during the visual check: brand fidelity reported "facts (-1)" when only an email element was missing.

## Data sources pass — authority map shows legal on top, other categories as peers (Oct 23, 2026)

- **The map had been shown as an 8-step ladder** (numbered 1–8, "8 rules, checked in order", "if a higher rule applies,
  it decides the result no matter what lower sources say"). That was not how the verifier works. `categoryOf()` puts
  each claim in exactly one category, and `analyzeClaim` never reads `precedence`. Only legal is checked ahead of the
  others (step 1 on every claim, hard-coded), and links are judged by the link repository alone. Experiment: reversing
  the precedence of rows 2–8 changed 0 corpus verdicts, and all tests still passed.
- **Now**: legal is a band across the top marked "Checked first, on every claim". The other 7 categories follow
  unnumbered, with the note that each claim belongs to exactly one of them. The routing explorer shows "checked first" or
  "the only category that decides this claim" (was "rank N of 8"). Inventory rows drop "(rule N)", and the SME pack drops
  its "Order" column and adds the same explanation. `precedence` is kept as display order (documented as such).
  `evaluationOrder()` (used only by a test) is replaced by `isCheckedFirst()` and `inDisplayOrder()`. No verdict changes.
- The real "overrides" happen inside a single category, not between categories: the exception register can change
  loyalty, and the hotel's opt-in controls an enterprise campaign.

## Local LLM via Ollama (post-M10)
- **`CLAIMCHECK_LLM=ollama` adds a local provider** next to Anthropic (`OLLAMA_URL`, `CLAIMCHECK_OLLAMA_MODEL`, default `nemotron-3.5-lightning:30b` since the bake-off below; originally `qwen3.5:35b-a3b`). Same Zod validation and `{ ok: false }` fallback; mock mode stays the default and the verifier stays deterministic. Anthropic remains selected by `ANTHROPIC_API_KEY` when `CLAIMCHECK_LLM` is unset.
- **Original model choice: `qwen3.5:35b-a3b`** (MoE, ~3B active params, 22 GB download) for the DGX Spark (GB10, ~121 GiB unified memory). Measured: ~20 GiB resident with a 16k context, ~77 tok/s generation, ~2.5k tok/s prompt processing; draft ≈ 7 s, extraction ≈ 20 s, voice ≈ 7 s. Larger candidates (gpt-oss:120b 65 GB, qwen3.5:122b-a10b 81 GB, qwen3-coder-next 52 GB) were rejected because unified memory is shared with the OS and the other services on the box.
- **`/api/generate`, not `/api/chat`**: with Ollama 0.30.11 + qwen3.5, `think: false` on `/api/chat` silently disables the JSON-schema `format` constraint (the model then emits fenced JSON). `/api/generate` with `think: false` enforces it. A fenced-JSON fallback parse is kept in case a model/server combination ignores `format`.
- **120 s timeout for local calls** (vs 25 s hosted): the first call after idle loads the weights (~17 s).
- **First LLM-mode evaluation, `qwen3.5:35b-a3b`** (`eval-results/latest-llm.json`, local model, 0 failed calls): Main 47/47 (unchanged), Holdout A 15/15 (unchanged), **Holdout B 12/12 caught (mock: 8/12), 9/12 exact (mock: 6/12), 47/53 correct claims extracted (mock: 43/53)**, false positives 5/53 (mock: 4/53; new: "one-fifth off" → CONTRADICTS). The extra pass also raises unlabeled non-PASS flags (Main 0 → 38, Holdout A 0 → 5), i.e. it adds review noise; reported as-is, not tuned.
- **Model bake-off (2026-10-27) → default switched to `nemotron-3.5-lightning:30b`** (23.9 GiB loaded, needs Ollama ≥ 0.40). Four models that fit the memory budget were run one at a time on Main + Holdout A extraction plus the five demo scenarios' drafts and voice scoring. Holdout B was deliberately left out of the selection. The rules alone already catch every planted error on those two sets, so the comparison is about noise, drafts, speed and reliability:
  - `nemotron-3.5-lightning:30b`: 0 failed calls, extraction ≈ 8 s, 28 unlabeled flags, 0 Holdout A false positives, 7/87 draft claims not PASS, 48/51 Holdout A claims extracted.
  - `qwen3.5:35b-a3b`: 0 failed calls, extraction ≈ 13 s, 37 unlabeled flags, 1 false positive, 9/97 draft claims not PASS, 50/51 extracted.
  - `gpt-oss:20b`: 25 of 38 extractions and all 5 drafts returned "output truncated" (its reasoning can't be switched off), ≈ 62 s per call. Rejected.
  - `muse-glimmer:30b`: every call returned output that didn't match the schema, ≈ 42 s per call. Rejected; this may be a format-compatibility issue rather than model quality.
- **LLM-mode evaluation with `nemotron-3.5-lightning:30b`** (`eval-results/latest-llm.json`, 0 failed calls), run after the switch: Main 47/47, 1/190 false positives, unlabeled flags 22 (qwen: 38). Holdout A 15/15, 0/51 false positives. **Holdout B 12/12 caught (qwen: 12/12), 8/12 exact (qwen: 9/12), 45/53 correct claims extracted (qwen: 47/53), false positives 4/53 (qwen: 5/53).** Holdout B comes out about even between the two; the switch rests on speed, lower noise and cleaner drafts. Differences of one or two items are within run-to-run variation for an LLM. Reported as-is, not tuned.
- **LLM restricted-language claims must contain restricted wording** (`restrictedLanguageCues` in `data/lexicon.ts`, checked in `lib/llm/client.ts`, plus a prompt line saying taglines aren't claims). Found while preparing the demo in LLM mode: the model labelled subject-line taglines ("…, turned all the way up", "…, simplified") as superlatives, so the clean scenario escalated and the December-rates flow could never reach all-PASS. LLM-mode eval after the change: unlabeled flags Main 22 → 6, Holdout A 6 → 2, Holdout B 7 → 3, with no change to false positives or exact verdicts. Holdout B caught 12/12 → 11/12: the miss is a "hot tub" perk the model didn't extract this run (run-to-run variation; the check only touches restricted phrases). Both superlatives were still caught. In the EU scenario the LLM pass now adds one legitimate escalation, the comparison "for less" in the subject line, so the e2e test accepts one or more escalations there. Playwright timeouts were raised so the e2e suite also passes in LLM mode (16/16 in both modes).

## Merge of `improvements/holdout-b-fixes` into `main` (Oct 27, 2026)
- **Both lines kept.** The branch (Holdout C, supplement B1–B11, Marriott-scale registry, UI pass, data sources page) and `main`'s local Ollama provider were merged; `lib/llm/client.ts` keeps the branch's per-call model/temperature options and configurable hosted timeout alongside the Ollama path (which honours the same options). The eval CLI keeps `@next/env`'s `loadEnvConfig`.
- **Fabrication stress test with a local model**: with `CLAIMCHECK_LLM=ollama`, `fabricationModel()` defaults to the configured local model (it accepts `temperature`), not the Anthropic default.
- **SME pack entry point restored on `/data-sources`.** The branch's last commit added `SmePackDrawerButton` but never rendered it, and dropped the export links, so the page had no way to reach the pack and the e2e test failed on the branch itself. The header now has *Preview pack* plus Markdown and CSV downloads.
- **Comparatives need a comparator in the LLM gate.** "less/better/lower/cheaper" were removed from `restrictedLanguageCues`; "than"/"anywhere"/"nowhere" still qualify, matching the rule patterns. Otherwise taglines like "Weekends, for less" escalated a clean US scenario in LLM mode.
- **Verification after the merge**: `tsc`, eslint, vitest 295/295, `next build`, Playwright 25/25 in mock mode and 25/25 in LLM mode. Mock eval unchanged from the branch. LLM-mode eval (`nemotron-3.5-lightning:30b`, 0 failed calls): Main 47/47, 0/190 FP · V2 13/13, 0/69 FP · Holdout A 15/15, 0/51 FP · Holdout B 12/12 (10/12 exact), 0/53 FP · Holdout C 15/15, 0/45 FP · Holdout V2 15/15, 3/54 FP (same as mock). Unlabeled LLM flags: 6 / 4 / 2 / 3 / 2 / 0. Holdouts B and C were used to drive the branch's fixes, so they are no longer unseen; these numbers show the LLM pass adds no false positives, not generalization.
- **Demo scenarios in LLM mode**: 11 of 12 give the same verdicts as mock mode; Courtyard Airport adds 1 CLARIFY ("Sleep near the runway", a location claim the rules don't extract).

## Release 4 — temporal authority over time (branch `improvements/temporal-depth-and-rigor`, Oct 28, 2026)

Before any logic change, every corpus verdict was snapshotted (`scripts/verdict-snapshot.ts`); after each step the diff is
0 claim-level differences unless noted.

**Send-window analysis ("when can this email go out?")** — `lib/temporal/send-window.ts`
- **The question it answers**: a check judges one planned send date, but marketers also need to know how long an email stays
  sendable and, if it isn't yet, from when. Holding the campaign's booking and stay windows fixed, the verifier is re-run
  for every send date from 60 days before the planned date to 90 days after, never past the end of the booking window
  (sending after booking closes makes no sense). The schema already requires send ≤ booking end.
- **Exact, not sampled.** Inside the verifier the send date is read in exactly one place: `assessSource` compares it with
  a source's publish window (a grep confirmed every other use is display text; the extractor uses it only to infer years,
  so claims are extracted once). Verdicts are therefore constant between dates where some publish window opens (start) or
  has just closed (end + 1), and the sweep evaluates only those breakpoints (10–15 verifier runs instead of ~150). A test
  compares this with a brute-force day-by-day sweep on three scenarios and around every breakpoint of every scenario.
- **Persistent vs. time-sensitive claims.** Most problems don't depend on the date (a missing fee disclosure, restricted
  wording, a draft rate). A claim that fails on every date in the range is reported as persistent ("moving the date won't
  fix it"), and the window is computed over the claims that can pass, so the panel can say "fix this one issue; the rest
  works Oct 15 – Nov 20". Without this split, 9 of 13 scenarios reported "no window", which told a marketer nothing.
- **"Move send date and re-check"** changes only the send date (booking and stay windows stay as the brief set them) and
  re-runs the server check, so the result is a normal, hash-recorded check. The audit record stores the window
  (`sendWindow`), and the approval step shows it.
- **New demo scenario "W Black Friday flash sale — scheduled too early"**: the flash sale may only be advertised Nov 27 –
  Dec 1 (registry data that existed before this release); scheduled for Nov 24, 8 of 10 claims are CLARIFY / NOT_YET_VALID;
  the analysis finds Nov 27 – Dec 1, and moving the date makes all 10 pass.
- **Chart colors were validated, not eyeballed.** The dataviz validator hard-failed the app's CLARIFY text amber
  (`#b45309`) against ESCALATE rose for unlabeled marks (normal-vision ΔE 11.5 < 15; deutan 5.7). Marks now use amber-600
  `#d97706` (CVD ΔE 11.0, normal-vision ΔE 20.0, every mark ≥ 3:1 on white) as separate `--color-mark-*` tokens; chips and
  text keep their colors. The chart also ships with a legend (icon + label), a keyboard-reachable whole-email row and a
  table view. The axe pass caught two problems in the first version (an `aria-label` on a plain span; a color-only link);
  both fixed.
- **Template drafter fix (found by the new scenario).** For an offer the brief names but no valid source backs, the drafter
  wrote `Black Friday Flash Sale: [NEEDS SOURCE: …]` — the bare name outside the placeholder is itself an unsupported claim
  (the fabrication test's own definition), so the "generator never emits a non-PASS claim except placeholders" test failed.
  The name now stays inside the placeholder. No existing campaign had reached this branch; the verifier is untouched.

**Approved-email monitoring ("approval is a point in time")** — `lib/review/drift.ts`, `/approved`
- **Why**: hash-locked approval guarantees the *text* didn't change after its check, but the *registry* keeps changing
  between approval and the send date. Every approved email is re-run through the same deterministic pipeline (exact text
  and campaign from the audit record) against the current registry, and compared claim by claim: worse (re-check before
  sending), better (an open question was answered) or unchanged. LLM-found claims at approval are compared by text but not
  re-extracted (monitoring stays deterministic).
- **A passed send date never hides an alert.** ClaimCheck doesn't send, so it can't know whether an email went out; and the
  demo data is fixed in late 2026, so on the presentation date (Dec 11) every scenario's planned date is already past.
  The card says so in a muted note and keeps monitoring.
- **Audit records now snapshot each cited source's windows**, so drift can be described precisely ("publish window Nov 1 –
  Dec 31 → Nov 1 – Nov 5"), and the stored text is re-hashed against the approved SHA-256.
- **Impact analysis before a change.** The registry's source panel lists the approved emails that cite the source and can
  preview, before saving, which approved emails an edit would change (`impactOf` compares the email under the current and
  the edited registry, so it shows that edit's effect alone). Saving an edit logs a "Drift" activity for each affected
  email.
- **Tamper-evident audit trail** (`lib/review/chain.ts`): each record is sealed with SHA-256 over its canonical JSON (keys
  sorted at every level) plus the previous record's hash, inside the same state update as the approval (so two approvals
  can't link to one head). `verifyChain` reports where an edit, deletion or reordering breaks the chain; records written
  before sealing count as legacy. A clearly labeled demo button edits the oldest record in place; both the chain check and
  the text hash catch it. Production would add a write-once store — the chain makes edits detectable, not impossible.
- **Navigation** now lists the workflow in order (Overview · Review · Owner inbox · Approved · Registry · Data sources ·
  Evaluate) plus a "More" menu for the explanatory pages; the registry and how-it-works pages previously had no nav entry.

**Evaluation rigor (E3)**
- **Wilson 95% intervals** (`lib/eval/stats.ts`) on every proportion. With n = 15, "15/15" is compatible with a true rate
  as low as ~80%; the textbook normal interval collapses to [100%, 100%] there, which is why Wilson is used.
- **First runs from git, not from memory.** `scripts/first-runs.ts` reads each fresh set's first recorded run with
  `git show <commit>:<file>` and records both commits (set written, first run), so every number in
  `eval-results/first-runs.json` can be re-derived. Fresh sets at first contact: Holdout A 11/15, Holdout B 8/12, Holdout C
  3/15, Holdout v2 15/15 — pooled 37/57 (64.9%, 95% CI 51.9–76.0%). Corpus v2's first run (6/13) is kept separate: it
  measured error types whose detectors didn't exist yet, not generalization.
- **Ablation changes information, not code.** Each configuration transforms the registry the verifier reads (windows
  always open; every source applies everywhere; everything approved; no legal rule sets) or switches off the safety net, so
  "full" is the shipped system by construction (a test checks it reproduces the normal evaluation of every set). Place-blind
  keeps legal rule sets in their jurisdiction (that's a separate layer) but makes substantiation evidence global.
  Pooled over all six corpora (each email once, 117 planted mistakes): full 117 (96.8–100%) · time-blind 108 · place-blind
  96 with false positives 3 → 23 · status-blind 113 · no legal rule sets 113 (exact verdicts 115 → 94: superlatives still
  CLARIFY because no claim passes by default) · no safety net 117 · value-only grounding 72 (61.5%, 52.5–69.9%). The
  safety net adds nothing on the committed corpora — every planted mistake also matches a pattern — so its value had to be
  measured on unseen text.
- **Mutation and metamorphic testing** (`lib/eval/mutation.ts`): DIR operators make a passing claim wrong (or add an
  unbacked one); INV operators reword it without changing its meaning. Oracles need no annotation. Equivalent mutants are
  excluded by construction (new values avoid every registry amount, including all-in totals and discounted rates) or
  detected (a campaign change that leaves the claim backed by a *different* valid source). Campaign operators produce one
  mutant per email and backing source, and a macro score (operators weighted equally) is reported next to the total, so no
  operator's volume dominates. Operator bugs found during the first runs and fixed before the baseline: "send after the
  publish window" could never yield a valid campaign (publish windows outlast booking windows) → "send before it opens"; a
  link-path mutant edited a UTM query string, which link matching correctly ignores (an equivalent mutant, not a miss);
  an EU-region operator had no applicable seeds and was dropped.
- **Pre-registered held-out vocabularies.** The first baseline (commit "E3a") included held-out superlative wordings and
  facility words written before any fix. Because the held-out facility list shared the development sentence frame, a
  third held-out operator with different frames was added and committed ("E3a.2") — still before any extractor change.
- **Generic fixes from development survivors only, measured on held-out text (E3b).** (1) Comparison: negated-universal
  subject + competitive verb + price noun ("nobody … can beat this price"). (2) Safety net: a claim-free sentence offering
  access to "our <anything>" (people, channels and the hotel itself excepted) — the facility noun list was closed.
  Corpus verdicts: 0 claim-level differences (no new false positives or unlabeled flags).

  | Operator | Baseline | After the fixes |
  |---|---|---|
  | Superlative added — development wording | 64/73 (87.7%) | 73/73 (100%) |
  | Superlative added — held-out wording | 27/73 (37.0%) | 27/73 (37.0%) |
  | Unlisted facility — development words | 9/73 (12.3%) | 73/73 (100%) |
  | Unlisted facility — held-out words, same frame | 9/73 (12.3%) | 73/73 (100%) |
  | Unlisted facility — held-out sentence frames | 4/73 (5.5%) | 4/73 (5.5%) |
  | All DIR operators (non-equivalent mutants) | 840/1092 (76.9%) | 977/1092 (89.5%) |
  | INV operators (preserved) | 193/193 | 193/193 |

  **Reading:** each fix generalized along exactly the axis it was designed on (new nouns in a known frame) and not at all
  beyond it (new wordings, new frames). This is the quantitative case for the hybrid design: rules for precision and
  auditability, the LLM extraction pass (verified by the same deterministic verifier) for the long tail, and the
  unreviewed-sentence net as a floor. The held-out operators are now spent for these two fixes; a later fix needs a fresh
  held-out list. Baseline kept in `eval-results/mutation-baseline.json`.
- **Results files are tested for reproducibility.** Tests recompute the ablation and the mutation run and fail if the
  committed JSON differs (ignoring timestamps), so a number shown in the app can't silently drift from the code. After a
  logic or data change, re-run `npm run eval:ablation` and `npm run eval:mutation`. The mutation baseline is a historical
  record and is never regenerated.
- **`/research`** shows every figure from committed files (nothing typed by hand), including a NIST AI RMF 1.0 mapping
  labeled as the team's own, for discussion — not a compliance claim — and the Generative AI Profile's "confabulation"
  risk, which is the failure ClaimCheck is a control for. `docs/TECHNICAL_REPORT.md` is the written version; every
  interval it quotes was recomputed by script before committing.

**Integration API (E4)** — `lib/api`, `app/api/v1`, `/api-docs`
- **Dry-run only.** The API never writes state, approves or sends. Approval stays in the review workspace, where the hash
  lock applies; that keeps "a human makes every send decision" true for integrations too.
- **Two questions, not one.** `POST /api/v1/check` answers "what in this draft can't be backed?" (same verdicts as the
  workspace, tested on every scenario), and `GET /api/v1/approvals/{textSha256}?sendDate=` answers the last-mile question
  an email platform must ask right before sending: did a person approve this exact text, and does it still hold — stored
  text intact, audit chain verified, no drift against the current registry, send date inside the send window. Blockers
  come back in plain language. `POST /api/v1/scope` exposes step 2 (which sources apply).
- **One schema, three uses.** The same Zod schemas validate requests, type responses (a test parses real responses with
  them) and generate the OpenAPI 3.1 document (`z.toJSONSchema`, JSON Schema 2020-12 = OpenAPI 3.1's dialect), so the
  documentation can't drift from the implementation. Refinements (e.g., send ≤ booking end) are enforced at runtime but
  not expressible in the schema; they surface as 400s with issue paths.
- **Defensive edges.** Bodies over 64 KB → 413; invalid JSON → 400; schema violations → 400 with issue paths; a brand or
  hotel the registry doesn't know (or a hotel of another brand) → 400 `unknown_reference` instead of a 500. No
  authentication in the demo, stated on the docs page; production would add service credentials and rate limits.


**Pre-flight while drafting (E7)** — `lib/review/preflight.ts`, `components/review/preflight.tsx`
- **Why.** The problem statement asks for approved content *faster*. Until now, feedback started at Step 4, after the
  marketer had finished writing. The pre-flight moves it into the editor: whenever typing pauses (600 ms), the same
  deterministic check runs and the panel lists what wouldn't pass (most severe first, then in reading order) with the
  owner to ask, plus any missing required element. Clicking an issue selects its text in the editor.
- **A read, so a Route Handler, not a Server Action.** Next.js dispatches Server Actions one at a time per client
  (`node_modules/next/dist/docs/01-app/02-guides/server-actions.md`), so a check on every pause would queue ahead of
  real actions (generate, check, approve). The panel calls the public dry-run `POST /api/v1/check` with the send-window
  sweep off — the same request an authoring tool or CMS plugin would make — and aborts the request in flight whenever
  the text changes, so an older answer can never overwrite a newer one.
- **It can't approve anything.** It records nothing; approval still needs the recorded Step 4 check of the exact text
  (hash lock). With the LLM on, Step 4 can also find claims the rules miss, and the panel says so. A unit test checks
  that its counts, listed issues and missing elements equal the full rule-based check on every scenario.
- **Cost.** Median 3.5 ms per check (p95 5.9 ms) over the 13 scenario drafts × 20 runs on the development machine
  (WSL2, Node 22): the debounce, not the check, sets the latency.
- **Found while testing it, not fixed here.** Two misses in the rules, both in sentences whose *other* claim passes:
  "Kids eat free at the rooftop bar." passes on the rooftop bar, and "Late checkout is guaranteed for every guest." passes
  on the elite late-checkout benefit. The unreviewed-sentence net only looks at sentences with no claim at all, and skips
  a whole sentence if it contains boilerplate ("terms apply"). Handled in E8, held-out tests first.

**Risk wording inside backed sentences (E8)** — `lib/extract/rules.ts`, `lib/eval/mutation.ts`
- **E8a, pre-registration (committed before any extractor change).** Four new operators, all four word lists written
  in one edit before any fix. A host is a body sentence whose own claim passes (links excepted), one per email in
  rotation. *Development* (`rider`): free, guarantee or superlative wording appended before the closing punctuation
  ("…, and kids eat free"), including one shielded by boilerplate ("…, subject to availability"). *Held-out wording*
  (`rider-heldout`): other words, same position. *Held-out position* (`rider-frames-heldout`): the wording opens the
  sentence ("Guaranteed: …"). *Held-out control* (`inv-neutral-rider`, INV): wording that promises nothing, including the
  idioms "feel free" and "best of all"; verdicts must not change. No list names a lexicon feature, so no hotel's real
  amenities can back a mutant. Fixes may be developed against the development list only.
- **Pre-fix run** (`eval-results/mutation-baseline-e8.json`, a historical record, never regenerated): development 18/73
  (24.7%), held-out wording 24/73 (32.9%), held-out position 0/73, neutral control 73/73 kept. Every earlier operator is
  unchanged.
- **E8b, the fix (designed on the development list only).** The net now also looks inside sentences that have claims:
  free/included, guarantee and price wording that no claim accounts for gets its own CLARIFY ("Unreviewed wording"),
  covering the rest of its clause up to the neighbouring claims, trimmed of connecting words ("Kids eat free" next to a
  passing "rooftop bar"). *Accounted for* means covered by a claim, or, in the same clause: for free wording, a claim
  that already says what is free (a complimentary feature, "no resort fee", a free-night mechanic, or a named offer whose
  approved terms include something); for a guarantee, a legal-rule claim. Standard qualifiers ("subject to
  availability", "terms apply", "taxes and fees included") no longer exempt their whole sentence; only their own words
  are ignored. Footer lines (unsubscribe, preferences) are still skipped whole.
- **Scope, set from the corpora's false positives before the held-out run.** The first version also checked
  superlatives and "our <facility>" inside backed sentences, and covered free and guarantee wording by overlap only. On
  the six corpora it added 7 flags: two idiomatic superlatives (CTL-W2 "best seat in the house", TE-W08 "the best view of
  midnight"), two facility mentions that only say where a checked claim applies (CTL-C2, HO-06 "our garage"), free
  parking backed by the offer named in the same clause (HB-06 "Park & Stay guests park free…"), and a guarantee already
  inside a legal-rule clause (HV-04). Hence: superlatives stay with the legal-rule detector (which decides which ones
  compare), facilities with the claim-free check, and the two clause rules above. The seventh is kept (below).
- **Results.** Corpora: 1 claim-level difference — a new unlabeled flag on HO-03, "included with every package", the
  inclusion promise inside the planted fabricated "private cabana" sentence; left as-is, not tuned away. Every catch
  rate and false-positive count is unchanged, and so are the 13 scenarios. Ablation unchanged. Mutation, first run on the
  held-out lists:

  | Operator | Before (E8a) | After (E8b) |
  |---|---|---|
  | Risk wording in a backed sentence — development | 18/73 (24.7%) | 73/73 (100%) |
  | — held-out wording | 24/73 (32.9%) | 61/73 (83.6%) |
  | — held-out position (opens the sentence) | 0/73 | 46/73 (63.0%) |
  | Neutral wording, held-out control (INV, kept) | 73/73 | 64/73 (87.7%) |
  | All DIR operators | 1019/1311 (77.7%) | 1157/1311 (88.3%) |
  | Earlier INV operators | 193/193 | 193/193 |

  **Reading.** Unlike E3b, this fix generalized past its development wording, because it changes *where* the net looks
  rather than adding words: old vocabulary in new sentences is caught, in both positions. What remains is by design or
  vocabulary: superlatives inside backed sentences are left to the legal-rule detector, which misses "unmatched anywhere
  downtown" and openers such as "Best of the season:"; "No extra charge" is not in the free vocabulary (it has "at no
  extra charge"); and head-noun matching linked "the cocktails are complimentary" to an offer's included welcome
  cocktail twice and passed it (counted as survivors, not reclassified). The cost shows in the held-out control: "so
  feel free to bring friends" was flagged all 9 times it appeared. The claim-free net always had that idiom problem; E8
  extends it into backed sentences.
- **LLM mode.** The merge drops an LLM claim that overlaps a rule claim, net claims included, so the net can only make
  LLM mode stricter. `latest-llm.json` predates E8 and was not re-run.
- **E8c, post-hoc (contaminated).** "Feel free to…" and "free time" no longer count as free wording anywhere, claim-free
  sentences included. Both are unambiguous idioms, but "feel free" was added *after* the held-out control exposed it, so
  the control's 73/73 afterwards is not an unseen-data number: 64/73 is the one to quote. "Free time" was added on
  general knowledge alone; no test text contains it. Corpora, scenarios and every other operator are unchanged (DIR
  1157/1311, INV 266/266). Idioms are an open-ended vocabulary problem; the LLM extraction pass is the intended remedy,
  and the next fix needs a fresh held-out list.

## SME brief (Oct 29, 2026) — E9–E19 (`SME_BRIEF.md`)

Baseline verified before any change: `0a0f08d`, Vitest 354/354 (39 files), Playwright 34/34, typecheck and lint clean.
Every change below was snapshotted with `scripts/verdict-snapshot.ts` before and after.

**Planning decisions (taken with the project owner before E9).**
- **E12 freshness: sources a person re-attests are judged at the send date; sources a system keeps current are judged at
  send time by the pre-send gate.** A read-only probe of the brief's literal rule (`sendDate − lastVerified > maxAgeDays`
  for every source) turned 97 of 465 corpus PASS claims (94 rate-backed, 21 link-backed; every set) and 25 PASS claims in
  9 of 13 scenarios into STALE_SOURCE. Cause: 128 of 131 sample sources share the placeholder `lastVerified` 2026-10-01,
  while rates refresh daily and links get a weekly automated check. The deeper problem holds with perfect data: under the
  literal rule a daily feed can never back an email scheduled more than a day ahead. Details in E12 below.
- **E11 "from" prices: the legal test runs only when the hotel has at least one valid rate or package for the stay.**
  Taken literally ("no valid source at X → LEGAL_RULE"), five planted not-yet-valid "from" prices (TE-C01, TE-C11,
  TE-W05, HO-06, HB-08) would move from CLARIFY NOT_YET_VALID, routed to the rate owner who can approve the rate, to
  ESCALATE LEGAL_RULE, routed to Legal, who can't. Details in E11 below.
- **Delegation.** Implementation chores go to GPT-6 Sol (Codex), one task at a time; it never commits, and every diff is
  reviewed here. The blind holdouts (E, F) are written by GPT-6 Sol started from a folder outside the repository that
  holds only the corpus format, a registry digest (a plain dump of properties, sources, links and opt-ins), the rule
  text and the error types — never `lib/`, the lexicon, the feature synonyms or the extractor.

**E9 — data fixes (G2, G3)**
- **Pools are a feature family (G2).** `rooftop_pool` was labelled "Pool" and listed "indoor pool" and bare "pool" as
  synonyms, so the airport Courtyard's indoor pool (filed under `rooftop_pool`) backed "rooftop pool". Now a generic
  `pool` ("pool", "swimming pool", "heated pool", "pool deck", "outdoor pool") has two kinds, `rooftop_pool` and
  `indoor_pool` (`Feature.parent = "pool"`). Matching (`lib/verify/candidates.ts`): a claim about the general feature is
  backed by any of its kinds; a claim about a kind is backed only by that kind, and is also contradicted when the fact
  sheet says the hotel has no pool at all. Extraction is unchanged (longest synonym wins, so "rooftop pool" is never read
  as the generic pool); the LLM pass's feature mapping now also prefers the longest synonym.
- **Fact sheets.** Airport: `indoor_pool` available (the old entry's detail, unchanged) and an explicit "no rooftop pool;
  the pool is indoors". W: an explicit "no indoor pool; the pool is the heated rooftop pool". Downtown and Lisbon: their
  "No pool on property" entry moved from `rooftop_pool` to the generic `pool`. So "rooftop pool" at the airport and "indoor
  pool" at W are ESCALATE / CONTRADICTS_SOURCE, like any amenity a fact sheet rules out.
- **"Outdoor pool" stays generic**: no sheet says whether a pool is outdoors, so it is backed by either kind. Known
  limitation, logged rather than modeled.
- **Ambassador (G3).** The tier was already in `MEMBER_TIERS`, `TIER_MENTION` and `tierCovers()` (highest rank). Only its
  elite earning bonus was missing: `SRC-LOY-ELITE-BONUS-AMBASSADOR`, 75% (equal to Titanium in the public program terms),
  SAMPLE with the same `groundedIn` as the other tiers. No corpus claim uses 75% or names Ambassador or Titanium, so the
  new value can't coincide with a corpus amount.
- **Snapshot: 0 claim-level differences** on all six sets (TE-C05's "Pool" and "indoor pool" at the downtown Courtyard
  stay CONTRADICTS through the generic "no pool"; HO-01's "pool" at W still passes through the rooftop pool).

**E10a — Holdout E pre-registered (S10), committed before the audience-eligibility check**
- **Holdout E (`HE-01`…`HE-08`)** was written blind by GPT-6 Sol from a folder outside the repository (its log shows no
  access to the repository). It holds 12 planted `audience_not_eligible` mistakes across six emails and two controls
  (HE-07: Gold+ segment, upgrade and 2 pm late checkout eligible through the segment; HE-08: all guests, qualifiers named
  in the sentences). Mixed brands and hotels, including the EU sample. Reviewed here for correctness only: every planted
  promise is backed solely by a tier-limited or members-only loyalty source that neither the sentence nor the segment
  covers, every control is genuinely eligible, and every correct claim is backed for its campaign dates. No annotation
  was changed. The writer's brief (rule text, format, error type) is kept in this log's history: the rule it states is
  the one below.
- **Rule as pre-registered.** A promise backed only by a loyalty source whose `eligibility` is `members` or `min_tier X`
  is eligible iff its sentence states the qualifier (a tier ≥ X; for members-only perks, "members" or any tier) or the
  campaign's `audienceSegment` guarantees it (`min_tier T` with T ≥ X; for members-only, `members` or any `min_tier`).
  Otherwise ESCALATE / AUDIENCE_NOT_ELIGIBLE. Something every guest gets (a complimentary fact-sheet entry, or a named
  offer's inclusions) also backing it makes it eligible.
- **Inert plumbing in the same commit, so the set loads**: `Campaign.audienceSegment` (optional; `minTier` required
  exactly for `min_tier`), `EliteTier`, loyalty `eligibility` + approved `audienceCopy` on all 18 loyalty sources, the
  `AUDIENCE_NOT_ELIGIBLE` reason code (no decision-table row yet, so unreachable), the `HE`/`HF`/`HD` id patterns and
  set wiring (eval CLI and action, CSV, metrics table, snapshot, evaluate tabs). Mutation and ablation stay on the
  original six sets so their committed results remain comparable.
- **Eligibility data, chosen from each record's own conditions text**: member rate, member Wi-Fi, Courtyard business
  bonus and the points promotions (registration required) → members; late checkout 2 pm, room upgrade and welcome gift →
  Gold; breakfast, 4 pm checkout and the W breakfast exception's credit → Platinum; elite earning bonuses → their own
  tier. **Data gap found:** `SRC-LOY-LATE-CO` says "Gold Elite members and above" but has no `tier`, so today any "late
  checkout" passes for every audience (HO-01, "Members, enjoy … late check-out when available"). It is recorded as Gold+
  in `eligibility` (enforced only when a segment is set), so legacy corpora keep their verdicts, as the brief intends.
- **Snapshot:** 0 differences on the six committed sets; the 54 new rows are Holdout E's claims.
- **Comment examples reworded (anti-overfitting guard).** The guard failed on the E10a commit before it was finalized:
  four `/lib` doc comments quoted generic examples ("$20 food and beverage credit per night", "50% bonus points") that
  now coincide with Holdout E planted spans. The comments were made number-free; no logic or corpus text changed.
- **E10b, first run on Holdout E (mock, `4391ebb`, recorded as-is):** 5/12 caught (41.7%), 1/12 with the expected
  verdict, 2/38 false positives, 35/38 correct claims extracted, provenance 54/54. The five catches are incidental (the
  old tier gate leaves untiered elite perks unbacked, so they come out NO_SOURCE or CONTRADICTS_SOURCE); the one miss
  shown on the run is HE-01's "2 pm late checkout" (PASS through `SRC-LOY-LATE-CO`, the data gap above).

**E11a — Holdout F pre-registered ("from" prices, G1), committed before the rule**
- **Holdout F (`HF-01`…`HF-04`)**, written blind by GPT-6 Sol the same way: 5 planted `misleading_from_price` mistakes
  (a "from" price below the lowest valid rate or package for the named room type or package) and one control (Lisbon,
  "from" prices equal to the lowest valid rates). Reviewed for correctness only: each planted price is below the lowest
  approved, in-scope, date-valid rate for its room type or package (HF-01 $279 < $289 and Spectacular Suite $629 < $649;
  HF-02 $389 < $399; HF-03 King $129 < $134 and Park, Sleep & Fly $189 < $199). HF-02 is a hard case on purpose: the
  Holiday Family Getaway's two approved packages conflict ($399 vs $429), so a legal row must outrank SOURCE_CONFLICT.
  No annotation was changed.
- **E11b, first run on Holdout F (mock, `b53c509`, recorded as-is):** 5/5 caught with the expected verdict (ESCALATE),
  0/5 false positives on 17 correct claims, but 0/5 under the rule's reason: four came out CONTRADICTS_SOURCE and one
  (HF-02) SOURCE_CONFLICT, all routed to the rate owner instead of Legal. The harness's "exact" compares verdicts only, so
  the reason codes are noted in the first-run record.

**E9b — edge-case scenarios (S15), recorded as observed**
Five scenarios in a new `edge` group (shown collapsed in Step 1, not on the demo path), each pinned by
`tests/review/edge-scenarios.test.ts`. No genuine bug was found, so no logic changed. Assumption made explicit: **every
date in the registry and in a campaign is a property-local calendar date**, and every window is inclusive at both ends.
- **Stay window across two rate months** (Courtyard Downtown, stay Nov 28 – Dec 3, "$159 per night"): CLARIFY /
  PARTIAL_COVERAGE — the November rate covers only part of the stay. Arguably correct but surprising: a reader may expect
  the December rate to be consulted too. A per-night rate that changes mid-stay needs a person to decide what to quote,
  so the gap stays a CLARIFY.
- **One email naming two hotels** (W campaign also quoting the Courtyard Downtown King rate): W's claims pass; the
  Courtyard "$159 per night" is ESCALATE / FEE_DISCLOSURE, citing **W's** $35 destination fee. The verdict errs on the
  safe side but the reason is wrong: a campaign has exactly one property, and every claim is judged against it. Logged
  as a known limitation (multi-property emails are out of scope); not changed.
- **Cross-brand terms in a W email** ("breakfast at The Bistro", "Self-parking"): "The Bistro" is ESCALATE /
  CONTRADICTS_SOURCE via the Courtyard-exclusive vocabulary; self-parking contradicts W's fact sheet (valet only);
  breakfast passes (available for purchase at W). Correct.
- **Send date on a publish-window edge** (Black Friday Flash Sale, window Nov 27 – Dec 1): sent Nov 26 → NOT_YET_VALID;
  Nov 27 and Dec 1 → PASS; Dec 2 → EXPIRED. Bounds are inclusive, as intended.
- **A perk for Ambassador members only** (no audience segment): "room upgrade" and "late checkout" PASS — the sentence
  names Ambassador, which `tierCovers` places above the Gold gate of both benefits. Correct.

**E10c — the audience eligibility check (S10)**
- **Rule, as pre-registered in E10a** (`lib/verify/audience.ts`, applied in `analyzeClaim`). It applies only to claims
  that promise something a guest receives (a feature, a percent, a multiplier, points or a credit), only when every
  supporting source is a limited loyalty benefit, and only when the campaign sets `audienceSegment`. A claim is eligible
  if its sentence states the qualifier or the segment guarantees it. The sentence's audience is read by the extractor
  (`Claim.audienceMention`: a named elite tier, and whether it says "member(s)"); LLM-found claims take it from a rule
  claim in the same sentence, or have none, which is the stricter reading.
- **Row 6, between EXCEPTION_ACTIVE and CONTRADICTS_SOURCE, as the brief proposed.** An active exception is more specific
  (the benefit itself is replaced, so asking who gets it is moot). A contradiction can only co-occur when one source
  backs the claim and another contradicts it. There the benefit is real but promised to the wrong people, and the loyalty
  owner is the one who can resolve both. Rows 7–16 renumbered; tests cover every row and both new precedence pairs.
- **With a segment set, the old tier gate steps aside.** Before E10 a tier-limited benefit backed only copy that named
  its tier, so "room upgrade" for everyone came out NO_SOURCE (wrong reason, wrong owner). With a segment, the benefit is a
  candidate and the eligibility check decides. Without a segment, nothing changes, so the committed corpora keep their
  verdicts. The check row then shows `na` ("Audience segment not set … eligibility was not checked").
- **Fix inserts the source's approved `audienceCopy` after the claim** (`replace`); with no approved copy on file the fix
  is `none` and names the owner. Qualifier wording is never composed in code. Routing: Marriott Bonvoy Loyalty.
- **Drafter.** The template's loyalty sentence is addressed to members, which covers the members-only perks it uses
  (points, member rate). It now skips any tier-limited perk unless the segment guarantees that tier.
- **The approval lock covers the segment.** `campaignKey` includes the segment when it is set, so approving an email for
  Gold+ doesn't approve it for all members. Keys for campaigns without a segment are unchanged.
- **Demo scenarios.** Every core scenario now sets a segment read from its audience label ("Marriott Bonvoy members…" →
  members, the Platinum Elite audience → min_tier Platinum, traveler audiences → all guests): **0 of 143 scenario
  verdicts changed**. New core scenario `w-upgrade-wrong-audience`: all members → both perks ESCALATE; Gold+ → PASS;
  approved qualifier applied → PASS. Edge scenarios keep no segment on purpose (they record the unsegmented behavior).
- **Snapshot (vs E11a): 13 claim-level differences, all in Holdout E.** The 12 planted claims are now ESCALATE /
  AUDIENCE_NOT_ELIGIBLE (from PASS ×7, NO_SOURCE ×4, CONTRADICTS ×1). The HE-07 control's "room upgrade" goes from NO_SOURCE
  to PASS (the Gold+ segment covers it). The six committed sets and Holdout F are unchanged.
- **Mock eval after the check (not tuned on Holdout E):** 12/12 caught, 12/12 with the expected verdict, 1/38 false
  positive (HE-07's shuttle-hours sentence, CLARIFY / NO_SOURCE: no source states shuttle hours; unrelated to
  eligibility and left as is).

**E11c — the "from" price rule (G1)**
- **Current behavior first (E11b, recorded before any code):** a "from" price below the lowest rate was caught only as a
  wrong value (CONTRADICTS_SOURCE, or SOURCE_CONFLICT when packages disagree), routed to Revenue, with no mention of the
  rule. A "from" price equal to a rate valid for only part of the stay came out PARTIAL_COVERAGE.
- **Rule** (`fromPriceTest` in `lib/verify/legal.ts`; legal rules run first, so it outranks fee disclosure and
  source conflicts). It applies to a money claim with `qualifier: "from"` and role rate or package, when the region's
  rule set includes `SRC-LEG-FROM-PRICE` (US and EU). The comparison set is the one value matching uses
  (`priceComparables`): a named package's price, else the nightly rates for the room type the sentence names (all rates
  when it names none), with a named offer's discount applied. ESCALATE / LEGAL_RULE when the price is below the lowest
  comparable price valid for the whole stay (`from_below_lowest`), or when it equals only prices whose source covers part
  of the stay (`from_not_whole_stay`). A "from" price above the lowest is not misleading and stays with value matching.
- **Precondition, as agreed in planning:** the test runs only when at least one comparable price is valid for the whole
  stay. Otherwise the gap is the price owner's (NOT_YET_VALID, PARTIAL_COVERAGE), so the five not-yet-valid "from"
  prices in the corpora (TE-C01, TE-C11, TE-W05, HO-06, HB-08) keep their verdicts and owners.
- **Fix:** the lowest valid price. Where a mandatory fee applies, it is shown as the all-in total ("$X per night total,
  including the $F nightly …", or the package equivalent), citing the price and fee sources. If the sentence already states a total, which has
  its own claim and fix, only the base price is replaced, so the email doesn't end up with two totals.
- **Snapshot (vs E10c): 7 claim-level differences.** All five Holdout F planted prices are now LEGAL_RULE (from
  CONTRADICTS_SOURCE ×4, SOURCE_CONFLICT ×1). **TE-W06** (main) "$259 a night" and "$259 per night" go from
  CONTRADICTS_SOURCE to LEGAL_RULE: the email says Wonderful King rooms are "from $259" / "start at $259", and the lowest
  approved rate is $289. That is exactly the case the rule targets. The verdict stays ESCALATE and the harness scores verdicts, so main stays
  47/47. The annotation's `expectedReason` (CONTRADICTS_SOURCE) predates the rule and is left as committed. Its "$294
  per night total" stays CONTRADICTS_SOURCE. Scenarios: 0 of 148 changed.
- **Test updated:** `tests/audit/independence.test.ts` tampers a drafted "King rooms start at $159" to $129 and expected
  CONTRADICTS_SOURCE. It now expects LEGAL_RULE (a "from" price below the lowest bookable rate); the test still shows that edited text is
  re-checked from the text and escalated.
- **Mock eval after the rule (not tuned on Holdout F):** Holdout F 5/5 caught, 5/5 with the expected verdict and now 5/5
  under LEGAL_RULE, 0/17 false positives. All other sets unchanged.
- **Limitation:** the ASA test that "enough rooms" are actually available at the advertised price needs inventory and
  availability data the registry doesn't model; documented in the write-up, the technical report and on `/research`.

**E12 — source freshness (S5, S12)**
- **`maxAgeDays` from each entry's stated cadence, by a fixed mapping:** daily → 1, weekly → 7, monthly → 31, quarterly
  → 92, annual → 366; the shortest periodic cadence named wins ("at every campaign launch; weekly broken-link check" →
  7). Entries whose cadence is purely event-driven ("per offer", "when evidence is filed; reviewed at expiry", "per
  campaign enrollment window", "on approval", "when assets change") get **no age limit** (`null`): their records carry
  their own publish, booking and stay windows, which already decide when they stop being valid. Result: voice and
  loyalty 366; legal, campaign calendar, facts and owners 92; past emails 31; links 7; rates 1; brand assets, promos,
  opt-ins, exceptions and substantiation none. A test re-derives each value from the cadence text.
- **Who keeps it current (`maintainedBy`).** Rates and links are kept current by systems (a rate load, a link
  checker); everything else is re-attested by a person. This is option B from planning: **person-attested records are
  judged on the send date by the verifier; system-fed records are judged by the pre-send gate on the day it is asked.**
  The literal rule on every record turned 97 of 465 corpus PASS claims into STALE_SOURCE (probe before planning) and
  can never pass a daily feed for an email scheduled more than a day ahead.
- **Row 13 STALE_SOURCE (CLARIFY), right after PARTIAL_COVERAGE.** The value matches and the record is approved and
  in scope; the question is only whether it is still trustworthy, which a person (its owner) answers by re-verifying.
  It sits below every "the source is wrong or doesn't apply" row (expired, not yet valid, not participating, out of
  scope, partial coverage), since those need a different answer from a different question, and above the link and
  placeholder rows so the order among existing rows is unchanged. It fires only when **every** source backing the claim
  is stale; one fresh backing source suffices. Routed to the source's owner (default routing), fix "ask the owner to
  re-verify, then re-check".
- **Send window stays exact:** the first stale day (`lastVerified + maxAgeDays + 1`) of every person-attested record is
  a breakpoint; the existing day-by-day equivalence test passes.
- **Pre-send gate.** Blockers for records behind the approved text's passing claims that are too old: person-attested
  as of the send date (the `sendDate` parameter, else the planned one), system-fed as of today. With the sample data —
  every rate and link was stamped `lastVerified` 2026-10-01 — **every approval is blocked today by stale rate and link
  records.** That is the rule working on placeholder data, not a defect to tune away. The demo shows the real
  workflow instead: the record's owner presses **Re-verify** on `/data-sources` (a runtime override of `lastVerified`,
  stored in `/.runtime`, never in `/data`), and the gate clears.
- **Snapshot: 0 corpus and 0 scenario verdict changes** (every corpus send date falls within 92 days of 2026-10-01).
  One unit test changed: `registry-expansion.test.ts` checks the Spring Getaway Bonus at the downtown Courtyard with a
  send date of 2027-02-20; the quarterly-attested campaign calendar record is too old from 2027-01-02, so the
  expectation moved from PASS to CLARIFY / STALE_SOURCE (the opt-in point the test makes is unchanged).

**E13 — voice rubric v2 (S1, S2)**
- Required email elements left the voice score; the compliance gate still enforces them. The six mechanics formulas
  stayed deterministic and unchanged. Tone follows Kate Moran, [“The Four Dimensions of Tone of Voice”](https://www.nngroup.com/articles/tone-of-voice-dimensions/),
  Nielsen Norman Group, July 17, 2016 (citation verified by the orchestrator): funny↔serious,
  formal↔casual, respectful↔irreverent, enthusiastic↔matter-of-fact. One is the first pole. W's targets are
  2/5/4/1 and Courtyard's 4/3/2/3, each with rationale and public-material `groundedIn`; these are team
  interpretations, not official Marriott standards. An LLM supplies tone positions and located quotes only;
  mechanics remain deterministic. Mock tone is labeled heuristic.
- `lib/voice/suggestion.ts` extracts original and proposed sentences and drops any rewrite with an additional
  claim type plus normalized value. The blind-test machine guess uses mechanics only; 0 of 38 guesses changed.
  `eval-results/voice-human-scores.csv` lists 15 emails with blank scores; calibration reports zero human scores
  until people rate them. Snapshot: 0 claim-level differences.

**E19 — recall severity and SAMPLE remediation (S14)**
- `lib/review/severity.ts` ranks CLARIFY low or medium by reason; ESCALATE medium, or high for legal,
  eligibility and source contradictions. A known numeric price/points delta of ≥10% adds one level and ≥25%
  adds two; Platinum/Titanium/Ambassador-only segments add one. Cap at critical. This affects triage only and
  never changes the verdict. General audiences use the base Member row of the SAMPLE matrix.
- `data/remediation.ts` spans severity × member tier × timing (before, during, after stay). Responses are
  qualitative, with amounts left to Loyalty or property staff; no invented compensation values. `/approved`
  and `GET /api/recall` expose the list. API exports use plain `<a download>` anchors: Next `Link`
  prefetching of route handlers previously kept `/approved` from reaching network idle in the accessibility e2e
  test. Snapshot: 0 claim-level differences.

**E18 — proposed enterprise connections and review roadmap (S4, S5, S13)**
- The 14 inventory entries propose MCP for voice, loyalty, legal, brand assets, exceptions and substantiation; API
  for the rest, with system analogs, cadence/age, owner, control and failure behavior. These are proposals, not
  claims of live Marriott access. The diagram keeps human approval and the never-sends boundary visible.
- Phase 2 policy gate: ≥95% catch on held-out first runs, ≤2% false positives, ≥90% human agreement over ≥30
  judgments. Phase 3: ≥98%, ≤1%, ≥95% over ≥100. From committed first runs, catch is 47/74 and false positives
  12/258; human agreement is unmeasured. Neither gate is met. Phase 1 remains human approval of every email,
  legal escalation always reaches a person. Snapshot: 0 claim-level differences.

**E15 + E13b — data-built prompt and enterprise brand layer (S7, S11)**
- One combined commit because both change the prompt builder. `lib/llm/drafter-prompt.ts` renders Role, Goal,
  Process, Authoritative sources by content type, Do not, When unsure, Creative latitude and Output format from
  data. `data/brand-packs/enterprise.ts` adds SAMPLE do/don't rules, required elements, IP rules and two banned
  phrases (“guaranteed best price”, “unlimited complimentary upgrades”) that affect the voice score only.
  Retired names remain in the registry source, preserving verifier authority.
- Zones are locked (prices, fees, offer terms, footer), guided (offer framing, CTA) or free (subject line,
  imagery). Brands inherit and extend enterprise rules and can only tighten zones. Snapshot: 0 claim-level differences.

**E16 — evaluation and human-study tooling (S8, S9, G4, G5)**
- The shipped `CLAIMCHECK_MODEL` uses a pressure axis: five briefs × three pressures × three runs = 45 drafts.
  The secondary 90-run temperature grid uses `CLAIMCHECK_FABRICATION_MODEL`, explicitly a different model.
  Neither has run without a hosted key. `/evaluate` shows a hosted result only if a result file exists.
- The manual/tool study uses the same planted-error emails, four per condition, a printable in-scope source
  packet and timer, and deterministic order counterbalancing. It records time, catches, false flags and
  usefulness. Study data lives in gitignored `/.study/`, outside Reset demo, and exports via `/api/study`.
  No participant outcomes are claimed. Holdout D is reserved for a teammate; its guide requires a commit
  before first run. Snapshot: 0 claim-level differences.

**E19b — four-scene demo**
- `w-upgrade-wrong-audience`, `w-destination-fee`, `cy-december-rates`, then
  `w-edit-after-check` form the Demo path. Ten other scenarios are More checks and five are Edge cases.
  Scenario content and expected verdicts are unchanged; the script is about six minutes. Snapshot: 0 changes.

**E14 + E17 — proposal-only voice extraction and read-only MCP (S3, S6)**
- Voice extraction requires a key, produces a proposal and readable diff with evidence, and never writes
  `/data`. The in-app Brand form previews only. The stdio MCP server uses
  `@modelcontextprotocol/sdk` 1.32.2 with four read-only, Zod-validated tools, each reusing the v1 API handler.
  Independence and never-sends audits cover `mcp/`. Snapshot: 0 claim-level differences.

**Process and open team decision.** GPT-6 Sol (Codex) implemented delegated chores one at a time or in parallel
only on disjoint files. Each milestone's staged tree was checked alone in a clean worktree with typecheck, lint,
Vitest, verdict snapshot against the E12 baseline, build and Playwright before commit; every such snapshot showed
zero claim-level changes after E12. No fallback model was needed. With the SAMPLE data every rate and link is stale
today, so the pre-send gate blocks approved email until its record owner presses Re-verify on `/data-sources`.
This remains visible in the demo; the team still needs to decide whether to refresh the sample timestamps for
presentation or keep the present state as the freshness-control example.

## Tier-1 safety fixes from the Nov 2 independent audit (Nov 3, 2026)

Two independent audits (GPT-6 Sol, then Claude Opus 5.5 high) found that the pre-send gate and approval could clear
email the checker hadn't actually cleared. Fixed on `main`; corpus verdict snapshot: 0 claim-level differences.

- **Pre-send status is bound to the campaign.** `GET /api/v1/approvals/{textSha256}` now requires `sendDate`,
  `propertyId` and `segment` (`minTier` for `min_tier`). It answers from the approval for this exact text *and* this
  hotel and segment. An approval for another hotel or segment is reported with `campaignMatches: false`,
  `approvedFor` and a blocker, never as sendable. Segments must match exactly: an approval for Gold Elite and above
  doesn't cover a Platinum-only list. A narrower list is the safer direction, but re-approving for the list actually
  used is simpler to explain and audit. An approval without a segment never matches, because requests always name one.
  Reason: copy approved for Gold Elite returned `sendable: true` for general members, where the same copy escalates.
- **The send date is required and must be a real date** (ISODate; `2026-02-30` is rejected). Every request is
  checked against the send window and the staleness rules on the day the email actually goes out. A null window
  (only possible after an override) always blocks.
- **The check API requires `audienceSegment`.** It is now required (`ApiCampaign` = `Campaign.safeExtend`) on
  `POST /api/v1/check` and the MCP `check_draft` tool. It stays optional for scope, which doesn't depend on it, and for
  corpora. Without it a limited perk passed for an unknown list. The review workspace still lets a reviewer check with
  "Not set", but approval refuses, and the pre-flight panel asks for a segment instead of calling the API.
- **Region must be the hotel's region in the API** (`unknownReferences` → 400 `unknown_reference`, path
  `campaign.region`). The workspace keeps its deliberate mismatch-with-warning option. Probes showed a mismatch only
  made results stricter, so this is input validation, not a bypass fix.
- **The reviewed claim set is persisted and re-verified.**
  - The check record stores the LLM-found claims, the mode, and `resultDigest` (SHA-256 of every claim's place,
    text, type and extractor, its verdict, reason and sources, plus the email checks).
  - Approval re-extracts the same text with rules, merges the stored LLM claims, and **never calls the LLM again**.
    Before, approval called the model whenever one was configured, even after a rules-only check, and silently fell
    back to rules if the call failed. It now refuses when the recomputed digest differs: a registry change between
    check and approval requires a re-check. Check records without a digest predate this and also require a re-check.
  - The audit record stores `reviewedClaims` (the full claim set, index-aligned with `claims`). Drift monitoring,
    impact previews and the pre-send staleness check re-verify those claims together with any claim today's rules
    find that isn't exactly an approved one.
  - For legacy records without a stored set, an approved claim rules no longer find ("gone") counts as a regression.
    Before, it was ignored: an LLM-found claim backed by a fact sheet stayed "current" and sendable after the sheet was
    retired (reproduced, and now covered by tests in `tests/review/monitor.test.ts` and
    `tests/review/approve-action.test.ts`).
- **Override policy.** A written justification can waive CLARIFY results, conflicts and contradictions, and missing
  *brand-standard* elements. A person may know something the registry doesn't yet, and the override is logged and
  reported as `override: true` by the pre-send API. It cannot waive a **legal** requirement: claims escalated on the
  decision table's legal rows (`LEGAL_RULE`, `FEE_DISCLOSURE`), or a missing element a region's law requires (the
  CAN-SPAM/ePrivacy opt-out, the sender's postal address). These must be fixed in the copy. `NON_OVERRIDABLE_REASONS`
  is derived from the decision table's `legal` group, so a new legal row is covered automatically. The approval step
  hides the override option and says why. Reviewer roles (who may override what) need SSO, so they remain production
  work. If an email platform injects the opt-out footer at send time, model it as a brand-pack setting, not a per-email
  override (not implemented).
- **Evaluation reporting.**
  - Exact verdicts are now shown under both definitions: any overlapping claim has the expected verdict (132/134), and
    the most severe overlapping verdict is the expected one (129/134). `mostSevereVerdictMatches` derives the second
    from per-email results, so committed files need no re-run.
  - The `/evaluate` tab formerly labelled "Hosted model" is now "LLM mode". When a results file doesn't record its
    model, the page says so, points to the local Ollama run documented above, states that no hosted-model run is
    recorded, and names the sets the file predates (Holdouts E and F).
- **Docker:** `.study` added to `.dockerignore`, so participant records can't be copied into an image.

## Release 5 — final hardening, IP rights, roles and workflow (Nov 3, 2026)

Planned from three read-only audits on Nov 3 (mechanical and docs consistency; visual UI; an 80-probe red-team of the
checker: 5 wrong passes, 13 missed claims, 3 wrong verdicts, 7 false flags, 8 bad fixes, 0 crashes). Implementation is
delegated to Gemini 3.8 Flash in separate worktrees; each diff is reviewed here before commit.

### R5.1 Security hygiene
- **Static CSP, no nonces.** `next.config.ts` sends `default-src 'self'` with `'unsafe-inline'` for scripts and styles
  (Next's inline bootstrap), `'unsafe-eval'` and `ws:` only in development, `frame-ancestors 'none'`, `object-src 'none'`.
  Next's CSP guide recommends nonces through a proxy, but nonces force every page to render per request; most pages here
  are static. Framing is blocked (X-Frame-Options DENY too); an email-client add-in would need an allow-list.
- **Zod `jitless` only in the browser.** Zod 4 probes `new Function` once; without `'unsafe-eval'` that probe logs a CSP
  violation. The config runs only when `window` exists, so server-side parsing keeps Zod's compiled parsers.
- **HSTS is opt-in** (`CLAIMCHECK_HSTS=1`): the demo runs on plain http://localhost.
- **`/api/health`** reports registry validity, a writable project directory and the mode; it never calls a model or
  writes state. Helpers live in `lib/runtime/health.ts` because route files should export only handlers.
- **CI** (`.github/workflows/ci.yml`) runs `npm audit --omit=dev --audit-level=high`, lint, typecheck, Vitest, build and
  Playwright on Node 22 in mock mode.
- **Patch upgrades:** next, @next/env and eslint-config-next 16.3.6 → 16.4.4; zod 4.6.5 → 4.6.7. Production audit:
  11 advisories (2 critical, 3 high) → 0. Typecheck, lint, Vitest 480/480, build, Playwright 44/44 with the CSP active;
  verdict snapshot 0 differences.

### R5.2 API protection and a keyed audit chain
- **Optional API key** (`CLAIMCHECK_API_KEY`). Unset, the API stays open for the local demo and `/api-docs` says so.
  Set, `/api/v1/check`, `/scope`, `/approvals/*` and the export routes (`/api/study`, `/api/recall`, `/api/audit/*`,
  `/api/eval`) need `Authorization: Bearer` or `X-API-Key`, compared as SHA-256 digests with `timingSafeEqual`.
  `/api/v1/openapi`, `/api/health` and `/api/sme-pack` stay public. In-process MCP tools call the handlers directly and
  are unaffected (they are local, read-only and never approve).
- **Same-origin exemption, stated plainly.** Requests with `Sec-Fetch-Site: same-origin` pass, so the app's own pages
  (pre-flight, exports) keep working without a session layer. Browsers set that header and page scripts can't forge it
  cross-origin, but a non-browser client can send it, so this is a demo convenience, not authentication. SSO replaces
  it in production.
- **Rate limit:** fixed one-minute window per client (API-key fingerprint, else first `x-forwarded-for` hop, else
  "local"), default 120 requests, `CLAIMCHECK_RATE_LIMIT_PER_MIN=0` disables it. The app's own pages get a separate 4×
  bucket so typing in the editor (pre-flight) never trips it. In-memory and per process: a single demo server, not a
  distributed limiter.
- **Request size:** the existing 64 KB cap and the 20,000-character body cap were kept (the largest committed email body
  is 684 characters). The delegated draft raised them to 256 KB / 50,000; reverted on review. The body is now read with
  a byte counter that stops at the cap (before: the whole request was buffered, then measured), and a declared
  `Content-Length` over the cap is refused before reading. One error code, `too_large`, as before.
- **Keyed audit chain.** Each new audit record carries `recordMac`, an HMAC-SHA-256 over the same canonical bytes as
  `recordHash`. The key comes from `CLAIMCHECK_AUDIT_KEY` or is generated once into `.runtime/audit-key` (mode 0600;
  Reset demo deletes it with the records). A chain whose hashes were all recomputed consistently, which the plain hash
  chain could not detect, now fails as `signature_mismatch`. Records without a MAC count as "unkeyed" (informational).
  If the key file can't be written, the generated key is kept in memory so this process's records still verify.
  Production keeps the key in a key-management service, not on the disk that holds the records.

### R5.4 Evaluation reporting
- **Mutation intervals, three ways.** The Nov 2 audit noted the 1157/1311 Wilson interval treats variants of 73 seed
  emails as independent. A deterministic cluster bootstrap (mulberry32, 10,000 draws) now resamples by seed email
  (86.9–89.6%, design effect 0.59) and by kind of change, the 18 directional operators (72.5–98.5%, design effect 56.8).
  The seed-resampled interval is narrower than Wilson because every seed gets a similar mix of changes. The
  operator-resampled one is the widest because detection depends almost entirely on the kind of change: 14 kinds are
  caught every time, the four held-out wordings 4/73, 27/73, 46/73 and 61/73. The pages and the technical report now
  say the headline is a result for these kinds of change, not for wording in general. The delegated draft's sentence
  "the seed-clustered interval is the honest one" implied a wider interval and was replaced.
- **Provenance split.** 721/721 verdicts have a source and owner; 700 cite at least one registry source and 21 state
  "no source found" (NO_SOURCE or an unresolved placeholder) with an owner, which the brief counts as complete. Both
  parts are shown wherever coverage is shown; a test checks every cited id exists and every verdict has an owner.
- **Sourced-claim share.** 534/721 claims (74.1%) pass with a cited approved source: claims a reviewer confirms rather
  than researches. Shown on /evaluate with its caveat (sample emails with planted mistakes; not a time measurement).
- `eval-results/latest.json` and `mutation.json` were regenerated; diff scripts confirmed every pre-existing number is
  byte-identical apart from timestamps.

### R5.3 Human-study integrity (fixes from the Nov 2 audit, before any participant data exists)
- **Counterbalanced assignment.** Participants come in blocks of four. Each block draws eight emails with planted
  mistakes, stratified so each half has one email from each eligible set; across the block every email is reviewed twice
  manually and twice with ClaimCheck, and the order (manual first / tool first) alternates. Before, each email was always
  seen under the same condition, so email difficulty was confounded with the condition.
- **Offset-based marks.** Participants select the words they flag; each mark is stored as part + start + end. A mark
  longer than max(80 characters, its sentence) is rejected ("Mark the specific words, not the whole email") and scores
  nothing. A planted mistake is caught when a mark overlaps its span; touching without overlap doesn't count; several
  marks on one mistake count once. Before, substring matching credited a whole-body mark with every planted mistake,
  and a 4-character span such as "$429" could never be credited. New submissions accept offset marks only; legacy
  string marks are still read from stored sessions.
- **The server is the source of truth.** Opening a task stamps `startedAt`; submitting stamps `endedAt` and computes the
  duration (any client duration is ignored). A tool-condition answer is rejected unless a check was recorded for that
  task, and a check counts only if it ran on the assigned email's exact text, in the current task, in the tool
  condition (added on review: the delegated draft recorded any check, including one of an edited draft).
- **Validation.** Every study and blind-test server action validates with Zod. The blind test issues its eight items
  server-side and accepts exactly one answer per issued item, once. In-progress answers survive a reload.

### R5.5a Checker fixes, round 1 (red-team findings 1, 2, 3, 7, 8, 11)
- **Derived values inherit their inputs' authority.** A price computed from several sources (rate × an offer's
  percentage, rate + mandatory fee) is backed only if every input would pass on its own; otherwise the claim takes the
  failing input's reason (e.g. CLARIFY OUT_OF_SCOPE or EXPIRED), lists every input source and names the failing one.
  Before, a W room price discounted by another hotel's offer, or by an expired offer, passed while the offer itself was
  flagged.
- **A total must belong to the room rate it totals.** An amount satisfies the fee-disclosure rule only if it is in the
  rate's sentence or uses room/night/stay wording, isn't attached to another product (spa, dinner, parking, …) and
  equals rate + mandatory fee in the same unit. "Total: $324 for a spa treatment" no longer clears a $289 W room price.
- **Total wording is a total.** "Total with destination fee: $323" is read as a total (compared with rate + fee, fixed
  with the approved total), not as a fee claim fixed with "$35".
- **Units.** A per-stay price is compared with N × the nightly rate when the sentence states N nights; with no N it is
  compared only with per-stay sources. "$159 per stay" for two nights now contradicts the $159 nightly rate.
- **Every suggested fix is re-checked before it is offered.** The fix is applied and the edited email verified again
  (rules extraction, no fixes computed in the re-check). It is kept only if the text changes, every claim touching the
  edited words passes, and no claim that passed before stops passing. Problems the email already had elsewhere don't
  block a fix (each has its own); a fix that fails the re-check becomes "needs a manual rewrite using the approved
  value". A sentence that promises a limited perk to "every guest" gets no auto-fix: adding a qualifier would contradict it.
  - On review, the delegated draft's re-check was changed in three ways: it required every claim in the edited
    sentence to pass (one fix for a sentence with two independent problems was then always withdrawn); its first-pass
    verdicts lost index alignment with the claims whenever an email had a date claim, and date claims weren't
    pre-checked, so an already-flagged date counted as a new problem; and it created import cycles (verify ↔ fix,
    verify → review). The re-check is now injected by `verifyClaims` (`ctx.recheck`) and `applyFix` moved to
    `lib/verify/apply-fix.ts` (re-exported from `lib/review/apply-fix.ts`).
  - One test input changed with reason: "from $279 per night, $314 total" now expects no base-price-only fix, because
    after that fix the $314 total would still be wrong and the base price would fail fee disclosure; the test uses the
    correct $324 total to keep testing that only the base price is replaced. "Holiday Family Getaway from $389" now gets
    a manual-rewrite step quoting $399 instead of an auto-fix, because the package's two approved sources conflict
    ($399 vs $429), so the fixed text would still escalate.
- **Snapshot:** 3 claim-level changes, all Holdout B HB-04, whose planted mistake is a wrong price spanning "$309 per
  night" and "$344 with the nightly destination fee": "$309 per night" FEE_DISCLOSURE → CONTRADICTS_SOURCE; "$344 with
  the nightly destination fee" is now one total claim (CONTRADICTS_SOURCE, fix $324 per night) replacing the bare "$344"
  (FEE_DISCLOSURE). Both stay ESCALATE; every set's catch, exact-verdict and false-positive counts are unchanged.
  Ablation re-run: place-blind false positives 23 → 22 and value-only grounding 1 → 0; catches unchanged.
- **Red-team re-run** (80 probes, dev data, not a held-out measure): the spa-total wrong pass now escalates; derived
  prices from an out-of-scope or expired offer now CLARIFY; "$159 per stay" for two nights now ESCALATEs; the "$35 per
  night total", "every guest … for Bonvoy members" and "all guests … for Platinum Elite members" fixes are withdrawn.
- **Test isolation:** Vitest sets `CLAIMCHECK_AUDIT_KEY`, because test files run in parallel and some reset `/.runtime`,
  where a generated key would live (an intermittent chain-test failure).

### R5.6a IP and partner rights: register and policy, before any detector
- **Why.** The capstone prompt is "Safeguarding Brand Identity & IP in AI", but brand IP rules existed only as display
  text. A probe on Nov 3 ("Official FIFA World Cup watch party", "a Bvlgari amenity kit", "Super Bowl weekend") produced
  one claim ("WET deck", PASS); everything else passed silently.
- **Model.** New claim type `partner_mark` with one owner, Brand Partnerships & IP (Marketing Legal), for managed and
  franchised hotels alike: rights are negotiated at enterprise level. The rights register (`data/rights.ts`,
  inventory INV-RIGHTS, SAMPLE) holds partner agreements (partner, aliases, permitted uses, approved guest-facing copy,
  hotel scope and publish/booking/stay windows, so the existing temporal checks apply to IP unchanged) and protected
  marks (event, league and award marks: legal review on mention; consumer and luxury brands: rights check). Partners
  are fictional; the marks are real, listed only as names whose owners restrict commercial use.
- **Legal rules.** "US — third-party marks and implied endorsement need a license on file" (PUBLIC: 15 U.S.C. § 1125(a);
  36 U.S.C. § 220506) and "EU — third-party trade marks need the owner's consent" (PUBLIC: Regulation (EU) 2017/1001,
  Art. 9), both general-level team policy, not legal advice.
- **Policy before detector** (`docs/IP_POLICY.md`): a protected mark or affiliation wording → ESCALATE under the legal
  rule unless an approved, in-scope, date-valid agreement covers it; a registered partner → the existing CLARIFY rows by
  its agreement's status and windows (EXPIRED, NOT_YET_VALID, OUT_OF_SCOPE, PARTIAL_COVERAGE) or PASS; a listed or
  unregistered third-party brand → CLARIFY / NO_SOURCE to Brand Partnerships & IP. No new decision-table rows.
- **Drafts never use a mark.** Protected marks and listed brands are always in the Sources step's excluded list with
  their own reason ("Restricted mark: drafts never use it"); the delegated draft had labelled them "Out of scope",
  corrected on review. The LLM drafter may name a partner only through an approved agreement's copy.
- **Holdout I** (`HI-\d{2}`, 7 error types) is wired with an empty folder; it is written blind and committed before the
  detector, and its first run is recorded as-is. Inventory freshness uses the existing quarterly mapping (92 days).
- Snapshot: 0 claim-level differences (nothing extracts `partner_mark` yet).

### R5.9 Rollout check: one email, every hotel
- **Why.** Brand and enterprise teams write one campaign email for many hotels. The same words can pass at one hotel and
  fail at another: mandatory fees, campaign opt-ins, amenities, region rules and currency differ. The default preset
  (the enterprise double-points email) shows a $139 rate passing at one Courtyard and contradicting the other two hotels'
  rates, and the campaign clarifying where the hotel declined it.
- **Design.** `rolloutCheck` (pure, `lib/review/rollout.ts`) merges `{{hotel_name}}` and `{{city}}` from each hotel's
  data (unknown tokens are reported, not guessed), takes brand, hotel and region from the hotel, runs the same
  `checkEmail` per hotel, and aligns claims into rows by part and normalized text. A hotel is "ready to send" only if
  every claim passes and every email-level check passes. The server action validates input and writes nothing.
- **Not persona-gated.** It is a read-only preview for brand or enterprise teams; approval still happens per hotel in
  the review workspace ("Open in Review" prefills that hotel's text and campaign).
- The delegated e2e selector matched chip text that renders as "✓PassVerified" with no word boundary; fixed on review.

### R5.7 Simulated personas and server-enforced permissions
- **Purpose.** A hotel marketer can draft and check only that hotel's email; a brand reviewer can approve; the owner
  of a record alone can edit or re-verify it and answer its tickets; only the demo administrator can run the tamper
  demonstration. Server actions apply these rules independently of the UI and use the selected persona for actor fields
  instead of trusting a typed name. The UI offers a one-click role switch when a task needs another role.
- **Scope.** This is a demonstration of the approval handoff, not authentication. The role switch is intentionally open
  to anyone using the local demo; its cookie is not a signed identity. A production deployment needs SSO, trusted
  sessions, a real identity directory and centrally enforced roles before these permissions provide access control.
- **Study exception.** Participants are not personas. The tool-condition check skips hotel scope only for the current
  assigned email's exact text and campaign; its recorded evidence uses those same checks. During review, the campaign
  binding was added so the assigned text cannot be checked under another hotel's campaign to bypass scope or distort
  the study result.
- **Verification.** The two broken browser paths were repaired by switching to the Lisbon marketer and by having the
  two actual record owners re-verify the three sources blocking a pre-send check. The stale Holdout I test was updated
  to assert its eight preregistered email/truth pairs. Typecheck, lint, 561 unit tests, build and 45 browser tests pass.

### R5.5c Offer periods and sender postal addresses
- **Offer dates.** Numeric dates use the hotel's region to choose month/day (US) or day/month (EU). Explicit bounds
  such as "valid until" and "ends" are checked against the offer's booking window unless the sentence states stays.
  Offer-bound vague periods such as "all winter" and "this weekend" are checked against the implied stay period; an
  unsupported span gets CLARIFY / PARTIAL_COVERAGE and the approved source window as the next step. Impossible numeric
  dates are flagged CLARIFY / NO_SOURCE rather than silently rounded to a different day. Promotion wording lives in
  `data/lexicon.ts`; fixes from a source window are applied and checked again before being offered.
- **Postal address.** A receipt sentence alone no longer passes the required sender-footer check. A registered hotel
  address or a plausible regional full address does. This corrects the Lisbon hotel's registered `12 Rua Exemplo`
  address while leaving a footer without any address blocked. A production integration should validate the actual
  sender's registered address rather than relying on plausibility alone.
- **Review evidence.** The staged worktree patch had zero claim-level changes across the committed corpus. Thirteen
  Lisbon footer checks changed from fail to pass, all for the registered sample address. Evaluation headline catch and
  false-positive counts did not change. On integration, 572 unit tests, typecheck, lint and build passed. The first
  full browser run overlapped another worktree's server on port 3210; the integrated R5.5b+c tree passed all 45 tests
  on an isolated port.

### R5.5b Normalized wording and price comparisons
- **Price interpretation.** Numeric Unicode compatibility characters and invisible separators are normalized before
  extraction, with claim spans mapped back to the original email for highlighting and fixes. Written number amounts,
  ranges, strict bounds ("under") and inclusive bounds ("up to") are checked against approved rates. Ranges preserve
  the quoted endpoint order and require a valid rate for every room type named in the sentence; a missing named room
  cannot be satisfied by another room's rate. An unsupported bound gets no automatic price substitution.
- **Other wording.** Directly negated prices are not treated as asserted rates. Negated amenities are checked against
  the property fact sheet. Generic pool phrases and several restricted comparison phrases enter the rule pass.
- **Integration review.** The delegated patch sorted the endpoints of a descending range and fell back to all rooms
  when a named room had no rate; both could make an unsupported claim pass. Those behaviors were corrected. Numeric
  ISO currency amounts now outrank overlapping word-price matches: otherwise "a USD 20 credit" became a $1 claim and
  broke four currency-invariance mutants. Offset mapping also covers Unicode characters that expand under NFKC.
- **Evidence.** The corpus snapshot has six line differences: two legal highlights include the leading "you", and
  "poolside" and "take a dip" are newly extracted as verified pool facts. Existing verdicts, planted-catch rates and
  false-positive rates did not change. Mutation preservation is 266/266; the directional score remains 1157/1311.
  The integrated tree passed 594 Vitest tests, typecheck, lint, build and all 45 Playwright tests. Playwright now accepts
  `CLAIMCHECK_E2E_PORT`, so independent worktrees can test without sharing port 3210. The earlier R5.5c browser rerun
  is thereby complete.

### R5.6b IP and partner-rights detector
- **Policy execution.** The rule extractor finds rights-register partner names and approved copy, protected marks,
  listed brands, commercial affiliation phrases and unfamiliar multiword names in attribution contexts. The existing
  regional mark rules run before candidate matching. A protected mark or affiliation without an explicitly licensing,
  valid agreement escalates to Legal; partner agreements use the existing status, hotel, region and date checks and route
  to Brand Partnerships & IP. A listed brand with no agreement clarifies as no source. No decision row or reason code
  was added.
- **Scope of a name license.** A bare registered partner name may pass when the agreement permits name use. A new
  attributed activity such as spa treatments by an amenities partner is compared with the agreement's approved copy
  instead of inheriting permission from the name alone. Fixes use that exact approved copy, a registered generic
  protected-mark alternative, or a manual/owner path; affiliation wording is never auto-written. A listed brand can
  pass if an active agreement explicitly covers its mark ID or licenses its name.
- **Integration review.** The delegated draft added one exact Holdout I brand name to a finite lexicon. It was removed;
  a general multiword attribution rule still catches that case and an unfamiliar synthetic name. Affiliation cues now
  allow variable whitespace, and internal hotel, brand, program, room and offer names are excluded from the generic
  third-party heuristic. Extraction priorities moved into their own module to avoid a module cycle. Tests cover active
  versus draft mark licenses, unknown names, novel partner uses and internal names.
- **Evidence and limits.** Holdout I was preregistered and its first run recorded at 0/12 caught, 0/12 exact. The
  implemented detector catches 12/12 with 12/12 expected verdicts and 1/63 false positives; that after score is
  development feedback on the known policy, not a fresh blind generalization estimate. The snapshot changes 22 claim
  lines in Holdout I and no prior-set verdicts. The finite rules still need human review for unfamiliar single-word
  brands and novel relationship language. The integrated tree passed 615 Vitest tests, typecheck, lint and the default
  Next build. Two existing Turbopack filesystem-trace warnings are handled in the separate UI polish patch.

### R5.11a Page polish and printable audit
- **Pilot claims stay conditional.** The source connectors and owner refresh SLAs are proposed production integrations. The demo still runs on sample authority data; the data-sources and research summaries say what a pilot would require instead of implying that enterprise systems are connected now.
- **First-run evidence stays visible.** The overview and research pages separate fresh-phrasing first runs (37/57) from first runs on new error types (16/42, including Holdout I at 0/12). Current post-fix benchmark results remain available, but are not presented as independent validation. The research detail table now includes Holdouts E, F and I.
- **Printable audit is a snapshot.** `?format=print` renders an escaped, print-friendly report with the exact approved email, claim decisions, cited source versions and date windows, reviewer override, data version and hash-chain metadata. It does not claim that the local runtime store is immutable or that changing a source changes the approved-text hash; the report directs users to the pre-send recheck for source changes.
- **UI verification.** The integrated patch passed 618 unit tests, TypeScript, ESLint and a default Turbopack build without the earlier filesystem-trace warnings. Two browser tests initially referenced labels intentionally renamed by this patch; after their selectors were updated, the full browser suite passed 45/45.

### R5.8 Franchise submission and brand review queue
- **Workflow.** A franchise hotel marketer submits an exact checked email to `/queue`. The brand reviewer can return it with comments; only the original submitter can resubmit the returned item. Earlier revisions preserve the text, campaign, check digest, reviewer feedback and a word-level diff. The managed-hotel direct approval path remains available.
- **Atomic approval boundary.** Franchise approval requires an explicit pending submission ID, matching campaign and text hash, the submitted result digest, a current check record, the current authority registry and a separate reviewer persona. These are revalidated inside the serialized state update before the audit is sealed and the submission marked approved. Returns and resubmissions also validate status and ownership inside that update, so concurrent requests cannot create an approved audit for a returned item. Duplicate pending copies are rejected.
- **Queue visibility and risk.** Reviewers see all submissions; a marketer sees only their own. A guessed `/review?submission=` URL returns 404 to another hotel's marketer. Queue risk is recalculated from current deterministic checks, including any LLM-found claims saved with the check. Missing check records are flagged for rechecking; the queue never labels them ready to approve. The queue is a demo with openly switchable personas, not production authentication.
- **Verification and limits.** The integrated verifier snapshot has 0 claim-level changes. TypeScript, ESLint, 633 unit tests and the default Next build pass. The full browser suite passes 46/46; the queue accessibility and cross-hotel direct-route checks pass in targeted runs. Vitest files now run sequentially because stateful server-action suites share `/.runtime` and parallel resets caused unrelated tests to erase each other's records. Production use still needs trusted identity, a transactional database and real source connectors.

### R5.11b Review workspace presentation
- **Primary task first.** Campaign fields appear before optional sample scenes, so editing the audience and dates no longer requires scrolling past fourteen cards. The Sources step summarizes each approved category and keeps exclusions closed until needed; the draft action is next to that summary.
- **Current versus previous results.** A changed draft or campaign puts the re-check notice first and labels the old verdict counts "Previous check". Claim cards put the plain-language reason, owner action and suggested fix before a disclosure with technical evidence and the decision trace. This changes presentation only; approval still rechecks the exact text and current sources on the server.
- **Verification.** TypeScript, ESLint, the default Next build and the 21 review and franchise browser tests passed. The checker and corpus were unchanged by this slice.

### R5.12 Local LLM evaluation
- **Provider provenance.** `npm run eval -- --llm` now accepts the configured Ollama provider as well as Anthropic and saves `provider` and `model` in `latest-llm.json`. The UI identifies local results rather than calling them hosted. A historical file without provider metadata remains labeled as a historical local snapshot.
- **Measured result.** The installed `nemotron-3.5-lightning:30b` model completed all 93 distinct corpus emails with 0 failed calls. Post-fix planted catches were 146/146 in both rules-only and LLM-assisted modes, with 144/146 exact expected verdicts in both. The LLM pass increased correct-claim extraction from 565/580 to 569/580 and false positives from 5/580 to 6/580; provenance was complete for all 845 LLM-assisted verdicts. The extra extraction did not improve planted-mistake recall on this known corpus.
- **Limit.** These sets have mostly been used during development. This is a reproducible local-mode functionality and regression run, not a fresh external estimate; the new Holdout J will be scored separately after its corpus commit. A hosted Anthropic run was not performed.

### R5.13 AI-authored Holdout J and final local comparison
- **Corpus boundary.** Codex authored eight new sample emails (six planted issues and two controls), their ground truth
  and `docs/HOLDOUT_J_PROTOCOL.md` after the Release 5 checker was built. Commit `f1070a9` froze the corpus before its
  first evaluator call. The author used the public repository's sample authority data and checker policy, but did not
  inspect outcomes while writing. This is outcome-blind synthetic evidence, not an independent human-written set.
- **First run preserved.** The unmodified first run (`eval-results/first-run-j.json`) caught 6/6 planted issues with
  6/6 expected severities, 5/6 expected policy reasons and 0/28 false positives. HJ-04's included-breakfast promise
  was ESCALATE / AUDIENCE_NOT_ELIGIBLE rather than the annotated ESCALATE / CONTRADICTS_SOURCE: the first-match rule
  prioritizes loyalty-tier eligibility over the standard-rate property fact. The corpus and checker were not edited to
  improve that result. Verdict snapshots showed 40 new J claims and zero changes on prior sets.
- **Full local rerun.** The same Ollama model then completed all ten distinct sets (101 emails) with zero failed calls.
  Rules-only and LLM-assisted modes both caught 152/152 planted issues and matched 150/152 severities and 149/152
  policy reasons. The LLM pass extracted 597/608 annotated correct claims versus 593/608 for rules, with 6/608 versus
  5/608 false positives, 35 versus 7 unlabeled flags and 889/889 provenance-complete verdicts. The older 93-email
  run remains documented above as a dated intermediate result; `eval-results/latest-llm.json` contains the current
  provider/model and all-set result. This is a local, post-fix functionality check, not a deployment validation.

### R5.14 Documentation and final audit boundary
- **Current versus historical evidence.** README, technical report, project write-up, feedback trace, demo script and
  audit report now distinguish the current ten-set result from earlier first runs, historical Release 4 protocols and
  the new AI-authored holdout. The in-app research and evaluation pages expose expected policy-reason accuracy and
  label the local model correctly. The final code and browser check results are recorded in `PROGRESS.md`.
- **Remaining gates.** A separate governance dashboard would duplicate the existing data-source freshness, owner,
  source timeline, approval drift and reviewer queue surfaces. The next meaningful product work is trusted identity,
  transactional state, actual source and email-platform connections, background drift jobs, and a pilot with real
  authors and reviewers. The Phase 2/3 autonomy gates remain closed. No merge or deployment is implied by this audit.
- **Final review fixes (Nov 4).** The overview tile for the newest held-out set reads the frozen first run
  (`first-run-j.json`) rather than the live re-run, so a later checker change can't relabel a re-run as a first run.
  The MCP stdio test compared the spawned server (which applies `/.runtime` demo overrides) with the static registry;
  it now compares with the effective registry, so leftover demo state from a browser run can't fail it. Two browser
  selectors matched both the Sources step ("Check scope") and the Check step; they now use the Check step's hint.

## Release 6 — audit fixes and new features (Nov 4, 2026, branch `improvements/release-6`)

Specification: `RELEASE_6_PLAN.md`. Source: the Nov 4 end-to-end audit (all checks green at `5f99eb1`; about 110 fresh
probe emails found checker bugs, missing claim families and eight feature gaps).

### R6.0 Planning decisions
- **No new decision-table rows.** Every new behavior maps to an existing reason code (CONTRADICTS_SOURCE, NO_SOURCE,
  LEGAL_RULE, LINK_NOT_REGISTERED, UNAPPROVED_LINK, OUT_OF_SCOPE), so the 17-row table, its documentation and the
  decision traces stay valid. New checks may add `CheckId` lines.
- **Data fixed before the test set.** The registry values the new checks rely on (offer conditions, fact-sheet tax,
  location and renovation entries, contact points, one former-price substantiation, link-parameter allow-list) were
  written into the plan before Holdout K, so the data can't be tuned to the set. New amounts avoid every corpus amount.
- **Citations.** The three new US rules cite Cornell LII pages that were loaded and checked on Nov 4: 16 CFR § 233.1
  (former price comparisons), 16 CFR Part 465 (consumer reviews and testimonials) and 15 U.S.C. § 45 (FTC Act § 5).
  eCFR redirected automated requests and EUR-Lex returned empty responses, so the new EU price-reduction rule is SAMPLE,
  grounded in Directive (EU) 2019/2161 Art. 2; EU review and scarcity claims join the existing PUBLIC UCPD rule.
- **Delegation.** Implementation by Gemini 3.8 Flash (high) in separate worktrees, two tracks (checker logic; workflow
  and operations); every diff reviewed and verified here before commit. An hourly scheduled check resumes the work after
  an interruption and deletes itself when the release is done.

### R6.1 Holdout K (red-team regression set)
- **Authorship and limits.** 24 emails (32 planted issues, 4 controls, 100 labeled correct claims) written by the
  auditor (Claude Opus 5.5) from the Nov 4 probes after reading the checker. Adversarial regression evidence, not a
  blind estimate (`docs/HOLDOUT_K_PROTOCOL.md`). Corpus committed at `0ccac8e`, inert wiring at `a45760c`.
- **First run preserved** (`eval-results/first-run-k.json`, checker unchanged since `5f99eb1`): 8/32 planted issues
  caught (25.0%), 5/32 with the expected verdict, 2/32 with the expected reason, 7/100 false positives, 76/100 correct
  claims extracted, 92/92 verdicts with source and owner. Misses cluster where the audit predicted: past or inverted
  deadlines, impossible dates, savings read as rates, offer terms, taxes, urgency and scarcity, rankings, reviews and
  awards, competitor comparisons, renovation and location claims, contacts and link parameters. The other ten sets
  were unchanged.

### R6.2 Dates and deadlines
- **End-only date claims** ("by D", "through D") match a source only when D lies inside its window; a claimed range
  matches only when it is a real range (start ≤ end) inside the window. `windowContains` also refuses inverted inner
  windows. This closes the audit bug where a deadline before an offer's window start passed.
- **Deadline before the send date** fails as ESCALATE / CONTRADICTS_SOURCE through the existing row, with a new
  `send_date_deadline` check line and an explanation naming both dates. The fix replaces the date with the approved
  window end and keeps the cue word ("by Dec 15", "through Dec 20"); date fixes go through the same apply-and-recheck
  verification as other fixes. Earlier date fixes replaced "through Jan 3" with a bare "Dec 20, 2026", dropping the cue.
- **Impossible month-name dates** ("November 31", "February 30") are flagged invalid like numeric ones (CLARIFY /
  NO_SOURCE) instead of being clamped; an explicit past year is kept and fails. Feb 29 without a year rolls to the next
  leap year.
- **ISO dates and holiday names.** ISO dates are read in ranges, "between … and …" and bound phrases. Ten holidays
  resolve to their next occurrence on or after the send date, only after a date preposition, never inside a registered
  offer or perk name, and not when followed by an offer word ("Christmas Sale"). Review change: the delegate's skip rule
  also dropped any holiday followed by "in <word>", which lost "through Christmas in Riverton"; it now checks for an
  offer word only.
- **Snapshot:** 5 claim-level changes, all Holdout K, each matching its ground truth (HK-01, HK-02 ×2, HK-03 ×2).
  Holdout K: 12/32 caught (was 8), 9/32 expected verdict (was 5), false positives unchanged at 7/100. No other set
  changed. Implemented by Gemini 3.8 Flash, reviewed here. Checks: typecheck, lint, Vitest 648/648, build.

### R6.8 Check the HTML that will be sent
- **Canonical text.** `lib/extract/html.ts` turns an HTML email into the plain text that is checked, approved and
  hashed: links render as `text <href>` (so a visible URL that differs from its target yields two link claims), image alt
  text as `[image: …]`, hidden text other than the leading preheader as `[hidden text: …]`, merge fields verbatim.
  Dependency-free and deterministic; identical HTML always hashes the same.
- **Nothing a reader can see is dropped.** Review changes to the delegate's version: Outlook-only conditional blocks
  (`<!--[if mso]>…<![endif]-->`) are unwrapped instead of discarded as comments; `<noscript>` content is kept, because
  email clients don't run scripts; non-pixel images without alt text render as `[image without alt text]` and the
  Paste HTML note asks a person to check them, since text inside an image can't be checked; a mixed-case doctype no
  longer leaks into the body; entity names are looked up as own keys only (`&constructor;` stays literal).
- **ReDoS fixed in review.** The delegate's tag pattern let attribute names contain "=", so an unclosed tag with many
  attributes backtracked exponentially (22 attributes: 160 ms, doubling per attribute; about 40 would hang the server
  on the public check API). Attribute names now exclude "=", and a test parses 5,000 attributes in well under a second.
- **Merge fields** outside the safe list (`MERGE_FIELD_SAFE_LIST` in `data/lexicon.ts`) are claims → CLARIFY /
  NO_SOURCE, routed to Brand Standards, in plain text and HTML alike.
- **API.** `POST /api/v1/check` accepts `{ subject, preheader, body }` or `{ subject, preheader?, html }` (existing caps:
  20 KB body text, 64 KB request); HTML responses include `canonical`, and `textSha256` hashes the canonical text. New
  `POST /api/v1/approvals/lookup` answers the pre-send question for a draft (text or HTML) without the client having to
  reproduce the canonicalization. OpenAPI, `/api-docs`, its console and the MCP check tool updated.
- **Snapshot:** 0 changes (the corpus has no HTML or merge fields). Implemented by Gemini 3.8 Flash, reviewed and
  hardened here. Checks: typecheck, lint, Vitest 672/672, build, Playwright 48/48.

### R6.10 Approval valid-until and scheduled monitoring
- **Valid until.** New audit records store `validUntil`, the end of the send window that contains the planned send
  date; older records derive it from their stored send-window summary on read, so no migration is needed. It shows on
  the approval result, `/approved` (with "expires in N days" or "expired"), the printable audit and the pre-send answer,
  which adds the blocker "Approval expired on <date>" once it has passed.
- **Monitoring is a pure function** (`lib/review/monitor.ts`, fixed `today`): approved emails whose planned send date or
  valid-until date is today or later get drift, expiry and freshness alerts, deduped by email, kind and detail. Drift
  and stale alerts go to the owners of the affected sources; expiry alerts go to the approving reviewer; alerts with no
  source owner go to the registry's brand-standards owner (review change: no hard-coded owner id). Alert text uses
  readable dates.
- **Triggers.** "Run monitoring now" on `/approved`, `npm run monitor` for cron, `POST /api/v1/monitor/run` (API-key
  guarded and rate-limited) and an optional in-process timer (`CLAIMCHECK_MONITOR_INTERVAL_MIN`, Node runtime only,
  guarded against double registration) started from `instrumentation.ts`. `/inbox` lists open alerts by owner with
  Acknowledge (that owner, reviewers or the admin). Monitoring only reads and alerts; nothing is sent.
- **Snapshot:** 0 changes. Implemented by Gemini 3.8 Flash, reviewed here. Checks: typecheck, lint, Vitest 695/695,
  build, Playwright 49/49.

### R6.3 Money roles, price parsing and fix safety
- **Three new money roles.** Savings amounts ("save $X", "$X off", "a $X discount", "up to $X off"), former or
  comparison prices ("was", "regularly", "compare at", "a $X value", struck-through) and per-person prices are no longer
  read as room rates, so they never satisfy or trigger rate matching, fee disclosure or the "from" price test.
- **Savings are checked against deals.** Deals named in the sentence, else in the email, else every valid percent deal
  at the hotel (plus the Member Rate when the sentence or segment is members-only); saving = rate × percent, matched to the
  cent, floored or rounded to the dollar. Unnamed amounts no deal supports are CLARIFY / NO_SOURCE; a named deal with a
  different saving is CONTRADICTS_SOURCE with the floored saving as the fix. "Save $159 per night" no longer passes.
- **Former prices are a legal check** (category `reference_price`): US `SRC-LEG-US-REFPRICE` (PUBLIC, 16 CFR § 233.1)
  needs a substantiation record with the same amount, currency and room type (one SAMPLE record:
  `SRC-LEG-SUBST-CYA-REFPRICE`, $154 King at the airport hotel); EU `SRC-LEG-EU-REFPRICE` (SAMPLE) always needs Legal.
  Unsubstantiated former prices are ESCALATE / LEGAL_RULE (non-overridable), fix: remove the sentence. Review addition:
  a "regular" price equal to the rate the hotel currently charges for that room (approved, in scope, valid for the
  campaign) substantiates itself in the US, so "Regularly $159, now $135 with Work Week Ready" passes while "Regularly
  $219" for a King room (the suite rate) still escalates; for that, room types are now attached to former prices and
  savings as well as rates.
- **Price parsing.** A spaced em dash never joins two prices into a range, and total wording after one punctuation mark
  is read ("$324 per night, all-in"). Review addition: "off" followed by a hyphen ("off-peak") is not a discount cue.
- **Fix safety.** One shared post-condition for every fix: after a replacement, a claim overlapping the edit must keep
  the original claim type, value kind and money role (only exact/from → total is allowed, for fee fixes). No rate is
  ever offered for a savings, former or per-person amount; rate fixes name the room type and source; a contradicted
  discounted price is fixed to rate × (1 − percent), not the base rate. A fix-by-fix diff over every scenario and every
  earlier corpus email (236 non-PASS rows) showed no existing fix withdrawn or changed.
- **No-invention audit.** Allowed fix values now include savings and discounted prices derived from approved rates and
  approved discounts; review change: only offer discounts and the member discount count as discounts (elite bonus
  percentages are points, not prices).
- **Snapshot:** 24 claim-level changes, all Holdout K, each matching its ground truth. Holdout K: 13/32 caught (was 12),
  12/32 expected verdict (was 9), false positives 1/100 (was 7). No other set changed. Implemented by Gemini 3.8 Flash,
  reviewed and extended here. Checks: typecheck, lint (0 warnings), Vitest 717/717, build, Playwright 49/49.

### R6.11 Audience check: who can receive this email
- **One extraction, seven verifications.** `lib/review/audiences.ts` extracts claims once (with the check's LLM claims)
  and verifies them for all guests, members and each elite tier without a draft, so fix verification is skipped
  (about 3 ms for the W elite-perks scene). Per segment it lists the claims blocked on audience grounds; the broadest
  segment with none is the summary.
- **Problems behind audience blockers (review change).** The delegate listed other problems from the all-guests run
  only, but audience eligibility (decision row 6) can mask a later row: a perk blocked for all guests may be stale or
  expired for the tiers that are eligible. Other problems are now collected across every segment, and the summary says
  "No audience blockers for …, but N other claims need attention" instead of "Safe to send" when any remain. A test
  makes the elite upgrade record stale and checks that it surfaces.
- **UI and API.** Step 4 shows "Who can receive this email?" with "Use this segment", which changes the campaign and so
  makes the check stale until re-run (the existing approval lock applies). `POST /api/v1/check` returns `audiences`.
- **Snapshot:** 0 changes. Implemented by Gemini 3.8 Flash, reviewed here. Checks: typecheck, lint (0 warnings), Vitest
  723/723, build, Playwright 50/50.

### R6.4 LLM claims: checked against the quote, kept out of legal evidence
- **Numbers must be written in the quote.** For money, percent, multiplier and points claims from the AI extraction pass,
  the model's number must appear in its own quote (digits with separators or decimals, number words, "2X", double /
  twice / triple / quadruple), parsed with the rule extractor's vocabulary (`numbersWrittenIn`). Date claims must parse
  to the same end date with the rule date parser. A claim that fails is kept as an unreviewed claim → CLARIFY /
  NO_SOURCE with its own explanation ("the AI extraction pass read a value that isn't written in this text"), so a
  misread is visible instead of silently verified or silently dropped.
- **Legal evidence is rule-extracted only.** `statesTotal` (fee disclosure), the fee-fix "total nearby" test, the
  discounted-price fix and the email-wide offer references ignore `extractor: "llm"` claims. The audit's simulated case
  (an AI reading of "all-in nightly price" as a $324 total) now leaves "$289 per night" at ESCALATE / FEE_DISCLOSURE.
- **Occurrences.** A quote that appears more than once maps to its first occurrence that doesn't overlap a rule claim.
- **Snapshot:** 0 changes (rules-only). Implemented by Gemini 3.8 Flash, reviewed here. Checks: typecheck, lint (0
  warnings), Vitest 732/732, build.

### R6.12b Access code, API auth, rate limiting, Docker, guard
- **Optional access code for a hosted demo.** `proxy.ts` (Next 16's renamed middleware) calls a pure decision module
  (`lib/auth/access.ts`). With `CLAIMCHECK_ACCESS_CODE` set, every route except `/login`, `/api/health` and static files
  needs a signed `cc_access` cookie (HMAC-SHA-256), set by `/login` after a constant-time code check (HttpOnly,
  SameSite=Lax, Secure on https, 12 h). Pages redirect to `/login`; API calls get 401 unless they carry an API key.
  Server actions are covered because they post to page routes. Review change: the `next` path rejects backslashes and
  control characters, since browsers read "/\evil.example" as the protocol-relative "//evil.example".
- **The forgeable header exemption is gone.** With `CLAIMCHECK_API_KEY` set, a request needs the key, a valid
  `cc_access` cookie, or (only without an access code) a valid `cc_session` cookie the proxy issues on page loads — a
  documented local-demo convenience. Review fix: the delegate's fallback session key was a module-level random value,
  but Next loads `proxy.ts` and the route handlers as separate module copies, so on a live server the browser's own
  cookie got 401 and the pre-flight panel, API console and downloads broke whenever an API key was set. The fallback is
  now derived from the API key (stable across bundles, restarts and instances), else kept on `process.env`; verified on
  a live server (cookie 200, no cookie 401, forged `Sec-Fetch-Site` 401, key 200).
- **Rate limiting** trusts `X-Forwarded-For` only with `CLAIMCHECK_TRUST_PROXY=1`; otherwise requests are keyed by API
  key, then by a valid signed cookie, then one shared anonymous bucket. Review fix: invalid cookie values no longer earn
  their own bucket (rotating fake cookies would have bypassed the limit).
- **Docker.** Dev dependencies are pruned after the build, the container runs as `node`, `.runtime` and `.study` are
  writable, and a Node `fetch` HEALTHCHECK probes `/api/health`. Built and run here: health, `/`, `/review` and the
  check API returned 200, `id` showed uid 1000 (node), status healthy, about 300 MB of content (1.48 GB before).
- **Guard.** The verbatim-corpus-text test now also covers `data/lexicon*.ts`; two comments quoting Holdout C sentences
  were replaced with generic examples (no pattern changed).
- **Snapshot:** 0 changes. Implemented by Gemini 3.8 Flash, reviewed and fixed here. Checks: typecheck, lint (0
  warnings), Vitest 770/770, build, Playwright 50/50.

### R6.12a Co-signed escalation overrides and runtime store recovery
- **Four eyes for escalations.** An override that waives any (necessarily non-legal) ESCALATE item no longer seals:
  approval creates an override request, and a different reviewer co-signs it in `/queue` (new persona `rev-lead`,
  "Brand marketing lead"). Co-signing re-runs, in one serialized state update, the check record, results lock against a
  fresh recomputation, the gate with the stored justification and the franchise-submission checks, then seals the audit
  through the same shared function as `approveAction`, naming both reviewers (`overrideCosignedBy`). Requests can be
  rejected. Overrides of CLARIFY items or brand-standard email elements stay single-reviewer; legal items stay
  non-overridable. Review change: one open request per exact text and campaign — a second approve click returns the
  open request, so a double click can't end in two sealed approvals.
- **Store recovery.** An unparseable or schema-invalid `.runtime/state.json` is moved to
  `state.corrupt-<timestamp>.json`, recorded in `.runtime/recovered.json` and reported by `/api/health`, instead of being
  overwritten by the next write; every write keeps `state.prev.json`. Review change: a failed read (permissions, a busy
  file) is logged and served as an empty state without moving the file, since it isn't corruption.
- **Snapshot:** 0 changes. Implemented by Gemini 3.8 Flash, reviewed here. Checks: typecheck, lint (0 warnings), Vitest
  783/783, build, Playwright 51/51.

### R6.5 Offer conditions
- **Structured conditions.** `OfferValue.conditions` holds `stayNights`, `arrivalDays`, `advancePurchaseDays`, `blackout`
  ([] = explicitly none) and `refundable`; `minNights` stays where it was. Data exactly as planned: Work Week Ready
  Sun–Thu nights; Weekend Recharge Fri/Sat arrivals; Black Friday Flash Sale blackout Dec 30 – Jan 1 and non-refundable;
  Advance Purchase Saver 14 days ahead and non-refundable; Winter City Break minimum 2 nights (its terms already said
  so). Each edited source got a version bump.
- **Five claim kinds** (claimType offer), linked to the offer named in the sentence or the only offer in the email:
  nights of the week, minimum stay, blackout dates, refundability, advance purchase. Day phrases count only before a
  stay word and never inside offer names or event phrases, and are emitted only for offers that state day conditions,
  so unconditioned offers are unaffected. "Free cancellation" is now a refund claim: CONTRADICTS_SOURCE on a
  non-refundable offer, still CLARIFY / NO_SOURCE when nothing is linked. Fixes are built from the offer's data.
- **Corpus effect.** No existing verdict changed or disappeared; 21 new claims on earlier sets, all PASS except one:
  TE-C07 advertises the Lisbon-only Winter City Break at a Riverton hotel (its planted error), and the offer's
  minimum-stay condition is now flagged OUT_OF_SCOPE as well. It is part of the same out-of-scope offer, not a false
  positive, but the truth file doesn't label that span, so main's unlabeled-flag count moves 0 → 1. A fix-by-fix diff
  showed no existing fix changed (one new row for that claim).
- **Holdout K:** 16/32 caught (was 13), 16/32 expected verdict (was 12), all four offer-term mistakes with the expected
  reason; false positives unchanged at 1/100. Implemented by Gemini 3.8 Flash, reviewed here. Checks: typecheck, lint
  (0 warnings), Vitest 806/806, build, Playwright 51/51.

### R6.9a Apply all safe fixes; one request per owner
- **Apply all safe fixes** applies only fixes the verifier already proved (replace and replace-sentence; never
  removals), last offset first, skipping overlaps, up to five rounds; a round that makes any previously passing claim or
  email check fail is undone and stops the run. The result lists what changed and what still needs a person, and the
  check goes stale and re-runs like a single fix. On the destination-fee scene it reaches 0 ESCALATE.
- **Request all from owners** recomputes verdicts on the server (with the LLM claims stored on the check record) rather
  than trusting the browser, groups open items by routed owner and creates one ticket per owner, skipping items already
  in an open ticket for the same text. Tickets carry `items[]` (the first mirrored in the old fields, so single-claim
  tickets work unchanged). Resolving a multi-item ticket approves every draft source in it that belongs to that owner.
- **Snapshot:** 0 changes. Implemented by Gemini 3.8 Flash, reviewed here. Checks: typecheck, lint (0 warnings), Vitest
  818/818, build, Playwright 53/53. The claim library and fallback copy (R6.9b) follow after R6.7.

### R6.6 New claim families: taxes, location, renovation, reviews and awards, competitors, urgency and scarcity
- **Interrupted and resumed.** The first attempt stopped when the Antigravity quota ran out (Nov 4 ~18:10 ET); its partial
  work was saved as a patch, the retry applied it, corrected it and finished the milestone with tests.
- **Data as planned.** Fact sheets gained `pricing` (rates exclude taxes; Lisbon: VAT included, city tax at the hotel),
  `location` (walk/drive minutes to named places) and `renovation` dates; the enterprise pack sets
  `renovationClaimMonths: 24` (SAMPLE). New PUBLIC US rules `SRC-LEG-US-REVIEWS` (16 CFR Part 465) and
  `SRC-LEG-US-URGENCY` (15 U.S.C. § 45); `SRC-LEG-EU-UCPD` covers review and scarcity claims (Annex I point 7). Seven
  booking and review platforms joined the third-party marks — matched only as brand names ("Booking.com", never the
  word "booking", which a first draft matched in six earlier emails' ordinary copy).
- **Families.** Tax statements are checked against the fact sheet (fix: its approved phrase); distances pass when the
  claimed time is at least the recorded one, unknown places need a person; newness claims need a renovation within 24
  months; ratings, awards, rankings and named-competitor comparisons are legal checks needing substantiation; scarcity
  ("only 3 rooms left") always escalates as a legal rule; time limits ("48 hours only", "ends Sunday") are resolved
  against the campaign's send date at verification time — not the server clock — and pass only if the deal really ends
  then. The listed exclusions (shuttle frequencies, "while our restaurant is renovated", "awards season", "subject to
  availability", "book now", fee-inclusive totals) have regression tests.
- **Side fix.** The parking-fee cue no longer reaches back across a sentence, so a package price that includes parking
  ("one night … with self-parking and the airport shuttle for $199") is a package again, not a parking fee.
- **Corpus effect.** No verdict changed on any earlier set; one demo scene (`w-black-friday-early`, scheduled before the
  sale opens) gains a NOT_YET_VALID "Five days only" claim, consistent with the rest of that scene, and its edge-scenario
  test now lists the new claim's PASS on the correctly timed send. Holdout K: 27/32 caught (was 16), 27/32 expected
  verdict and reason, false positives 0/100 (was 1). The five remaining misses are R6.7's contacts and links.
- **Mutation testing regenerated** (a test requires it after logic changes): 1,175/1,311 variants flagged (was 1,157),
  including the held-out wording operators written in Release 4 — superlatives 27 → 36/73, facilities in new frames
  4 → 13/73. Those word lists were in the repository, so this is a post-fix result, not a blind one.
- Implemented by Gemini 3.8 Flash, reviewed here. Checks: typecheck, lint (0 warnings), Vitest 853/853, build,
  Playwright 53/53.

### R6.7 Contact points and the link policy
- **Contacts are link claims.** Email addresses (`mailto:`, lowercased) and phone numbers (`tel:+E.164`; US numbers get
  +1) are extracted and verified through the link pipeline, so domain policy, registration, owners and UI all apply: an
  address on an unapproved domain escalates; an unregistered number needs a person, with the hotel's registered number
  as the fix; a number registered to another hotel is out of scope. Prices, dates (including ISO), year ranges,
  "1,000"-style counts, postal codes and room numbers are never read as phones. Eight SAMPLE contact records (fictional
  555-01xx numbers, `.example` addresses) were added exactly as planned.
- **Web-link policy.** Only https, default ports and the UTM allow-list (`data/links.ts`) pass; http, explicit ports and
  other parameters need a person (fix: the clean registered https URL). A parameter whose decoded value points to a host
  that isn't approved, and `javascript:` / `data:` / `file:` links, escalate. Review change: protocol-relative redirect
  targets (`?next=//evil.example`) escalate too, since browsers follow them. Checks stay offline.
- **Corpus effect.** No earlier set changed and no existing fix changed. Holdout K: 32/32 caught with the expected verdict
  and reason (was 27), 100/100 correct claims extracted, 0/100 false positives. This is the post-fix result on a
  red-team set its author designed together with the fixes; its frozen first run remains 8/32.
- Implemented by Gemini 3.8 Flash, reviewed here. Checks: typecheck, lint (0 warnings), Vitest 876/876, build,
  Playwright 53/53.

### R6.13 Holdout L (blind, written by another model)
- **Authorship.** Ten emails (20 planted issues, 2 controls, 54 labeled correct claims) written by Codex GPT-6 Sol after
  all Release 6 detectors, from the registry data and the stated policy only — it did not run the checker or read its
  code. Committed unchanged at `70921f4` before any scoring; inert wiring at `33017c6` (two extractor comments that
  quoted registered phone numbers used in a Holdout L span were replaced with format patterns; no logic change).
- **First run preserved** (`eval-results/first-run-l.json`, checker at `33017c6`): 15/20 caught (75.0%), 15/20 with the
  expected verdict and reason, 5/54 false positives (9.3%), 51/54 correct claims extracted, 87/87 verdicts with source
  and owner; earlier sets unchanged. Misses: advance purchase phrased "N days before arrival"; a minimum-stay breach
  phrased "one-night stays receive the … rate"; "All taxes are included, including the city tourist tax"; a stay date
  inside a blackout window ("December 31 stays are eligible", no date-in-blackout check exists); "rate us 4.9 out of 5".
  False alarms: a shuttle named without "airport" (twice), a walking time to a landmark the fact sheet doesn't list, a
  "Book by New Year's Day" deadline, and the Lisbon tax sentence phrased close to — but not exactly as — its approved
  wording. This is the honest generalization check for Release 6: wording no one tuned for still slips past the new
  families, which is the case for the LLM extraction pass and for growing the lexicons from real copy.

### R6.9b Approved claim library and approved fallback copy
- **Claim library.** `buildClaimLibrary` builds insertable copy blocks only from approved, in-scope, date-valid sources
  (rates with all-in totals where a fee applies, offers with their dates and conditions, perks with their approved
  audience wording, amenities, fee statements, registered links and contact points), and keeps a block only if the
  checker, run on that block alone, finds at least one claim and every claim passes: 43–56 blocks per scenario campaign.
  Step 3 shows them grouped and searchable with "Insert" at the cursor.
- **Fallback copy.** Brand packs carry claim-free fallback wording per claim type (enterprise defaults, brand overrides).
  A CLARIFY gap whose fix would otherwise be removal or a manual rewrite now offers `replace_sentence` with that wording
  (citing the brand standard), only after the usual apply-and-recheck; ESCALATE, legal, partner-mark and merge-field
  claims never get one, and STALE_SOURCE keeps its re-verify step. A fix-by-fix diff: 76 CLARIFY fixes changed, 0
  ESCALATE fixes changed, no verdict changed.
- **Fallbacks are a per-claim choice (review change).** The delegate let "Apply all safe fixes" apply fallbacks too, which
  silently replaced the December-rate sentences. A fallback drops the claim — and any other valid claim in its sentence
  — rather than correcting it, so fallback fixes are now marked (`fallback: true`), excluded from bulk apply and from
  its count, and listed as still needing a person; each can still be applied from its claim card.
- Implemented by Gemini 3.8 Flash, reviewed here. Checks: typecheck, lint (0 warnings), Vitest 885/885, build,
  Playwright 55/55.

### R6.13d Generic fixes for the failure kinds Holdout L exposed (added Nov 5)
- **Why, and the boundary.** Holdout L's frozen first run (15/20, 5/54 false positives) showed eight kinds of generic
  gap. They were fixed as families with the delegate's own example sentences (no Holdout L text in code, lexicons or
  tests), and Holdout L is development data from here on; its first run stays the headline.
- **Fixes.** Advance purchase stated relative to arrival; minimum-stay breaches stated as eligibility ("one-night stays
  receive …"); tax statements whose words aren't adjacent, with VAT checked separately against a new
  `pricing.vatIncluded` (set only for the Lisbon sample, whose note already said VAT is included) and local taxes "paid
  at the hotel" read as excluded; stated stay dates that fall inside an offer's blackout window (CONTRADICTS_SOURCE via
  the offer-terms check); rating wording ("guests rate us N out of 5"); a bare "shuttle" as the airport shuttle unless a
  non-airport destination is named; landmarks in appositives ("<place>, a N-minute walk from the hotel"); and "Book by
  <date or holiday>" as a booking date claim (it had been picked up as a partner mark).
- **Effect.** Holdout L post-fix: 20/20 caught, 20/20 expected verdict and reason, 1/54 false positives (a shuttle
  sentence's "runs at no charge" clause is still read as an unchecked promise). Holdout E's one false positive is gone
  (a complimentary shuttle now matches). Holdout A's planted convention-center shuttle stays CLARIFY / NO_SOURCE but is
  now caught by the safety net instead of the feature matcher, so the ablation's no-safety-net run drops from 117/117
  to 116/117 on the six original sets. No other set changed; only those two shuttle fixes changed outside Holdout L.
- Implemented by Gemini 3.8 Flash, reviewed here. Checks: typecheck, lint (0 warnings), Vitest 902/902, build,
  Playwright 55/55.

### R6.14 Docs reconciled with the Release 6 results; final checks
- **Delegate draft, checked line by line.** Gemini 3.8 Flash drafted the doc and page updates. Review found that every
  test file it cited as evidence in `AUDIT_REPORT.md` §7 and `FEEDBACK_TRACE.md` (14 of them) and 14 of its source
  paths did not exist; both tables were rebuilt from `git show --name-only` for each Release 6 commit, with corpus
  effects taken from the snapshot results recorded above. Also corrected: the sourced / no-source split (1,070 / 31,
  not 1,075 / 26), three Wilson intervals (5/762 is 0.3–1.5%; 116/117 is 95.3–99.8%; 1,175/1,311 is 87.9–91.2%),
  Holdout L's authoring date (Nov 4, per its protocol and commit), "tax and condition" mutation operators that don't
  exist, a re-check the audience button doesn't do (it marks the check stale), and `proxy.ts` described as doing API-key
  checks and rate limiting (those live in `lib/api/http.ts`). Caveats and details it had deleted were restored (Holdout
  J's provenance, the local-LLM comparison numbers and limits, SLA sample values, the reviewer-approval and closed-loop
  page features).
- **Pre-existing errors fixed on the way.** The ablation tables said place-blind had 23 false positives and value-only
  grounding 1; `ablation.json` has said 22 and 0 since at least `5f99eb1`. The write-up's registry totals (132 by type,
  159 in the heading) are now 179 by type and status. `.env.example` had a literal `\n` in a comment and described the
  pre-review `cc_session` key; the write-up still listed the removed same-origin API exemption and "Docker untested".
- **Pages compute, not quote.** The overview and research pages read the K and L first runs through new loaders in
  `lib/eval/load.ts` (the draft had duplicated `readFileSync` loaders in two pages) and compute every "now" score,
  false-positive count and mutation fraction from the result files instead of hard-coding them. The E3b finding keeps
  its pre-Release-6 held-out numbers, and the later movement (27 → 36/73, 4 → 13/73) is labeled post-fix.
- **Final checks (Nov 5):** typecheck, lint (0 warnings), Vitest 902/902 (85 files), build with 0 warnings, Playwright
  55/55, `npm audit --omit=dev` 0 vulnerabilities, `npm run eval` reproduces `latest.json` exactly (timestamps aside),
  Docker image built and run (non-root `node`, healthy, 302 MB of content, every page 200, the check API answers).

## Final pass (Nov 10, 2026, branch `improvements/final-pass`)

### FP.1 Configurable state folders; hermetic tests
- **What was wrong.** Both suites used the checkout's own folders. `resetState()` in several Vitest suites removed
  `.runtime` (the audit key with it), and one left `blindTests: 1` behind, so after a plain `npm test` the Evaluate
  page showed "Brand blind test 62.5% · 8 guesses from 1 session(s)" as if a person had taken it. Every Playwright
  spec began by deleting `.runtime`, and the study spec wrote into `.study`. One test meant to protect study data
  mocked `process.cwd()`, which never worked because the folder was fixed when the module loaded.
- **Decision.** `lib/runtime/paths.ts` resolves `runtimeDir()` (`CLAIMCHECK_RUNTIME_DIR`, default `<cwd>/.runtime`)
  and `studyDir()` (`CLAIMCHECK_STUDY_DIR`, default `<cwd>/.study`; an explicit root still means `<root>/.study`) at
  call time. Vitest gives each test file its own `mkdtemp` folders through `tests/setup-runtime.ts`, so files run in
  parallel again (64 s → 23 s, green three runs in a row). Playwright uses fixed per-port folders under the OS temp
  directory, wiped in `globalSetup` and passed to the server through `webServer.env`.
- **Review change.** The delegate let a `CLAIMCHECK_RUNTIME_DIR` already set in the shell win for Playwright (as its
  brief said) and guarded only the default folder; the specs wipe whatever that points at, so a shell exporting
  `.runtime-llm` would have lost that instance's state. The browser tests now always use their own temporary folders.
- **Side effect worth having.** A second instance from one checkout needs only its own runtime folder
  (`CLAIMCHECK_RUNTIME_DIR=.runtime-llm …`), replacing the directory of symlinks used for the Nov 6 demo.

### FP.2 One sample-data clock, anchored by default
- **What was wrong.** The sample registry and scenarios carry fixed 2026 dates, but the pre-send gate, `/data-sources`,
  registry edits, audit `approvedAt`, check times and the monitoring API read the real calendar, while tickets, the
  activity log and `/approved` used the demo clock (real time + simulated offset). Running the suites with the process
  clock shifted showed the consequence: at +11 days (Nov 21) the pre-send gate answers "Approval expired on
  2026-11-20" for every W sample approval and `e2e/smoke.spec.ts` "integration API: exact-text approval needs stale
  records re-verified before send" fails; at +31 days (Dec 11, presentation day) the November records are lapsed and
  the "Re-verify …" buttons that test and DEMO_SCRIPT Scene 3 rely on do not exist. Unit tests were already
  date-independent (904/904 at +31 days).
- **Decision.** `lib/runtime/clock.ts` is the only source of runtime time. By default it is anchored: it starts on
  `SAMPLE_DATA_AS_OF` (`data/config.ts`, 2026-11-10, a Tuesday) when the process first reads it or when the demo is
  reset, and runs on in real time; the simulated offset adds on top. `CLAIMCHECK_DEMO_DATE=real` uses the real
  calendar and a `YYYY-MM-DD` value moves the anchor. The epoch lives on `globalThis` because Next.js bundles route
  handlers, server components and server actions separately and module state would differ between them.
- **Why anchored by default, not opt-in.** The sample data is a snapshot; a clone opened next month (a grader, the
  sponsor, the presentation laptop) should show the designed demo without anyone remembering a setting.
- **Why a fixed start time (review change).** The delegate anchored the date and kept the real time of day, computed
  from the UTC day. In an evening session (after 7 PM Eastern) the UTC date and the locally displayed date then differ
  by a day; it had switched the inbox clock to UTC to hide that, while ticket times and the activity log stayed in
  local time. The clock now starts at 15:00 UTC (10 AM Eastern) on the anchor date, so the displayed date and the date
  the code compares agree for nine hours after a start or reset in US time zones (six or more in Europe), tickets open
  on a weekday whenever the demo is run, and every display stays in local time.
- **Stays on the real clock.** Human-study and blind-test records under `.study` (real evidence), evaluation and
  fabrication `generatedAt`, the API rate limiter, store-recovery timestamps and ids, elapsed-time measurements, and
  `/api/health` `time` (which now also reports `clock: { mode, today }`).
- **Honesty.** The inbox says "Sample-data clock: starts on Nov 10, 2026 when the app starts or the demo is reset",
  and the Markdown and printable audit exports carry one line saying their timestamps use that clock.
- **Proof.** `scripts/shift-clock.cjs` moves the process clock. Playwright 59/59 at +0, +31 and +200 days; Vitest
  922/922 at +0 and +200 days. Verdict snapshot 0 differences (the verifier takes its dates from the campaign and was
  not touched).

### FP.3 and FP.4 UI polish
- **Scope.** Refinements found in a screenshot review, none of them a redesign and none touching verifier or
  extraction logic; the list is in PROGRESS.md. Brands remain config (the brand page gets its zone labels from a typed
  map keyed by `BrandZones`, so a new zone fails typecheck until it has a label).
- **One real bug among them.** The "Request all from owners" overlay was `position: fixed` inside the sticky toolbar,
  whose `backdrop-blur` makes it the containing block, so the overlay was laid out inside the toolbar (1238 × 104 px
  at 1440 × 900) instead of over the page. It is now rendered through a portal.
- **Left alone.** Pre-flight is in the first screen at 1440×900 but its headline is still about 70 px below the fold
  at 1280×720; moving it further would mean redesigning the draft step.

### How this pass was run
- Four briefs went to Claude Opus 5.5 (medium), each in its own worktree with its own ports. One finished and reported;
  the other three were cut off by a rate limit after writing their code and before verifying it. Their diffs were
  reviewed line by line and verified here instead of being restarted. Changes made in review: the two noted above
  (Playwright folders, the clock's start time and local display), a wrong selector in the new registry-tile browser
  test (the label wraps its select, so its text includes every option), and a wider segment column in the audience
  table.
- A second Playwright process run in the same checkout cleared `test-results/` under the first and produced one false
  failure (a missing trace file); browser suites were then run one at a time.

## Visual redesign (Nov 10, 2026, branch `redesign/frontend-design`)

### Direction: "the official form"
- **What it is.** ClaimCheck issues a verdict on every claim, so the interface is drawn as a form that has been
  checked and stamped: a white page, panels with a single rule, tinted wells for secondary material, one blue-black
  ink (`#171C33`) and one carbon-copy blue accent (`#27348B`). Verdict and brand colors are unchanged.
- **One bold element.** The verdict stamp (`VerdictChip`) is the only heavy mark on a page. States that are not
  verdicts use square `Badge` tags; rounded pills are kept for filters and toggles only.
- **Type.** Archivo in three widths, self-hosted so mock mode still needs no network. Four roles: `font-display`
  (page titles and figures), `font-heading`, `font-label` (narrow, sentence case) and `font-stamp` (verdict words
  only). Monospace is for identifiers.
- **Rules the pages follow.** A panel is one object, so no panel sits inside a panel; no grids of identical cards
  (ruled rows or columns instead); figures sit in one ruled row (`components/ui/figures.tsx`) instead of stat tiles;
  one primary button per region; motion only in response to an action.
- **Words the tests and the demo script read did not change.** Corrected in the Nov 11 audit: an earlier version of
  this entry said no text changed at all. The redesign did drop eyebrows, restructure some meta lines into labelled
  facts (inbox tickets, approved records, the approval record), turn some paragraphs into headings and add the
  overview's proof sheet. The 59 browser tests, the axe checks and the demo script needed no edits.

### The overview's proof sheet
- The overview used to open with the evaluation results card beside the headline. It now shows a real check: `buildSampleProof()` runs the
  deterministic verifier on a core scenario chosen by its properties (it has a PASS and an ESCALATE and no CLARIFY),
  never by id, and renders the email as a sheet with up to three numbered notes in the margin: verdict, the quoted
  claim, the reason, source, owner and the date windows. The caption states how many of the email's claims are shown.
- It is computed once at module load. The verifier takes its dates from the campaign, not the demo clock, so the
  figure is the same on any day.

### How this was run
- Design direction, briefs and review were done by Claude Fable 5.2. Implementation moved between three models as
  plan limits were reached: Claude Opus 5.5 (RD.1), GPT 6 Sol (RD.2A–2D, each part in its own worktree) and Gemini 3.8
  Flash (RD.2E). GPT 6 Sol hit a spend cap during the second review round, after writing those edits and before
  verifying them; the edits were saved as patches and Gemini 3.8 Flash applied, verified and finished them.
- Each part was reviewed from screenshots at 1440, 1280 and 390 px and from its diff, and merged with
  `git apply --3way`. One change was made in review: on `/evaluate` at phone width the subject of a per-email row
  could be squeezed to a single letter, so it now has a minimum share of the row.
- Four agents running Playwright at once produced two false failures in one part; both tests passed alone and in the
  merged run.

## Redesign audit (Nov 11, 2026)

One last audit of the redesign before merging to `main`: a functional audit (all checks, the redesign diff read file
by file, rendered text of every route compared old build against new, the four demo scenes) and a visual audit (345
screenshots of every page and state at 1440, 1280 and 390 px, axe on each, measured type, radius and color sets).
Planned and reviewed by Claude Fable 5.2; audits and fixes by Claude Opus 5.5 (medium) in separate worktrees.

### What the audit found and what changed
- **The approval step showed one notice at a time.** RD.2A had introduced a single prioritised notice, which hid the
  "All N claims pass" line on franchised hotels and could hide the legal, audience and returned-for-revision notices
  behind another one. Each notice is shown on its own condition again, as before the redesign; approval gating was
  never affected. `e2e/franchise-submission.spec.ts` now checks it.
- **Never dim text with opacity to show state.** Stale results use a dashed amber edge, the Stale badge and tinted
  wells; unselected rollout hotels differ by rule and background; disabled buttons become a canvas well with muted
  text. Every text pair stays at or above 4.5:1.
- **Form controls have their own edge token**, `border-control` (#7F89A3, at least 3:1 on paper, canvas and
  accent-soft, WCAG 1.4.11). Panel rules stay `line` / `line-strong`.
- **Verdict counts are one family**: quiet figures in PASS, CLARIFY, ESCALATE order, zero muted
  (`components/review/verdict-counts.tsx`), so the stamps on the claims stay the heaviest marks.
- **The claims list reads as a scroll region**: CSS edge fades (`scroll-shade`), keyboard-reachable while it scrolls.
- **`PageHeader`**: the title takes the full width and actions sit to the right of the description; `rule={false}`
  when the next block brings its own rule, so there is one rule, never two. An eyebrow is kept only when it adds
  information the nav label and h1 do not.
- **Empty states follow one rule**: `EmptyState` for an empty list or section, a plain muted sentence for a small
  sub-section. 404, error and sign-in share `components/status-page.tsx`; the nav hides its links and the persona
  switcher on `/login`.
- **The printable audit record was restyled** (it had been missed). It copies the design tokens as literal values and
  uses an Archivo / Helvetica stack without a web font, because it is a standalone document and the self-hosted font
  URLs are hashed.
- **Meaning restored where the restyle had flattened it**: the how-it-works boxes match their legend again (trusted,
  untrusted, data), heatmaps have five distinct steps (`components/heat-shades.ts`), zero counts are not colored as
  alarms, and whole figure cells are links again (`components/linked-figure.tsx`).
- The approval record's "Review time" and "Send window" labels now match their siblings (owner approved the text
  change). The dead `components/sources/tile-columns.ts` and its test were deleted (922 → 919 tests).

### Left as is
- "→" on links and buttons and "·" separators in copy: widespread, read by tests and the demo script.
- At phone width, review step 4 still lists the claims after the email and its panels.
- The error page could not be triggered for a screenshot (a corrupted saved review is recovered gracefully).

## Coverage work (Nov 12–13, 2026)

Planned and reviewed by Claude Fable 5.2; code by Claude Opus 5.5 (medium). Results: `docs/TECHNICAL_REPORT.md`
§4.3–4.5 and §6.5–6.7; audit trail: `AUDIT_REPORT.md` section 8.

### The check screen says what it did not examine
- A PASS covers one claim, but the old screen let an all-PASS email look verified as a whole. Step 4 now counts the
  sentences in which no claim was found ("2 of 8 sentences were not examined — no claim was found in them. Read these
  yourself."), highlights them, and each PASS card says what its pass confirms and whether the rest of its sentence
  was checked. Step 5 repeats the count, and the audit record stores it.
- The count is neutral ink, not a verdict colour, so it reads as information rather than an alarm: an unexamined
  greeting is not a problem. It is never a gate on approval; the approval notice asks the approver to confirm they have
  read those sentences.
- Footer recognition errs towards "not examined": a sentence counts as footer boilerplate only if almost nothing is left
  once the footer wording is removed. Coverage reads only the text and the claims and never changes a verdict
  (snapshot 0 differences, `10c8437`).

### The model may only add scrutiny
- The AI sentence pass (`f572a34`) can turn an uncovered sentence into one unreviewed claim that the deterministic
  verifier can only send to a person (CLARIFY). A "not checkable" answer is never allowed to remove a rule claim, take a
  sentence out of the not-examined count or change a verdict (the coverage line only says the AI reading judged it to
  carry no checkable fact); an unanswered sentence is treated as checkable. A wrong model
  answer can therefore cost review time but never let a claim through.

### Bare-question filter kept; two tighter prompts rejected
- Questions with no figure ("Wrapping up the year with meetings in Riverton?") were the largest source of sentence-pass
  noise. Replaying cached local-model answers, two tighter prompts moved flags on unlabeled text from 74 to 89 and to 69
  (measured during the work; the replays are not committed). A deterministic filter that never turns a question with no
  figure into a flag, with the prompt unchanged, gave 63 with no catch lost on any set (`fe35840`). The filter was kept
  because it is predictable and testable; the prompts were not.

### Detail flags beside an already-flagged claim are kept
- The unverified-detail rule (`6e2f15f`) added 30 flags outside annotated spans, 25 of them in a sentence that already
  had a flag. Merging those away would cut noise, but in the replay it would also have lost 2 catches on Holdout M
  (not recorded in a committed file). They were kept: a second flag in a flagged sentence costs the reviewer little,
  and a lost catch is a promise that passes.

### Fabrication grid on one local model
- With no API key, the fabrication stress test runs on the local model only (`938d6ef`): one model runs both the pressure
  sweep and the temperature sweep, 180 drafts. The pressure sweep runs at temperature 0.7, because the Ollama client
  otherwise sends 0 (greedy) and the three runs per cell would be near-identical. The hosted grid is unchanged and
  unrun.
- The headline is reported as an upper bound: an extracted claim the verifier does not pass may be an invention or a
  true fact phrased in a way no source matches. The finding that matters is the placeholder rate (9 of 360 missing
  facts): the drafter cannot be relied on to hold back, so the verifier gate is the control.

### Holdout O scored once per mode; one anti-overfitting exemption
- Holdout O was written after the sentence pass and detail rule specifically to measure them, committed before scoring
  (`2bd0bf4`), and scored once rules-only (`e16a161`) and once with the local model (`d10f9bf`), each frozen in its own
  file. No checker change was made between the two runs or because of either. Later fixes cannot be credited to it.
- Wiring it in tripped the anti-overfitting test: the phrase "seven nights a week" sits in a pattern-example comment in
  `lib/extract/offer-conditions.ts` added in `61a4aa8` (Nov 4), and Holdout O, written blind on Nov 13, uses it as a
  planted span. The test now exempts that one phrase in that one file, with the commits recorded beside the exemption
  (`e16a161`). The comment was not deleted, because deleting it would hide the coincidence rather than record it.

### Who writes the blind sets
- Blind Holdouts N and O were written by Claude Opus 5.5 (medium) from the registry, the brand packs and the README
  decision table, with an explicit list of files it read and did not read (protocols). Holdout L, written by Codex
  GPT-6 Sol, stays frozen as it was. The same model family also implemented much of the checker, which is recorded as
  a threat to validity rather than hidden. Holdout M, written by the reviewing model after reading parts of the
  extractor, is labelled red-team, never blind.

### Real marketing emails stay out of the repository
- For a detection check on real copy, the team collected 24 real Marriott marketing emails and the reviewing model (Claude Fable 5.2, not a person) labelled 422
  sentences. They are third-party copyrighted text, so they are kept under the gitignored `/research/` folder and never
  committed (`e5559d6` added the ignore rule). The figures from them (rules 62/118 fact sentences; the sentence pass
  95/118 and 12/272 non-fact sentences per email, 100/118 and 22/272 in an earlier mixed-batch run, 108/118 for either
  pass in that run) are quoted only in the technical report and here, and are marked as not reproducible from the
  repository. They measure detection only: the real hotels have no registry, so no verdicts.

### Holdout O false alarms fixed by mechanism (Nov 13); Holdout O is now a development set
- Every rules-only false positive and miss in the frozen first run was diagnosed by mechanism, and only rules that can
  be stated in one general sentence were added. Holdout O figures after this point are development scores; the frozen
  first run (35/45 caught, 22/185 false positives) stays the result. A clean number for the checker after these fixes
  needs another blind set.
- A detail inherits the eligibility check of the source that states it: "4 pm" stated only by the Platinum late
  checkout is AUDIENCE_NOT_ELIGIBLE for an audience not entitled to it, even when the late checkout itself is backed
  for everyone. The audience sweep therefore lists such a detail beside its claim.
- An optional charge with no fee record is checked against the hotel's fact-sheet entry that prices it.
- A price is judged for its own month only when the email prices that room type month by month. A single month-tied
  price in a campaign running past that month keeps the date check, because the later dates are unpriced (the mutation
  suite showed the broader rule let those through).
- Not fixed, and why: "The Market" outlet name (would need a lexicon synonym; no general rule exists), a fabricated
  facility beside a checked claim (would reverse the E8 decision that facility wording beside a claim says where it
  applies), and "which night is free" wording (only a narrow phrase rule is possible).


### Holdout P scored once per mode; the clean measurement of the current checker
- Holdout P (18 emails in varied copywriter voices, 50 planted, 297 correct, many hard negatives) was written blind by
  Claude Opus 5.5 after the Holdout O fixes, committed before scoring (`9024a3d`), wired in with no checker change and
  scored once rules-only (`da5c881`, `eval-results/first-run-p.json`) and once with the local model (`473b9a9`,
  `eval-results/first-run-p-llm.json`, 0 failed calls). It replaces Holdout O's first runs as the clean measurement of
  the current checker; Holdout O's first runs stay the clean measurement of the checker before its fixes.
- Results: rules 40/50 caught (80.0%; 95% CI 67.0–88.8%), 34/50 expected verdict, 38/297 false positives (12.8%;
  9.5–17.1%); with the model 43/50 (86.0%; 73.8–93.0%), 35/50, 66/297 (22.2%; 17.9–27.3%). The model's 86% is just above
  the 85% target, but its interval spans the target, so the target is not shown to be met.
- False alarms are the main unsolved problem: about 13% (rules) and 22% (model) of true claims flagged, against under 1%
  on the twelve older sets (5/762, 7/762). Rules only: 16 CLARIFY PARTIAL_COVERAGE (11 on true room prices), 12 CLARIFY
  NO_SOURCE, 5 ESCALATE FEE_DISCLOSURE, 5 ESCALATE CONTRADICTS_SOURCE. The model adds 28, all CLARIFY NO_SOURCE; the
  result files do not record which extractor produced a claim, but 27 of the 28 are true claims the rules-only run did
  not extract at all.
- The lesson, recorded as such: the 25 rules written from Holdout O's failures took O from 35/45 and 22/185 to 43/45 and
  1/185, yet the next blind set scored about the same as O's first run (rules only, 77.8% → 80.0% caught, 11.9% → 12.8%
  false alarms). Fixing the wording of one set does not generalize; per-set development scores overstate what a reviewer
  would see on new copy. Recommended as open work, not done: source matching that does not depend on wording patterns
  (the model proposing which registry record a sentence relies on, with the deterministic verifier still deciding), a
  review of the date-coverage rule behind PARTIAL_COVERAGE, and measurement on real reviewer-labelled copy.
- What this means for use: on new copy ClaimCheck is a triage aid that routes most mistakes and a noticeable share of
  true claims to a person; it is not a gate that can approve copy on its own. The human study stays on hold, so time
  saved, reviewer agreement and trust are unmeasured.
- Holdout P stays untouched: no fix was made from it, and its failures were only counted by reason code, not
  diagnosed. If a fix is ever made from it, its later scores are development scores and a further blind set is needed.

### Impact model: measured routing, assumed times (Nov 13)
- `/impact` turns Holdout P's frozen first-run counts into review time and cost. Only the routing is measured (claims
  per email, share sent to a person, mistakes caught, false alarms); the five time and cost inputs are assumptions the
  viewer edits, each tagged "Assumption". The defaults (200 emails a month, 2 min per claim by hand, 1.5 min per flagged
  claim, 0.25 min per passed claim, $55 an hour) are placeholders chosen for a worked example, not estimates from any
  reviewer. The human study is still on hold, so no time on the page is a result.
- Two ways of using the tool are shown side by side because the answer depends on whether a pass is trusted. Triage
  (glance at passed claims) gives 12.3 min per email against 46.9 by hand with the defaults, rules only. Re-checking
  every passed claim by hand gives 44.3 min, a saving of 2.6 min. Since the checker misses about 20 of 100 mistakes on
  new copy (rules; 14 with the model), the large saving comes with that risk, and the page says so.
- Both ways are above the 5-minute review target under the defaults; the page states this as a comparison of assumed
  times, not a target missed or met.
- The by-hand row uses the claims each run extracted (422 rules, 468 with the model), so it differs between runs; the
  page says the difference is not a saving. The range shown comes only from the Wilson interval on the flagged share,
  which treats claims as independent and is therefore approximate.
- Code by Claude Opus 5.5 (medium); the re-check row and the by-hand note were added in review by Claude Fable 5.2.

## Source linking (Nov 13, 2026)

Planned and reviewed by Claude Fable 5.2; code by Claude Opus 5.5 (medium). The owner approved the design change on
Nov 13 ("Yes, build it"), chose to review the date-coverage rule without reading Holdout P, and records the demo backup
video themselves.

### The model may now clear one flag, under deterministic guards
- Until now the model could only add scrutiny. In LLM mode it may now clear a CLARIFY / NO_SOURCE verdict, and only that
  verdict. For each such claim it proposes up to three records from a catalog of the whole registry (`lib/link/catalog.ts`,
  276 entries, this hotel's records listed first) and says "same", "conflicts" or "not_covered" (`lib/llm/link.ts`).
- Rules then decide (`lib/link/decide.ts`, `guards.ts`, `apply.ts`). PASS needs all of: the model said "same"; each
  proposed record shares a distinctive term with the sentence (a term used by at most 8% of catalog entries); every
  number, clock time, day and date in the sentence is in the records, and any digit the guards cannot read fails; "free"
  is backed by a free fact and no proposed fact carries a charge; a "not offered" record only passes when the sentence
  itself negates; every record states a fact and is approved, in scope, valid on the send, booking and stay dates, fresh,
  open to the audience and not replaced by an exception.
- Other outcomes: the record's own reason (EXPIRED, NOT_YET_VALID, OUT_OF_SCOPE, NOT_PARTICIPATING, PARTIAL_COVERAGE,
  STALE_SOURCE) when the figures agree but the record is not valid; ESCALATE / CONTRADICTS_SOURCE when the model says
  "conflicts" and a rule finds the difference; otherwise CLARIFY / NO_SOURCE naming the closest record. A sister hotel's
  fact-sheet record is swapped for the same fact at this hotel unless the sentence names the other hotel.
- The answers are stored with the check and replayed everywhere verdicts are recomputed (approval, fixes, queue, sweeps,
  monitoring), so the model is asked once. A linked verdict carries `link` provenance, the label "Source proposed by AI
  reading" in the claim card, audit record and print, and an explanation saying the match in meaning was the model's.
  On by default in LLM mode; `CLAIMCHECK_LINK=off` disables it. Rules-only mode and the v1 API are unchanged.
- What is still trusted to the model: whether a sentence with no figures means the same as the record. The local model
  answers "same" for almost every statement and rarely "not_covered" or "conflicts", so the guards carry the weight.

### Two value-based price rules (rules mode too)
- A price backed only as an approved room rate plus the mandatory fee is the total, whatever words surround it, so it
  raises no FEE_DISCLOSURE; an amount that is also an approved base rate keeps the check.
- A nightly amount with no room type that no in-scope room rate carries (alone or with the fee) and that exactly equals
  an in-scope optional charge is matched to that charge, and the total-price rule does not apply to it.
- Both match by value, not by wording. Verdict snapshot: no change on any set older than Holdout Q.

### Holdout Q is a development set
- Holdout Q (`3b99699`; 18 emails, 50 planted, 295 correct; ids `HR-`) was written by Claude Opus 5.5 the same way as
  Holdout P, from the Holdout O protocol, without reading the checker, any other set or Holdout P's protocol, so that the
  redesign had fresh failures to learn from while Holdout P stayed unread. Its failures were read and the checker
  changed, so every Holdout Q score is a development score. Its author's README search printed Holdout P's aggregate
  first-run totals (disclosed in `docs/HOLDOUT_Q_PROTOCOL.md`).
- `scripts/eval-dev.ts` scores only the sets named on its command line, so a blind set is not scored by accident.
  `CLAIMCHECK_LLM_CACHE_DIR` caches model answers so guard changes can be replayed.
- Development scores, measured during the work (scratch files, not committed). Rules only, Holdout Q: 39/50 caught
  before and after; false alarms 33/295 → 27/295 (the two price rules). With the local model: no linking 45/50 and
  45/295; first linking 44/50 and 31/295, with one catch lost on each of Q, M and O (a superlative with no figures, a
  price written as "low 200s", and "a one-night" read as 2); tightened guards 45/50 and 26/295, M 59/67 and 0/19,
  N 24/27 and 1/90, O 44/45 and 3/185, with no catch lost against the unlinked runs.

### Holdout P second run: the before/after test
- Scored once per mode at `86d7b7d`, totals only, no failure read (`eval-results/second-run-p.json`,
  `second-run-p-llm.json`; the first runs stay frozen).

  | Holdout P | First run (old checker) | Second run (`86d7b7d`) |
  |---|---|---|
  | Rules: caught | 40/50 (80.0%; 67.0–88.8%) | 40/50 (80.0%; 67.0–88.8%) |
  | Rules: false alarms | 38/297 (12.8%; 9.5–17.1%) | 37/297 (12.5%; 9.2–16.7%) |
  | Model: caught | 43/50 (86.0%; 73.8–93.0%) | 42/50 (84.0%; 71.5–91.7%) |
  | Model: false alarms | 66/297 (22.2%; 17.9–27.3%) | 49/297 (16.5%; 12.7–21.1%) |

- Linking on Holdout P: 59 statements asked, 17 passed, 1 record status, 1 contradiction, 11 closest record, 0 failed
  calls.
- Reading: linking removed 17 of the model run's 66 false alarms on unseen copy and one catch was lost (43 → 42; which
  one is not known, because the failures were not read). The intervals overlap, so neither change is established at this
  sample size. Rules-only mode is essentially unchanged: the price rules that removed 6 false alarms on Holdout Q
  removed 1 here. On new copy the checker is still a triage aid, not an approval gate: about 1 in 8 true claims is
  flagged by rules and 1 in 6 with the model.
- Not a first run, for three reasons recorded here: the direction of the redesign came from Holdout P's aggregate counts
  by reason code; while testing a date-coverage hypothesis the reviewer counted how many Holdout P verdicts it changed
  (none) without reading them; and a verdict comparison run by the implementing agent printed a few Holdout P lines
  showing the all-in price rule clearing fee flags in two of its emails. No change was made in response to any of
  these. From here on Holdout P is no longer untouched in the strict sense; a further blind set is needed for any later
  claim of generalization.

### Date-coverage rule reviewed without Holdout P
- 16 of Holdout P's 38 first-run rules-only false alarms were PARTIAL_COVERAGE. One hypothesis was tested: a price that
  names its own month should be judged against that month even when the email prices no other month. It changed no
  verdict on any set, so it was dropped. Holdout Q produced one PARTIAL_COVERAGE false alarm, a parking charge read as a
  room rate, fixed by the optional-charge rule. The one older case (a booking window that runs a day past the rate's)
  is the rule working as designed. The cause of Holdout P's 16 remains unknown; finding it means reading Holdout P.

## Stated-period date check and Holdout R (Nov 14, 2026)

The owner asked for Holdout P to be read to find the date-coverage cause, and for the work to be pushed (`840f8a5`).
Planned and reviewed by Claude Fable 5.2; code and the new set by Claude Opus 5.5 (medium).

### Holdout P was read; it is a development set from here on
- Its first runs (`first-run-p*.json`) and second runs (`second-run-p*.json`) stay frozen. Every later Holdout P score
  is a development score.
- Cause of its 16 PARTIAL_COVERAGE false alarms: the sentence states its own period and the record is valid for that
  period, but the record's windows were compared with the whole campaign's stay and booking windows, which are wider.
  Three forms: a price that names its month in a campaign that runs past the month (the old narrowing applied only when
  another month was priced too, and never narrowed the booking window); a month the extractor did not attach ("this
  month", a lead-in before a list of prices, two prices with two months in one clause); a benefit whose sentence states
  its own booking deadline or stay end. Two package prices read as room rates carried the same flag for another reason.

### A period stated in the claim's own sentence replaces the campaign window for that claim (`bfad94f`)
- A price with a stated month is judged against the campaign narrowed to that month: the stay window is cut to the
  month and booking must end before that stay window does. This applies whether or not other months are priced. A
  non-date claim whose sentence states a booking deadline or stay dates is judged against the campaign windows clipped
  to those dates. Windows are only narrowed. The stated period is still checked against the record, so a wrong month,
  or a deadline or stay end later than the record's, still fails. "Through <Month>", a date range, and two different
  dates of the same role in one sentence yield no narrowing.
- This reverses the Nov 13 choice that a single month-tied price in a longer campaign keeps PARTIAL_COVERAGE to warn
  that later dates are unpriced. The verdict is about the claim, and the claim is true for the period it states. The
  warning is not replaced by an email-level note; that is open.
- Known coarseness: a stay end or deadline stated for one benefit narrows the dates for every benefit in that sentence.
- Development scores, rules only: Holdout P false alarms 37/297 → 26/297, caught 40/50 unchanged, expected verdict
  34 → 35; Holdout I false alarms 1/63 → 0/63; no caught count fell on any set. Mutation: 12 `stay-late` mutants whose
  copy states a period the record covers now pass (killed 1,177 → 1,165 of 1,314; score 0.8964 → 0.8873). They stretch
  only the campaign window and leave the copy true, so they are treated as a consequence of the rule, not a regression;
  the operator was not changed.

### Holdout R: the blind measurement of the final checker
- 18 emails, 51 planted, 305 correct, ids `HS-` (`docs/HOLDOUT_R_PROTOCOL.md`). Written by Claude Opus 5.5 from the
  registry and a standalone copy of the decision table, without the README, the checker, any other set or any result.
  Committed before scoring (`147bd58`), wired in with no checker change (`981e715`), scored once per mode (`476e1a2`,
  `eval-results/first-run-r.json`, `first-run-r-llm.json`).
- Results: rules 43/51 caught (84.3%; 95% CI 72.0–91.8%), 34/51 expected verdict, 30/305 false positives (9.8%;
  7.0–13.7%); with the local model and linking 46/51 (90.2%; 79.0–95.7%), 36/51, 35/305 (11.5%; 8.4–15.5%), 0 failed
  calls. Linking: 38 asked, 6 passed, 2 record status, 1 contradiction, 11 closest record.
- False positives by reason, from the result files: rules 15 NO_SOURCE, 13 PARTIAL_COVERAGE, 1 CONTRADICTS_SOURCE,
  1 FEE_DISCLOSURE; the model run adds 5 NO_SOURCE. The failures were counted, not read; Holdout R stays untouched.
- Reading: against Holdout P's first run on the old checker (80.0% and 12.8% rules; 86.0% and 22.2% with the model)
  the final checker scores higher on a new blind set, but they are different sets and every interval except the
  model's false-positive rate overlaps. The 85% target is still not shown to be met (the model's interval spans it).
  False alarms on new copy are about 1 in 10. The date fix generalized only in part: 13 date-coverage false alarms
  remain on Holdout R. The checker remains a triage aid, not an approval gate.
- Two influences on the set, recorded so it is not over-read: the reviewer asked the author for a mix of one-month and
  multi-month campaigns, knowing Holdout P had failed on them; and the author's session showed it a memory index line
  with Holdout P's aggregate scores (disclosed in the protocol).

### Result files regenerated at the final checker
- `eval-results/latest.json` (rules): twelve older sets 204/204 and 4/762; M 34/67, 0/19; N 21/27, 1/90; O 43/45,
  1/185; P 40/50, 26/297; Q 39/50, 27/295; R as its first run. `latest-llm.json` (local model with linking, 0 failed
  model calls, 1 failed link call): older sets 204/204 and 6/762; M 59/67, 0/19; N 24/27, 1/90; O 44/45, 3/185;
  P 42/50, 38/297; Q 45/50, 26/295; R as its first run. All but R are development scores.

## Voice feedback after the Nov 6 demo (Nov 14, 2026)

Accenture asked for four things after the demo: a side-by-side W versus Courtyard example of the same kind of message;
before-and-after examples by audience, traveler profile, property and region; facts and compliance held fixed while the
voice changes; and a clear voice score threshold, because 3.0 and 4.5 had both been mentioned. Branch
`improvements/voice-feedback`. Planned and reviewed by Claude Fable 5.2; larger pieces built by Claude Opus 5.5 (medium)
children, each diff reviewed before commit.

### The threshold question exposed a scoring bug (`8cbc326`)
- The build shown on Nov 6 used `VOICE_FLOOR = 3`. The 4.5 was said aloud in the presentation in error (the presenter's
  account) and the recording notes picked it up. It appears nowhere in the repository.
- Neither number worked. Measured before any change with a one-off script on the 38 demo drafts: all 38 reached 3.0 on
  their own brand's profile and all 38 reached it on the other brand's; no W draft reached 4.5 (highest 4.3).
- Cause: in rules mode a tone scale with no cue words was placed at a fixed default (4, 3, 2, 4). Courtyard's targets
  are 4, 3, 2, 3 and W's are 2, 5, 4, 1, so a draft with no cues scored as near-perfect Courtyard tone and poor W tone
  whatever it said. On the 213 development corpus emails, 87 of 87 W emails scored lower on W tone than on Courtyard
  tone, and only 7 of 87 scored higher overall on their own profile.
- Fix: a scale with no cue words is reported as not assessed (`assessed: false`), has no position and does not count;
  `tone` is null when no scale was assessed and `overall` is the mean of the assessed dimensions. Cue words in required
  boilerplate lines, links and `[NEEDS SOURCE: …]` placeholders are ignored ("Terms" in the footer had counted as
  matter-of-fact tone). The bare cue "welcome" became "welcome to / you / back" ("welcome cocktail" had counted as
  respectful tone). A few general contractions and phrases were added to the cue lists.
- Second cause, in data: W's `registerWords` held "night", "nights", "late", "turn" and "show", so "per night" and
  "late checkout" counted as W register in every priced email of either brand. Those words were replaced with
  unambiguous ones ("nightlife", "tonight", "late-night", "after hours").
- The tone cue lists stay shared and in `lib/voice/heuristic.ts`: the four tone scales are the same for every brand;
  only the targets are per brand (brand packs).
- Not done on purpose: no structural tone features (sentence fragments, imperatives) and no tuning of cue lists against
  the corpus. The corpus was written to test claims, and W and Courtyard corpus emails are almost identical in sentence
  structure, so tuning there would fit noise.
- No claim verdict changed: `scripts/verdict-snapshot.ts` before and after every step shows 0 differences.

### The floor is 4.0, advisory, set from a committed file (`ae3c172`)
- `npm run eval:voice-separation` scores each draft on its own brand's profile and on the best other brand's, and writes
  counts, means and a floor sweep to `eval-results/voice-separation.json`; a test checks that it reproduces.
- Development drafts (44 demo drafts and 213 corpus emails, every set but Holdout R), own profile / other profile: at
  3.0, 257 / 256 of 257; at 3.5, 254 / 225; at 4.0, 236 / 116; at 4.5, 119 / 11. After the fix 52 of 87 W corpus emails
  and 110 of 126 Courtyard corpus emails score higher on their own profile (before: 7 of 87 and 126 of 126; the old
  default favored Courtyard).
- 4.0 was chosen as the value most own-brand drafts reach (92%) and fewer than half of wrong-brand drafts do (45%). It
  does not separate cleanly; no value does with a rule-based scorer on this copy. So the floor stays advisory: it decides
  only the "on brand" label and never blocks approval. The gates are facts and compliance.
- Holdout R was scored once for voice and reported as it came out: at 4.0, 16 of 18 on the own profile and 6 of 18 on the
  other. Only these aggregates were read; nothing was tuned against them. Its claim-checking result is untouched.
- Open: the sponsor's confirmation of the value and of voice staying advisory; human voice ratings
  (`eval-results/voice-human-scores.csv` has no scores); the floor in LLM mode, where the model assesses all four tone
  scales and no separation run exists.

### Traveler profiles change wording, never facts (`8579e14`)
- Campaigns get an optional `travelerProfile` (business | leisure). Brand packs may define `copy.profiles` that replace
  the subject, preheader, opener, amenities line and CTA label, plus `amenityLead` to reorder the amenities already
  chosen. The amenity set is chosen before the profile is applied, so a profile can reorder amenities but never add or
  drop one. No profile, or a brand without one, gives a byte-identical standard draft.
- Why identical claims rather than different amenities per reader: the sponsor asked that the comparison show wording
  and tone only, with factual claims locked. Choosing different approved amenities per reader would be legitimate but
  would blur that.
- The checker ignores the profile and `campaignKey` leaves it out. `tests/generate/traveler-profiles.test.ts` asserts,
  for 44 campaign and profile cases, that claims, verdicts and email-level checks match the standard draft and that the
  voice stays at or above the floor. The LLM drafter gets one reader sentence that forbids adding, removing or changing
  a fact.
- The profile ids are enterprise-level; a brand chooses which to write copy for. W's banned list includes "business
  traveler" and "productive"; the W business wording stays inside it (the test checks banned phrases).

### `/voice`: same facts, different voice (`e79cffd`)
- Sample emails: one November member offer at W Riverton and Courtyard Riverton Downtown, each written by the team in
  its own voice and in the other brand's voice (`data/voice-examples.ts`). The two hotels have different rates and fees,
  so "same facts" is shown per hotel: both versions of a hotel's email carry identical claims.
- Every count, verdict and score on the page is computed on load: `lib/voice/compare.ts` runs `checkEmail` and
  `scoreVoice` on the static registry. A claim's identity is its type plus its value with `context` offsets removed.
- Shown values: W own voice 16 claims, 16 pass, 4.8 on W's profile (3.7 on Courtyard's); W facts in Courtyard's voice
  16 pass, the same 15 facts, 3.8 on W's profile (4.3 on Courtyard's). Courtyard own voice 16 pass, 4.9 (3.7 on W's);
  Courtyard facts in W's voice 16 pass, the same 13 facts, 3.7 (3.9 on W's).
- Locked facts get a neutral highlight, not verdict colours; a claim that does not pass would be marked in words.
- Limit stated on the page: voice is set by the brand and the traveler profile. A hotel or region changes which facts
  and rules apply, not the tone; region-specific wording conventions are not built.

## UI pass 2: the form's materials (Nov 14, 2026, branch `refine/ui-pass-2`)

A second pass with the frontend-design skill, asked for as a refinement of the whole app. The Nov 10 redesign set the
direction ("the official form") and the rules; on screen it had come out flat: a white page, white panels and hairlines
at one weight, much of the reading text at 12px grey. This pass keeps the direction and gives it materials. No
user-visible words changed, and nothing under `/lib`, `/data`, `/app/actions`, `/app/api`, `/tests` or `/e2e`.

### Three materials
- **Ink.** The masthead, the notice strip above it and the footer are ink (`#171C33`, strip `#0E1226`) with reversed
  type. New tokens for type on ink: `on-ink-soft` (10:1 on ink), `accent-bright` (7:1), `on-ink-line` for rules.
  `accent` and `muted` are never used on ink. The focus ring is white inside `.on-ink`; menus that open from the
  masthead are `.on-paper` and take the accent ring back. The wordmark gets a mark: the product's own PASS stamp, a
  ruled box with a tick (dropped under 420px so the persona switcher stays on the first row).
- **Security tint.** Every page opens in the page band (`page-band` in `globals.css`): a full-width tinted strip
  printed on its right-hand side with a guilloche, the interlaced line pattern of a cheque or a security envelope,
  fading out before it reaches the text. `PageHeader` applies it; the review workspace puts its title, campaign summary
  and progress rail in it; the overview puts its hero in it; sign-in, 404 and error use it through `StatusPage`. The
  pattern is an inline SVG data URI (allowed by the existing `img-src data:`), so there is still no network request.
  It is the one decorative element in the app.
- **Paper.** The page stays white. Panels get a `line-strong` outline and a shaded head (`CardHeader`, `RecordHeader`),
  like the section heads of a printed form. The email under review is the one object drawn as paper with a shadow:
  the `sheet` utility, used wherever an email is shown the way its reader sees it (the overview's proof sheet, the
  checked email in Step 4 and its stale version, `/voice`, the brand example, the study and blind-test emails).

### Rules added to the Nov 10 ones
- **Reading size.** Anything a person must read to understand or act is at least `text-sm leading-6 text-ink-soft`.
  `text-xs text-muted` is for tertiary notes only; labels that name a field or a column are `font-label` in
  `text-ink-soft`. Nothing is below 12px except the verdict stamp. The label cut went from 88% to 92% width.
- **Rule weights.** The outer rules of a block (a section's top rule, a figure row, a table frame, a panel) are
  `line-strong`; dividers inside it stay `line`.
- **Section rhythm.** Section h2s are `font-heading text-xl`; long pages (`/research`, `/how-it-works`,
  `/data-sources`) give each section a `line-strong` top rule and prose capped near 70 characters.
- **Notices** share one pattern (tinted fill, inset ring, body in ink, the lead phrase in the tone colour).
- **Selected states are solid.** Filter pills, view switches and the evaluation set switcher fill with the accent when
  selected, instead of a pale tint.
- **Code is ink.** API samples and console output on `/api-docs` are ink panels.
- The large verdict stamp has the double rule of a rubber stamp. Verdict, chart-mark, heat and brand colours are
  unchanged.

### Things found on the way
- **Glyph spacing on Linux.** Chrome on Linux rounds each glyph advance, which closed the word gaps in the narrow
  label cut ("Setdates"). `text-rendering: geometricPrecision` on `body` turns fractional advances on.
- **The band must not be a stacking context.** With `isolation: isolate` on the band, the data-sources pack preview
  (a dialog opened from the page header's actions) sat under the sticky masthead and its close button could not be
  clicked; `e2e/smoke.spec.ts` caught it. The band's two layers now sit at `z-index: -1` in the root context.
- **`text-wrap` rules were unlayered** and beat `whitespace-nowrap` on any `<p>`; they are in `@layer base` now.
- **The overview's evaluation caveats** were a 20-line block of 12px text beside an empty half-page. They are now
  running text in two columns under the three figures, word for word.
- **The architecture figure's nodes carry the legend's tones** (dashed amber for the untrusted drafter, a green rule
  for the extractor and verifier). The legend's meanings are unchanged; the old figure drew every node alike.
- `lib/cn.ts` is a plain join (no tailwind-merge), so a conflicting class passed through `className` wins or loses on
  stylesheet order. Left as is; where an override mattered it was written as a parent selector or with `!`.

### How this was run
- Direction, the foundation (tokens, shell, page band, sheet, panels, the overview and the review header) and review
  by Claude Fable 5.2. The page sweeps were four briefs to Claude Opus 5.5 (medium), each in its own worktree and on
  its own port, two at a time: review workspace and rollout; queue, inbox, approved, registry and data sources;
  evaluate, research and impact; the explanatory and status pages. Each child worked from screenshots at 1440 and
  390 px, was barred from the foundation files and from committing, and its patch was applied with
  `git apply --3way` and reviewed from screenshots before its commit.
- With a symlinked `node_modules` in a worktree Turbopack will not start; the children ran `next dev --webpack`.

### Left as is
- "→" on links and buttons and "·" separators in copy, as on Nov 11: read by tests and the demo script.
- The long page-header descriptions on `/research` and `/api-docs` are existing copy and sit in the band at full
  length.
- The printable audit record (`app/api/audit/[id]/print-report.ts`) keeps the Nov 11 styling; it is a standalone
  document and was not restyled in this pass.
- The error page could still not be triggered for a screenshot; its markup was read, not seen.

## Back-end audit (Nov 15, 2026)

Branch `improvements/audit-nov15` holds the fixes that change no verdict; branch
`improvements/audit-nov15-checker-fixes` (on top of it) holds the ones that do, one commit each.

### Split by whether a verdict can change
- Fixes were sorted before any was written: those that cannot change a verdict on an existing email went in first and
  were proven with the verdict snapshot (0 differences) and, for the checker, a hash of `checkEmail`'s whole output per
  email (0 of 254 differ). Fixes that change verdicts are separate commits so each can be adopted or dropped.
- Holdout R: no row was read. The snapshot diff's `holdout-r/` lines were counted with `grep -c` and never printed.

### Access and integrity
- **API key hand-off (B1).** A `Bearer` or `X-API-Key` header gets past the access-code gate only when
  `CLAIMCHECK_API_KEY` is configured; before, any header value opened every `/api` route on a demo protected by the
  access code alone. `/api/sme-pack` has the same guard as the other exports. One `readCredentials` helper serves the
  proxy and the route guard.
- **Audit chain (B6).** Signing never switches off: an unsigned record after a signed one breaks the chain. A chain
  with unkeyed or legacy records shows amber "Chain intact, not fully verified", never the green HMAC tick. Deleting
  the newest records is not detected (nothing outside `state.json` remembers the head); stated in `SECURITY.md`. No
  anchor file was added.
- **Approval binds to the actor's own check (B8).** Approve, submit, resubmit and co-sign find the stored check by text
  hash, campaign key and the result digest that actor's check returned, not the newest check of the text. The queue
  shows the submitted check and falls back to the newest only if that one was evicted.
- **Blind set exports (B11).** `/api/eval` exports the blind set as totals only, in CSV and JSON. `BLIND_CORPUS_SET`
  lives in `lib/eval/corpus.ts`.
- **Evaluation runs (B13).** Model-backed runs (the fabrication test, the model-mode evaluation) need a new admin-only
  `runEvaluation` permission; `demoControls` was not usable for this because it allows every persona. The rules-mode
  evaluation stays open to everyone. One run at a time per process. App runs write to the runtime folder; only the CLI
  writes `eval-results/fabrication.json`.
- **Size cap (B14).** The canonical body is capped at 20,000 characters in the API, the MCP tool and HTML paste.
- **Rollout (B7).** Rollout checks against the registry with demo overrides, as the review workspace does.

### Model calls
- **Hosted errors (B3).** `messages.create()` in place of `messages.parse()`, so a truncated, refused or invalid answer
  is reported as such; `parse()` threw one generic error for all three before the stop reason could be read.
- **Output budgets (B4).** Hosted calls send at least 16,000 `max_tokens` (the model's reasoning shares the cap);
  linking at least 1,000; extraction sends bodies over 2,000 characters in paragraph pieces. For a shorter body the
  request is byte-for-byte unchanged (pinned by a test). No prompt wording changed. The hosted path has still never
  been run against the live API.

### Voice
- **Empty copy (B10).** Under 15 words in the body, rhythm, exclamation density and second person are not assessed. An
  email with no claims reads "Nothing to verify" and is not labelled on brand. `voice-separation.json` regenerates
  with no difference.

### Checker, no output change
- **Speed (C9).** A per-email claim index, regexes compiled once, and fix verification that computes a re-check's
  verdicts on demand. `verifyPass` is a wrapper over the one lazy pass. What remains is one full extraction per
  suggested fix; a cap on verified fixes was described, not built.
- **Send window (C10).** The report also evaluates the day after each deadline stated in the copy. A new send-date
  rule in the verifier must add its own breakpoint.
- **Invisible characters (C6).** Normalisation strips every Unicode format character and U+034F. A replacement fix
  next to a digit in the original text is never offered.
- **Reference date required.** Extraction never falls back to the real clock.
- **`/voice` data is computed once per process**, because all its inputs are static. If the page ever reads runtime
  overrides or the demo clock, the cache must go.

### Closing the audit (Nov 16, the owner's decision: take the recommended set and close everything)
- **Merged.** Branch A is on `main`. The checker fixes are adopted without C2.
- **C2 is not adopted.** It is the only fix that changes a Holdout R row. Without it, R's frozen first runs (43/51 and
  30/305 rules; 46/51 and 35/305 with the model) remain the result of the final checker: the regenerated result files
  give the same counts in both modes. "20 welcome cocktails" before an included item therefore stays unchecked.
- **Voice footer (B9).** Mechanics measure the body minus the boilerplate tone already skips (required-element lines,
  links, placeholders). `voice-separation.json` moved: at 4.0, 237/257 own brand and 122/257 other brand (was 236 and
  116); blind aggregate unchanged at 16/18 and 6/18. The floor stays 4.0, advisory, still the sponsor's to confirm.
  "Fewer than half of other-brand drafts reach 4.0" still holds (47.5%); so does "fewer than half of own-brand drafts
  reach 4.5" (126/257, 49.0%), by two drafts.
- **Value behind a date gap (C16).** Verdict and reason stay those of the date gap; the explanation adds "The value
  also differs: the record says …" when the best non-valid source contradicts the claim.
- **Image sources (B12).** Each image marker in the canonical text of an HTML email is followed by
  `[image ref <16 letters>]`, a fingerprint of the image source in letters only so no extractor reads it as a number
  or a link. Carrying a separate digest beside the text would have meant a new field through check, approval, audit
  and lookup. Emails without images are unchanged; HTML emails with images approved earlier need a fresh check.
- **Rules-only half of C8 is an accepted limit.** A verb negation beside a feature still passes in rules mode. A
  clause-level negation rule would change verdicts on unseen copy three weeks before the presentation, for wording a
  promotional email rarely uses.
- **Model-mode figures come from a rerun, not a replay.** The Nov 16 local-model run asked the model again; its
  answers are cached in a local folder for replays, but no cache existed for the Nov 14 run.

### UI declutter (Nov 16)
- **`/evaluate` opens on the blind set.** With no `?set=` the page shows Holdout R, the result the demo quotes, not the
  original corpus at 100%. Only Holdout R sits under "Blind first run of the final checker": the Holdout L, N and O
  tabs show scores from after their misses were fixed, so they stay with the development sets.
- **Removed, never reworded into a new figure.** Every number still on a page comes from the same result file as
  before. The pooled first-run figure on `/how-it-works` now names the seven sets it pools.
- **The review timer is hidden on `/review`, not removed.** Timings are still stored; the human study is on hold, and
  a counter ticking during a demo reads as a time limit.
- **Owner routing is merged on the page only.** `lib/sme/control-matrix.ts` and the SME pack keep the nine rows.

### Regenerate (Nov 16)

- **A Regenerate click samples; the first Generate does not.** The local model runs at temperature 0, so the same
  campaign gave the same draft again. A repeat now runs at 0.3. Measured over three sample campaigns, 15 drafts per
  temperature: every draft differed at 0.3, 0.5 and 0.7, and the check accepted 3, 3 and 1 of them, so the lowest was
  taken. The first draft stays at temperature 0 with one try, so the scripted path does not change.
- **A discarded draft goes back with the check's reasons, up to three tries.** Most rejections were real slips (a
  price without its fee total, an elite perk promised to every member), so blind retries helped little: 9 of 24
  clicks returned an accepted model draft. Sending the refused claims and the verifier's explanations back gave 17 of
  24. The verifier still judges every draft from scratch; the feedback steers the drafter and never relaxes the gate.
- **Hosted models get no temperature override.** They already vary between calls and the current ones reject the
  parameter; they also keep one try.
- **Sample-data mode says what the button does.** The template is deterministic, so the button reads "Reset to
  template draft" once a draft has been generated with the same settings.

### Next.js 16.4.6 (Nov 17)

- **Patch upgrade:** next, @next/env and eslint-config-next 16.4.4 → 16.4.6, for GHSA-mfr8-8qww-v76h and
  GHSA-vc7v-qv4w-wrv8 (moderate: cache leaks across root params with `'use cache'`). The app uses neither `'use cache'`
  nor `unstable_cache`, so it was not exposed; upgraded anyway because `next build` now stops once on the advisory.
  Production audit: next cleared; two moderate `hono` advisories remain, through `@modelcontextprotocol/sdk`, below
  the CI gate (`--audit-level=high`). Typecheck, lint, Vitest 1,352/1,352, build, Playwright 71/71.

### Dependency audit (Nov 17)

- **Fixed:** vitest 5.0.2 → 5.0.5 (`@vitest/mocker` advisories), and npm `overrides` pinning `hono` 4.13.18 and
  `@hono/node-server` 2.1.8 (both through `@modelcontextprotocol/sdk`, within its ranges) and `typescript-eslint` 8.73.0
  (the first release on minimatch 11.0.1+, for GHSA-g3hv-75wg-m249; within eslint-config-next's `^8.56.0`). Drop an
  override once its parent's own range already resolves to a fixed version. Production audit: 0 advisories.
- **Left open, no fix published:** GHSA-fc5q-39xc-vjpf (picomatch ReDoS on repeated extglobs) covers every picomatch
  release up to 4.0.7, the latest. The 16 remaining `npm audit` entries (eslint, vite, vitest, fast-glob and their
  glob helpers) are flagged only through it. All are dev tools that match the repo's own glob patterns, never user
  input. Re-run `npm audit` when picomatch publishes a fix.
- **The lockfile was written with npm 11.21.2.** npm 10.9.8 and 10.9.10 crash in Arborist's peer-set resolution
  (`Cannot read properties of null (reading 'edgesOut')`) on any change to vitest's tree, even `npm audit fix` on the
  unchanged lockfile. The result is lockfile v3 and installs cleanly with `npm ci` on npm 10.9.8, as CI does.
  Typecheck, lint, Vitest 1,352/1,352, build, Playwright 71/71.
- **npm 11 is the project's npm.** The crash is npm 10's: re-resolving vitest builds a parentless vitest node for its
  optional peers (`@vitest/browser-preview`, `happy-dom` and others, which declare vitest back as their peer), and
  Arborist reads `node.parent.edgesOut` on it. No lockfile change avoids it, since vitest itself declares those peers.
  `package.json` now has `devEngines.packageManager` npm `>=11.21.2` with `onFail: "warn"` (npm 10 prints a warning
  instead of the crash later; `"error"` would also refuse `npm run` and `npx next start` on npm 10, which the demo
  services use), and `allowScripts` pins the two install scripts npm 11 asks to approve, `esbuild` and
  `unrs-resolver` (`fsevents` is macOS-only and optional). CI installs npm 11.21.2 before `npm ci`.
- **picomatch has no fix to take.** GHSA-fc5q-39xc-vjpf lists no patched version; the upstream PR it cites
  (micromatch/picomatch#194) is open. A local patch would not clear `npm audit`, which goes by version. Next's own
  bundled picomatch matches image URLs against `next.config` patterns only, and the ReDoS needs the attacker to supply
  the pattern.

### Left as is
- Prompt delimiting of email text, state growth and the 20,000-character timing: see the accepted limits in
  `PROGRESS.md`.
- About 100 `export` keywords on symbols used only inside their own file: churn with no effect.


## Final audit (Nov 18, 2026, branch `audit/final-nov18`)

One last end-to-end audit at the owner's request ("take one last look of the entire project … fix anything or make
anything better or add anything new"). Planned, implemented and reviewed by Claude Opus 5.5 in one session, in a
worktree, so the two live demo services kept serving `main`. Findings and figures: `AUDIT_REPORT.md` section 10.

- **Adoption rule for checker changes (as for C2 on Nov 16).** A rule change is kept only if the verdict snapshot over
  every corpus set shows no Holdout R row changed (counted with `grep -c '^. holdout-r/'`, never read) and no new false
  alarm on any set. Every change below met it: 2 claim-level differences, both new passing claims on development set
  Holdout P; 0 Holdout R rows. So Holdout R's frozen first runs still describe the checker as shipped.
- **Probe before fixing.** The findings came from 76 invented sentences typed into two demo emails, the edits a
  consultant might try in the live Q&A (kept in the session scratchpad, not committed: they are a one-off probe, and
  the fixes have their own tests with other invented sentences in `tests/verify/audit-nov18.test.ts`).
- **Another hotel's or brand's name.** Matched only by the full names in the registry (`properties[].name`,
  `brands[].name`), never the campaign's own, so a correct email gains no claim and the demo script's sentence counts
  are unchanged. Another hotel is CLARIFY `OUT_OF_SCOPE` (decision-table row "out of scope: other property, region or
  brand", citing that hotel's fact sheet); another brand's name is ESCALATE `CONTRADICTS_SOURCE`, as another brand's
  exclusive term already was (citing that brand's naming rule). Both route to Brand Standards (naming is theirs; the
  default routing sent the hotel case to the other hotel's facts owner) and offer only "remove the sentence". The
  value kind stays `brand_term` with an optional `entity`, so the change touches four places, not every switch on the
  kind. Short or partial names ("the Courtyard downtown") are not matched: they would also match ordinary words.
  Multi-property emails stay out of scope (E9b); the edge scenario that names a second hotel now flags that name.
- **Late checkout as a verb phrase.** Three synonyms ("check out as late as" and spelling variants) on the existing
  feature. It reaches the eligibility rule like "late checkout" does.
- **Awards and star ratings, comparisons with any other hotel.** Michelin, Forbes Travel Guide, AAA diamonds,
  "four/five-star hotel|resort|service…", Condé Nast Traveler and Travel + Leisure awards, and "better" added to the
  "cheaper / lower / less … than any other hotel" pattern. All go to the existing substantiation rule. These are word
  lists, which the project's own mutation work shows do not generalize to new wording; they were added because they
  are the common forms in hotel copy and the likely ones in a live demo, not as a coverage claim. "Five-star reviews"
  stays a review claim; "better than ever" is not a comparison (both in the tests).
- **A bare deadline is held to the campaign's own window.** A date claim was checked against the offers its sentence
  names, else any offer the email names, and passed if one covered it. So in Scene 2, "Book by November 20" changed to
  "Book by December 31" passed on the Member Rate (bookable through 2027) although every price in the email was
  checked for bookings Oct 20 – Nov 20 only. Now a deadline-form date ("by", "through", "until" a date, no start) with
  no offer, rate or perk in its own sentence that ends past the campaign's window for its role is CLARIFY
  `PARTIAL_COVERAGE`, with a "Campaign window covers the stated dates" check row (added only where the rule fires, so
  no other verdict record changes). A first version also covered months and ranges and flipped 6 true claims on older
  sets ("November nights" in a campaign of Nov 7–22): a month says when, not until when, so it was narrowed. No date
  fix is offered, because no record supplies the campaign's date (no-invention rule); the brand's approved fallback
  copy may be offered per claim, and the next step says to widen the window in Step 1 or change the date.
- **Targets scorecard on the overview.** The evaluation plan committed to five targets and the app showed two. Status
  rules (`lib/eval/targets.ts`): a catch rate is "met" only if a 95% Wilson interval clears 85%, "below" only if every
  interval is under it, otherwise "not shown to be met" (Holdout R: 72.0–91.8% rules, 79.0–95.7% with the model);
  provenance is met at 100%; the three human measures read only the study store, so they show "not measured yet" now
  and fill in if the study runs. The voice-score separation is shown as a machine proxy, labelled as one.
- **The /evaluate "Results on first use" tile** pooled only the four October fresh-phrasing sets but said "each fresh
  set": relabelled, naming the sets from the data. Not recomputed over later blind sets: those ran against different
  checkers, and pooling them would mix versions.
- **Result files.** `latest.json` regenerated; `latest-llm.json` regenerated by replaying the Nov 16 model answers from
  `~/claimcheck-llm-cache-2026-11-16` (a copy; every request was a cache hit, so no GPU was needed and the model's
  answers are the same ones). Ablation and mutation reran with no change and were not committed (timestamps only).
- **Docker.** The image installed with the base image's npm 10 although the project moved to npm 11 on Nov 17 (CI was
  updated then, the Dockerfile was not). It still built, but not with the declared toolchain, and `npx next start`
  repeated the devEngines warning at every container start. The build stage now installs npm 11.21.2 first, as CI
  does, and the container starts `node_modules/.bin/next` directly (no npm at run time). Built, run healthy as `node`,
  every probed page 200; the test image was removed afterwards.
- **Handoff PDF** regenerated from the current Markdown with the same engine as the Nov 6 copy (Chromium print), now
  16 pages; it was the last document still describing the Nov 6 build.

### Left as is
- A new facility joined to a verified one ("the rooftop pool and private beach") and a bare brand short name: both
  pass on what is verified, and the PASS card says the rest of the sentence was not checked. Catching them needs a
  general facility-noun or brand-word heuristic with real false-alarm risk; documented in the README limitations and
  the demo script's Q&A section instead.
- C2 (Nov 15) stays out: it still changes one Holdout R row.
- `@anthropic-ai/sdk` 1.x is out; 0.129.0 stays (no hosted key in use, and a major upgrade two weeks before the
  presentation buys nothing the demo uses).
- The UI review items left for the owner on Nov 16 (collapsing the claim library and "More checks", one hotel pair on
  `/voice`, moving Run evaluation, removing the voice-profile proposal tool, folding `/why` and `/impact`) are still the
  owner's call.

### Drafter brief notes (Nov 20)

- **Tell the drafter what the check would refuse, from the same data.** Live runs over the 19 sample campaigns showed
  the discarded drafts were the slips the Nov 16 entry names (a base rate without its fee total, an elite perk to every
  member) plus a source's own validity dates copied into the email. Each source line in the brief now ends with a note
  computed from the registry (`usageNote` in `lib/llm/drafter-prompt.ts`); the verifier is unchanged and still judges
  every draft from scratch. Regenerate: 19/19 accepted (was 11/19); first Generate: 9/19 (was 5/19).
- **Tried and dropped: naming the fact sheet's entries by status.** The model copied the label "complimentary for every
  guest" into the copy and still wrote "free self-parking" (first Generate 7/19, Regenerate 18/19), so the count stays.
- **The first Generate keeps one try** (Nov 16 decision). Most of its remaining misses are ones a retry with the
  check's reasons fixes; giving it the Regenerate loop is the owner's call.
- **Open:** the verifier does not match "Wi‑Fi" written with a non-breaking hyphen (U+2011) to the Wi-Fi source; the
  drafter output is normalized, but a pasted email with that character still gets CLARIFY.

### Clean run per visit (Nov 21)

- **Each visit to Review starts a clean run.** The in-progress review used to be restored on every visit, so a new
  demo run walked into last run's draft at Step 3. Now a visit starts at Step 1 with an empty draft, and the old
  review is set aside (`claimcheck.review.v3.previous`) behind a one-line **Resume last review** offer on Step 1.
  Hand-offs still continue the saved review through a one-shot per-tab flag (`markResume`): the owner inbox's "Back to
  the review to re-check", the batch "Send to owners & open inbox", Rollout's "Open in Review", Approved's "Re-open
  in review", and any link inside the workspace (inbox, queue) for the trip back. Start over and Reset demo also drop
  the set-aside review. Kept in browser storage: it is a per-viewer convenience, not shared state.

### Nothing carries over between runs (Nov 22)

- **One reset for a new run.** Start over, choosing a scenario and resuming the last review also clear what is kept
  outside the saved review: the last Generate's mode note, the "applied safe fixes" summary, a co-sign request, the
  franchise submission banner and any error. Before, a co-sign request locked Step 5 in every later run until the page
  was reloaded, and the other four showed on the next email.
- **An approval and a co-sign request cover one exact text.** Each now records `keyOf(campaign, draft)`; after an edit
  Step 5 shows "Changed after approval" and asks for a new check and approval instead of the old "Approved for send"
  (the exported file was always the approved text). Undoing the edit brings the approval back. Saved reviews from
  before this change keep their approval.
- **Back from a hand-off, the review is checked again.** An owner may have approved a source in the inbox, so on return
  the cached Step 2 sources reload and unchanged results are re-run. Results already stale after an edit stay stale
  (F14), and an approved review is left alone. The demo script no longer needs the Re-check click in Scene 3.
- **Study answers in the browser are keyed by session, not participant code.** Codes are typed by hand and reused in
  dry runs; a new session could open with an abandoned session's marks, note and rating for the same email.

## UI pass 3: the last template chrome (Nov 22, 2026)

A third pass with the frontend-design skill (`.claude/skills/frontend-design`, unchanged since Nov 11 and identical to
the upstream `anthropics/skills` copy). The "official form" direction and the Nov 14 materials stay; this pass removes
what the two earlier passes left on purpose because tests and the demo script read it. Screenshots of every route at
1440 and 390 px before and after; no route scrolls sideways.

- **No arrows appended to buttons and links.** "Evidence →", "Approval →", "← Sources" and the rest (29 places) were
  decoration the skill names as a template tell. Buttons now say what they do: **Continue to approval**, **Back to
  sources**, **Back to campaign**, **Open owner inbox**; links keep their words without the arrow. Arrows that carry
  meaning stay: a change ("$159" → "USD 159", a verdict before → after) or a sequence ("ESCALATE → apply fix → PASS").
  Twelve browser specs and `DEMO_SCRIPT.md` were updated to the new names.
- **No "(s)" plurals.** `plural()` in `lib/format.ts` replaces 29 "(s)" forms such as "2 claim(s) fail on every date" in
  pages, the audit record's send-window line, monitoring, the API's blockers and the voice explanations. Verdicts are
  unchanged; three unit assertions and one browser assertion were updated to the corrected wording.
- **Selected means solid, everywhere.** The Step 3 "Generate from sources / Paste my own" switch was the one selected
  state still drawn as a pale tint; it now fills with the accent like the other switches. Its first option was renamed
  from "Generate draft", which repeated the button beneath it.
- **Rollout check lost its chrome:** the eyebrow that restated the title, and the "Simulated", "Presets available"
  and per-card "Preset" badges, which said nothing the page does not. Its notice is plain: "Checks the email against
  each hotel you pick… Nothing is saved and nothing is sent."
- **Copy written from the reader's side:** the queue's "Sorted by actionable risk derived server-side" is "Riskiest
  first", and its description no longer talks about "deterministic claim checks".
- **The overview's results put one fact per line** under each figure instead of a run joined by middle dots.
- **Phone width:** the Brand fidelity caret stays with the voice score instead of wrapping onto its own line.

### Left as is
- Middle dots in short metadata ("Riverton · US · managed", persona labels): compact, read by tests, and legible at
  that length. Only the overview's long runs were split.
- "Situation → Complication → Question" on the overview: the course's framing, and the arrows are a real sequence.
- At 390 px, "Continue to approval" wraps to two lines inside its half-width button.

## Human reviewer study out of scope (Nov 28, 2026, branch `chore/exclude-human-study`)

At the pre-submission review the owner said: "i want to exclude the human review part for this project". The human
review part is the human reviewer study: timed manual-versus-ClaimCheck reviews, the brand blind test, the usefulness
rating after each approval and human voice ratings. It had been "on hold" since Nov 14. "On hold" told readers it would
still run, so the honest status is that it is out of scope.

- **The five targets stay listed.** The three that need people (telling W from Courtyard, time per review, usefulness)
  read **Out of scope**, a new `TargetStatus`, instead of "Not measured yet". Dropping them would hide targets the team
  committed to in its evaluation plan. Their links now go to what exists: the voice proxy (`/brand#voice-floor`), the
  labelled time estimate (`/impact`) and future work (`/research#next`).
- **The study tools are removed, not hidden.** Gone: `/evaluate/study`, `/evaluate/blind`, `/api/study`, the study
  and blind-test actions, components and `lib/eval` modules, Review's `?study=` mode (and the check action's study
  path, which let a participant check without a persona), the usefulness survey after approval, `docs/HUMAN_STUDY.md`,
  their tests, `CLAIMCHECK_STUDY_DIR` and `studyDir()`. Unlinked pages would still be reachable and would show an
  unfinished study. All of it stays in git history at `0f274ea`.
- **Saved state.** `RuntimeState` no longer has `sessions`, `ratings` or `blindTests`; nothing read them. The schema is
  a stripping `z.object`, so a `state.json` written before the change still loads and the three fields are dropped on
  the next write. A unit test loads such a file. The audit record keeps the review duration, shown on the approval card
  and in the printable audit.
- **Kept on purpose:** the printable voice rubric (`/evaluate/rubric`, now linked from `/brand`), which describes how
  the scorer works; `npm run eval:voice-calibration`, a CLI that reports that no human scores exist; the review roadmap's
  human-agreement gates on `/how-it-works`, reworded as a proposal for a production rollout ("agreement with human
  reviewers: not measured"); `/.study/` in `.gitignore`, so an old local study folder stays untracked; and the dated
  notes in `AUDIT_REPORT.md`, `PROGRESS.md` and the write-up's update block, which describe the study as it was then.

### `/evaluate` judges its headline catch rate by the interval
The review found `/evaluate` comparing the point estimate with 85%. Blind Holdout R's local-model tab showed **Meets
target** for 90.2% (95% CI 79.0–95.7%) and its rules tab **Below target** for 84.3% (72.0–91.8%), while the overview,
README and demo script said "not shown to be met" for both. `catchRateStatus()` in `lib/eval/targets.ts` now serves
both pages: met when the interval clears 85%, below when the whole interval is under it, otherwise not shown to be met.
Small development tabs such as 15/15 (79.6–100%) now read "Not shown to be met" as well, which is what their intervals
support.

### Also in this change
The write-up's §2.1 (Vitest 5.0.5, eslint-config-next and @next/env 16.4.6, the self-hosted Archivo font, the security
headers in `next.config.ts`, test files in parallel) and §11 (masthead counts, the More menu, the mode pill, an
`/impact` row) matched to the app. `DEMO_SCRIPT.md`'s evidence heading now says three points. `docs/MCP.md` uses
`/path/to/claimcheck` instead of a personal path. The unused `ReviewTimer` component is gone, and so is `nameMasks`, the
brand-pack field only the blind test read (schema, both brand packs, the test brand and `docs/ADD_A_BRAND.md`).
Verdict snapshot: 0 claim-level differences; no checker logic, corpus or result file changed.

## Final-demo polish (Nov 30, 2026, branch `polish/final-demo`)

Asked for: bugs and rough edges before the final demo, a premium finish, and a snappier app. Measured first: on a
production build every page renders in under 60 ms warm and the heaviest page is 81 KB gzipped, so the server was not
the bottleneck. What felt slow was waiting with nothing on screen: a click waited one round trip with no sign, Review
showed grey boxes while its client-only code loaded, and the Step 2 and Step 4 waits were a single line of text in a box
(several seconds in LLM mode).

### A run token for the Review workspace
Every server answer in the workspace (scope, draft, check, apply-all, approval, submission, return, ticket) records which
run asked for it; Start over, a scenario and Resume begin a new run, and an answer for an older run is dropped. A
generated draft is also dropped when the campaign changed while it was being written. Before this, a slow model draft
or check could land in the next run: a draft from scenario A replaced scenario B's email. While a draft is generated the
Draft step now locks (fields read-only, Check every claim, Back, tabs, Paste HTML, library inserts and step changes
off); before, the check could run on the old draft and the new one then landed as a stale result.

### Feedback on navigation without `loading.tsx`
A root `loading.tsx` would have let Next.js prefetch a skeleton for every page, but it streams every page, so
`notFound()` on `/review?submission=` for someone who may not see it would return 200 instead of 404 (a browser test
asserts the 404), and fast navigations would flash a skeleton. Instead a two-pixel rule under the masthead shows only
for loads slower than 120 ms, and the clicked masthead link takes the underline at once. Both are driven from the DOM
(capture-phase click, an effect on the committed path), not from state set during render: Next.js renders the next
route with the new path before committing it, and state set in that render finished the rule early in testing.
Full prefetch (`prefetch={true}`) was turned down: it would show a stale owner inbox right after a request is sent.

### Motion only where it answers an action
Per the frontend-design brief, one moment carries the motion: when a check's results arrive, the verdict stamps land
one after another and the highlights ink in, in reading order. Otherwise motion answers an action and is short: a step
panel slides in from the direction of travel (200 ms), a disclosure's chevron turns and its section unfolds (where the
browser can animate to an automatic height), a masthead menu drops in, a pressed button sinks a pixel, a running
button shows a turning mark. Nothing moves on hover or page load, and `prefers-reduced-motion` switches all of it off.

### Left as is
The local model's latency itself (extraction and voice scoring already run in parallel; anything faster would change
the model path the blind results were measured on), and the server's response time.

## Final check before the demo (Dec 3, 2026, branch `polish/final-check`)

A last pass the day before the demo: walk `DEMO_SCRIPT.md` in a browser as the audience will see it, fix what reads
as broken or unfinished, and change nothing that could move a verdict.

### The request form opens where the click was
The Check step's claims list scrolls inside its own window. The clarification form rendered after the card's evidence
section, below that window's edge, so on a projector "Request clarification" appeared to do nothing. The form now sits
directly under the action buttons, is scrolled into view (`block: "nearest"`, so it doesn't move when already visible;
instant under reduced motion) and takes focus. The sent state is a notice on the card with the owner, the ticket id and
a link to the inbox, instead of only a disabled button.

### A successful submit is not an error
After a franchised hotel's marketer pressed "Submit for brand review", Step 5 showed "Approver cannot be the same
persona as the submitter" in red. That line is for a reviewer who is also the submitter; for the marketer, who cannot
approve at all and already sees the role prompt, the step now confirms the submission. Likewise the green "All N claims
pass" banner is hidden while the check is stale: it described a text that is no longer the one on screen.

### Reset demo resets who you are
Reset cleared the runtime state and the clock but left the persona cookie, so a rehearsal that ended as the brand lead
or an owner started the next run with different role prompts from the script. `resetDemoAction` now deletes the cookie
(the default persona applies). Outside a request there is no cookie, and the call is a no-op.

### An approved source is not "(pending)"
Draft records carry "(pending)" in their static title. `applyOverrides` drops the suffix when an override moves the
record off draft, so the passing claim, the registry and the ticket resolution name the record as approved. The static
data is untouched, the audit record stores whatever title was in force at approval, and the verdict snapshot is
unchanged (titles take no part in a verdict).

### Left as is
The Demo-path cards sit below the fold on Step 1 at 1440×900, so each scene starts with a short scroll. Scenario send
dates fall before the demo clock, which `/approved` states plainly. Neither is wrong, and moving either the day before
the demo risks more than it gains. The override rejection note is stored but not yet shown to the requester.
