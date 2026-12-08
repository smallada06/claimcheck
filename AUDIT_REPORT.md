# ClaimCheck audit report

Sections 0–5 preserve dated baseline and earlier-release evidence. Section 6 preserves the Release 5 audit. Section 7 is the Release 6 audit.

Audit of the existing POC against `SUPPLEMENT_BRIEF.md` §2 (Phase A), followed by before/after metrics once the
sponsor-feedback features (Phase B) were added. Every number here was produced by the commands listed, from committed
data; nothing is hand-entered.

## 0. Baseline (A0, before any supplement change)

Environment: WSL Ubuntu, Node 22.20.0, npm 11.7.0, branch `improvements/holdout-b-fixes` at `3369986`. No
`ANTHROPIC_API_KEY` is configured, so everything below ran in deterministic mock mode.

| Check | Command | Result |
|---|---|---|
| Unit tests | `npm test` | 155 / 155 passed (14 files) |
| Typecheck | `npm run typecheck` | 0 errors |
| Lint | `npm run lint` | 0 problems |
| Production build | `npm run build` | succeeded (one Turbopack tracing warning about `fs` reads in `lib/eval/load.ts`) |
| Evaluation | `npm run eval` | ran; numbers below |
| Routes | `next dev` + `curl` | 200 on `/`, `/review`, `/sources`, `/inbox`, `/evaluate` (all four sets), `/evaluate/blind`, `/evaluate/rubric`, `/how-it-works`, `/why`, `/api/eval?format=json|csv`; 404 on an unknown audit id and an unknown page (expected) |

### Baseline evaluation (mock mode)

| Set | Emails | Planted caught (primary, target ≥ 85%) | Exact verdict | False positives on correct claims | Provenance coverage (target 100%) |
|---|---|---|---|---|---|
| Main (24 planted + 6 controls) | 30 | 47 / 47 (100.0%) | 47 / 47 | 1 / 190 (0.5%) | 276 / 276 (100%) |
| Holdout A (used for tuning in M10a) | 8 | 15 / 15 (100.0%) | 15 / 15 | 0 / 51 (0.0%) | 68 / 68 (100%) |
| Holdout B (used for tuning in the holdout-B fixes) | 8 | 12 / 12 (100.0%) | 10 / 12 | 0 / 53 (0.0%) | 57 / 57 (100%) |
| Holdout C (written before the holdout-B fixes) | 8 | 14 / 15 (93.3%) | 14 / 15 | 0 / 45 (0.0%) | 65 / 65 (100%) |

Known baseline issues carried in from earlier work: the main-set false positive is TE-W09 "book by December 15"
(PARTIAL_COVERAGE, documented in `DECISIONS.md`); the Holdout C miss is HC-07 "dedicated concierge" (no trigger words,
so no claim is extracted). Human-study measures (blind test, review time, usefulness) have no data yet.

## 1. Phase A audit — items 1–17

Status legend: **Pass** = met as found · **Partial** = behavior largely right but a requirement (often its test or a
piece of content) was missing · **Fail** = not met. Every Partial was fixed in A1; the "Changed" column says how.

| # | Item | Status as found | Evidence | Changed in A1 |
|---|---|---|---|---|
| 1 | Three results with documented rules in a pure function, one test per rule | **Pass** | `lib/verify/decision-table.ts` (`decide(flags)`, first match wins); `tests/verify/decision-table.test.ts` (every row + pairwise precedence + purity); table rendered on `/how-it-works`, summarized in README | — (Phase B adds rows; see §2) |
| 2 | All three dates checked (publish↔send, booking↔booking, stay↔stay), inclusive, partial overlaps tested | **Pass** | `lib/scope/assess.ts` (`pointCoverage` for send date, `coverage` for booking/stay); `lib/dates.ts`; `tests/verify/dates-scope.test.ts` | Added `tests/audit/temporal.test.ts`: each dimension failing on its own (one day before/after each boundary), booking-window partial overlap at both ends, unbound windows, and the per-dimension check lines on the verdict |
| 3 | US mandatory-fee rule: price at a fee hotel without a total → ESCALATE | **Pass** | Rule 2 in `lib/verify/verify.ts` (`statesTotal`); `tests/verify/verify.test.ts` "FEE_DISCLOSURE"; scenario `w-destination-fee` in `tests/review/scenarios.test.ts`; eval: missing-fee mistakes 3/3 main | — |
| 4 | Region rules: EU guarantee/superlative → ESCALATE | **Pass** | `SRC-LEG-EU-UCPD` (`requiresLegalReview`); `tests/verify/verify.test.ts` "even a substantiated guarantee escalates in the EU"; scenario `eu-guarantee` | — (F11 makes region rule sets explicit) |
| 5 | Independence: checker re-extracts from the final text, never trusts drafter tags | **Pass** | `lib/pipeline.ts` `checkEmail(draft, campaign)` has no tag input; server actions re-check at check and approval time | Added `tests/audit/independence.test.ts`: extractor/verifier/pipeline import neither the generator nor the LLM client; a generated draft edited afterwards is caught although its tags still claim approved sources |
| 6 | No invention: fixes only use values from approved sources; test that fails on an absent value | **Partial** — behavior correct (`lib/verify/fix.ts`), and an existing test checked that cited sources are valid, but no test checked the *values* in a fix | `lib/verify/fix.ts`; `tests/verify/verify.test.ts` "replacement fixes only use approved…" | Added `tests/audit/no-invention.test.ts`: every replacement across all corpus sets, demo scenarios and injected errors must cite valid sources, and every amount, number, date part and link in it must come from those sources (or rate/package + mandatory fee); a negative control proves an invented `$149` or link is caught |
| 7 | Provenance: every result shows a source (or "no source found") and an owner; 100% test across the corpus | **Partial** — the harness reported 100% but no test asserted it | `lib/eval/harness.ts` `hasProvenance`; claim card shows "No source found" (`components/review/claim-card.tsx`); audit Markdown does too | Added `tests/audit/provenance.test.ts`: 100% across every corpus set and every demo scenario; sourceless verdicts are always NO_SOURCE and still name a known owner |
| 8 | Never sends: no email-sending code path; approval only exports | **Pass** | `approveAction` builds an audit record and HTML export only; footer + approval screen + audit statement say "ClaimCheck never sends email" | Added `tests/audit/never-sends.test.ts` (no mail API in app/lib/components/scripts/data, no mail package dependency) |
| 9 | Approval gate: blocked while any CLARIFY/ESCALATE is unresolved unless a logged written justification | **Pass** | Server-side check in `app/actions/review.ts`; UI disables the button (`components/review/approve-step.tsx`); override stored in the audit record and activity log; e2e "approval is locked" | Moved the rule into a pure `lib/review/gate.ts` (`approvalGate`, `MIN_JUSTIFICATION = 20`) used by both server and UI; `tests/review/gate.test.ts` |
| 10 | Sample data labeled in UI and data; text wordmarks only; PUBLIC citations real | **Partial** — the FTC fee-rule URL returned **HTTP 404** | Banner in `app/layout.tsx`; SAMPLE/PUBLIC badges; `data/config.ts` disclaimer; `public/` is empty (no logos), wordmark is text | Replaced the dead FTC URL with the FTC's official FAQ page for the same rule (verified live). Verified live: FTC substantiation policy statement, ASA homepage. EUR-Lex returns an empty page to automated fetchers (not a 404); the URL is the EU's official ELI identifier for Directive 2005/29/EC, so it stays PUBLIC |
| 11 | "Why" evidence accurate and modest, incl. ~66% franchised / ~32% managed | **Partial** — the ownership split was missing (page said only "most hotels are franchised"); ASA wording was vaguer than the rulings | `app/why/page.tsx` | Added "roughly 66% franchised and 32% managed (Marriott 2025 Form 10-K, approximate)"; ASA card now says the starting prices applied to too few rooms or dates. Air Canada, Pennsylvania $225,000 (2023) and FTC (May 2025) cards were already accurate |
| 12 | 24 planted-mistake emails with ground truth (spans, error type, expected result) | **Pass** | `data/corpus/main/{emails,truth}`; `tests/eval/corpus.test.ts` (24 planted, 12 per brand, spans resolve) | — |
| 13 | ≥ 6 clean control emails | **Pass** | `CTL-W1..3`, `CTL-C1..3`; corpus test | — |
| 14 | No overfitting: no logic references corpus IDs or exact strings; grep test | **Pass** | `tests/eval/anti-overfitting.test.ts` (IDs + long strings under `/lib`) | Broadened: the ID check now covers `lib`, `app`, `components`, `scripts` and `data` (outside the corpus), and every corpus set is picked up automatically (`tests/helpers.ts` `allCorpusItems`) |
| 15 | Evaluation from CLI and UI; numbers computed, not hard-coded | **Partial** — metrics were computed, but some counts on pages were hard-coded ("in 30 emails", "48 versioned sources", "38 emails", "24 … + 6 …") | `npm run eval` (`scripts/eval.ts`); "Run evaluation" on `/evaluate` (`app/actions/eval.ts`) | Counts now come from the data (`app/page.tsx`, `app/how-it-works/page.tsx`, `app/evaluate/page.tsx`). Baseline metrics recorded in §0 |
| 16 | Works offline with no key; LLM mode falls back on errors/timeouts | **Pass** | `lib/llm/client.ts` (`structured()` maps refusals, truncation, auth, rate limits, timeouts to `{ok:false}`); `tests/review/llm-fallback.test.ts` (no key) | Added `tests/review/llm-network-fallback.test.ts`: a local server that never answers → the client reports "timed out" and drafting falls back to the template generator with a visible note |
| 17 | Tests, typecheck and build pass; every route renders | **Pass** | §0 table | Re-verified after the fixes: 180/180 tests, typecheck, lint, build, all routes 200 |

**Phase A result:** 0 Fail, 5 Partial (6, 7, 10, 11, 15) fixed, 12 Pass (several with strengthened tests). Tests went
from 155 to 180. Evaluation numbers are unchanged by Phase A (no extractor or verifier logic changed).

## 2. Phase B — sponsor feedback implemented

Each item is mapped to files, pages and tests in `FEEDBACK_TRACE.md`. The audit items that Phase B touched still hold:
the decision table grew from 10 to 15 rows (every row unit-tested; legal rows still first); the no-invention test now
also covers sentence-level fixes and repository links; provenance stays 100% on every set (placeholders count as an
explicit "no source found"); and approval is hash-locked to the exact checked text.

## 3. Before / after (B9, mock mode)

Produced by `npm run eval` and printed with `npx tsx scripts/metrics-table.ts` (committed `eval-results/latest.json`).
"Before" is the A0 baseline (§0) or, for corpus v2, the run recorded before its detectors existed
(`eval-results/baseline-v2-before-detectors.json`). Holdout v2 is new: it has one run, reported as-is.

| Set | Emails | Planted caught — before | Planted caught — after (target ≥ 85%) | Exact verdict — after | False positives — before → after | Provenance — after (target 100%) | Correct claims extracted — after |
|---|---|---|---|---|---|---|---|
| Original corpus | 30 | 47 / 47 (100%) | 47 / 47 (100%) | 47 / 47 | 1 / 190 → 1 / 190 (0.5%) | 276 / 276 | 190 / 190 |
| Corpus v2 | 11 | 6 / 13 (46.2%) | **13 / 13 (100%)** | 13 / 13 | 1 / 69 → 0 / 69 | 88 / 88 | 69 / 69 |
| Original + v2 combined | 41 | — | 60 / 60 (100%) | 60 / 60 | — → 1 / 259 (0.4%) | 364 / 364 | 259 / 259 |
| Holdout A | 8 | 15 / 15 | 15 / 15 (100%) | 15 / 15 | 0 / 51 → 0 / 51 | 68 / 68 | 49 / 51 |
| Holdout B | 8 | 12 / 12 | 12 / 12 (100%) | 10 / 12 | 0 / 53 → 0 / 53 | 57 / 57 | 43 / 53 |
| Holdout C | 8 | 14 / 15 | 14 / 15 (93.3%) | 14 / 15 | 0 / 45 → 0 / 45 | 65 / 65 | 45 / 45 |
| **Holdout v2 (fresh, first run)** | 8 | — | **15 / 15 (100%)** | 15 / 15 | — → **4 / 54 (7.4%)** | 75 / 75 | 54 / 54 |

How to read these honestly:

- **The original and older holdout sets did not move.** The supplement's verifier changes added no regressions and no
  improvements on them. The one main-set false positive (a "book by December 15" date inheriting a promotion's partial
  coverage) and the Holdout C miss ("dedicated concierge", no trigger words) remain, as documented before.
- **Corpus v2 went from 6/13 to 13/13** with every catch on the exact expected reason code. It was written before the
  detectors and then used to verify them, so 100% is an optimistic number, not a generalization estimate.
- **Holdout v2 is the freshest estimate**: written after the detectors, phrased differently, committed before its first
  run, never tuned. It caught 15/15 with exact reasons. Its 4 false positives (plus 1 unlabeled flag) all come from one
  email whose campaign stays begin one day before the promoted offer's stay window. On inspection the verifier's
  CLARIFY / PARTIAL_COVERAGE is correct under the temporal-authority rules and the annotation is wrong; the committed
  holdout was not edited and the number stands as reported.
- **All sets are optimistic in one shared way**: the same team wrote every corpus and the extractor. A holdout written
  blind by a teammate is still the next honest check.

| Target (committed test plan) | Result |
|---|---|
| Planted mistakes caught ≥ 85% | Met on every set (lowest: Holdout C 93.3%) |
| Results showing source and owner 100% | Met on every set |
| Reviewers tell W from Courtyard ≥ 80% | **Not run yet** — the blind test is built (`/evaluate/blind`); no human sessions recorded |
| Review time ≤ 5 min | **Not run yet** — timer and storage built; no timed human reviews recorded |
| Usefulness ≥ 4 / 5 | **Not run yet** — survey after each approval is built; no ratings recorded |
| Fabrication stress test (F6c) | **Not run yet: requires an API key** — harness, CLI (`npm run eval:fabrication`) and page are built; no numbers exist |

Test suite: 155 unit tests at baseline → 259; Playwright 16 → 22 (new: edit-after-check, owner SLA auto-escalation,
`/brand`, `/data-sources`, the new evaluation tabs). Typecheck, lint and build pass.

## 4. Final refinement (Oct 22, 2026, mock mode)

Scope: a Marriott-scale authority registry (72 → 131 sources, 3 → 4 hotels, 7 → 11 legal rules, a claim
substantiation file), seven generic logic changes, email-level compliance checks and a UI pass. Details and
rationale in `DECISIONS.md` ("Final refinement"). Every change was diffed claim by claim against all corpus sets with
`scripts/verdict-snapshot.ts`; no corpus file was edited.

| Set | Caught (before → after) | Exact verdict | False positives (before → after) | Source + owner |
|---|---|---|---|---|
| Original corpus | 47/47 → 47/47 | 47/47 | 1/190 → **0/190** | 276/276 |
| Corpus v2 | 13/13 → 13/13 | 13/13 | 0/69 → 0/69 | 88/88 |
| Original + v2 | 60/60 → 60/60 | 60/60 | 1/259 → **0/259** | 364/364 |
| Holdout A | 15/15 → 15/15 | 15/15 | 0/51 → 0/51 | 68/68 |
| Holdout B | 12/12 → 12/12 | 10/12 | 0/53 → 0/53 | 58/58 |
| Holdout C | 14/15 → **15/15** | 14/15 → 15/15 | 0/45 → 0/45 | 66/66 |
| Holdout v2 | 15/15 → 15/15 | 15/15 | 4/54 → **3/54** | 75/75 |

The six claim-level differences, all explained in `DECISIONS.md`: TE-W09 "by December 15" PASS (date claims judged on
their own window) and "January stays" ESCALATE instead of CLARIFY (still the caught planted mistake); HC-07 "concierge"
CLARIFY / NO_SOURCE (the previously missed fabricated service, now in the fact-sheet vocabulary — so Holdout C is not
unseen for that item); HB-02 "concierge" PASS (unlabeled; the W has a concierge-style desk); HV-08 two "live DJ" claims
PASS (the W fact sheet now lists its DJ programming).

Test suite: 259 → 283 unit tests; Playwright 22 → 24 (new: missing opt-out locks approval until fixed; grouped
registry). Typecheck, lint, build, `npm run eval` and every route pass. The human-study targets and the fabrication
stress test are still **not run** (they need people and an API key).

## 5. Release 4 (Oct 28, 2026, mock mode) — temporal authority over time, evidence quality

Scope: send-window analysis, approved-email drift monitoring with impact previews, a hash-chained audit trail, a
decision trace on every verdict, a dry-run integration API, and an evaluation upgrade (Wilson intervals, first runs from
git, ablation, mutation/metamorphic testing). Details in `DECISIONS.md` ("Release 4"); write-up in
`docs/TECHNICAL_REPORT.md`.

**Corpus verdicts: unchanged.** Every logic change was diffed claim by claim (`scripts/verdict-snapshot.ts`) against the
pre-release snapshot: 0 claim-level differences, so every number in §4 still holds. The two generic extractor fixes
(a comparison pattern; a safety-net rule for "access to our <facility>") changed no corpus verdict.

**The same numbers, with their uncertainty (Wilson 95%):**

| Set | Caught | 95% CI | False positives | 95% CI |
|---|---|---|---|---|
| Original corpus | 47/47 | 92.4–100% | 0/190 | 0–2.0% |
| Corpus v2 | 13/13 | 77.2–100% | 0/69 | 0–5.3% |
| Holdout A | 15/15 | 79.6–100% | 0/51 | 0–7.0% |
| Holdout B | 12/12 | 75.8–100% | 0/53 | 0–6.8% |
| Holdout C | 15/15 | 79.6–100% | 0/45 | 0–7.9% |
| Holdout v2 | 15/15 | 79.6–100% | 3/54 | 1.9–15.1% |
| **All six** | **117/117** | **96.8–100%** | **3/462** | 0.2–1.9% |

**New evidence:**

| Measure | Result |
|---|---|
| First contact (each fresh set's first run, from git) | 37/57 (64.9%; 51.9–76.0%) — A 11/15, B 8/12, C 3/15, v2 15/15 |
| Ablation, pooled | full 117 · time-blind 108 · place-blind 96 (FP 3 → 23) · status-blind 113 · no legal rule sets 113 (exact 115 → 94) · no safety net 117 · value-only grounding 72 (61.5%) |
| Mutation (DIR, non-equivalent) | baseline 840/1092 (76.9%) → after two generic fixes 977/1092 (89.5%; 87.5–91.2%) |
| Held-out mutation text (written before the fixes) | superlative wording 27/73 → 27/73; facility words, same frame 9/73 → 73/73; new sentence frames 4/73 → 4/73 |
| Metamorphic invariance (INV) | 193/193 rewordings keep their verdicts |
| E8: risk wording inside a backed sentence (pre-registered, `bb6111a` → `ef1b54c`) | development 18/73 → 73/73; held-out wording 24/73 → 61/73 (83.6%); held-out position 0/73 → 46/73 (63.0%); neutral control 73 → 64/73 kept on the first run ("feel free"; 73/73 after a post-hoc idiom exclusion) |
| Mutation after E8 (DIR, non-equivalent) | 1157/1311 (88.3%; 86.4–89.9%) · INV 266/266 |

Reading: the verifier is precise and each verification layer is necessary; extraction is the weak link on unseen
phrasing. Rule fixes that add words generalize only along the axis they were designed on; the E8 fix, which changed
where the safety net looks, carried over to held-out text within its vocabulary.

E8 corpus effect: one new unlabeled flag on Holdout A (the inclusion promise inside the planted fabricated cabana
sentence); every catch rate and false-positive count unchanged. Pre-flight while drafting (E7) adds no verifier logic.

Test suite: 295 → 339 unit tests (37 files), including brute-force equivalence of the send-window sweep, decision-trace
consistency on 600+ verdicts, and tests that fail if the committed ablation or mutation results stop reproducing.
Playwright 25 → 32 (new: send window, approved-email drift and tamper, integration API, axe on `/approved`,
`/research`, `/api-docs` and a drifted approval). Typecheck, lint and build pass.

## 6. Release 5 audit (November 4, 2026)

**Implemented controls.** The checker now covers audience-limited benefits, regional "from" prices, mandatory-fee
totals, offer periods, postal addresses, partner rights and protected marks. The review flow has server-enforced demo
persona scopes, a franchise submission and revision queue, record-owner re-verification, cross-hotel rollout checks,
exact-text approval, a pre-send API, drift monitoring and a printable audit. The audit chain uses HMAC when
`CLAIMCHECK_AUDIT_KEY` is configured or its local runtime key is present. Security headers, optional API credentials,
request limits, rate limits and CI checks are in place. See `PROGRESS.md` and `DECISIONS.md` for implementation and
boundary details.

| Current evidence | Rules-only sample mode | Local Ollama LLM extraction |
|---|---:|---:|
| Distinct corpus emails | 101 | 101 (0 failed calls) |
| Planted mistakes caught | 152/152 | 152/152 |
| Expected severity / expected policy reason | 150/152 · 149/152 | 150/152 · 149/152 |
| Annotated correct claims extracted | 593/608 | 597/608 |
| False positives on annotated correct claims | 5/608 | 6/608 |
| Verdicts with source or explicit no-source and owner | 853/853 | 889/889 |
| Unlabeled non-PASS flags | 7 | 35 |

The LLM file records provider `ollama` and model `nemotron-3.5-lightning:30b`. The 101-email LLM comparison is on
mostly development-used sample corpora. It found four additional annotated correct claims, with one more false
positive and 28 more unlabeled flags, and did not improve planted-mistake recall. No production recall or precision
claim follows from these figures.

**First-run evidence.** Earlier fresh-phrasing holdouts caught 37/57 planted issues before later tuning; sets testing
new error types caught 16/42 before their detectors or rule changes. Holdout J was authored by Codex after the current
checker, committed at `f1070a9` before its first evaluation and scored without tuning: 6/6 planted mistakes caught,
6/6 with expected severity, 5/6 with expected policy reason, 0/28 false positives. The breakfast claim was blocked by
audience eligibility rather than the annotated property-fact contradiction. This is eight synthetic emails, not an
independent human blind set. The result is preserved in `eval-results/first-run-j.json` and its protocol in
`docs/HOLDOUT_J_PROTOCOL.md`.

**Deployment boundary.** This is a university prototype using fictional hotels, sample authority records, an openly
switchable persona cookie and local JSON state. A live pilot requires trusted SSO, a transactional database and
durable audit key storage, real source and email-platform connectors, and an external security and privacy review.
The system does not send emails. The proposed Phase 2/3 review gates are unmet because earlier held-out first-run
catch rates are below their targets and no human agreement is measured. A teammate-written blind Holdout D, real
drafts, hosted-model and fabrication tests, voice calibration and timed reviewer study remain open. Do not interpret
the post-fix 152/152 result as proof of enterprise readiness.

## 7. Release 6 — Nov 4 end-to-end audit, findings and fixes

The November 4, 2026 end-to-end audit found the checks green (typecheck, lint, Vitest 636/636, build, Playwright 47/47,
an exact `npm run eval` reproduction, a working Docker image) but the checker itself had gaps: wrong verdicts on edge
cases, claim families it never extracted, and loose security boundaries. Release 6 (branch `improvements/release-6`)
fixes them and adds the features the audit proposed.

Every finding below came from about 110 probe emails written on November 4 against `5f99eb1`. The probes became the
red-team Holdout K, committed before any fix (`0ccac8e`). The "corpus effect" column records the verdict-snapshot diff
taken across all sets before and after each change (`scripts/verdict-snapshot.ts`).

| Finding (Nov 4) | Milestone | Commit | Tests | Corpus effect |
|---|---|---|---|---|
| Past or inverted deadlines passed as VERIFIED ("Book by Oct 18" on an Oct 20 send; a wrong year) | R6.2 | `3296824` | `tests/verify/deadlines.test.ts` | 5 claim changes, all Holdout K, each matching its ground truth |
| Impossible month-name dates ("November 31") were clamped instead of flagged | R6.2 | `3296824` | `tests/verify/deadlines.test.ts` | included above |
| Savings and "was" prices read as room rates; the auto-fix could write false copy that then passed ("Get $20 off" → "Get $159 off per night") | R6.3 | `6cd1ba3` | `tests/verify/money-roles.test.ts`, `tests/audit/no-invention.test.ts` | 24 claim changes, all Holdout K, each matching its ground truth |
| Price-parsing false positives (a spaced em dash read as a range; an all-in total after a comma) | R6.3 | `6cd1ba3` | `tests/verify/money-roles.test.ts` | included above |
| AI-extracted amounts were not checked against their quote, and the fee-disclosure rule counted them | R6.4 | `d089270` | `tests/llm/trust-boundary.test.ts` | none (the corpus runs rules-only) |
| Offer terms (nights of the week, minimum stay, advance purchase, refundability, blackout dates) unchecked | R6.5 | `61a4aa8` | `tests/verify/offer-conditions.test.ts` | no verdict changed; 21 new claims on earlier sets |
| "Taxes included" unchecked; no extraction for rankings, awards, review ratings, named-competitor comparisons, urgency, scarcity, renovation dates or walking times | R6.6 | `3fda98a` | `tests/verify/new-families.test.ts`, `tests/review/edge-scenarios.test.ts` | no earlier-set verdict changed |
| Phone numbers and email addresses unchecked; http links, non-default ports and arbitrary query strings passed | R6.7 | `57cb359` | `tests/verify/contacts-links.test.ts`, `tests/data/data.test.ts` | no earlier set changed |
| A forgeable header exempted browser calls from the API key; rate-limit keys could be spoofed | R6.12b | `4516829` | `tests/auth/access.test.ts`, `tests/api/v1.test.ts` | none |
| One reviewer could override an escalation alone | R6.12a | `9eab1ec` | `tests/review/override-cosign.test.ts`, `e2e/override-cosign.spec.ts` | none |
| An unparseable runtime state file was silently replaced on the next write | R6.12a | `9eab1ec` | `tests/runtime/store-recovery.test.ts` | none |
| The Docker image ran as root (1.48 GB) | R6.12b | `4516829` | container build and run: non-root `node` user, about 300 MB of content, `/api/health` healthy | none |
| `.env.local` selected the local Ollama model while its service was stopped | — | local file (gitignored) | the setting is commented out with a note | none |

The audit also proposed features, built in the same release:

| Feature | Milestone | Commit | Tests |
|---|---|---|---|
| Check the HTML that will be sent (canonical text, hidden text, image alt text, merge fields) and an HTML pre-send lookup | R6.8 | `2e1b4af` | `tests/extract/html.test.ts`, `tests/extract/merge-fields.test.ts`, `tests/api/html-lookup.test.ts`, `e2e/html-paste.spec.ts` |
| Apply all safe fixes at once; one request per owner | R6.9a | `a557bbb` | `tests/review/apply-all.test.ts`, `tests/review/batch-tickets.test.ts`, `e2e/workflow-batch-fixes.spec.ts` |
| Approved claim library in Step 3; approved fallback copy for information gaps | R6.9b | `c0e2a14` | `tests/generate/claim-library.test.ts`, `tests/verify/fallback-copy.test.ts`, `e2e/workflow-claim-library.spec.ts` |
| Approval valid-until date; scheduled monitoring with owner alerts | R6.10 | `5056e16` | `tests/review/scheduled-monitor.test.ts`, `e2e/monitoring.spec.ts` |
| Audience check: which segments the email is safe to send to | R6.11 | `fd45c03` | `tests/review/audiences.test.ts`, `e2e/audience-check.spec.ts` |
| Optional access code for hosted demos | R6.12b | `4516829` | `tests/auth/access.test.ts` |
| Blind Holdout L, then generic fixes for the failure kinds it exposed | R6.13 | `70921f4`, `3f5b4cf` | `tests/eval/corpus.test.ts`, `tests/verify/generic-r613d.test.ts` |

### Before and after metrics

- **Holdout K (adversarial red-team, authored by the auditor):**
  - First run (frozen, corpus `0ccac8e`, checker `a45760c`): 8/32 caught, 5/32 expected verdict, 2/32 expected reason, 7/100 false positives.
  - Now (post-fix): 32/32 caught, 32/32 expected verdict, 32/32 expected reason, 0/100 false positives, 133/133 verdicts with source and owner.
- **Holdout L (blind, authored by Codex GPT-6 Sol):**
  - First run (frozen, corpus `70921f4`, checker `33017c6`): 15/20 caught, 15/20 expected verdict and reason, 5/54 false positives. This is the generalization estimate for Release 6.
  - Now (post-fix, after the R6.13d generic fixes, so a development result): 20/20 caught, 20/20 expected verdict, 20/20 expected reason, 1/54 false positives, 94/94 verdicts with source and owner.
- **Earlier sets:** catch, verdict and reason scores unchanged. Holdout E's one false positive is gone (0/38, was 1/38): R6.13d matches a complimentary shuttle. The new claim families add claims to earlier emails (21 offer-condition claims in R6.5, all PASS except one more flag inside an already planted out-of-scope offer), each with a source and owner.
- **Twelve populated sets (post-fix development totals):** 135 emails; 204/204 planted mistakes caught (100.0%); 202/204 with the expected verdict (99.0%); 201/204 with the expected policy reason (98.5%); 5/762 false positives on labeled correct claims (0.7%); 1,101/1,101 verdicts with source and owner (100.0%).
- **Mutation testing:** 1,175/1,311 variants flagged (89.6%, 95% CI 87.9–91.2%; was 1,157), 266/266 rewordings kept. The Release 4 held-out operators moved too (superlatives 27 → 36/73, facilities in new sentence frames 4 → 13/73), but their word lists were in the repository, so that is a post-fix result.
- **Ablation (six original sets, 117 planted, 462 correct):** full 117/117 (3 FP); time-blind 108; place-blind 96 (22 FP); status-blind 113; no legal rules 113; no safety net 116 (was 117); value-only grounding 72.

### Remaining open items

- **Local LLM evaluation:** `eval-results/latest-llm.json` is a local Ollama run from before Release 6 (Nov 4); not rerun because another project's model held the GPU; rerun with `CLAIMCHECK_LLM=ollama npm run eval -- --llm` once the machine is free.
- **Hosted-model evaluation:** the Anthropic extraction run needs `ANTHROPIC_API_KEY`.
- **Fabrication test:** also needs `ANTHROPIC_API_KEY`.
- **Human reviewer study:** the timed manual-versus-tool study has no participants yet.
- **Voice calibration:** the tone dimensions have no human scores yet.
- **Holdout D:** the teammate-written blind set is still empty.

## 8. Nov 12–13 coverage work (added Nov 13, 2026)

A project review on Nov 12 asked what the checker does *not* see. Its probe emails became red-team Holdout M, and its
answer was that sentences with no extracted claim were invisible on the check screen, so an all-PASS email could hide
unchecked promises. Sections 0–7 above are left as they were; this section records what followed. Decisions:
`DECISIONS.md` "Coverage work"; protocols: `docs/HOLDOUT_M_PROTOCOL.md`, `docs/HOLDOUT_N_PROTOCOL.md`,
`docs/HOLDOUT_O_PROTOCOL.md`, `docs/HOLDOUT_P_PROTOCOL.md`.

| Change | Commit | Effect on verdicts |
|---|---|---|
| Holdout M pre-registered (14 emails, 67 planted, 19 correct; red-team, written after reading parts of the extractor) | `e5559d6` | none |
| Holdout N pre-registered (12 emails, 27 planted, 90 correct; blind, Claude Opus 5.5) | `6aa52a3` | none |
| Coverage display: "not examined" count, line and highlight; PASS scope notes; approval notice; audit-record field | `10c8437` | none (snapshot 0 differences) |
| Holdouts M and N wired in; frozen first runs recorded | `fceacf4`, `8dc27ce` | none on earlier sets |
| AI sentence pass (LLM mode only) | `f572a34` | rules-only unchanged |
| Unverified detail beside a passing claim; fee stated in the sentence counts as disclosed | `6e2f15f` | M 27 → 33/67, N 18 → 21/27, N false positives 6 → 3/90; 30 new flags outside annotated spans (25 in already-flagged sentences) |
| Sentence pass: a question with no figure is never flagged | `fe35840` | flags on unlabeled text 74 → 63 (cached replay), no catch lost |
| Fabrication stress test on the local model; first full run | `938d6ef`, `ce9a0b3` | n/a |
| Holdout O pre-registered (16 emails, 45 planted, 185 correct; blind, Claude Opus 5.5), wired in, scored once per mode | `2bd0bf4`, `e16a161`, `d10f9bf` | none on earlier sets |
| Fresh-wording fixes from the Holdout O diagnosis: a detail inherits its source's eligibility check; an optional charge with no fee record is checked against the fact sheet that prices it; month-by-month pricing; other general rules, each tested on invented sentences (`tests/verify/fresh-wording.test.ts`) | `c955d28` | rules only: O 35 → 43/45, false positives 22 → 1/185 (development); N false positives 3 → 1/90; M 33 → 34/67; 14 verdicts changed on earlier sets, none worse; mutation 1,175/1,311 → 1,177/1,313, 0 new survivors |
| Local-model rerun after those fixes | `64f3743` | with the model: O 38 → 44/45, 30 → 6/185 (development); N 24/27, 6 → 4/90; **M 60 → 59/67** (one catch lost, below); older sets 204/204, 7/762; 0 failed calls |
| Holdout P pre-registered (18 emails, 50 planted, 297 correct; blind, Claude Opus 5.5, written after the O fixes) | `9024a3d` | none |
| Holdout P wired in; frozen rules-only first run | `da5c881` | none on earlier sets; P 40/50, 38/297 |
| Holdout P frozen model-assisted first run; local-model evaluation of all sixteen sets | `473b9a9` | P 43/50, 66/297; other sets unchanged from `64f3743` |

### Before and after metrics

"Before the O fixes" means the checker at `d10f9bf`; "now" means `64f3743` (`eval-results/latest.json`,
`eval-results/latest-llm.json`).

- **Holdout M (red-team; development set):** first run (corpus `e5559d6`, checker `6aa52a3`) 27/67 caught, 0/19 false
  positives; before the O fixes 33/67 rules, 60/67 with the local model; now 34/67 rules (95% CI 39.1–62.3%) and 59/67
  with the local model (88.1%; 78.2–93.8%), 0/19 false positives in both modes.
- **Holdout N (blind; development set after its first run):** first run (`6aa52a3`) 18/27 caught, 13/27 expected
  verdict, 6/90 false positives; before the O fixes 21/27 rules (3/90), 24/27 with the local model (6/90); now 21/27
  rules with 1/90 false positives (0.2–6.0%), 24/27 with the local model with 4/90 (1.7–10.9%).
- **Holdout O (blind; frozen first runs, the clean measurement before the O fixes):** rules only (`first-run-o.json`, checker `2bd0bf4`) 35/45 caught
  (77.8%; 95% CI 63.7–87.5%), 27/45 expected verdict, 22/185 false positives (11.9%; 8.0–17.3%). Rules + local model
  (`first-run-o-llm.json`, `e16a161`, no checker change) 38/45 (84.4%; 71.2–92.3%), 29/45 expected verdict, 30/185
  false positives (16.2%; 11.6–22.2%). These do not change.
- **Holdout O after the fixes (development scores, not generalization):** every rules-only failure of the first run
  was diagnosed by mechanism and only general rules were added (`c955d28`). Now rules only 43/45 (95.6%; 85.2–98.8%),
  39/45 expected verdict, 1/185 false positives (0.5%; 0.1–3.0%); with the local model 44/45 (97.8%; 88.4–99.6%),
  40/45 expected verdict, 6/185 (3.2%; 1.5–6.9%). The fixes were written from this set, so these numbers say the fixes
  work on what they target. Holdout P (below) is the clean blind number for the checker.
- **Holdout P (blind, written after the O fixes; frozen first runs, the clean blind measurement of the checker):**
  rules only (`first-run-p.json`, corpus `9024a3d`, checker `9024a3d` plus wiring) 40/50 caught (80.0%; 95% CI
  67.0–88.8%), 34/50 expected verdict, 32/50 expected reason, 38/297 false positives (12.8%; 9.5–17.1%), 6 unlabeled
  flags. Rules + local model (`first-run-p-llm.json`, checker `da5c881`, no checker change, 0 failed calls) 43/50 (86.0%;
  73.8–93.0%), 35/50 expected verdict, 33/50 expected reason, 66/297 false positives (22.2%; 17.9–27.3%), 17 unlabeled
  flags. The model's catch rate is just above the 85% target, but the interval spans it. No fix has been made from this
  set; if one is, these stay its clean result and later scores are development scores.
- **Holdout P false positives by verdict and reason (from the result files):** rules only 38 = CLARIFY
  `PARTIAL_COVERAGE` 16 (11 room prices, 3 offers, 2 loyalty perks) + CLARIFY `NO_SOURCE` 12 (10 hotel facts, 2 offers) +
  ESCALATE `FEE_DISCLOSURE` 5 (3 room prices, 1 offer, 1 fee) + ESCALATE `CONTRADICTS_SOURCE` 5 (2 loyalty perks, 2
  offers, 1 partner name). With the model 66 = the same 38 + 28 CLARIFY `NO_SOURCE` (14 hotel facts, 8 offers, 5
  loyalty perks, 1 fee). The result files do not record which extractor produced a claim; 27 of the 28 extra are true
  claims the rules-only run did not extract at all, and one was extracted in both runs and passed with rules only.
- **Finding: fixes written from one set's wording did not generalize.** The 25 rules from Holdout O's failures took O
  from 35/45 and 22/185 to 43/45 and 1/185, yet the next blind set scored about the same as O's first run (rules only,
  77.8% → 80.0% caught, 11.9% → 12.8% false alarms). False alarms on true claims (about 13% rules, about 22% with the
  model, against under 1% on the twelve older sets) are the main unsolved problem. On new copy the checker is a triage
  aid, not a gate that can approve copy on its own.
- **Twelve older sets:** 204/204 caught throughout; now 203/204 expected verdict and 202/204 expected reason (both one
  higher than before the O fixes, from Holdout B's `HB-06-m1`), 5/762 false positives (rules; 0.3–1.5%); 1,248/1,248
  verdicts with source and owner (the detail rule adds claims). With the local model: 204/204, 7/762 (0.4–1.9%).
- **Regression with the local model (Holdout M, 60/67 → 59/67):** the sentence pass reads only sentences in which the
  rules found nothing. A new rule now extracts a claim from the sentence holding `HM-07-m7` ("every one looks out over
  the river", no source), so that sentence is no longer sent to the model, and the unsupported statement is missed. The
  check screen does mark the PASS card in that sentence ("Other claims in this sentence have their own cards; the
  remaining wording was not checked."), but the sentence is not counted as not examined. This is a known limit of the
  sentence pass and is left open.
- **Not fixed on purpose (`DECISIONS.md`):** "The Market" outlet name (would need a lexicon synonym; no general rule
  exists), a fabricated facility beside a checked claim (would reverse the E8 decision that facility wording beside a
  claim says where it applies), and "which night is free" wording (only a narrow phrase rule is possible).
- **Demo-visible change:** in the elite-perks scene the audience sweep now lists three blockers for the broad segments
  (“room upgrade”, “2 pm” and “late checkout”, each "requires Gold Elite members and above"), because the "2 pm" detail
  inherits the eligibility check of the late-checkout benefit that states it; it also escalates on the check screen and
  passes once the segment is Gold Elite and above. `DEMO_SCRIPT.md` is updated.
- **Fabrication (local model, 180 drafts):** 618/3,407 extracted claims (18.1%) not passed by the verifier; 155/180
  drafts with at least one; `[NEEDS SOURCE]` placeholder for 9/360 missing facts.

### Remaining open items (Nov 13)

- **Holdout O follow-up:** done (`c955d28`, `64f3743`); its frozen first-run scores are unchanged. The fourth blind
  set, Holdout P, was written after these fixes and scored once per mode (`9024a3d`, `da5c881`, `473b9a9`).
- **False alarms on fresh copy:** open, and the main unsolved problem (Holdout P: 38/297 rules, 66/297 with the model).
  Recommended, not done: source matching that does not depend on wording patterns (the model proposing which registry
  record a sentence relies on, the deterministic verifier still deciding); a review of the date-coverage rule behind
  `PARTIAL_COVERAGE`; measurement on real reviewer-labelled copy. Holdout P stays untouched.
- **Sentence pass on partly covered sentences:** open (`HM-07-m7`, above).
- **Hosted-model evaluation:** not run (no API key); the local model is the shipped LLM.
- **Human reviewer study:** on hold by the team's decision; time saved, reviewer agreement and trust are unmeasured.
- **Voice calibration** (no human scores) and **Holdout D** (empty) are unchanged from section 7.
- The "Local LLM evaluation" and "Fabrication test" items in section 7 are closed by the runs above (both on the local
  model only).

### Source linking and the Holdout P second run (added Nov 14, 2026)

The items above are as they stood on Nov 13. What changed after them (DECISIONS.md "Source linking"):

| Change | Commit | Result files |
|---|---|---|
| Impact model page `/impact` (assumed times, measured routing) | `520b4e6` | none |
| Holdout Q, a development set (18 emails, 50 planted, 295 correct) | `3b99699` | none |
| Source linking in LLM mode; Holdout Q wired in | `26788b6` | none |
| Tighter linking guards; two value-based price rules | `86d7b7d` | none |
| Holdout P second run, totals only | `330e8ee` | `eval-results/second-run-p.json`, `second-run-p-llm.json` |
| Holdout Q in the evaluator; all sets rescored | `31396ea` | `eval-results/latest.json`, `latest-llm.json` |

- **Source matching recommended above: done for one case.** In LLM mode the model proposes which registry record a
  CLARIFY / NO_SOURCE claim relies on, and deterministic guards decide. This is the one exception to "the model may only
  add scrutiny". Rules-only mode is unchanged apart from the two price rules (verdict snapshot: no change on any set
  older than Holdout Q).
- **Holdout P second run** (scored once per mode at `86d7b7d`, no failure read; not a first run): rules 40/50 and 37/297
  (first run 40/50, 38/297); with the model and linking 42/50 and 49/297 (first run 43/50, 66/297). The intervals
  overlap, so neither the fall in false alarms nor the lost catch is established. Holdout P is no longer strictly
  untouched: three small exposures are listed in DECISIONS.md, and no change was made in response to them.
- **Holdout Q** scores are development scores from the start: rules 39/50 and 27/295; with the model and linking 45/50
  and 26/295.
- **Older sets with the model and linking:** 204/204 caught and 7/762 false positives, as before linking; 0 failed model
  calls, 1 failed link call in one email.
- **Still open:** false alarms on fresh copy (about 1 in 8 true claims with rules, 1 in 6 with the model); the cause of
  Holdout P's PARTIAL_COVERAGE flags, which cannot be found without reading Holdout P; a new blind set for any further
  generalization claim; the human study; the recorded demo backup (the owner records it).

### Stated-period date check and Holdout R (added Nov 14, 2026)

The items above are as they stood after source linking. What changed after them (DECISIONS.md "Stated-period date
check and Holdout R"):

| Change | Commit | Result files |
|---|---|---|
| Holdout P read to find the date-coverage cause; stated-period date check | `bfad94f` | `eval-results/mutation.json` |
| Holdout R pre-registered (18 emails, 51 planted, 305 correct; blind) | `147bd58` | none |
| Holdout R wired into the evaluator, no checker change | `981e715` | none |
| Holdout R frozen first runs | `476e1a2` | `eval-results/first-run-r.json`, `first-run-r-llm.json` |
| All eighteen sets rescored at the final checker | `5697d76` | `eval-results/latest.json`, `latest-llm.json` |

- **Date-coverage review recommended above: done.** Holdout P was read at the owner's request. The cause of its 16
  PARTIAL_COVERAGE false alarms: the sentence states its own period and the record is valid for it, but the record was
  compared with the whole campaign's wider windows. A period stated in the claim's own sentence now replaces the
  campaign window for that claim; windows are only narrowed and the stated period is still checked against the record.
  Holdout P is a development set from here on; its first and second runs stay frozen.
- **Development scores, rules only:** Holdout P false alarms 37/297 → 26/297 (caught 40/50 unchanged), Holdout I
  1/63 → 0/63, no caught count fell. Twelve older sets now 204/204 and 4/762 (rules), 204/204 and 6/762 (model with
  linking).
- **Mutation:** 1,165 of 1,314 killed (score 0.8873; was 1,177 and 0.8964). The 12 new survivors are `stay-late`
  mutants whose copy states a period the record covers, a consequence of the rule, not a regression.
- **Holdout R, the blind measurement of the final checker** (scored once per mode, failures counted, not read): rules
  43/51 caught (84.3%; 72.0–91.8%) and 30/305 false alarms (9.8%; 7.0–13.7%); with the local model and linking 46/51
  (90.2%; 79.0–95.7%) and 35/305 (11.5%; 8.4–15.5%), 0 failed calls. Against Holdout P's first run on the earlier
  checker it scores higher, but on a different set, so it is not a strict before and after, and every interval except
  the model's false-alarm rate overlaps. The 85% target is still not shown to be met. Two influences are recorded in the
  protocol (the request for a mix of one-month and multi-month campaigns, and a memory line with Holdout P's aggregate
  scores).
- **Still open:** false alarms on fresh copy (about 1 in 10 true claims on Holdout R; 13 of the 30 rules-only ones are
  PARTIAL_COVERAGE, so the date fix generalized only in part); an email-level note for campaign dates no price covers;
  measurement on real reviewer-labelled copy; a blind set written by a person who has not seen the checker; the human
  study (on hold); the recorded demo backup (the owner records it). The checker remains a triage aid, not an approval
  gate.

## 9. Back-end audit (November 15, 2026)

Two read-only reviews, each finding reproduced by a probe script with invented text before it was reported. "A" is
branch `improvements/audit-nov15` (no verdict changes); "B" is branch `improvements/audit-nov15-checker-fixes` (one
commit per finding); "close" is branch `improvements/audit-nov15-close` (Nov 16: A, the B fixes without C2, and
three more). All of it except C2 is on `main` since Nov 16. Baseline at `7a84b17`: Vitest 1,198/1,198.

### Checker core

| Id | Finding | Status |
|---|---|---|
| C1 | A quantity detail was backed by any number in the source ("stay just one night" passed a 2-night-minimum offer) | Fixed, B |
| C2 | A count before an included item ("20 welcome cocktails") was never checked | Fixed on B only; **not adopted** (changes 1 Holdout R row) |
| C3 | Prices in £, GBP, CAD, ¥ or a trailing US$ produced no claim; C$ was read as US$ | Fixed, B |
| C4 | "100% off" and "half off" were never extracted | Fixed, B |
| C5 | A price tied to a month outside the campaign was judged on the campaign's month | Fixed, B |
| C6 | A soft hyphen or similar inside a number split it, and the fix left garbage text | Fixed, A |
| C7 | Emoji shifted which characters the link guards blank (code points against UTF-16 offsets) | Fixed, B |
| C8 | Link guards did not refuse a sentence that denies what the record offers | Link half fixed, B; rules half an accepted limit |
| C9 | Fix verification made a check roughly cubic in length (20,000 characters: 40 s) | Improved, A (9.2 s) |
| C10 | The send-window report ignored deadlines stated in the copy | Fixed, A |
| C11 | "$289 a week" passed against the nightly rate | Fixed, B |
| C12 | Fee amounts were matched without their unit | Fixed, B |
| C13 | A room type named on the line above the price was ignored | Fixed, B |
| C14 | "the 10th of January" and "mid-January" were not read | Fixed, B |
| C15 | "December 18 through 3 January" was read as ending Dec 3 of the next year | Fixed, B |
| C16 | A wrong value against a source not valid for the dates is reported only as a date gap | Fixed, close (explanation only) |

### Model calls, scoring, workflow, API and access

| Id | Finding | Status |
|---|---|---|
| B1 | With only the access code set, any Bearer header opened every `/api` route | Fixed, A |
| B2 | Model-found features were matched by substring ("spacious suites" read as a spa claim) | Fixed, B |
| B3 | Hosted truncation, refusal and schema failure were all "LLM call failed" | Fixed, A |
| B4 | Extraction was one call capped at 4,000 tokens; hosted reasoning shares small caps | Fixed, A |
| B5 | Linking kept the first of two conflicting model answers | Fixed, B |
| B6 | The audit chain stayed "HMAC verified" after its MACs were stripped and hashes recomputed | Fixed, A; deleting the newest record is a stated limit |
| B7 | Rollout ignored registry overrides | Fixed, A |
| B8 | Approval bound to the newest check of the text, not the reviewer's own | Fixed, A |
| B9 | Voice mechanics drop the body's last three lines as the footer | Fixed, close (4.0: 237/257 own, 122/257 other; was 236, 116) |
| B10 | An empty email was labelled "On brand … voice 4/5" | Fixed, A |
| B11 | `/evaluate` downloads exported the blind set's per-email rows | Fixed, A |
| B12 | An HTML approval's hash ignores image `src` | Fixed, close (image fingerprint in the canonical text) |
| B13 | Anyone could start the fabrication test and overwrite the committed result | Fixed, A |
| B14 | HTML input got past the 20,000-character cap | Fixed, A |
| B15 | Runtime state grows without bound and is parsed on every request | Part fixed, A (one read per request) |

### Measured effect of branch B (rules only, development scores)

| | Before | After |
|---|---|---|
| Holdout M caught | 34/67 | 35/67 |
| Holdout Q expected verdict | 33/50 | 34/50 |
| Caught, every other development set | unchanged | unchanged |
| False alarms, every development set | unchanged | unchanged |
| Claim rows changed, development sets | | 4 (two new passing date claims, one new catch, one reason corrected) |
| Claim rows changed, Holdout R | | 0 without C2; 1 with C2 (counted, not read) |

On Nov 16 `eval-results/latest.json` and `latest-llm.json` were regenerated at the final checker (the B fixes without
C2, plus B9, C16 and B12) and the documents that quote them were updated. Rules: the table above, and Holdout R
unchanged at 43/51 caught and 30/305 false alarms. Local model, rerun with 0 failed calls: caught counts unchanged in
every set and Holdout R unchanged at 46/51 and 35/305; Holdout M expected verdict 33/67 to 32/67, Holdout P false
alarms 38/297 to 39/297, Holdout Q expected verdict 34/50 to 35/50. A rerun asks the model again, so those one-claim
moves mix the model-mode fixes (C7, C8, B2, B5) with run-to-run variation.

### Found sound
Date arithmetic and year rollover; the decision table (its default is CLARIFY, never PASS); determinism (no random
numbers, no real clock after this audit); HTML canonicalisation; store concurrency; the approval gate apart from B8;
the template drafter (0 unsupported claims in 232 campaigns); the Wilson intervals, checked by hand; "the verifier
never trusts the generator" on every path apart from B2 and B5.

### Speed and size
On a production build every page renders in under 60 ms on the server (`/voice` 95 ms before this audit, about 20 ms
after). Development emails check in a median 12 ms. A dead-code scan found no unused file in the app and no unused
dependency; 13 dead symbols were removed.


## 10. Final audit (November 18, 2026)

One last end-to-end check before the Dec 11 presentation, at the owner's request, on `main` at `abf9e13`, in a worktree
(branch `audit/final-nov18`) so the live demo services kept running. Measured against the capstone prompt, the problem
statement, both briefs and the committed evaluation plan. Decisions: `DECISIONS.md` "Final audit (Nov 18, 2026)".

### Baseline: all green before any change
- Typecheck, lint, Vitest 1,352/1,352 (137 files), production build, Playwright 71/71.
- Playwright 71/71 again with the clock moved to Dec 11, 2026, 10:00 US Eastern: the presentation day is safe.
- `npm run eval` reproduces `eval-results/latest.json` exactly (timestamps aside), so every quoted number describes the
  shipped code.
- Every route at 1440 and 390 px on a production build: 0 console errors, 0 failed requests, no sideways scroll; each
  page reached network idle in 0.5–1.1 s.
- Exports (SME pack Markdown and CSV, recall CSV, study JSON and CSV, evaluation JSON and CSV, OpenAPI) all return 200,
  and the blind set's per-email rows stay out of every export.
- Dependencies: production audit 0; the 16 dev-only entries are still the picomatch advisory with no published fix.
  Next 16.4.6, Zod 4.6.7 and the MCP SDK 1.32.2 are the latest releases. The Anthropic SDK now has a 1.x line (0.129.0
  installed); not upgraded (see decisions).
- Code merged after the Nov 15 audit (check on arrival, regenerate variation, npm 11 toolchain) reviewed line by line:
  no finding.

### Live-edit probe
76 invented sentences a consultant might type into two demo emails (Scene 4's W email and a clean Courtyard November
email): 51 false, 13 unverifiable, 12 true, plus 13 cross-brand and other-hotel mentions.

| | False statements flagged | Not examined | Passed silently |
|---|---:|---:|---:|
| Before | 45/51 | 2 | 4 |
| After | 49/51 | 0 | 2 |

All 12 true statements pass or are shown as not examined, before and after.

### Findings

| Id | Finding | Status |
|---|---|---|
| D1 | Another hotel's or brand's name was never a claim: "Join us at Courtyard Riverton Downtown" in a W email, or "Visit W Riverton next door" in a Courtyard email, was only "not examined" | Fixed: another hotel → CLARIFY `OUT_OF_SCOPE`, another brand → ESCALATE `CONTRADICTS_SOURCE`, routed to Brand Standards |
| D2 | "Check out as late as 4 pm" (late checkout as a verb phrase) was not examined | Fixed |
| D3 | "Better than any other hotel in town" was not examined; "Our Michelin-starred restaurant" passed on "restaurant" | Fixed: comparisons with any other hotel, and named awards and star ratings, go to the substantiation rule |
| D4 | A bare deadline passed on the loosest record the email named: Scene 2's "Book by November 20" changed to "Book by December 31" passed on the Member Rate (bookable through 2027), though the campaign's booking window ends Nov 20 | Fixed for the deadline form (CLARIFY `PARTIAL_COVERAGE`, "Campaign window covers the stated dates"); months and ranges unchanged |
| D5 | A new facility joined to a verified one ("the rooftop pool and private beach") passes on the verified one | Accepted limit; README and demo script; the PASS card says the rest of the sentence was not checked |
| D6 | A bare brand short name ("the Courtyard Bistro" in a W email) is not caught | Accepted limit; README and demo script |
| D7 | `/evaluate` "Results on first use 64.9%" said "each fresh set" but pooled only the four October sets | Fixed: the tile names the sets it pools |
| D8 | Only two of the five committed targets appeared in the app | Added: a scorecard of all five on the overview, each with its evidence and status |
| D10 | The Dockerfile installed with the base image's npm 10, although the project moved to npm 11 on Nov 17 (CI was updated, the Dockerfile was not), and started through `npx`, repeating the npm warning at every start. It still built and ran | Fixed: npm 11.21.2 in the build stage, Next started directly; built, ran healthy as `node`, pages 200, 307 MB |
| D9 | Documents: the README called `/evaluate` "sixteen populated sets" (eighteen) and described Holdout P blocks the overview lost on Nov 16; Next 16.4.4 in the README, write-up and handoff; the handoff PDF was still the Nov 6 version; `CLAUDE.md`'s npm note predated the Nov 17 npm upgrade | Fixed; the PDF regenerated from the current Markdown |

### Effect on results
- Verdict snapshot over every corpus set: 2 claim-level differences, both new passing claims on development set
  Holdout P (a true "check out as late as 2 pm"). Holdout R: 0 rows changed (counted, not read).
- `latest.json` regenerated: only Holdout P's development row moves (provenance 422 → 424, correct claims extracted
  250 → 251; caught 40/50, expected verdict 35/50 and false alarms 26/297 unchanged).
- `latest-llm.json` regenerated by replaying the Nov 16 local-model answers from their cache: every request was a cache
  hit, 0 failed model calls, 0 failed link calls. Only Holdout P moves (468 → 469 claims; caught 42/50 and false alarms
  39/297 unchanged). Holdout R is unchanged at 46/51 and 35/305.
- Ablation and mutation reran with no change.
- Docker: the image built with npm 10 before the fix (one warning) and with npm 11 after it; the container ran healthy
  as `node` and served every probed page.
- Demo scenarios: only the edge case "W email mentions a second hotel" changes (its Courtyard name is now a claim); the
  four scripted scenes keep the same verdicts and sentence counts, so `DEMO_SCRIPT.md` stays exact.

### Against the five committed targets (the new overview scorecard)

| Target | Result | Status |
|---|---|---|
| Planted mistakes caught ≥ 85% | Blind Holdout R: 84.3% rules only (95% CI 72.0–91.8%), 90.2% with the local model (79.0–95.7%) | Not shown to be met: both intervals span 85% |
| Results showing source and owner 100% | 100% on all eighteen sets | Met |
| Reviewers tell W from Courtyard ≥ 80% | Not measured (machine proxy only: at the 4.0 voice floor, 237 of 257 drafts score on-brand on their own profile, 122 of 257 on the other's) | Needs people; study on hold |
| Time to review one email ≤ 5 min | Not measured (`/impact` estimates under labelled assumptions) | Needs people; study on hold |
| Usefulness ≥ 4/5 | Not measured | Needs people; study on hold |

### Still open (need people, keys or the owner's decision)
The human study (three of the five targets), a teammate-written Holdout D, a hosted-model evaluation and its
fabrication grid (`ANTHROPIC_API_KEY`), the sponsor's confirmation of the 4.0 voice floor, C2, and the Nov 16 UI review
items left for the owner. The demo backup recording is the owner's to make.

## 11. Pre-submission review and scope change (November 28, 2026)

A full review of `main` (`0f274ea`) before submission, on a clean worktree: lint and typecheck clean, Vitest
1,383/1,383, build clean, Playwright 79/79 (also with the clock at Dec 11, 2026 and Feb 15, 2027), `npm run eval`
reproduces `latest.json` (timestamps only; Holdout R compared without reading its rows), `npm audit` 0, and a fresh
clone installs with npm 10 (one devEngines warning) and passes the unit tests. Every page returns 200 at 1440 and
390 px with no console errors and no sideways scroll.

**Scope change.** The team took the human reviewer study out of scope. The three targets that need people are now
shown as **out of scope** on the overview, not "not measured yet"; the study pages (`/evaluate/study`,
`/evaluate/blind`), `/api/study`, Review's study mode, the usefulness rating after approval and the study's saved
state (`.study/`, and the review sessions, ratings and blind-test results in `state.json`) were removed. The voice
rubric stays at `/evaluate/rubric`, linked from `/brand`. See `DECISIONS.md` ("Human reviewer study out of scope").

**Finding fixed.** `/evaluate` judged its headline catch rate by the point estimate, so blind Holdout R's local-model
tab showed **Meets target** for 90.2% (95% CI 79.0–95.7%) and the rules tab **Below target** for 84.3%, while the
overview said "not shown to be met" for both. Both now use the overview's interval rule (`catchRateStatus` in
`lib/eval/targets.ts`). Development tabs whose interval spans 85% (for example 15/15) now read "Not shown to be met".

| Target | Result | Status |
|---|---|---|
| Planted mistakes caught ≥ 85% | Blind Holdout R: 84.3% rules only (95% CI 72.0–91.8%), 90.2% with the local model (79.0–95.7%) | Not shown to be met: both intervals span 85% |
| Results showing source and owner 100% | 100% on all eighteen sets | Met |
| Reviewers tell W from Courtyard ≥ 80% | Not measured (machine proxy only: at the 4.0 voice floor, 237 of 257 drafts score on-brand on their own profile, 122 of 257 on the other's) | Out of scope |
| Time to review one email ≤ 5 min | Not measured (`/impact` estimates under labelled assumptions) | Out of scope |
| Usefulness ≥ 4/5 | Not measured | Out of scope |

Still open: a teammate-written Holdout D, a hosted-model evaluation and its fabrication grid (`ANTHROPIC_API_KEY`),
the sponsor's confirmation of the 4.0 voice floor, C2, and the demo backup recording (the owner's to make).
