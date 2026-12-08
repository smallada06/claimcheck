# SUPPLEMENT BRIEF: Audit + feedback upgrade for the existing ClaimCheck POC
### MSIS Capstone · Sponsor: Accenture · Target: Marriott International · Oct 20, 2026

This folder already contains a working POC app. Your job has two phases: **(A) audit the existing app** against the requirements below and fix what's wrong, then **(B) add the new features** from the sponsor's feedback. Work on your own from start to finish. Nobody will answer questions during this run. When something is ambiguous, make the most reasonable decision, write it in `DECISIONS.md` with a one-line reason, and keep going.

**Ground rules**
- **Don't rewrite the app.** Keep its stack, structure, naming and design language. Extend and fix; don't replace. Only refactor something if it blocks a requirement, and log why.
- **Discover before changing.** Start by reading the README, `CLAUDE.md`, `PROGRESS.md`, `DECISIONS.md` (whichever exist), `package.json`, the data folder, the verifier/checking logic and every route. Run install, the tests, the typecheck, the build and any eval script, and record the baseline results.
- **Resumability:** create or extend `PROGRESS.md` with the checklist in section 4. After each item, run the tests and the build, then `git commit`. If you're resumed in a new session, read this brief and `PROGRESS.md` and continue from the first unchecked item.
- **Always leave the app runnable.** Never commit a broken state.
- **Honesty:** never fabricate evaluation numbers. If a metric can't be computed, show "not run yet".

---

## 1. Context (what the app is supposed to do)

**Problem statement:** *How do we help property marketers get approved content out faster, while showing who backs each claim and whether it is still current before anything is sent?*

**Scope:** promotional emails only · **W Hotels** and **Courtyard** · one city / one test-hotel scenario (plus one EU sample property used only to test EU rules) · public data plus clearly labeled **sample** data. The team has no access to Marriott's data.

**A claim** = any price, fee, offer, loyalty perk, hotel fact or link in the email. **Temporal authority:** every claim needs an approved source that applies to this hotel and region and is valid on the **send, booking and stay dates**.

**Review flow:** (1) enter brand, hotel, region, audience, offer intent and the three dates → (2) pull only the sources that apply → (3) AI drafts from those sources, or the marketer pastes their own draft → (4) split the text into claims and check each one.

**Three results:** **PASS** (current, approved, in-scope source, and the value matches) · **CLARIFY** (missing, expired or not yet valid; ask that claim type's owner, e.g., December rates not set) · **ESCALATE** (sources conflict, the claim contradicts a source, or a legal rule applies, e.g., "lowest price guaranteed" in the EU).

**Non-negotiables:** the tool never invents a price, offer, perk, fact or link · a human always makes the final send decision, and the app never sends email · every result shows its source and owner · the checker is independent of the drafter.

**Committed test plan:** 24 test emails with planted mistakes. Targets: catch rate **≥ 85%** (primary) · results showing source and owner **100%** · reviewers can tell W from Courtyard **≥ 80%** · review time **≤ 5 min** · usefulness **≥ 4 out of 5**.

---

## 2. Phase A: Audit (do this first, before adding anything)

Check the existing app against each item below. For each one, record **Pass / Partial / Fail**, the evidence (file, route or test) and what you changed in a new file, `AUDIT_REPORT.md`. Fix every Fail and Partial unless the fix conflicts with Phase B work. In that case, fix it as part of Phase B and note it.

**Correctness**
1. All three results exist and follow clear, documented rules. A legal rule or fee-disclosure problem → ESCALATE; a conflict or contradiction → ESCALATE; an information gap (missing, expired, draft, out of scope, partial date coverage) → CLARIFY; otherwise PASS. The rules live in a **pure function** with a unit test for every rule.
2. **All three dates are checked**, not just the send date: the source's publish window against the send date, its booking window against the booking window, and its stay window against the stay window. Boundaries are inclusive, and partial overlaps are tested.
3. The US mandatory-fee rule works: a price for a hotel with a destination/resort fee that doesn't state the total → ESCALATE.
4. Region rules work: the EU guarantee/superlative case → ESCALATE.
5. **Independence:** the checker re-extracts claims from the final text and doesn't trust any tags or source IDs from the drafter.
6. **No invention:** suggested fixes only ever use values from approved sources. Add a test that fails if a fix contains a value absent from the source registry.
7. **Provenance:** every result shows a source (or "no source found") and an owner. Add a test asserting 100% coverage across the corpus.
8. **Never sends:** there is no email-sending code path; approval only exports.
9. **Approval gate:** approval is blocked while any CLARIFY or ESCALATE is unresolved, unless the reviewer writes an override justification, which is logged.

**Data**
10. Sample data is clearly labeled in the UI and in the data files. No real Marriott, W or Courtyard logos are used (text wordmarks only). Any PUBLIC citation is real; if one is doubtful, relabel it SAMPLE rather than keep a possibly invented URL.
11. The evidence on any "why" page is accurate and modest: Air Canada (2024) chatbot liability; the UK ASA ruling against "from" price ads by Hilton, Accor and Travelodge; the 2023 $225,000 Marriott settlement with Pennsylvania over resort fees; the US FTC fee rule (effective May 2025); Marriott rooms ~66% franchised and ~32% managed (2025 10-K; **not 99%**).

**Evaluation integrity**
12. There are 24 planted-mistake test emails with ground truth (exact spans, error type, expected result). If the app has fewer, or none, write them now, **before** touching the extractor, and commit them.
13. Clean control emails exist to measure false positives (add at least 6 if missing).
14. **No overfitting:** no code in the checker or extractor references test email IDs or special-cases exact test strings. Add a test that greps the logic folders for corpus IDs and fails if any appear.
15. Evaluation runs from the CLI and the UI, and its numbers are computed from the corpus, not hard-coded. Record the baseline catch rate, false-positive rate and provenance coverage in `AUDIT_REPORT.md`.

**Robustness**
16. The app works fully offline with no API key (deterministic mock mode). Any LLM mode falls back cleanly on errors or timeouts.
17. Tests, typecheck and build all pass, and every route renders (`curl` each one with the dev server running).

At the end of Phase A, commit with the message `audit: baseline + fixes`.

---

## 3. Phase B: New features from sponsor feedback

Implement each item, then map it in a new `FEEDBACK_TRACE.md` (feedback → files → page → test). The team will use that file in its deck to show the sponsor that each item was acted on. Skip any item the audit shows is already fully done, and mark it "already implemented" with the evidence.

**F1. SCQ framing (Oct 16).** Add a Situation → Complication → Question panel to the main/overview page.
- *Situation:* Marriott wants an enterprise-wide AI tool, starting with W and Courtyard, that helps property marketers at franchised and managed hotels get approved promotional content out faster, with relevant, evidence-backed, timely, on-brand outputs.
- *Complication:* there is legal and reputational risk (the cases in audit item 11); generative AI invents facts when it isn't grounded; an upbeat brand voice encourages "people-pleasing" invention; and the tool must be fast and trusted enough that marketers adopt it.
- *Question:* the problem statement.

**F2. Define brand voice and brand fidelity (Oct 16).** Add a `/brand` page with three definitions:
- *Claim:* as defined in section 1.
- *Brand voice:* the brand's consistent personality in writing (tone, vocabulary, rhythm, topics, what it never says), captured as a voice profile per brand.
- *Brand fidelity:* factual fidelity (a gate) + voice fidelity (a score) + compliance (a gate). An email with an unverified claim or a compliance issue can't be "on brand", however it sounds.

Show the W and Courtyard voice profiles side by side, marked as the team's interpretation of public positioning: W is bold, playful, nightlife/design-led and punchy; Courtyard is practical, upbeat, efficient and plain-spoken. Add a short "How voice shaped the design" section (per-brand templates, other-brand term detection, voice never overrides facts).

**F3. Data source inventory (Oct 16; the sponsor's biggest ask).** Model the inventory as data, and link every existing data record to an inventory entry. Each entry has: name, level (enterprise / property / governance), owner role, scope, refresh cadence, claim types it backs, **why it's needed** (what goes wrong without it, usually "the model fills the gap by inventing X"), its generic production analog (e.g., "revenue management system"), and the public basis for its sample data. At minimum:
- *Enterprise:* (1) brand voice guides, (2) approved past emails library (voice examples), (3) Bonvoy loyalty terms, (4) legal and regional rules, (5) brand assets and IP rules, (6) approved link repository, (7) enterprise campaign calendar.
- *Property:* (8) rate and fee table, (9) property facts and amenities, including operating model, (10) campaign participation (opt-ins), (11) property exception register.
- *Governance:* (12) ownership index.

Build a `/data-sources` page grouped by level, plus an **"Export SME briefing pack"** button that downloads Markdown and CSV. The pack contains the SCQ, the inventory with reasons, the authority map (F8), the ownership index, and 8 to 10 open questions for a data-governance expert (system of record, refresh cadence, how staleness is detected, who approves exceptions, and so on).

**F4. Grounded sample data (Oct 16).** Every SAMPLE record gets a `groundedIn` note (e.g., "Structure modeled on Marriott Bonvoy's published terms; values invented"), shown in the source detail view. Add a test that fails if any SAMPLE record lacks one.

**F5. Approved links (Oct 16).** Add an approved link repository per brand and property. URLs in emails become claims. A link to another brand's domain or an unknown domain → ESCALATE; a link on an approved domain but not in the repository → CLARIFY. The drafter only uses registered links.

**F6. "People-pleasing" defense (Oct 16).**
- (a) When a fact isn't in the sources, the drafter writes `[NEEDS SOURCE: …]` instead of guessing. An unresolved placeholder → CLARIFY.
- (b) State on the "how it works" page (or equivalent) that drafting and checking are separate, and that the checker is deterministic.
- (c) Add a **fabrication stress test** on the evaluation page, which runs in LLM mode only. Generate drafts for 5 fixed briefs with some facts deliberately missing, across temperature {0.2, 0.7, 1.0} × voice intensity {neutral, strong brand voice}, 3 runs per cell. Measure the unsupported-claim rate and placeholder compliance. Save the results to `eval-results/fabrication.json` so they display without a key later; otherwise show "Not run yet: requires an API key".

**F7. Adoption (Oct 16).** Show a review timer (from check to approval; store durations), a 1-to-5 usefulness rating after approval, plain-language explanations, and a clear "what to do next" on every non-PASS result (see F10).

**F8. Authority per content category (Sep 25).** Replace or augment any single fixed rule ranking with a content authority map, implemented as a pure function and shown as a table:
- Legal → region (overrides everything)
- Brand voice, naming and IP → brand (top-down)
- Loyalty entitlements → enterprise Bonvoy terms, modifiable only through the exception register
- Enterprise campaign offer → enterprise campaign plus property opt-in
- Rates and fees → property
- Amenities and facts → property
- Links → link repository

**F9. Property exception register (Sep 25).** Approved deviations with approver, reason and validity dates. Seed one, e.g., at the W, the Platinum breakfast benefit is replaced by a $20 food-and-beverage credit during a renovation. A claim promising the original perk while the exception is active → ESCALATE with a fix using the substitute. A claim matching the exception → PASS.

**F10. Fallback paths (Sep 25).** Every CLARIFY and ESCALATE shows next steps: the routed owner role, an approved FAQ link, a helpline (sample) and a response SLA (sample: 24 business hours). Tickets in the owner inbox show an SLA countdown, and a "simulate 24h passing" button auto-escalates unanswered tickets. If the app has no owner inbox, add one where resolving a ticket closes the loop (e.g., the owner approves December rates → the re-check passes).

**F11. Regional rules on top (Sep 25, Oct 9).** A region tag selects the legal rule set (US, EU). Legal rules are evaluated first and override everything else.

**F12. Franchised and managed hotels (Sep 25, Oct 16).** Add `operatingModel` to properties: the W is **managed** and the Courtyard is **franchised**. Owner routing depends on it: e.g., Courtyard rate questions go to "Owner's Revenue Manager (franchisee)", while W rate questions go to "Marriott Revenue Management". Use role names only.

**F13. Campaign participation (Oct 2).** Add an enterprise campaign (e.g., a Bonvoy double-points promotion) that the W opted into and the Courtyard didn't. That offer at the Courtyard → CLARIFY (`NOT_PARTICIPATING`).

**F14. Check the final text (team design gap).** If the marketer edits the email after a check, mark the results "stale: re-check needed" and highlight the changed text. Disable approval until a re-check runs. Store a SHA-256 hash of the checked text in the approval and audit record, and refuse approval if the current text's hash differs.

**F15. Enterprise-wide extensibility (Oct 16).** Brands become config "brand packs", so adding one needs no code changes. Write `docs/ADD_A_BRAND.md` and add a third brand stub used **only in tests** to prove it.

**Corpus for the new error types.** Before you implement the detectors for F5, F9, F13 and F14, write a separate **corpus v2** (at least 8 emails with ground truth) covering: unapproved link, invented link, perk replaced by an exception, offer at a non-participating hotel, unresolved placeholder, and a claim added after editing. Commit it first. **Don't edit the original corpus.** Report the original, v2 and combined results separately on the evaluation page. Also write **8 holdout emails** after the extractor work is done, phrased differently, and report them separately.

**New demo scenarios** (one-click presets, added to any existing ones):
- "W pool party: perk replaced by exception"
- "Courtyard double points: hotel didn't opt in"
- "Edit after check: marketer adds 'free valet'"

---

## 4. Checklist (add to PROGRESS.md; work in this order)

- [ ] A0 Discover the app, record the baseline (tests, build, eval numbers)
- [ ] A1 Audit items 1–17 → `AUDIT_REPORT.md`, fix failures, commit
- [ ] B1 Data model: inventory, groundedIn, operatingModel, links, exceptions, opt-ins, ownership index with SLA, FAQ and helpline (F3, F4, F12)
- [ ] B2 Authority map + owner routing + regional rules first (F8, F11)
- [ ] B3 Corpus v2, committed before the detector work
- [ ] B4 Detectors and rules: links, exceptions, opt-ins, placeholders (F5, F6a, F9, F13); tests for each new rule
- [ ] B5 Review flow: edit-after-check staleness + hash-locked approval, next steps, timer, usefulness rating, new demo scenarios (F7, F10, F14)
- [ ] B6 Pages: SCQ on the overview, `/brand`, `/data-sources` + SME pack export, owner inbox SLA (F1, F2, F3, F10)
- [ ] B7 Evaluation: v1 / v2 / holdout / combined results, fabrication stress test (F6c)
- [ ] B8 Brand packs + `ADD_A_BRAND.md` + test-only third brand (F15)
- [ ] B9 Re-run the full evaluation; append before/after numbers to `AUDIT_REPORT.md`
- [ ] B10 Update the README and `DEMO_SCRIPT.md`. The script should show: the SCQ → a clean W pass → Courtyard December rates clarify → owner approves → pass → W missing fee escalate → apply fix → edit after check goes stale → re-check escalates → Courtyard non-participating offer → EU guarantee escalate → data sources page + SME pack → evaluation and fabrication results.
- [ ] B11 Final checks: tests, typecheck, build, eval, every route renders. Commit.

## 5. Definition of done
- `AUDIT_REPORT.md` lists all 17 audit items with Pass/Partial/Fail, evidence, fixes, and before/after metrics.
- `FEEDBACK_TRACE.md` maps F1–F15 to files, pages and tests.
- No regressions: everything that worked before still works, and all tests, the typecheck and the build pass.
- The app still runs with no API key; it never sends email, never suggests a value or link outside the approved sources, and never approves text that changed after its last check.
- Every number on the evaluation page is computed honestly from committed data.

The final message of the run: a summary of the audit findings and fixes, the new features implemented, before/after evaluation results against targets, known limitations, and the commands to run the demo.
