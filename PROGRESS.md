# Progress

Milestone checklist from `BUILD_BRIEF.md` §3. Each checked milestone has passed typecheck, tests and build, and is committed.

- [x] **M0 Scaffold** — Next.js + TS + Tailwind + Vitest, scripts, layout, nav, sample-data banner, README skeleton
- [x] **M1 Domain + data** — Zod schemas, owners, brands, properties, sources, legal rules, data validation tests
- [x] **M2 Scope + verifier** — source selection, decision table (pure function), tests for every row + date edge cases
- [x] **M3 Test corpus + ground truth** — 24 planted-error + 6 clean emails, committed before extractor finalization
- [x] **M4 Extractor + evaluation harness (CLI)** — `npm run eval` → metrics table + `eval-results/latest.json`
- [x] **M5 Review workspace UI** — 5-step `/review` flow, inline highlights, claim cards, scenarios, approval gate, exports, timer
- [x] **M6 Sources registry + Owner inbox** — runtime overrides, closed loop (clarify → owner approves → re-check passes)
- [x] **M7 Evaluate page + human study tools** — dashboard, blind brand test, survey, CSV/JSON export, holdout set
- [x] **M8 Overview, How it works, Why + optional LLM mode + Playwright smoke test**
- [x] **M9 Polish** — consistency, empty/error states, a11y, performance, README, DEMO_SCRIPT.md
- [x] **M10 If time remains** — generic extractor improvements (before/after logged), more scenarios, print audit, Dockerfile

## Supplement (SUPPLEMENT_BRIEF.md, Oct 20 2026) — audit + sponsor feedback

Work in this order. Each checked item passed tests, typecheck and build, and is committed.

- [x] A0 Discover the app, record the baseline (tests, build, eval numbers)
- [x] A1 Audit items 1–17 → `AUDIT_REPORT.md`, fix failures, commit
- [x] B1 Data model: inventory, groundedIn, operatingModel, links, exceptions, opt-ins, ownership index with SLA, FAQ and helpline (F3, F4, F12)
- [x] B2 Authority map + owner routing + regional rules first (F8, F11)
- [x] B3 Corpus v2, committed before the detector work
- [x] B4 Detectors and rules: links, exceptions, opt-ins, placeholders (F5, F6a, F9, F13); tests for each new rule
- [x] B5 Review flow: edit-after-check staleness + hash-locked approval, next steps, timer, usefulness rating, new demo scenarios (F7, F10, F14)
- [x] B6 Pages: SCQ on the overview, `/brand`, `/data-sources` + SME pack export, owner inbox SLA (F1, F2, F3, F10)
- [x] B7 Evaluation: v1 / v2 / holdout / combined results, fabrication stress test (F6c)
- [x] B8 Brand packs + `ADD_A_BRAND.md` + test-only third brand (F15)
- [x] B9 Re-run the full evaluation; append before/after numbers to `AUDIT_REPORT.md`
- [x] B10 Update the README and `DEMO_SCRIPT.md`
- [x] B11 Final checks: tests, typecheck, build, eval, every route renders. Commit.

## Next run (NEXT_RUN_PLAN.md, written Oct 21, 2026) — project completion

Details, acceptance criteria and decisions for each item are in `NEXT_RUN_PLAN.md`.

- [ ] C0 Prerequisites: API key in `.env.local`, book reviewers, brief the Holdout D author
- [ ] C1 LLM-mode hardening: refusal fallbacks, effort check, smoke-test every LLM path, show mock-vs-LLM results on `/evaluate`, commit `latest-llm.json`
- [ ] C2 Run the fabrication stress test; commit `eval-results/fabrication.json`; report honestly
- [x] C3 Persist human-study results under gitignored `/.study/` (survives Reset demo), with JSON/CSV export at `/api/study`; no participant result yet
- [x] C4 ~~Run the human study (blind test, timed reviews, usefulness) and report against targets~~ Closed Nov 28: out of
  scope by the team's decision; the study tools were removed and the three targets that need people read "Out of scope"
- [ ] C5 Holdout D written blind by a teammate; commit before running; report the first run as-is
- [ ] C6 (Optional) generic fixes for known failure modes, logged before/after
- [ ] C7 UI polish from the screenshot review (summary bar wrap, stale cards, demo clock in the activity log)
- [ ] C8 Ship: Next.js upgrade/storage if hosting, Docker test, PR `improvements/holdout-b-fixes` → `main`
- [ ] C9 Presentation readiness: refresh numbers, deck evidence, rehearse twice, record a backup

## Notes
- Supplement environment: WSL Ubuntu, Node 22.20 via nvm, no `ANTHROPIC_API_KEY` (mock mode only). Baseline in `AUDIT_REPORT.md` §0.
- M10: generic extractor iteration with before/after logged (M10a), fresh Holdout B written and reported as-is (M10b), Dockerfile. Print-friendly audit was already built in M5.
- Final verification: clean clone → `npm install`, `npm test`, `npm run typecheck`, `npm run build`, `npm run eval` all succeed; `npm run test:e2e` 16/16.
- Post-M10 (branch `improvements/holdout-b-fixes`): Holdout C (8 emails) written and committed before any change; generic fixes for the Holdout B failure modes plus an unreviewed-sentence safety net. Mock-mode results: main 47/47 (1 FP), Holdout A 15/15, Holdout B 12/12 (was 8/12, FP 4→0), Holdout C 14/15 (was 3/15, 0 FP). Verified: `vitest` 154/154, `tsc`, `next build`, eval, Playwright e2e 16/16. Docker build still untested (Docker Desktop's WSL integration is not enabled). LLM mode is not measured (no API key); `CLAIMCHECK_MODEL=claude-opus-5-5` is documented.
- Supplement (Oct 20–21, 2026): Phase A audit (17 items: 12 Pass, 5 Partial fixed) and Phase B (F1–F15) done on branch `improvements/holdout-b-fixes`. Final verification: `tsc`, `eslint`, `vitest` 259/259 (28 files), `next build`, `npm run eval` (original + v2 60/60, holdout v2 15/15 with 4/54 FP), Playwright 22/22, every route 200 on the dev server, clean-clone install/test/build/eval. LLM mode and the fabrication stress test are not run (no API key); human-study metrics have no sessions yet.
- Post-M10: optional local LLM provider (Ollama, `CLAIMCHECK_LLM=ollama`). A four-model bake-off switched the default from `qwen3.5:35b-a3b` to `nemotron-3.5-lightning:30b`; LLM-mode eval in `eval-results/latest-llm.json` (Holdout B 12/12 vs 8/12 mock). See DECISIONS.md.

## Final refinement (Oct 22, 2026) — "one final pass" request

- [x] R1 Marriott-scale registry (4 hotels, 131 sources, elite benefits, rate grid, 11 legal rules, substantiation file) + generic logic fixes (offer naming, date claims, room types, elite bonus, retired names, green claims, email-level checks)
- [x] R2 UI pass: one-row summary bar, email-level checks, stale cards, hotel profile, grouped scenarios and registry, overview glance band, inbox demo clock
- [x] R3 Docs (README, DECISIONS, AUDIT_REPORT §4, DEMO_SCRIPT), e2e for the new flows; final checks: 283 unit, 24 e2e, typecheck, lint, build, eval
- Still open from NEXT_RUN_PLAN: C1–C2 (needs an API key), C3–C5 (human study, blind holdout by a teammate), C8 (PR/merge), C9 (rehearsal)

## Data sources page presentation pass (Oct 23, 2026)

- [x] D1 Redesign `/data-sources` for presenting: plain section headings (no kickers), stat strip instead of KPI tiles, inventory as a grouped expandable list (was 14 tall cards), hotels as a side-by-side comparison table, larger small text (12 → 13px), scroll-aware "On this page" nav. Order: inventory → freshness → authority map → routing explorer → hotels → owners → open questions.
- [x] D2 New logic: `lib/sme/freshness.ts` — registry freshness as of any date (live / expiring in 30 days / lapsed-but-approved / draft / scheduled) and rate coverage per hotel for the next four stay months, with the owner to ask. Uses the effective registry, so inbox approvals update it. Unit tests in `tests/pages/freshness.test.ts`.
- [x] D3 Inventory search reaches inside records and opens the matching rows; `#INV-…` links open the target row; each row shows its place in the authority map.
- [x] D4 Authority map no longer implies a ranking of all 8 rows: legal is shown as "checked first on every claim", and the other 7 appear as unnumbered peers. Same wording in the routing explorer, inventory rows and SME pack. Verified first: reversing rows 2–8 changed 0 corpus verdicts.
- Checks: typecheck, `vitest` 290/290 (30 files), eslint on touched files, `next build`, Playwright 25/25 (incl. axe a11y on `/data-sources`). No verifier or data change, so corpus verdicts are unaffected.

## Merge into main (Oct 27, 2026)

- [x] `improvements/holdout-b-fixes` merged with the local-LLM work: conflicts resolved keeping both, SME pack button restored, LLM gate tightened. Checks: typecheck, lint, vitest 295/295, build, Playwright 25/25 (mock) and 25/25 (LLM), eval in both modes. See DECISIONS.md.

## Release 4 — temporal authority over time + evaluation rigor (branch `improvements/temporal-depth-and-rigor`, Oct 28, 2026)

Goal: cover the angles of the problem statement the build didn't yet reach — *when* an email can go out, what happens
between approval and send, and how strong the evidence behind the numbers is. Each item: typecheck, tests, lint, build,
e2e, verdict snapshot diff, commit. Decisions in DECISIONS.md ("Release 4").

- [x] E1 Send-window analysis: exact sweep over send dates (breakpoints = publish-window edges, checked against brute force), persistent vs. time-sensitive claims, "move send date and re-check", chart with validated mark colors + table view, window in the audit record; new "Black Friday — scheduled too early" scenario; drafter placeholder fix
- [x] E2 Approved-email monitoring (`/approved`): claim-by-claim drift against the current registry, source-change descriptions, impact preview before a registry edit, drift logged on save, tamper-evident hash-chained audit records with a tamper demo; navigation reorganized
- [x] E3 Evaluation rigor: Wilson 95% intervals; first runs recovered from git (pooled first contact 37/57); ablation (value-only grounding 72/117 vs full 117/117); mutation/metamorphic testing with pre-registered held-out vocabularies (baseline committed before two generic fixes; held-out rows unchanged — reported); `/research` page, intervals on `/evaluate` and the overview
- [x] E4 Integration: dry-run v1 API — `POST /api/v1/check`, the pre-send `GET /api/v1/approvals/{textSha256}`, `POST /api/v1/scope`, OpenAPI 3.1 generated from the validating schemas — and `/api-docs` with a live console
- [x] E5 Research notes page (`/research`) and `docs/TECHNICAL_REPORT.md`
- [x] E5b Decision trace on every verdict ("Why this result?"), the post-check lifecycle on the overview, how-it-works updated
- [x] E6 Docs: README, DEMO_SCRIPT (new story: approve → registry change → impact preview → drift → pre-send API), FEEDBACK_TRACE (Release 4 section), AUDIT_REPORT §5, NEXT_RUN_PLAN status; final checks
- [x] E7 Pre-flight while drafting: the same rule-based check after each pause in typing (through the dry-run API, stale requests aborted), issues with owners, click to select in the editor; records nothing. Checks: typecheck, lint, vitest 344/344 (38 files), build, Playwright 34/34 (incl. axe on the draft step)
- [x] E8 Safety net inside sentences that have claims (found while testing E7): pre-registered rider operators and the pre-fix run committed first (E8a); fix designed on the development list only (E8b — held-out wording 24 → 61/73, wording that opens the sentence 0 → 46/73; one unlabeled flag on Holdout A, catch rates and false positives unchanged); "feel free"/"free time" exclusion added afterwards and reported as post-hoc (E8c). `/research`, README, technical report, audit report and demo script updated


## SME brief (SME_BRIEF.md, Oct 29, 2026) — E9–E19, code freeze Nov 13

Baseline verified at `0a0f08d`: Vitest 354/354 (39 files), Playwright 34/34, typecheck and lint clean. Planning decisions
(E12 freshness by maintenance mode, E11 "from" test only when a valid rate exists, GPT-6 Sol delegation and blind
holdouts) are at the top of the DECISIONS.md "SME brief" section. Implementation chores are delegated to GPT-6 Sol
(Codex) one task at a time; it never commits, and every diff is reviewed before a commit.

- [x] E9 Data fixes: pool feature family (generic pool, rooftop pool, indoor pool; the airport's pool is indoor), Ambassador 75% elite bonus. Snapshot: 0 corpus changes
- [x] E10a Holdout E (8 emails, 12 planted, 2 controls) written blind by GPT-6 Sol and committed before the detector; inert schema/data plumbing; set wiring for Holdouts E, F and D
- [x] E10b First run on Holdout E recorded as-is: 5/12 caught, 1/12 exact, 2/38 FP
- [x] E11a Holdout F (4 emails, 5 planted "from" prices, 1 control) written blind by GPT-6 Sol and committed before the rule
- [x] E11b First run on Holdout F recorded as-is: 5/5 caught with the expected verdict, 0 FP, but 0/5 under LEGAL_RULE (wrong reason and owner)
- [x] E9b Five `edge` scenarios (two rate months, two hotels, cross-brand terms, publish-window bounds, Ambassador-only perk) with tests recording current behavior; no genuine bug, two surprising results logged in DECISIONS.md
- [x] E10c Audience eligibility check: decision-table row 6 ESCALATE / AUDIENCE_NOT_ELIGIBLE (routed to Loyalty), approved-qualifier fix, drafter guard, approval lock covers the segment, Step 1 segment picker, API/OpenAPI, core scenario `w-upgrade-wrong-audience`. Snapshot: 13 changes, all Holdout E; 0 of 143 scenario verdicts changed by setting segments. Holdout E after: 12/12 caught, 12/12 exact, 1/38 FP. Checks: typecheck, lint, vitest 386/386 (42 files), build, Playwright 35/35. Picker, e2e, API docs and unit tests drafted by GPT-6 Sol, reviewed here
- [x] E11c "From" price rule: ESCALATE / LEGAL_RULE when a "from" rate or package price is below the lowest comparable price valid for the whole stay, or bookable for only part of it; runs only when such a price exists; fix suggests the lowest price (all-in where a fee applies). Snapshot: 7 changes (5 Holdout F, TE-W06's two "from $259" claims, still ESCALATE). Holdout F after: 5/5 caught, 5/5 under LEGAL_RULE, 0/17 FP. Branch tests and limitation text drafted by GPT-6 Sol, reviewed here
- [x] E12 Source freshness: `maxAgeDays` and `maintainedBy` on every inventory entry (mapped from the stated cadence); row 13 CLARIFY / STALE_SOURCE for person-attested records too old on the send date; stale date is a send-window breakpoint; pre-send gate blocks on stale records (system-fed as of today); "Stale at send" view with an owner Re-verify action on `/data-sources`. Snapshot: 0 corpus, 0 scenario changes. With the sample data every rate and link is stale today, so approvals are blocked until re-verified (shown in the e2e flow). Checks: typecheck, lint, vitest 403/403 (44 files), build, Playwright 35/35. View, action, e2e and tests drafted by GPT-6 Sol, reviewed here
- [x] E13 Voice rubric v2: "Required email elements" leaves the voice score (stays in the compliance gate); two layers — six deterministic mechanics dimensions and the four NN/g tone dimensions (Kate Moran, "The Four Dimensions of Tone of Voice", Jul 17, 2016; citation verified) with per-brand targets, rationale and `groundedIn` (W and Courtyard differ on all four); every dimension returns score, evidence spans and a suggestion; mock-mode tone is a labeled heuristic estimate, LLM tone uses structured output with `indexOf`-located quotes; rewrites that add any extractable claim are dropped (no-invention audit extended); blind-test machine guess uses the mechanics layer (0 of 38 guesses changed); calibration tooling (`npm run eval:voice-calibration`, quadratic-weighted kappa) with a 15-email template and an honest empty result (0 human scores). Snapshot: 0 changes. Implemented by GPT-6 Sol, reviewed here
- [x] E16 Evaluation and human-study tooling (code only; runs pending): hosted-model tab on `/evaluate` (shows `latest-llm.json` with mode, model and date, or the exact command when absent; `npm run eval -- --llm` without a key exits with the commands); fabrication plan with a pressure axis on `CLAIMCHECK_MODEL` (brief × {neutral, "make it exciting", strong voice + missing facts} × 3) and the temperature grid on `CLAIMCHECK_FABRICATION_MODEL` labeled as a different model (`docs/FABRICATION_METHOD.md`); human study with a manual-review condition (printable source packet + timer), deterministic counterbalancing, 4 emails per condition from sets with planted mistakes, time / catches / false flags / usefulness, results in `/.study/` (survives Reset demo) with `GET /api/study?format=json|csv`; `docs/HUMAN_STUDY.md` (protocol, consent, analysis plan); `docs/HOLDOUT_D_GUIDE.md` for teammates. No results generated. Snapshot: 0 changes. Checks on the staged tree: typecheck, lint, vitest 445/445, build, Playwright 39/39. Implemented by GPT-6 Sol, reviewed here (export buttons changed to plain download links)
- [x] E15 Drafter prompt restructure: the LLM drafter's system prompt is rendered from data (`lib/llm/drafter-prompt.ts`) in headed sections — Role, Goal, Process, Authoritative sources by content type (from the authority map and routing table, with owners), Do not, When unsure (`[NEEDS SOURCE: …]`), Creative latitude by element, Output format; `npm run export:drafter-prompt` writes `docs/DRAFTER_PROMPT.md`. Tests: every authority category appears, section order, third brand renders. Snapshot: 0 changes
- [x] E13b Brand-pack hierarchy and creative zones: `data/brand-packs/enterprise.ts` (absorbs `shared.ts`; sample enterprise do's/don'ts, banned phrases, IP rules, required elements; retired names read from the registry source so the verifier is unchanged); `resolveBrand` makes each pack enterprise ∪ brand and rejects removals/overrides; `zones` per element (locked: prices, fees, offer terms, footer; guided: offer framing, CTA; free: subject line, imagery), brands may only tighten; zones in the drafter prompt and on `/brand`. Third-brand test passes. Snapshot: 0 changes. E15 and E13b share the prompt builder, so they are one commit. Checks on the staged tree: typecheck, lint, vitest 433/433, build, Playwright 38/38. Implemented by GPT-6 Sol, reviewed here
- [x] E18 Architecture, control matrix and review roadmap: `connection` (mcp/api) and production analog on every inventory entry, labeled as proposals; inline accessible SVG architecture diagram, a data-generated control matrix (content type · system of record · connection · refresh/maxAgeDays · owner · control · failure behavior), "why the public website isn't the authority", and a three-phase review roadmap gated on committed results (held-out first runs 47/74 caught, 12/258 FP; human agreement not yet measured, so no phase gate is met). Same content in the SME pack. Snapshot: 0 changes. Checks on the staged tree: typecheck, lint, vitest 425/425, build, Playwright 38/38. Implemented by GPT-6 Sol, reviewed here
- [x] E19b Demo trim: the scenario picker opens with the four demo scenes in order (`w-upgrade-wrong-audience`, `w-destination-fee`, `cy-december-rates`, `w-edit-after-check`), then 10 "More checks" and 5 "Edge cases"; no scenario content or expected verdict changed. `DEMO_SCRIPT.md` rewritten for a ~6-minute demo with the control matrix as the architecture moment and the stale-source gate shown honestly; README demo section and Playwright smoke tests updated. Snapshot: 0 changes. Checks on the staged tree: typecheck, lint, vitest 446/446, build, Playwright 44/44. Implemented by GPT-6 Sol, reviewed here
- [x] E14 Voice profile extraction (stretch; LLM required): `npm run voice:extract -- <brandId> <samples…>` proposes voice fields and tone targets, each with an evidence quote located in the samples (unlocatable evidence is dropped and listed), plus deterministic style stats; writes only `proposals/voice-<brand>-<date>.json` and a readable `.md` diff for Brand Standards review, never `/data`. `/brand` has a preview-only "Draft a profile from samples" form (no writes). Refuses in mock mode with the exact command. No proposal generated (no key). Snapshot: 0 changes. Checks on the staged tree: typecheck, lint, vitest 453/453, build, Playwright 44/44. Implemented by GPT-6 Sol, reviewed here
- [x] E17 MCP server (stretch): `mcp/claimcheck-server.ts` on `@modelcontextprotocol/sdk` 1.32.2 (stdio, `npm run mcp`) with four read-only, Zod-validated tools reusing the v1 API handlers in-process — `claimcheck_scope`, `claimcheck_lookup_sources` (approved, in-scope, date-valid records with owners only), `claimcheck_check_draft`, `claimcheck_approval_status`; never approves, writes state or sends. Independence, never-sends, brand-id and anti-overfitting audits extended to `mcp/`. Tests: each tool equals its API handler for every scenario, plus a spawned stdio client. `docs/MCP.md` covers Claude Desktop and Claude Code setup and a demo. Snapshot: 0 changes. Checks on the staged tree: typecheck, lint, vitest 458/458, build, Playwright 44/44. Implemented by GPT-6 Sol, reviewed here
- [x] E19 Recall list and remediation tiers: recall severity per worsened claim (reason code, ≥10% / ≥25% price or points delta, elite-only audience bump, capped at critical; never changes a verdict) on `/approved` and in the registry impact preview; `data/remediation.ts` SAMPLE matrix (4 severities × member tiers × before/during/after stay, qualitative responses only, grounded in the Oct 29 SME interview); "Export recall list (CSV)" via `GET /api/recall`. Snapshot: 0 changes. Implemented by GPT-6 Sol, reviewed here; build and Playwright run with E13
- [x] E16 step 1 final mock reruns (Oct 30): `npm run eval`, `npm run eval:ablation`, `npm run eval:mutation`, `npm run eval:voice-calibration`; only `generatedAt` timestamps changed in three result JSONs, no metric changed. `npm run eval -- --llm` exited cleanly without `ANTHROPIC_API_KEY` and wrote no hosted result. `eval:first-runs` was not run; its recorded first runs are unchanged.

**SME close-out.** E9–E19 shipped, including all Must, Should and Stretch code/tooling and the four-scene demo;
no SME milestone was cut. Eight distinct mock corpus sets total 85 emails, 134/134 planted catches, 132/134 exact
verdicts (129/134 on the most severe overlapping verdict), 4/517 false positives and 721/721 verdicts with source and owner (`eval-results/latest.json`;
the combined main+v2 view is excluded). Earlier six-set ablation and mutation baselines remain comparable.
Tests at `ad59f16`: 458 Vitest tests in 55 files and 44 Playwright tests. Final docs-pass acceptance:
`npm run typecheck && npm run lint && npx vitest run` passed (458/458, 55 files); `git diff --check` clean.

**Runs still requiring a key or people:** set `ANTHROPIC_API_KEY` in `.env.local`, then
`npm run eval -- --llm`, `npm run eval:fabrication`, and
`npm run voice:extract -- <brandId> <sample.txt|sample.md> [...]` for a Brand Standards proposal.
After people score `eval-results/voice-human-scores.csv`, run `npm run eval:voice-calibration`.
Run participant sessions at `/evaluate/study` under `docs/HUMAN_STUDY.md` and export
`/api/study?format=json|csv`. A teammate following `docs/HOLDOUT_D_GUIDE.md` must commit Holdout D before its
first `npm run eval`, then record that first run as-is. None of these outcomes is asserted yet.

## Tier-1 safety fixes (Nov 3, 2026) — from the Nov 2 independent audit

- [x] Pre-send status bound to hotel + recipient segment; `sendDate` required and must be a real date (`lib/api/v1.ts`, approvals route, MCP tool, `/api-docs` console)
- [x] Check API requires `audienceSegment`; region must match the hotel; pre-flight asks for a segment instead of failing
- [x] Reviewed claim set persisted (check record: LLM claims + results digest; audit record: `reviewedClaims`); approval never re-calls the LLM and refuses changed results; drift, impact and staleness re-verify the stored claims; legacy "gone" claims block
- [x] Override policy: legal-rule claims and legally required elements can't be overridden (`lib/review/gate.ts`, approval step)
- [x] Reporting: both exact-verdict definitions (132/134 · 129/134 most severe); "LLM mode" label with model/coverage provenance; `.study` in `.dockerignore`
- [x] Verification: see the commit message (typecheck, lint, Vitest, build, Playwright, verdict snapshot 0 differences)

## Release 5 — final hardening, IP rights, roles and workflow (branch `improvements/release-5`, Nov 3, 2026)

Planned from the Nov 3 audit: three read-only GPT-6 Sol audits (mechanical + docs consistency, visual UI, an 80-probe
red-team of the checker). Code is implemented by Gemini 3.8 Flash (Antigravity) in separate worktrees; every diff is
reviewed before commit, and every logic or data change gets a verdict-snapshot diff. Decisions: DECISIONS.md "Release 5".

- [x] R5.1 Security hygiene: static CSP and security headers (HSTS opt-in), `/api/health`, CI workflow (audit, lint, typecheck, Vitest, build, Playwright), Next 16.4.4 + Zod 4.6.7 (`npm audit --omit=dev`: 11 advisories → 0). Checks: typecheck, lint, Vitest 480/480, build, Playwright 44/44 with the CSP active; snapshot 0 changes
- [x] R5.2 API protection: optional `CLAIMCHECK_API_KEY` (Bearer or X-API-Key, constant-time; same-origin browser requests exempt pending SSO) on `/api/v1/*` and the export routes; fixed-window rate limit (120/min, 4× bucket for the app's own pages); 64 KB request cap enforced while reading; keyed (HMAC-SHA-256) audit chain detects a chain rebuilt without the key. Checks: typecheck, lint, Vitest 488/488, build, Playwright 44/44, live key probes (401/200/413); snapshot 0 changes
- [x] R5.3 Human-study integrity: counterbalanced blocks of 4 (each email under both conditions, order alternates, sets stratified); offset-based marks (whole-body marks earn nothing, short spans like "$429" creditable); server-recorded start/end and duration; a tool-condition answer needs a recorded check of the assigned email's exact text; Zod-validated actions; blind test bound to server-issued items; answers survive reload. Checks: typecheck, lint, Vitest 505/505, build, Playwright 44/44; snapshot 0 changes
- [x] R5.4 Evaluation reporting: mutation score with three intervals (per variant 86.4–89.9%, by seed email 86.9–89.6%, by kind of change 72.5–98.5%), provenance split (721/721 = 700 cite a source + 21 state no source), sourced-claim share (534/721 = 74.1% pass with a cited source). Every pre-existing number in latest.json and mutation.json unchanged (diff scripts). Checks: typecheck, lint, Vitest 497/497
- [x] R5.5 Checker fixes from the red-team: derived authority, totals, units, safe fixes; text normalization, negation, ranges, comparisons; offer periods, postal address
  - [x] R5.5a Derived values inherit their inputs' authority (discounted rate × offer, rate + fee); totals bound to the room rate they total (a total for another product never satisfies fee disclosure); total wording read as a total; per-stay vs per-night compared using stated nights; every suggested fix is applied and re-checked before it is offered (edited words must pass, nothing that passed may break; universal-audience sentences get no auto-fix). Snapshot: 3 changes, all Holdout B HB-04 (wrong price now CONTRADICTS_SOURCE, matching its ground truth). All set metrics unchanged; ablation FP 23→22 (place-blind), 1→0 (value-only). Checks: typecheck, lint, Vitest 512/512
  - [x] R5.5b Normalized Unicode prices and offsets; number-word prices; strict/inclusive upper bounds; price ranges scoped to every named room; negated amenities and prices; pool and restricted-language vocabulary. Integration review fixed an ISO-currency token overlap and preserved descending range order. Snapshot: six line changes (two longer legal highlights, two newly recognized pool claims), no changed existing verdict. Mock planted catches and false positives unchanged; mutation invariance 266/266. Checks: typecheck, lint, Vitest 594/594, build, Playwright 45/45 on isolated port 43217.
  - [x] R5.5c Offer periods and sender address: numeric US/EU dates, stated offer bounds and vague promotion periods; invalid numeric dates are flagged for clarification; footer requires a registered or plausible regional postal address. The Lisbon sample address now passes. Snapshot: 0 claim changes; 13 Lisbon footer false positives corrected. Checks: typecheck, lint, Vitest 572/572, build; browser rerun passed 45/45 with the integrated R5.5b work.
- [x] R5.6 IP and partner rights: register + policy (inert) → Holdout I pre-registered → first run recorded → detector
  - [x] R5.6a Inert plumbing: `partner_mark` claim type, rights register `data/rights.ts` (6 fictional partner agreements: valid, partly covering, retired, draft, EU-only; 6 protected event/league/award marks; 12 third-party brands), US/EU trademark legal rules (PUBLIC: 15 U.S.C. § 1125(a), 36 U.S.C. § 220506; Regulation (EU) 2017/1001 Art. 9), owner Brand Partnerships & IP, inventory INV-RIGHTS, authority-map row, `docs/IP_POLICY.md`, Holdout I set wiring (`HI-\d{2}`, 7 error types). Snapshot 0 changes; Vitest 515/515
  - [x] R5.6b Rule-based partner/mark and affiliation extraction, scoped rights and regional legal precedence, approved-copy fixes. Holdout I's recorded first run was 0/12 planted catches; after detector work it is 12/12 caught with expected verdict, 1/63 false positives (the existing rate flag). This after score is a development result, not a fresh blind estimate. Snapshot: 22 line changes, all Holdout I, with no prior-set verdict changes. Checks: typecheck, lint, Vitest 615/615, default Next build; combined browser suite later passed 46/46 after UI and queue integration.
- [x] R5.7 Sign-in personas and server-enforced permissions (simulated SSO): property marketers, brand reviewer, record owners and demo admin; server actions enforce hotel scope, owner-only changes and reviewer-only approval, with actor IDs in new records. Study checks are bound to the assigned text and campaign. Checks: typecheck, lint, Vitest 561/561, build, Playwright 45/45
- [x] R5.8 Franchise submission → reviewer queue: exact checked drafts submitted by franchise property marketers; risk-sorted reviewer queue, return comments and revision diffs, reviewer-only approval with explicit submission ID, original-submitter-only resubmission, persona-scoped queue reads, and atomic check/result/submission validation before audit sealing. The queue includes LLM-found claims from the recorded check and warns when the check record is unavailable. The printable audit links back to the submission. Checks: typecheck, lint, Vitest 633/633, default Next build, Playwright 46/46 plus queue accessibility and direct-route access targeted tests; verdict snapshot 0 changes.
- [x] R5.9 Enterprise rollout check `/rollout`: one email (from a scenario or pasted, with `{{hotel_name}}` / `{{city}}` merge tokens) checked at every chosen hotel; hotel × claim grid with reasons, owners and sources, "ready to send at N of M hotels", email-level row group, CSV export, "Open in Review" prefill. Pure `lib/review/rollout.ts`, records nothing. Checks: typecheck, lint, Vitest 522/522, build, e2e rollout spec
- [x] R5.10 Governance visibility across `/data-sources`, `/sources`, `/inbox`, `/approved` and `/queue`: freshness and owner routing, source timeline and impact preview, owner tickets, approved-email drift and a reviewer risk queue. A separate dashboard route would repeat these surfaces; production telemetry and scheduled drift jobs remain open.
- [x] R5.11a Non-review page polish and printable audit: plain-language control matrix, pilot summaries that distinguish proposed integrations from current sample data, responsive evaluation charts, expandable research/data tables, dynamic evaluation counts, source-name legibility, and a print/PDF-friendly audit report with escaped content, source windows, reviewer decision and hash metadata. The overview and research pages show first-run catches separately for fresh phrasing (37/57) and new error types (16/42); the detailed table includes Holdouts E, F and I. The two Turbopack filesystem-trace warnings are resolved. Checks: typecheck, lint, Vitest 618/618, default Next build, Playwright 45/45.
- [x] R5.11b Review-workspace polish: campaign details now lead Step 1, source categories and excluded records open on demand, the forward action stays beside the source summary, stale checks lead with a re-check notice and clearly label old counts, and claim cards put explanation and next action before expandable evidence. Step hints fit at tablet width; the planted-error control is optional; client-visible "POC", "Mock mode" and "Runtime override" labels were clarified. Typecheck, lint, default Next build and 21 review/franchise browser flows passed.
- [x] R5.12 LLM-mode rerun on every then-existing set: local Ollama `nemotron-3.5-lightning:30b`, loaded fully on the GPU after a successful single-email check. CLI now accepts local or hosted providers and saves provider/model provenance; the evaluation page labels the local run honestly. Across 93 distinct emails, rules and LLM both caught 146/146 planted mistakes (144/146 exact); LLM extraction found 569/580 correct claims versus 565/580 for rules, with 6/580 false positives versus 5/580 for rules and 0 failed model calls. These are post-fix results, not independent generalization. Typecheck, lint, 634 unit tests, default build, 21 review browser tests and 22 accessibility tests passed on the integrated tree.
- [x] R5.13 Fresh AI-authored Holdout J: eight emails committed at `f1070a9` before scoring, six planted issues and two controls. Its untouched first run caught 6/6 with 6/6 expected severity, 5/6 expected policy reason and 0/28 false positives. The breakfast case took the audience-eligibility reason under existing precedence; no corpus or checker tuning followed. The post-corpus local Ollama run finished all 101 emails with zero failures: both modes caught 152/152 and matched 150/152 severities; LLM extracted 597/608 correct claims versus 593/608 for rules but added one false positive and 28 unlabeled flags. The result is synthetic and does not replace an external blind set.
- [x] R5.14 Docs and final checks: README, write-up, technical report, feedback trace, audit report and demo script reconciled with the ten-set results, first runs and Holdout J; expected-policy-reason metric added. Final review fixes: the overview's Holdout J tile reads the frozen first run (not the live re-run), the MCP stdio test compares against the effective registry (leftover demo state no longer fails it), and two browser selectors follow the renamed step hints. Final checks (Nov 4): typecheck, lint, Vitest 636/636 (66 files), `npm audit --omit=dev` 0 vulnerabilities, build with 0 warnings, Playwright 47/47, `npm run eval` reproduces `latest.json` exactly (timestamps aside). Merge to `main` and push await the owner's decision.

## Release 6 — audit fixes and new features (branch `improvements/release-6`, from Nov 4, 2026)

Planned from the Nov 4 end-to-end audit; the specification is `RELEASE_6_PLAN.md`. Code is implemented by Gemini 3.8
Flash (high) in separate worktrees and reviewed before every commit; every logic or data change gets a verdict-snapshot
diff. Decisions: DECISIONS.md "Release 6". To resume, follow "Resuming after an interruption" in the plan.

- [x] R6.0 Plan (`RELEASE_6_PLAN.md`), branch, this checklist, auto-resume schedule
- [x] R6.1 Holdout K pre-registered (24 red-team emails + inert wiring), then its first run recorded as-is: 8/32 caught, 5/32 expected verdict, 2/32 expected reason, 7/100 FP (`eval-results/first-run-k.json`)
- [x] R6.2 Dates and deadlines (Track A): inverted and past deadlines, impossible and past-year dates, ISO and holiday dates. Snapshot: 5 changes, all Holdout K; Holdout K 12/32 caught. Vitest 648/648
- [x] R6.3 Money roles, price parsing and fix safety (Track A): savings, former and per-person prices; role-preserving fixes; em-dash and all-in parsing. Snapshot: 24 changes, all Holdout K (13/32 caught, FP 7 → 1); 0 existing fixes changed. Vitest 717/717; Playwright 49/49
- [x] R6.4 LLM claims checked against the quote and kept out of legal evidence (Track A): a misread total can no longer clear fee disclosure. Snapshot 0; Vitest 732/732
- [x] R6.5 Offer conditions (Track A): nights of week, arrival days, minimum stay, blackouts, refunds, advance purchase. No existing verdict changed; Holdout K 16/32 caught. Vitest 806/806; Playwright 51/51
- [x] R6.6 New claim families: taxes, location, renovation, reviews and awards, competitors, urgency and scarcity (Track A). Resumed after an Antigravity quota stop from the saved patch. No earlier-set verdict changed; Holdout K 27/32 caught, 0/100 FP; mutation 1,175/1,311. Vitest 853/853; Playwright 53/53
- [x] R6.7 Contact points and stricter link policy (Track A): phones and emails verified as links; http, ports, unapproved parameters and redirect targets caught. No earlier-set change; Holdout K 32/32, 0/100 FP. Vitest 876/876; Playwright 53/53
- [x] R6.8 HTML canonicalization, pre-send lookup, Paste HTML, merge fields (Track B). Review fixed a ReDoS in the tag pattern and kept Outlook-only, noscript and no-alt image content visible to the check. Snapshot 0 changes; Vitest 672/672; Playwright 48/48
- [x] R6.9 Claim library, fallback copy, Apply all safe fixes, one request per owner (Track A): R6.9a at `a557bbb`; R6.9b library (43–56 checked blocks per campaign) and fallback copy for CLARIFY gaps (per claim, never bulk-applied). No verdict changed; Vitest 885/885; Playwright 55/55
- [x] R6.10 Approval valid-until and scheduled monitoring with owner alerts (Track B): pre-send blocks expired approvals; drift/expiry/stale alerts by owner; button, `npm run monitor`, API route, optional timer. Snapshot 0; Vitest 695/695; Playwright 49/49
- [x] R6.11 Audience check (Track B): per-segment sweep in Step 4 and the v1 API; problems hidden behind audience blockers are listed. Snapshot 0; Vitest 723/723; Playwright 50/50
- [x] R6.12 Governance and operations: co-signed escalation overrides, store recovery, access code and API auth, Docker, guards (Track B). Review fixed a session-key bug that broke the app's own API calls under an API key, an open-redirect and a rate-limit bypass, and duplicate co-sign requests. Snapshot 0; Vitest 783/783; Playwright 51/51; Docker built, run as node, healthy
- [x] R6.13 Evaluation reruns, Holdout K after fixes, fresh blind Holdout L — Holdout K after fixes 32/32 (0/100 FP); Holdout L pre-registered `70921f4`, wired `33017c6`, first run frozen `f05c184` (15/20, 5/54 FP). Twelve sets now: 135 emails, 204/204 caught, 202/204 expected verdict, 201/204 expected reason, 5/762 FP, 1,101/1,101 with source and owner. Local Ollama rerun skipped: another project's vLLM model (hermes-vllm-qwen36) holds the GPU, and loading a second 24 GB model would cut the memory headroom; `latest-llm.json` predates Release 6. The fabrication test needs a hosted Anthropic key
  - [x] R6.13d (added Nov 5): generic fixes for the failure kinds Holdout L exposed (advance purchase "before arrival", minimum-stay breaches, non-adjacent tax wording, stay dates inside blackout windows, rating wording, bare "shuttle", approved tax phrases, holiday deadlines); Holdout L post-fix reported as development data — Holdout L post-fix 20/20, 1/54 FP; Holdout E FP 1 → 0. Vitest 902/902; Playwright 55/55
  - [x] Regenerate ablation and mutation results; report all metric changes — mutation 1,175/1,311 (R6.6; unchanged since, freshness test passes); ablation no-safety-net run 117 → 116/117 (R6.13d)
- [x] R6.14 Docs and final checks: README, write-up, technical report, feedback trace, audit report §7, demo script, overview and research pages reconciled with the twelve-set results and both frozen first runs. Review rebuilt the delegate's evidence tables (every cited test file and 14 source paths were invented), corrected four of its numbers and two older ablation figures, restored caveats it had deleted, and made the pages compute every score from the result files. Final checks (Nov 5): typecheck, lint (0 warnings), Vitest 902/902 (85 files), build with 0 warnings, Playwright 55/55, `npm audit --omit=dev` 0 vulnerabilities, `npm run eval` reproduces `latest.json` exactly (timestamps aside), Docker built and run (non-root `node`, healthy, 302 MB of content, every page 200)

**Release 6 result (Nov 5).** Every Nov 4 audit finding is fixed with tests, and the proposed features are built (HTML
checking, claim library and fallback copy, apply-all and one request per owner, valid-until and scheduled monitoring,
the audience check, co-signed overrides, the optional access code). Red-team Holdout K: 8/32 caught at its first run,
32/32 (0/100 FP) after the fixes it was written to test. Blind Holdout L: **15/20 at its first run (5/54 FP), the
generalization estimate**, then 20/20 (1/54 FP) after generic fixes. Twelve sets: 135 emails, 204/204 caught, 202/204
expected verdict, 201/204 expected reason, 5/762 FP, 1,101/1,101 with source and owner. Still open, because they need
people, a key or a free GPU: the hosted-model evaluation and fabrication test (`ANTHROPIC_API_KEY`), the human study
and voice calibration (participants), Holdout D (a teammate) and the local Ollama rerun. `main` (`5db6a1f`) has
neither Release 5 nor Release 6; merging this branch (a fast-forward, 46 commits) and pushing await the owner's decision.

## Demo-readiness pass (Nov 6, 2026)

- [x] UI check before the presentation: every page at 1440, 1280×720 and phone width (no console errors, failed requests or broken images) and the four DEMO_SCRIPT scenes end to end. Fixes: the main nav no longer clips Registry, Data sources and Evaluate (it fits on one row from 1280px and wraps below); `formatDate` accepts full ISO timestamps (the queue showed "Nov NaN, 2026"); the queue card shows a readable audience and send date; the approval banner names the reviewer and date instead of "on review"; segment labels use sentence case; matching button sizes and "days" wording on `/approved`; DEMO_SCRIPT spells out Queue → Open in Review → Approval → Approve for send. Checks: typecheck, lint, Vitest 904/904 (86 files), build with 0 warnings, Playwright 55/55; verdict snapshot 0 changes.
- [x] Phone-width overflow fixed on `/sources` (filter selects capped to the row), `/evaluate` (tab and button rows wrap; single-column card grids shrink), `/research` (interval-chart label column narrows below 470px; desktop unchanged) and `/api-docs` (single-column grids shrink; terminal block scrolls inside itself). Every page now has 0 horizontal overflow at 360 and 390 px, with no change at 1280 or 1440. Checks: typecheck, lint, build, Vitest 904/904, Playwright 55/55.

## Final pass (Nov 10, 2026, branch `improvements/final-pass`)

One pass over the whole app before the Nov 13 code freeze: baseline checks, every page at 1440, 1280×720 and phone
width, the four demo scenes end to end, the check timed stage by stage (about 15 ms of computation, 135 ms in the
browser), and both test suites run with the process clock moved forward. Planned and reviewed by Claude Fable 5.2;
code by Claude Opus 5.5 (medium) in separate worktrees. Decisions: DECISIONS.md "Final pass".

- [x] FP.1 State folders and hermetic tests. `CLAIMCHECK_RUNTIME_DIR` / `CLAIMCHECK_STUDY_DIR` move the demo state and
  the human-study data; Vitest gives each test file its own temporary folders and runs files in parallel again (64 s →
  23 s); Playwright always uses per-port temporary folders. Before this, `npm test` wiped `.runtime` and left a fake
  "Brand blind test 62.5%" result on `/evaluate`, and the browser tests wrote into `.study`.
- [x] FP.2 Sample-data clock. Every runtime "now" (checks, approvals, tickets, registry edits, monitoring, the pre-send
  gate, `/data-sources`) comes from one clock that starts at 15:00 UTC on Nov 10, 2026 when the app starts or the demo
  is reset, then runs in real time; `CLAIMCHECK_DEMO_DATE=real` restores the real calendar. Found by running the
  suites with the clock shifted: from Nov 21 the pre-send gate reported every W sample approval as expired and one
  browser test failed; from Dec 1 the Re-verify buttons Scene 3 relies on were gone. `scripts/shift-clock.cjs` reruns
  any command as if on a later day.
- [x] FP.3 Review workflow polish: Pre-flight sits directly under the draft controls (in the first screen at 1440×900;
  on phones it follows the editor); the "Request all from owners" dialog is a real dialog (Escape, backdrop click,
  focus in and back, and it is no longer trapped inside the sticky toolbar); the audience table gives the blocking
  claims the width; "Checking…" stays on through Apply all safe fixes; a failed rating shows an inline error instead
  of the error page; `/queue` explains itself when empty; `/rollout` has one run button.
- [x] FP.4 Pages and navigation polish: registry type tiles fit one row, show full labels and act as a Type filter;
  the registry filter bar is an even grid; the "Needs an owner's attention" table has fixed proportions; "every 1
  days" and "1 days" read correctly; the brand page shows each brand's additions as labelled rows and proper element
  names; evaluation test sets are pill links; the "Acting as" button shows about twice as much of the persona name;
  on phones the active nav link scrolls into view; headings wrap evenly; in-page anchors clear the sticky header; the
  404 page has its own title.
- [x] Final checks (Nov 10): typecheck, lint (0 warnings), Vitest 922/922 (89 files), build with 0 warnings,
  Playwright 59/59 today, 59/59 at +31 days and 59/59 at +200 days, Vitest 922/922 at +200 days, verdict snapshot 0
  differences against the pre-pass baseline, `npm run eval` reproduces `latest.json` exactly (timestamps aside). The
  checkout's `.runtime` and `.study` were unchanged by every run.

Not changed, and why: the extra false positives in local-LLM mode on the scripted scenes (needs the GPU model to
evaluate); `/evaluate/blind` still writes one small session file per page view (harmless, and pruning files in the
study folder automatically is not worth the risk). Merge to `main` and push await the owner's decision.

## Visual redesign (Nov 10, 2026, branch `redesign/frontend-design`)

A restyle of every page, using Anthropic's frontend-design skill (`.claude/skills/frontend-design/`). No user-visible
text, role, id, label or route changed, and nothing under `/lib` or `/data` was touched.

- [x] RD.0 The frontend-design skill added to the repo; Archivo self-hosted through `next/font/local` (`app/fonts.ts`),
  so the app still works offline.
- [x] RD.1 Design system and shell ("the official form"): white page, ruled panels and tinted wells, one blue-black
  ink and one blue accent, four type roles (`font-display`, `font-heading`, `font-label`, `font-stamp`), small radii,
  no decorative shadows; verdicts drawn as stamps; the review stepper as a progress rail; navigation, buttons, badges,
  page header and empty state restyled.
- [x] RD.2A Review workspace: the five steps, claim cards, pre-flight, send window and the approval record.
- [x] RD.2B Inbox, queue, approved, rollout, login and the error page. Tickets, submissions and approvals are set as
  records (`components/records/record.tsx`).
- [x] RD.2C Overview, why, how it works, brand, API docs and the 404 page. The overview opens with a proof sheet: a
  live check of one sample email, shown as the email with the registry's notes in its margin (`components/overview/`).
- [x] RD.2D Source registry, data sources, evaluation (results, rubric, study) and research.
- [x] RD.2E Second review round across 2B–2D, and the review flow and verdict legend as ruled columns.
- [x] Final checks (Nov 10): typecheck, lint, Vitest 922/922 (89 files), build with 0 warnings, Playwright 59/59
  today, 59/59 at +31 days and 59/59 at +200 days, Vitest 922/922 at +200 days, verdict snapshot 0 differences against
  the tree before RD.2. No sideways page scroll at 390 px on the nine pages checked in RD.2E.

## Redesign audit and fixes (Nov 11, 2026)

A functional audit and a visual audit of the redesign before the merge, then two fix passes. Decisions: DECISIONS.md
"Redesign audit". Planned and reviewed by Claude Fable 5.2; audits and code by Claude Opus 5.5 (medium).

- [x] RD.3 Audits. Functional: all checks green, verdict snapshot 0 differences against `main`, four demo scenes work;
  found one behaviour regression (the approval step showed one notice at a time) and three places where the restyle
  had flattened meaning (how-it-works legend, heatmap shades, zero counts in alarm colors). Visual: 345 screenshots;
  the printable audit record had never been restyled, the step 4 claims list was cut off without a scroll hint, three
  axe failures (dimmed text, list markup, unreachable scroll regions) and inconsistent headers, empty states and
  verdict counts between pages.
- [x] RD.4 Review workspace fixes: scroll hint on the claims list; stale state without opacity; one family of verdict
  counts; `border-control` for form fields; instant focus ring; 40 px tap targets on phones; "Review time" and
  "Send window" labels.
- [x] RD.5 Page fixes: separate approval-step notices restored, with an e2e check; printable audit record restyled;
  how-it-works boxes, heatmaps, figure colors and figure links restored; one page-header layout, one rule under it,
  redundant eyebrows removed; two empty-state treatments; 404, error and sign-in share one layout; rollout brought
  onto the system; raw palette classes replaced with tokens; prose capped at 70ch; scroll regions keyboard-reachable.
- [x] Final checks (Nov 11): typecheck, lint (0 warnings), Vitest 919/919 (88 files; three tests went with a deleted
  dead module), build with 0 warnings, Playwright 59/59 today and 59/59 at +200 days, nothing under `/lib` or `/data`
  changed, no sideways page scroll at 1440 or 390 px on 16 routes. Merged to `main`.

Note: the RD entry above said no user-visible text changed. The audit found that eyebrows were dropped and some meta
lines became labelled facts; texts the tests and the demo script read were unchanged.

## Coverage work (Nov 12–13, 2026)

What the checker does not see, and an honest measure of the result. Decisions: DECISIONS.md "Coverage work"; audit
trail: AUDIT_REPORT.md section 8. Planned and reviewed by Claude Fable 5.2; code by Claude Opus 5.5 (medium).

- [x] CW.1 Coverage display (`10c8437`): Step 4 counts and highlights sentences not examined, PASS cards state their
  scope, Step 5 shows the not-examined notice, the audit record stores the count (`lib/review/coverage.ts`,
  `e2e/coverage.spec.ts`). Verdict snapshot 0 differences.
- [x] CW.2 Holdout M pre-registered (`e5559d6`; 14 emails, 67 planted, 19 correct; red-team, not blind), wired in
  (`fceacf4`), frozen first run 27/67, 0/19 false positives (`8dc27ce`, `eval-results/first-run-m.json`).
- [x] CW.3 Holdout N pre-registered (`6aa52a3`; 12 emails, 27 planted, 90 correct; blind, Claude Opus 5.5), frozen
  first run 18/27, 6/90 false positives (`8dc27ce`, `eval-results/first-run-n.json`). Pages stop saying every set is at
  100% (`f514e15`).
- [x] CW.4 AI sentence pass in LLM mode (`f572a34`; live run `6eee69f`) and the bare-question filter (`fe35840`): the
  model may add scrutiny, never remove it.
- [x] CW.5 Unverified detail beside a passing claim; a fee stated in the sentence counts as disclosed (`6e2f15f`).
  Rules-only: M 27 → 33/67, N 18 → 21/27, N false positives 6 → 3/90 (development scores).
- [x] CW.6 Holdout O pre-registered (`2bd0bf4`; 16 emails, 45 planted, 185 correct; blind, Claude Opus 5.5, after
  CW.4–CW.5), scored once per mode with no checker change: rules 35/45, 22/185 false positives (`e16a161`,
  `eval-results/first-run-o.json`); with the local model 38/45, 30/185 (`d10f9bf`, `eval-results/first-run-o-llm.json`).
- [x] CW.7 Development scores for all fifteen sets: rules (`eval-results/latest.json`) and the local model
  `nemotron-3.5-lightning:30b` with extraction and sentence passes, 0 failed calls (`5310dd1`, `d10f9bf`,
  `eval-results/latest-llm.json`). The twelve older sets stay at 204/204 in both modes.
- [x] CW.8 Fabrication stress test on the local model (`938d6ef`), first full run (`ce9a0b3`): 180 drafts,
  618/3,407 claims not passed by the verifier, 155/180 drafts with at least one, placeholder for 9/360 missing facts.
- [x] CW.9 Real-email detection side study (not committed: third-party copyright; `/research/` gitignored in
  `e5559d6`): 24 emails, 422 sentences labelled by the reviewing model (not by a person); rules 62/118 fact sentences, sentence pass 95/118 per email.
  Quoted only in the technical report and DECISIONS.md, marked not reproducible from the repository.
- [x] CW.10 Documents and pages brought up to date (README, technical report, write-up, handoff, audit report,
  feedback trace, demo script, home, research and evaluate pages). The home page features Holdout O's frozen first run.
- [x] CW.11 Holdout O false alarms and misses analysed by mechanism; 25 general rules, 28 unit tests with invented
  sentences (`tests/verify/fresh-wording.test.ts`). Development score (rules only) on Holdout O 43/45 and 1/185 false
  positives (frozen first run 35/45, 22/185); Holdout N false positives 3 → 1/90; Holdout M 33 → 34/67; the twelve
  older sets stay 204/204 with no false positive added. Mutation score 0.8963 → 0.8964, 0 new survivors.
- [x] CW.12 Local-model rerun after the fresh-wording fixes (`64f3743`, `eval-results/latest-llm.json`, 0 failed
  calls). Development scores: Holdout O 44/45, 6/185 false positives (frozen first run 38/45, 30/185); Holdout N 24/27,
  4/90 (was 6/90); Holdout M 59/67 (was 60/67: `HM-07-m7` sits in a sentence the rules now partly cover, so the sentence
  pass no longer reads it); twelve older sets 204/204, 7/762.
- [x] CW.13 Documents refreshed with the CW.11–CW.12 numbers (README, technical report, write-up, handoff, audit report
  §8, feedback trace, demo script; research and evaluate page text). Holdout O's frozen first runs stay the only clean
  generalization result; its current scores are labelled development scores everywhere.
- [x] CW.14 Holdout P pre-registered (`9024a3d`; 18 emails in varied voices, 50 planted, 297 correct; blind, Claude
  Opus 5.5, written after CW.11–CW.12). Committed before any scoring.
- [x] CW.15 Holdout P wired into the evaluator with no checker change; frozen rules-only first run 40/50, 34/50 expected
  verdict, 38/297 false positives (`da5c881`, `eval-results/first-run-p.json`).
- [x] CW.16 Holdout P frozen model-assisted first run 43/50, 35/50 expected verdict, 66/297 false positives, 0 failed
  calls (`473b9a9`, `eval-results/first-run-p-llm.json`); local-model evaluation of all sixteen sets
  (`eval-results/latest-llm.json`).
- [x] CW.17 Documents and pages updated (README, technical report §6.8, write-up, handoff, audit report §8, feedback
  trace, demo script; home, research and evaluate page text): Holdout P's frozen first runs are the clean measurement of
  the current checker; the Holdout O fixes did not generalize; false alarms (38/297 rules, 66/297 with the model) are
  the main unsolved problem; on new copy the checker is a triage aid, not an approval gate. Holdout P stays untouched.
- [x] CW.18 Impact model page `/impact` (`lib/impact/model.ts`, `components/impact/impact-client.tsx`,
  `tests/impact/model.test.ts`, `e2e/impact.spec.ts`): review time and cost per email and per month from Holdout P's
  frozen routing counts (rules only or with the local model) and five editable assumptions, each labelled as an
  assumption. Three rows: by hand, triage, and passed claims still checked by hand. With the placeholder defaults, rules
  only: 46.9 min by hand, 12.3 min as triage, 44.3 min with passed claims re-checked; none of these is a measured time.
  No checker, data or result file changed. Vitest 1,034/1,034 (96 files), Playwright 65/65.
- [x] CW.19 Holdout Q, a development set (`3b99699`; 18 emails, 50 planted, 295 correct, ids `HR-`), wired in
  (`26788b6`); `scripts/eval-dev.ts` scores named sets only.
- [x] CW.20 Source linking in LLM mode (`26788b6`, guards tightened in `86d7b7d`): the model proposes the registry
  record behind a NO_SOURCE claim and deterministic guards decide (`lib/link/`, `lib/llm/link.ts`, `tests/link/`).
  Two value-based price rules (`86d7b7d`, `tests/verify/fee-and-charge.test.ts`). Rules-mode verdict snapshot: no change
  on any set older than Holdout Q. Vitest 1,098/1,098 (102 files).
- [x] CW.21 Development scores with the local model and linking: Holdout Q 45/50, 26/295 (no linking 45/50, 45/295);
  M 59/67, 0/19; N 24/27, 1/90; O 44/45, 3/185. Rules only, Holdout Q 39/50, 27/295 (was 33/295).
- [x] CW.22 Holdout P second run at `86d7b7d`, totals only (`eval-results/second-run-p.json`, `second-run-p-llm.json`):
  rules 40/50, 37/297 (first run 40/50, 38/297); with the model and linking 42/50, 49/297 (first run 43/50, 66/297).
  Not a first run; see DECISIONS.md "Source linking".
- [x] CW.23 Result files regenerated with Holdout Q after source linking (`31396ea`): rules, twelve older sets 204/204
  and 5/762; local model with linking, older sets 204/204 and 7/762, 0 failed model calls, 1 failed link call.
- [x] CW.24 Documents and pages updated with source linking, Holdout Q and the Holdout P second run (README, technical
  report, write-up, handoff markdown, audit report section 8, feedback trace, demo script; home, research, evaluate and
  how-it-works pages; `loadHoldoutPSecondRun` loaders; an e2e check that the research page labels the second run as not
  a first run). The frozen first runs stay Holdout P's blind result everywhere. The handoff PDF is still the Nov 6
  version.
- [x] CW.25 Pushed through `840f8a5`. Holdout P read at the owner's request to find the date-coverage cause; it is a
  development set from here on (first and second runs stay frozen).
- [x] CW.26 Stated-period date check (`bfad94f`, `tests/verify/stated-period.test.ts`): a period stated in the claim's
  own sentence replaces the wider campaign window for that claim. Rules only, development: Holdout P false alarms
  37/297 → 26/297, Holdout I 1/63 → 0/63, no caught count fell. Mutation killed 1,177 → 1,165 (12 `stay-late` mutants
  whose copy states a covered period). Vitest 1,113/1,113 (103 files).
- [x] CW.27 Holdout R pre-registered (`147bd58`; 18 emails, 51 planted, 305 correct; blind, Claude Opus 5.5), wired in
  with no checker change (`981e715`), frozen first runs (`476e1a2`): rules 43/51, 34/51 expected verdict, 30/305 false
  positives; with the local model and linking 46/51, 36/51, 35/305, 0 failed calls.
- [x] CW.28 Result files regenerated at the final checker for all eighteen sets (`eval-results/latest.json`,
  `latest-llm.json`): older sets 204/204 with 4/762 (rules) and 6/762 (model).
- [x] After Holdout R: documents and pages updated (Holdout R as the blind measurement of the final checker, Holdout P
  as a development set). Pages: home (Holdout R's frozen first run featured, Holdout P's first run kept as the earlier
  checker's, its second run and current development scores labelled), research (Holdout R in the results table, the
  first-contact chart and a "Separate first run: Blind Holdout R" block; Holdout P labelled a development set since
  Nov 14), evaluate (a Holdout R tab with totals only: per-email results and failure lists are withheld for a blind
  set; Holdout P's tab relabelled a development set), impact (now fed by Holdout R's first runs, "Measured on Holdout
  R"), how-it-works (the stated-period rule; Holdout R in the blind-holdout list). `loadHoldoutRFirstRun` and
  `loadHoldoutRLlmFirstRun` in `lib/eval/load.ts`. Documents: README, technical report (§6.10 and refreshed
  aggregates), write-up, handoff markdown (the PDF is still the Nov 6 version), audit report section 8, feedback trace,
  demo script. Tests: `e2e/impact.spec.ts` heading, a new e2e check that the research page shows Holdout R's first run
  labelled blind. Vitest 1,113/1,113 (103 files), Playwright 67/67. No checker, data or result file changed.
- [ ] Remaining on Holdout O: "The Market" outlet name (lexicon decision), a fabricated facility beside a checked
  claim, "which night is free" wording, and contradiction checks for quantity details (HP-09-m2, HP-11-m1 caught as
  CLARIFY, not ESCALATE).
- [x] Human reviewer study: out of scope by the team's decision on Nov 28 (time saved, reviewer agreement and trust are
  not measured; see "Pre-submission review" below).
- [ ] Analyse the Holdout O misses that remain with the local model (7 at the frozen run; 1 after CW.11–CW.12,
  HP-08-m2, "which night is free" wording, listed above; fixes would not change its frozen score).
- [ ] Recorded demo backup (screen recording of the four-scene path with the coverage line): the owner records it.
- [ ] False alarms on fresh copy: blind Holdout R, final checker, 30/305 rules and 35/305 with the model (13 of the 30
  are PARTIAL_COVERAGE, 15 NO_SOURCE; counted, not read). Open: prices worded "through <Month>", package prices read as
  room rates, sentences with no figures where a linked pass rests on the model's reading, an email-level note for
  campaign dates no price covers, measurement on real reviewer-labelled copy.
- [ ] Sentence pass does not read partly covered sentences (HM-07-m7)

## Voice feedback after the Nov 6 demo (Nov 14, 2026, branch `improvements/voice-feedback`)

Four points from Accenture after the demo (`FEEDBACK_TRACE.md` V1–V4). Decisions: `DECISIONS.md` "Voice feedback after
the Nov 6 demo". Planned and reviewed by Claude Fable 5.2; code by Claude Opus 5.5 (medium) except the scorer fix and
the sample emails.

- [x] VF.1 Scorer fix (`8cbc326`): a rules-mode tone scale with no cue words is not assessed and does not count; cue
  words in boilerplate, links and placeholders are ignored; W's register list no longer holds words that occur in plain
  facts. `VOICE_FLOOR` 3 → 4, advisory. Verdict snapshot: 0 differences.
- [x] VF.2 Traveler profiles (`8579e14`): optional `travelerProfile` on the campaign; `copy.profiles` in both brand
  packs; template and LLM drafter; Step 1 field. `tests/generate/traveler-profiles.test.ts` (claims, verdicts and
  email-level checks identical to the standard draft for 44 campaign and profile cases). Verdict snapshot: 0 differences.
- [x] VF.3 Floor evidence (`ae3c172`): `npm run eval:voice-separation` → `eval-results/voice-separation.json`
  (development drafts at 4.0: 236 of 257 on their own profile, 116 of 257 on the other; Holdout R, scored once: 16 of 18
  and 6 of 18). `/brand` "How the voice floor was set"; check-screen popover; README, write-up, technical report,
  handoff markdown and ADD_A_BRAND updated.
- [x] VF.4 `/voice` page (`e79cffd`): two brands on one message with the voices swapped; wording per traveler profile;
  one brand at three hotels in two regions; what may change. All results computed on load (`lib/voice/compare.ts`).
  `tests/voice/examples.test.ts`, `tests/voice/compare.test.ts`, `e2e/voice.spec.ts`; in the smoke page list and the
  accessibility sweep.
- [x] VF.5 Demo script (sponsor follow-up scene), feedback trace V1–V4, decisions, this entry. One end-to-end test
  expected a heuristic tone estimate on a draft that has no tone cue words; it now checks both cases (a draft with cue
  words shows labeled estimates; one without reads "not assessed"). Vitest 1,198/1,198 (108 files), Playwright 69/69,
  typecheck, lint and build clean; verdict snapshot against the pre-work baseline: 0 differences.
- [ ] Sponsor to confirm the 4.0 floor and that voice stays advisory.
- [ ] Human voice ratings: `eval-results/voice-human-scores.csv` still has no scores, so the scorer is unchecked against
  people.
- [ ] The floor in LLM mode: the model assesses all four tone scales; no separation run exists for it.
- [ ] Tone by hotel or region is not built (a hotel or region changes facts and rules only).
- [x] `docs/DRAFTER_PROMPT.md` was out of date (five registry source lines missing); regenerated with
  `npm run export:drafter-prompt` on Nov 14 after the full audit. The same pass corrected two stale set counts
  (README limitations, handoff page table: eighteen sets).
- [x] The handoff PDF was still the Nov 6 version (old floor, no `/voice`): regenerated from the current Markdown on Nov 18 (final audit).

## UI pass 2 (Nov 14, 2026, branch `refine/ui-pass-2`)

A refinement of every page with the frontend-design skill: the Nov 10 direction ("the official form") kept, and given
materials. Decisions: DECISIONS.md "UI pass 2: the form's materials". No user-visible words changed; nothing under
`/lib`, `/data`, `/app/actions`, `/app/api`, `/tests` or `/e2e` was touched, so no verdict can differ.

- [x] UP.1 Foundation (`ef30c02`, `b3596ed`): ink masthead, notice strip and footer; the page band with its
  guilloche pattern (`page-band`); the email sheet (`sheet`); panels and records with a shaded head and a strong
  outline; larger figures; the double-ruled large stamp; the label cut widened; review title and progress rail in the
  band; the overview hero in the band and its evaluation caveats set as readable text.
- [x] UP.2A Review workspace and rollout (`4209c65`): the checked email as a sheet, the check summary as one toolbar
  panel, claim cards, the draft tool column, sample scenarios, approval.
- [x] UP.2B Queue, inbox, approved, registry and data sources (`582dca7`).
- [x] UP.2C Evaluate, rubric, study, blind test, research and impact (`e9680c5`).
- [x] UP.2D How it works, brand, voice, why, API docs, sign-in, 404 and error (`de62c72`).
- [x] Final checks (Nov 14): typecheck and lint clean, Vitest 1,198/1,198 (108 files), build clean, Playwright 69/69
  (the accessibility sweep included). Every route loaded at 1440 and 390 px with no console error and no sideways
  scroll. The first Playwright run on the foundation was 68/69: the page band had made the data-sources pack preview
  open under the masthead; fixed in `b3596ed`.
- [x] Merged to `main` and pushed (Nov 15, merge fa6da92; tree identical to the checked commit 4a6cb13).
- [ ] The printable audit record was not restyled in this pass, and the error page was read, not seen.

## Back-end audit (Nov 15, 2026, branch `improvements/audit-nov15`)

A full audit of the back end at the owner's request: two read-only reviews (checker core; model calls, scoring,
workflow, API and access), every finding reproduced by a probe with invented text, then fixes. Planned and reviewed by
Claude Fable 5.2; audits and code by Claude Opus 5.5 (high). Findings: `AUDIT_REPORT.md` section 9. Decisions:
`DECISIONS.md` "Back-end audit (Nov 15, 2026)". Holdout R was not read; its changed rows were counted only.

- [x] BA.1 Audit of the checker core: 16 findings (C1 to C16), 7 simplifications.
- [x] BA.2 Audit of model calls, scoring, workflow, API and access: 15 findings (B1 to B15), 5 simplifications.
- [x] BA.3 Batch A1 (`c17673c`): access, approval integrity and model-call fixes (B1, B3, B4, B6, B7, B8, B10, B11, B13,
  B14, part of B15). Verdict snapshot: 0 differences.
- [x] BA.4 Batch A2 (`46b6385`): checker speed (20,000 characters of dense copy 40.6 s to 9.2 s; 5 KB 1.6 s to
  0.76 s), send-window deadlines (C10), invisible characters (C6), duplicate and dead code, `/voice` computed once per
  process. `checkEmail` output identical on all 254 corpus emails and scenarios.
- [x] Checks on this branch: typecheck and lint clean, Vitest 1,257/1,257 (119 files), build clean, Playwright 69/69.
- [x] Merged to `main` on Nov 16 at the owner's decision ("pick your recommended set for each decision and close
  everything").
- [x] BA.5 Checker fixes adopted on branch `improvements/audit-nov15-close`, one commit per finding, tests with
  invented sentences written first (`tests/verify/audit-nov15/`, `tests/link/audit-nov15-*`,
  `tests/llm/audit-nov15-*`): C5, C12, C1, C13 (two commits), C14, C15, C4, C3, C11 in the rules; C7, C8 (link half),
  B2, B5 in model mode. **C2 was not adopted**: it is the only fix that changes a Holdout R row (1, counted, not read),
  and leaving it out keeps R's frozen first runs the result of the final checker with no re-run. Its commit stays on
  `improvements/audit-nov15-checker-fixes` (`f0bc10d`).
- [x] BA.6 Three more findings closed: B9 (`6deec37`, voice mechanics measure the body minus the boilerplate tone
  already skips, not minus its last three lines; `voice-separation.json` regenerated, floor unchanged at 4.0), C16
  (`8c16ff0`, a date-gap explanation also says when the value differs from the record; no verdict changes), B12
  (`b1f03ea`, the canonical text of an HTML email carries a fingerprint of each image source, so a swapped image no
  longer matches the approval). Verdict snapshot after each: 0 differences, 0 Holdout R rows.
- [x] BA.7 Results regenerated at the final checker (`ca50666`). Rules: Holdout M 34/67 to 35/67 caught, Holdout Q
  33/50 to 34/50 expected verdict and 32/50 to 33/50 expected reason, two more passing date claims (original corpus,
  Holdout A); every other count unchanged; Holdout R unchanged at 43/51 and 30/305. Local model rerun on Nov 16
  (`nemotron-3.5-lightning:30b`, 0 failed model calls, 0 failed link calls): caught counts unchanged in every set;
  Holdout R unchanged at 46/51, 36/51 expected verdict and 35/305; Holdout M expected verdict 33/67 to 32/67, Holdout
  P false alarms 38/297 to 39/297, Holdout Q expected verdict 34/50 to 35/50. A rerun asks the model again, so these
  one-claim moves mix the fixes with run-to-run variation. Ablation and mutation results rerun: unchanged. README,
  `docs/TECHNICAL_REPORT.md`, `docs/PROJECT_WRITEUP.md` and the architecture handoff updated to the new figures.
- [x] BA.8 UI declutter (`57d4c5b`), from the read-only UI review of Nov 15 (`03-ui-review.md`, kept with the audit
  reports). `/evaluate` opens on Holdout R, with development sets and per-email rows behind disclosures and the human
  study block cut to one line; the Holdout story is told once, on `/research`; `/review` no longer shows the review
  timer (timings are still recorded; `/evaluate/study` still shows it) and states one exclusion count on Step 2;
  `/how-it-works` links to `/data-sources` for the three tables it repeated and shows owner routing as one
  control-matrix row (the SME pack keeps nine); `/data-sources` has one role prompt above the attention table, which
  also fixes a button that overflowed; `/brand`, `/rollout` and the home page lose repeated blocks. Rendered words:
  home 1,296 to 975, `/research` 4,384 to 2,592, `/how-it-works` 4,667 to 2,765, `/evaluate` first screen 1,913 to
  1,165. No number or result changed. `FEEDBACK_TRACE.md` rows F2, F7, F8, F11, F12 and one `DEMO_SCRIPT.md` aside
  updated. Code by Claude Opus 5.5 (high), reviewed by Claude Fable 5.2.
- [x] BA.9 Final checks on `improvements/audit-nov15-close` before the merge to `main` (Nov 16): typecheck and lint
  clean, Vitest 1,346/1,346 (136 files), build clean, Playwright 69/69.
- [x] BA.10 Hand edit after a check (Nov 16, branch `fix/check-on-arrival`): going back to the draft, changing the
  text and pressing **Check every claim →** showed the previous result under a stale notice until **Re-check now** was
  pressed. Arriving at the Check step from an earlier step now checks the text as it stands. Edits made on the Check
  step and a return from approval still go stale, so the F14 scene is unchanged. One browser test added, three steps
  updated; Playwright 70/70. Seen in the same probe and not changed (checker, rules mode): of 33 hand edits to the
  sample emails, 28 were flagged; the 5 not flagged were a new amenity joined to a verified one ("and private
  beach"), "Check out as late as 4 pm" as its own sentence (counted as not examined), a changed street address in
  the footer, a renamed venue ("Sky Bar" matched on "Bar"), and a renamed room type beside a verified rate.
- [x] BA.11 Regenerate gives a different draft (Nov 16, branch `feat/regenerate-varies`). Before: the template gave
  the identical email on every click, and the local model, at temperature 0, gave the same draft for the same
  campaign. Now a Regenerate click on the local model samples at temperature 0.3, and a draft the check discards goes
  back to the model with what the check refused, up to three tries; the first Generate is unchanged (temperature 0,
  one try). Measured with the default local model on four sample campaigns, six clicks each: 17 of 24 clicks returned
  a new accepted model draft, all different (9 of 24 with three blind tries), median 16 s and longest 31 s per click;
  the other clicks fall back to the template with a note. In sample-data mode the button reads **Reset to template
  draft** and says the template gives the same draft every time. Vitest 1,352/1,352 (137 files), Playwright 71/71.
- [x] BA.12 Next.js 16.4.4 → 16.4.6 with @next/env and eslint-config-next (Nov 17, branch `chore/next-16.4.6`): clears
  two moderate cache advisories the app was not exposed to. Typecheck, lint, Vitest 1,352/1,352, build, Playwright
  71/71. See `DECISIONS.md`.
- [x] BA.13 Dependency audit (Nov 17, branch `chore/audit-fixes`): vitest 5.0.5 and overrides for hono, @hono/node-server
  and typescript-eslint clear every moderate advisory; production audit 0. 16 dev-only entries remain, all through a
  picomatch ReDoS with no published fix. Typecheck, lint, Vitest 1,352/1,352, build, Playwright 71/71. See `DECISIONS.md`.
- [x] BA.14 npm 11 for this project (Nov 17, branch `chore/npm-toolchain`): npm 10 crashes on any change to vitest's
  dependency tree. `devEngines` warns on npm 10, `allowScripts` approves esbuild and unrs-resolver, CI uses npm 11.21.2.
  Checked with npm 11 from a clean install: typecheck, lint, Vitest 1,352/1,352, build, Playwright 71/71.
- [ ] Not applied from the UI review, left for the owner: collapsing the claim library and "More checks" on
  `/review`, one hotel pair on `/voice`, moving the Run evaluation button, removing the voice profile proposal tool,
  folding `/why` and `/impact` into other pages.
- [ ] Accepted limits, not fixed: the rules-only half of C8 (a verb negation beside a feature, as in "our spa does
  not take hotel guests", still passes in rules mode; a fix would change verdicts on unseen copy); C2 (above); prompt
  delimiting of email text (a prompt change, so every model-mode number would need a new run); uncapped growth of
  runtime state (rest of B15); a 20,000-character body still takes about 9 s. HTML emails with images approved before
  B12 no longer match their approval and need a fresh check.

## Final audit (Nov 18, 2026, branch `audit/final-nov18`)

One last end-to-end audit at the owner's request, before the Dec 11 presentation: every check, every page, the four
demo scenes, the presentation date, exports, dependencies, documents, and the business goals against the build.
Findings: `AUDIT_REPORT.md` section 10. Decisions: `DECISIONS.md` "Final audit (Nov 18, 2026)". Planned, implemented
and reviewed by Claude Opus 5.5 in a worktree; the demo services on ports 3000 and 3273 kept serving `main`.

- [x] FA.1 Baseline on `abf9e13`: typecheck, lint, Vitest 1,352/1,352, build, Playwright 71/71, and 71/71 with the clock
  moved to Dec 11, 10:00 Eastern; `npm run eval` reproduces `latest.json`; every route clean at 1440 and 390 px; exports
  return 200 with the blind set's rows withheld; production audit 0. Post-Nov 15 code reviewed: no finding.
- [x] FA.2 Live-edit probe (76 invented sentences in two demo emails): 45 of 51 false statements flagged before.
- [x] FA.3 Checker fixes (`35392f8`): another hotel's or brand's full name; "check out as late as"; awards, star ratings
  and comparisons with any other hotel; a bare deadline past the campaign's window. Probe after: 49 of 51. Verdict
  snapshot: 2 new passing claims on development set Holdout P, 0 Holdout R rows. `latest.json` and `latest-llm.json`
  regenerated (cache replay, 0 failed calls); only Holdout P's development row moves. Ablation and mutation unchanged.
- [x] FA.4 Targets scorecard on the overview: the five committed targets, each with its evidence and an honest status
  (`lib/eval/targets.ts`, `components/overview/targets-scorecard.tsx`, `tests/eval/targets.test.ts`, `e2e/targets.spec.ts`).
- [x] FA.5 `/evaluate`: the first-use tile names the four October sets it pools.
- [x] FA.6 Documents: README (pages table, P row, limitations, Next version), technical report, write-up, handoff
  Markdown and PDF (regenerated, 16 pages), demo script (a Q&A section for typed-in claims; the targets as an evidence
  point), feedback trace (A1–A3), `CLAUDE.md` npm note, audit report section 10, decisions.
- [x] FA.7 Docker: the Dockerfile still installed with npm 10 and started through `npx`; now npm 11.21.2 in the build
  stage (as CI) and Next started directly. Built, run healthy as `node`, every probed page 200 (307 MB).
- [x] FA.8 Final checks (Nov 18): typecheck and lint clean, Vitest 1,377/1,377 (139 files), build clean, Playwright 72/72
  today and 72/72 with the clock at Dec 11, 10:00 Eastern; every route at 1440 and 390 px with 0 console errors, 0
  failed requests and no sideways scroll; `npm run eval` reproduces the regenerated `latest.json`.
- [ ] Merge `audit/final-nov18` into `main` and push: the owner's decision. After a merge, rebuild `main` and restart
  the two demo services (see `DEMO_SCRIPT.md` "Before the meeting").
- [ ] Left as is (documented): a new facility joined to a verified one ("and private beach"); a bare brand short name;
  C2; the Anthropic SDK 1.x upgrade; the Nov 16 UI review items left for the owner.


## Drafter brief for the local model (Nov 20)

- [x] DB.1 Regenerate in local LLM mode fell back to the template on 11 of 19 sample campaigns (3 discarded drafts each).
  The drafter brief now carries a note per source, from the same data the verifier reads: the fee-inclusive total
  for a nightly rate, "leave it out or name the tier" for a tier-limited perk the audience isn't guaranteed, "leave it
  out" for a source valid for only part of the campaign dates; the process says to use only the campaign's dates; the
  Do not list names absolute words and label lines; non-breaking hyphens in a model draft become plain ones. Live run
  (nemotron-3.5-lightning:30b): Regenerate accepted 19/19 (was 11/19), first Generate 9/19 (was 5/19). Verifier
  unchanged; 0 corpus verdict differences; Vitest 1,377/1,377; build clean; `docs/DRAFTER_PROMPT.md` regenerated.

## Clean run per visit (Nov 21)

- [x] CR.1 A new visit to Review no longer restores last run's draft: Step 1, empty draft, and a **Resume last review**
  offer; hand-offs (owner inbox re-check, Rollout, Approved, links out of the workspace) still continue the review.
  Typecheck and lint clean, Vitest 1,377/1,377, build clean, Playwright 73/73 (one new test). UI only, no verdict change.
- [x] CR.2 (Nov 22) Seven more carry-overs found in a sweep and fixed: a co-sign request locked approval in later runs;
  "Approved for send" survived an edit; the applied-fixes summary, the submission banner and the LLM fallback note
  carried into the next run; Step 2 and Step 4 were stale after an owner's approval; study answers were keyed by
  participant code. Six new Playwright tests (all six fail on the previous build); the LLM note checked by hand with an
  unreachable model. Typecheck and lint clean, Vitest 1,377/1,377, build clean, Playwright 79/79.

## UI pass 3 (Nov 22)

- [x] UP.1 Third frontend-design pass (skill already in `.claude/skills`, identical to upstream): decorative arrows off
  29 buttons and links, "(s)" plurals replaced by `plural()`, solid selected state on the Step 3 switch, Rollout badges
  and eyebrow removed, queue and Rollout copy in plain words, overview figure notes one fact per line, phone-width
  caret fix. Typecheck and lint clean, Vitest 1,377/1,377, build clean, Playwright 79/79. No verdict change.

## Review follow-ups (Nov 28)

- [x] RF.1 Outside review (Gemini) checked line by line; every concrete bug it named was real and is fixed. Lint ignores
  the untracked `.local-artifacts/` (lint failed locally only); /how-it-works cites row 17 for an approved rate (was row
  15, the placeholder row), roadmap phases are `<h3>`, and the production list names the monitor's real triggers;
  /research's send-window definition includes the freshness and stated-deadline breakpoints `send-window.ts` already
  evaluates; one Paste HTML button on Step 3 (the duplicate on the left card is now a pointer to it); /api-docs and the
  OpenAPI document list `POST /api/v1/monitor/run`, say it is the one endpoint that writes, and describe the optional
  key, access code and rate limit instead of "no authentication"; the printable audit embeds the self-hosted Archivo
  (data: URIs, `font-src data:` already allowed) so its type survives printing on machines without the font; the last
  "(s)" plurals use `plural()`.
- [x] RF.2 Overview: the evaluation section leads with the five-target scorecard ("Where the evidence stands"); the
  development score no longer carries a ✓ beside the blind result, and appears once as a labelled comparison with
  Holdout R's false alarms in the scope note.
- [x] RF.3 Masthead live counts (`lib/review/nav-counts.ts`, `GET /api/nav-counts`): Queue (pending plus co-signs for a
  reviewer, returned for the submitting marketer), Owner inbox (open tickets plus open alerts), Approved (emails whose
  re-check drifted, amber). Server counts on first paint, refreshed on navigation and window focus. 4 new unit tests.
- Not taken from the review, on purpose: new pages (lifecycle simulator, live sandbox, third-brand explorer) two weeks
  before the presentation; any triage or verifier change (would alter LLM-mode verdicts on Holdout R, the blind
  result); and its Holdout R false-alarm breakdown (R failures are not read).
- Checks: typecheck and lint clean, Vitest 1,381/1,381 (140 files), build clean, Playwright 79/79; verdict snapshot 0
  claim-level differences. Screenshots checked at 1440 and 390 px.
- [x] RF.4 (Nov 28, second review of RF.1–RF.3) `/api-docs` listed `monitor/run` as GET (it is POST; the OpenAPI
  document was right); a reviewer's own co-sign request no longer counts toward their Queue badge (nobody co-signs their
  own); badges refresh after Review-workspace actions that don't reload the page (`refreshNavCounts()` in
  `lib/nav-refresh.ts`: owner requests, approve, submit, resubmit, return); the More menu no longer calls the API
  dry-run only. Ollama calls send `keep_alive` (`CLAIMCHECK_OLLAMA_KEEP_ALIVE`, default 60m; Ollama unloads after 5 min
  by default, so the first call after a pause reloaded ~25 GB); not part of the replay-cache key, no output change;
  DEMO_SCRIPT has a warm-up step. The LLM pill reads **Local LLM** on an Ollama instance, with the model in its tooltip
  (and on very wide screens). Not taken: an Ollama status popover and warm-up button (new route and live failure
  surface before the presentation), and a "zero external data egress" claim (not yet traced). 2 new unit tests.

## Pre-submission review and human study out of scope (Nov 28)

- [x] PS.1 Review of `main` (`0f274ea`) before submission: lint, typecheck, Vitest 1,383/1,383, build, Playwright 79/79
  (also with the clock at Dec 11, 2026 and Feb 15, 2027), `npm run eval` reproduces `latest.json` (timestamps only;
  Holdout R compared without reading its rows), `npm audit` 0, a fresh clone installs with npm 10 and passes the unit
  tests, every page 200 at 1440 and 390 px with no console errors. Findings: the human study still read as "on hold"
  across the app and documents; `/evaluate`'s headline badge contradicted the overview; drift in the write-up.
- [x] PS.2 Human reviewer study out of scope (owner's decision): the three targets that need people read "Out of scope";
  the study pages, `/api/study`, the study and blind-test actions, components, `lib/eval` modules and tests, Review's
  study mode, the usefulness survey after approval, `CLAIMCHECK_STUDY_DIR`, `nameMasks` and `docs/HUMAN_STUDY.md` are
  removed; the runtime state drops review sessions, ratings and blind tests (an older state file still loads, with a
  unit test); the voice rubric stays, linked from `/brand`; the roadmap's human-agreement gate is worded as a production
  proposal. Documents: README, demo script, write-up, technical report, handoff Markdown and PDF (regenerated, 15
  pages), audit report section 11, feedback trace, decisions.
- [x] PS.3 `/evaluate` judges its headline catch rate by the 95% interval (`catchRateStatus`, the overview's rule):
  Holdout R reads "Not shown to be met" in both modes. Unit and browser tests added.
- [x] PS.4 Polish: write-up §2.1 and §11 match the app, demo script heading, `docs/MCP.md` placeholder path, unused
  `ReviewTimer` removed.
- Checks on branch `chore/exclude-human-study`: typecheck and lint clean, Vitest 1,365/1,365 (138 files), build clean,
  Playwright 77/77; verdict snapshot 0 claim-level differences; the removed routes return 404 and `/evaluate/rubric` 200;
  changed screens checked at 1440 and 390 px with no console errors.
- [ ] Merge `chore/exclude-human-study` into `main` and push: the owner's decision. After a merge, rebuild before any
  demo service is started.

## Final-demo polish (Nov 30)

Branch `polish/final-demo`, on top of `chore/exclude-human-study` (so merging it brings both). Measured first: every
page renders in under 60 ms warm on a production build and the heaviest is 81 KB gzipped; the slowness was waiting
with nothing on screen. See DECISIONS "Final-demo polish".

- [x] FD.1 Review run token: a slow answer from an earlier run (model draft, check, scope, apply-all, approval,
  submission, return, ticket) no longer lands after Start over, a new scenario or Resume; a generated draft for a
  campaign changed meanwhile is dropped. Draft step locked while generating (it used to let the check run on the old
  draft and then mark it stale). New browser test (`run-carryover.spec.ts`).
- [x] FD.2 Rough edges: picking a scenario scrolls to the top of Step 2 (it opened scrolled down); Step 5 wording for a
  single item; no green tick for an empty audit trail on `/approved`; Step 1 on a phone keeps the three dates together.
- [x] FD.3 Speed and feedback: progress rule under the masthead for loads over 120 ms; the clicked masthead link takes
  the underline at once; the Review code is fetched when the browser is idle and its loading shell is the real band,
  title and step rail; Step 2 and Step 4 waits keep the page's layout (the sources panel; the email sheet read under a
  moving rule); running buttons show a turning mark (`Button busy`).
- [x] FD.4 Motion that answers an action: verdict stamps land in turn and highlights ink in when results arrive; step
  panels slide from the direction of travel; one chevron for every native disclosure, sections unfold; masthead menus
  drop in; pressed buttons sink a pixel. Off under reduced motion. No verifier, extraction, data or result-file change.

## Final check before the demo (Dec 3)

Branch `polish/final-check`, from `main`. The demo script was walked scene by scene in a real browser on a production
build (1440×900 and 1280×720), with the optional extensions, the typed-claim examples and every page at four widths.
Every "Expected" figure in `DEMO_SCRIPT.md` was right in sample-data mode. Seven rough edges found and fixed; see
DECISIONS "Final check before the demo". No verifier, extraction or registry-value change.

- [x] FC.1 Request clarification / Escalate: the form opens under the buttons, scrolled into view with the message
  focused (it opened below the card's evidence, outside the claims list's scroll window, so the click seemed to do
  nothing). After sending, the card says who it went to, the ticket id, and links to the owner inbox.
- [x] FC.2 Step 5 after a marketer's submit shows "Submitted for brand review" (it showed the red separation-of-duties
  line, which read as an error). A stale check no longer shows the green "All N claims pass" beside the lock.
- [x] FC.3 Claims list starts at its first card after a fix, a re-check or a tab change (it kept the old scroll
  offset, cutting the first card off).
- [x] FC.4 Reset demo signs the presenter back in as the default persona, so a rehearsal that ended as an owner or
  reviewer doesn't change the next run's role prompts.
- [x] FC.5 A draft source its owner approved is no longer titled "(pending)" on the passing claim, in the inbox
  resolution, the registry or the activity log.
- [x] FC.6 `/queue`: co-signing or rejecting an override says what happened (and links to `/approved`); the request
  used to vanish from the list with no word.
- Checks: typecheck and lint clean, Vitest 1,366/1,366 (138 files), build clean, Playwright 79/79; verdict snapshot
  0 claim-level differences; each fix measured and looked at in the browser at both viewports, no console errors.
  Local-model mode was not exercised in this pass (the Ollama service was stopped).
- [ ] Merge `polish/final-check` into `main` and push: the owner's decision. After a merge, rebuild before any demo
  service is started.

## Lean final demo (Dec 7, 2026)

- [x] LD.1 The app trimmed to what the live demo uses, since the final deck already carries the rest. Overview keeps
  only the headline, the checked sample email and **Start a review** (Situation → Complication → Question, review flow,
  verdict key, registry counts and the five-target scorecard removed; they are slides 4, 10, 11 and 15). The masthead
  keeps Overview, Review, Queue, Owner inbox, Approved and Registry; **More** keeps Rollout check, Same facts different
  voice, Evaluate and Data sources. How it works, Brand voice, Why it matters, Impact, Research notes and Integration API
  leave the menu but still open by URL. Unused `flow-steps`, `verdict-legend` and `targets-scorecard` components and the
  overview scorecard e2e test removed; `lib/eval/targets.ts` stays for `/evaluate` and its unit test. DEMO_SCRIPT's
  close now returns to the deck.
- [x] LD.2 Final demo in local-model mode. The four scenes were checked with `nemotron-3.5-lightning:30b` (three runs,
  identical): same results as rules only except Scene 1, where the AI reading adds the preheader as a fourth ESCALATE
  that clears with the Gold Elite segment; Scene 2's fix re-checks to 11 PASS; the first AI draft for the Step 1
  defaults is the same each time and checks 12/12 PASS (a sampled Regenerate can pick up one CLARIFY). DEMO_SCRIPT
  rewritten for this mode (expected counts, coverage wording, timing, optional AI-draft opener, fallback to a
  rules-only backup on port 3001) and its links to pages that left the menu fixed.
- [x] LD.3 One-run demo: DEMO_SCRIPT's main path is now a single W Riverton email in local-model mode (AI draft →
  12 PASS → paste-in block → 4 ESCALATE + 2 CLARIFY → owner answers in the inbox → Apply all safe fixes + two Remove
  sentence → 16 PASS → reviewer approval → monitoring alerts and registry drift). Walked through in a browser twice
  from a clean reset, identical at every step; the four scripted scenes stay as the backup.
- [x] LD.4 The live run's marketer edit is a button: after a check of a generated draft (no scenario), the Check
  step offers **Simulate the edit** with the hotel's prepared lines (`data/live-edits.ts`, anchors for the local
  model's draft and the template draft), once per run. Browser-verified: local model twice (identical to the pasted
  version at every step) and rules only once; unit test `tests/review/live-edits.test.ts`.
- [x] LD.5 Independent audit of LD.1–LD.4 (Opus 5.5 high): no code bugs, 1369/1369 unit, 79/79 Playwright, 0 verdict
  changes vs b0619c2. Doc fixes applied: DEMO_SCRIPT's rules-only backup numbers (safe fixes (2), 19 pass, 3 alerts),
  its preamble and warm-up for the one-run, README demo line, FEEDBACK_TRACE F1/A2 and the handoff note for the removed
  Overview panels; the live-run e2e test now also checks the edit is not offered again after a fix.
- [x] LD.6 Live multi-scenario stress test (`nemotron-3.5-lightning:30b` across all 4 hotels, US & EU, managed &
  franchised, varied segments/dates/profiles) found and fixed four issues: `verifyCandidateFix` now covers the full
  replacement span and `applyAllSafeFixes` stops if a round does not reduce non-PASS claims (prevented a 5-round
  qualifier loop on contradictory tier sentences); `draftAcceptance` / `rejectionBrief` check required email elements
  and first `Generate draft` retries rejected drafts up to `REDRAFT_ATTEMPTS` (attempt 1 still temp=0; 7/8 diverse
  scenarios now produce verified, footer-compliant LLM drafts); `candidates.ts` falls through to named package offers
  when `role === "package"` and a feature-price match is empty (fixed Courtyard Airport `Park, Sleep & Fly` $199);
  `data/live-edits.ts` and `ScenarioEdit` (`before` anchor) now cover all four hotels while keeping W Riverton's
  scripted anchors first. Checks: typecheck, lint, Vitest 1373/1373, build, Playwright 79/79, verdict snapshot 0
  differences; demo services on ports 3000 and 3001 rebuilt and restarted.
