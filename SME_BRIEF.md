# SME_BRIEF.md — Changes from the Oct 29, 2026 SME interviews

> Third brief after `BUILD_BRIEF.md` (M0–M10) and `SUPPLEMENT_BRIEF.md` (audit 1–17, sponsor feedback F1–F15).
> Baseline: commit `0a0f08d` (E8c), 354 Vitest tests in 39 files, 34 Playwright tests. Verify this before starting.
> Milestones continue the E-series: **E9–E19**. Code freeze: **Friday, Nov 13, 2026**. Project wraps Nov 25.

## 0. Read first, in this order
`CLAUDE.md`, `AGENTS.md`, `docs/PROJECT_WRITEUP.md` (or the root copy), `DECISIONS.md`, `PROGRESS.md`,
`NEXT_RUN_PLAN.md`, `FEEDBACK_TRACE.md`. Then this brief. If anything here contradicts an invariant in `CLAUDE.md`,
the invariant wins: stop and say so in `DECISIONS.md` instead of working around it.

## 1. Where these items come from

Two SME interviews on Oct 29, 2026: **Samir** (Accenture, AI architecture) and **Brianna** (Accenture, loyalty and
brand strategy), plus gaps found in an end-to-end review of the write-up. Each item gets an id; map every id to files,
pages and tests in `FEEDBACK_TRACE.md`.

| Id | Source | Ask | Milestone |
|---|---|---|---|
| S1 | Samir | Score brand voice on structured dimensions, with "what to change" feedback, so it is auditable | E13 |
| S2 | Samir | Ground the voice dimensions in how marketers define voice (published frameworks), not a vibe | E13 |
| S3 | Samir | Extract a voice profile from writing samples (his "founder voice" project) | E14 |
| S4 | Samir | Draw how the AI connects to each source; a control for each connection | E18 |
| S5 | Samir | The business process that keeps sources correct and current matters more than the AI | E12, E18 |
| S6 | Samir | Prototype a connector (MCP) to a structured source | E17 (stretch) |
| S7 | Samir | Agent prompt sections: role, goal, process, authoritative sources, do-not list, what to do when unsure | E15 |
| S8 | Samir | Results change with models and data; test and tune | E16 |
| S9 | Samir | Adoption: how the workflow changes and how value is measured | E16 (study), E18 |
| S10 | Brianna | Biggest risk: promising a perk, upgrade or tier benefit to someone not eligible | E10 |
| S11 | Brianna | Do's/don'ts at Marriott master level cascading to each brand; explicit "creative latitude" zones | E13b |
| S12 | Brianna | Data lag; don't trigger until data is current | E12 |
| S13 | Brianna | Keep a human in the loop; phase review down only as results allow | E18 |
| S14 | Brianna | Tiered remediation if a wrong claim gets out (severity × tier × timing) | E19 |
| S15 | Brianna | Build for happy paths, then try to break it with weird edge cases | E9b, E16 |
| G1 | Review | `from_price_availability` is in the registry but never enforced, yet the deck cites the ASA cases | E11 |
| G2 | Review | Courtyard Airport's indoor pool is modeled as `rooftop_pool`; "rooftop pool" there likely passes | E9 |
| G3 | Review | Confirm Ambassador tier exists in `tierCovers()` and elite-benefit data | E9 |
| G4 | Review | Fabrication test runs on `claude-sonnet-4-6` while the drafter ships on `claude-sonnet-5-5` | E16 |
| G5 | Review | The problem statement says "faster" but nothing measures speed against a manual baseline | E16 |

## 2. Non-negotiables (unchanged, restated so nothing drifts)

1. Generator ≠ verifier. `lib/extract`, `lib/verify`, `lib/pipeline.ts` and any new MCP server code never import
   `lib/generate` or `lib/llm`. Extend `tests/audit/independence.test.ts` to cover new modules.
2. `lib/verify` stays deterministic. No LLM call in any verdict path.
3. Never pass by default. No source → CLARIFY / NO_SOURCE.
4. No invention. Every fix value, every voice rewrite suggestion and every drafted fact comes from an approved,
   in-scope, date-valid source or stated arithmetic. Extend `tests/audit/no-invention.test.ts`.
5. 100% provenance: every verdict has an owner and source ids or an explicit NO_SOURCE.
6. Never sends. No email-sending code or dependency.
7. Generic logic, data-driven brands: no brand id, corpus id or long corpus string in `/lib`, `/app`, `/components`.
8. **Process:** verdict snapshot (`scripts/verdict-snapshot.ts`) before and after every logic or data change; every
   changed verdict explained claim by claim in `DECISIONS.md`. Never edit a committed corpus. Commit each new held-out
   set **before** the detector it tests, run it once, record that first run as-is in `eval-results/first-runs.json`,
   and never tune against it afterwards.
9. Never fabricate numbers. Human-study results, calibration scores and LLM-mode results appear only after they are
   actually run. Docs quote numbers through `scripts/metrics-table.ts` or the committed results files.

## 3. Priorities

- **Must (by Nov 13):** E9, E9b, E10, E11, E12, E13, E16 (code and tooling; the human study itself runs Nov 16–20).
- **Should (by Nov 13 if time, else Nov 20):** E13b, E15, E18, E19, demo trim (E19b).
- **Stretch (only after everything above is green):** E14, E17.

Work milestone by milestone. One commit (or a short series) per milestone, message prefixed `E10: …`. At the end of
each milestone: `npm run lint && npm run typecheck && npm test`; run `npm run test:e2e` at least at the end of E10,
E13 and the final milestone. Update `PROGRESS.md` after each.

---

## E9 — Data fixes (G2, G3)

- Add a generic pool feature so an indoor pool is not a rooftop pool. Suggested: add `indoor_pool` to
  `data/features.ts` (synonyms: indoor pool, heated indoor pool, indoor heated pool) and keep `rooftop_pool` for
  rooftop only; move Courtyard Airport's pool to `indoor_pool`. Decide how a bare "pool" claim matches (either feature
  backs it) and record the decision.
- Confirm the Ambassador tier is in the Bonvoy tier lexicon, `tierCovers()` and the elite-bonus records (sample data:
  Ambassador bonus equals Titanium's 75% in public program terms; mark it SAMPLE with `groundedIn`). If it is missing,
  add it.
- Acceptance: snapshot diff explained; a test that "rooftop pool" at the airport hotel is no longer PASS and "indoor
  pool" there is PASS; a tier test covering Ambassador.

## E9b — Edge-case scenarios (S15)

Add a scenario group `edge` (not in the demo path) and tests that record current behavior, fixing only genuine bugs:
1. Stay window spanning two rate months (e.g. Nov 28 – Dec 3) quoting the November rate.
2. One email naming two hotels (W Riverton and Courtyard Downtown).
3. A W email that mentions a Courtyard-only feature or term (cross-brand).
4. Send date exactly on a publish-window start and end (inclusive bounds). Document the assumption that all dates are
   property-local calendar dates.
5. A perk claimed for Ambassador members only.
Record what each does in `DECISIONS.md`. If a result is arguably correct but surprising (e.g. PARTIAL_COVERAGE across
two monthly rate sources), say so rather than changing it.

## E10 — Audience eligibility check (S10) — the headline addition

**Pre-register first.** Write **Holdout E** (`HE-\d{2}`, extend the id regex and corpus loader): 8 emails, about 12
planted mistakes of the new type "perk promised to an ineligible audience" plus some correct claims, mixed brands, at
least 2 controls where a tier qualifier or the audience makes the perk eligible. Commit it, run the current system
once, record the first run, then build.

Design:
- **Campaign schema:** add optional `audienceSegment: { kind: "all_guests" | "members" | "min_tier", minTier?: Tier }`
  (refine: `minTier` required iff `kind = "min_tier"`). Keep the free-text `audience` label for display.
  When `audienceSegment` is absent (all existing corpora and old API callers), the eligibility check is **not applied**
  and the check list shows `audience_eligibility: na — "audience segment not set"`. This keeps committed corpora
  unchanged; log the decision. The review UI (Step 1) and every demo scenario must set it explicitly; the API accepts
  it and documents it in OpenAPI.
- **Rule:** a claim backed (otherwise PASS) by a loyalty source that is tier-gated (`tier` set) or member-only
  (`member_discount`, member benefits, enterprise campaign perks for members) is eligible iff
  (a) the claim's sentence states a tier qualifier that `tierCovers` the source tier (existing tier pickup), or
  (b) the audience segment guarantees eligibility: `min_tier` with `tierCovers(minTier, sourceTier)`, or `members`/
  `min_tier` for member-only perks.
  Otherwise flag `AUDIENCE_NOT_ELIGIBLE`.
- **Decision table:** new row → **ESCALATE / AUDIENCE_NOT_ELIGIBLE**, placed after EXCEPTION_ACTIVE and before
  CONTRADICTS_SOURCE (propose this; if you find a reason it should sit elsewhere, stop and write it up). Update
  `ReasonCode`, `decision-table.ts`, its tests (every row and precedence), the decision trace, explanations, next steps
  and severity.
- **Routing:** Marriott Bonvoy Loyalty.
- **Fix:** `replace_sentence` inserting approved qualifier copy. Add an approved field (e.g. `audienceCopy`, such as
  "for Gold Elite members and above") to the relevant loyalty sources; never synthesize qualifier wording in code.
- **Drafter:** the template drafter only includes tier-gated perks the segment is eligible for, or includes the
  approved qualifier.
- **Pre-flight, pages, API:** works everywhere the check runs (it is part of the verifier).
- **Demo scenario** `w-upgrade-wrong-audience` (core demo path): the same W email to two segments; Gold+ passes, all
  members escalates; apply fix → PASS. This is Brianna's "person A vs. person B" without personal data.
- Acceptance: Holdout E first run recorded before the detector; afterwards the full eval rerun with all sets; snapshot
  diff explained (expected: zero changes in existing corpora because their segment is unset); new unit tests; e2e test
  for the demo scenario; a11y still passes.

## E11 — Enforce the "from" price rule (G1)

**Pre-register:** add ~4 emails with "from" prices to Holdout E's sibling **Holdout F** (`HF-\d{2}`) or a separate
small set, commit, record the first run, then build.

- First run `scripts/explain.ts` on a few "from $X" claims and document current behavior.
- Rule (US and EU, from `SRC-LEG-FROM-PRICE`): a money claim with `qualifier: "from"` and role rate/package passes the
  legal check only if X equals the lowest approved, in-scope, date-valid rate (or package) for the campaign's stay
  window at that hotel, and that source covers the whole stay window. If X is below every valid rate, or no valid
  source at X covers the whole stay window → **ESCALATE / LEGAL_RULE**, routed to Legal, explanation naming the rule.
  A "from" price above the lowest valid rate is not misleading; keep normal value matching.
- At mandatory-fee hotels the existing FEE_DISCLOSURE logic still applies to the "from" price.
- Limitation to document in §14 and on `/research`: the ASA "enough rooms actually available" test needs inventory
  data the registry doesn't model.
- Acceptance: unit tests for each branch; legal rules evaluated first (US vs. EU); fix suggests the lowest valid rate
  as an all-in total where a fee applies; snapshot diff explained.

## E12 — Source freshness / data lag (S5, S12)

- Inspect `lastVerified` on sources and `refreshCadence` on inventory entries. Add a machine-readable
  `maxAgeDays` to each inventory entry, derived from its stated cadence (document the mapping; do not pick values to
  make results look good).
- Rule: if the source that would back a PASS has `sendDate − lastVerified > maxAgeDays` → **CLARIFY / STALE_SOURCE**,
  routed to that source's owner ("Re-verify this record before send"). Place it among the CLARIFY rows after
  PARTIAL_COVERAGE; justify the position in `DECISIONS.md`.
- **Send-window exactness:** the send date now also enters through `lastVerified + maxAgeDays`. Add that date (+1) as a
  breakpoint so the breakpoint evaluation stays exact; the existing day-by-day comparison test must still pass.
- Pre-send API: `sendable: false` with a plain-language blocker when a source has gone stale by the send date.
- `/data-sources` freshness view: show "stale at send" alongside lapsed/expiring.
- If adding `maxAgeDays` changes existing corpus verdicts, those changes are genuine findings: report them, don't
  tune them away.

## E13 — Voice rubric v2 (S1, S2)

Problems to fix: "Required email elements" is double-counted (it is already a hard compliance gate), and the rubric is
all mechanics, with no tone, which is what marketers mean by voice. It scores but doesn't coach.

- **Remove** required elements from the voice score (keep it in the compliance gate and the email checks).
- **Two layers:**
  - *Mechanics (deterministic, as today):* brand vocabulary, avoids off-brand phrases, sentence rhythm, exclamation
    density, talks to the reader, register.
  - *Tone (new):* the four tone dimensions from Nielsen Norman Group's "The Four Dimensions of Tone of Voice" (Kate
    Moran, 2016): funny ↔ serious, formal ↔ casual, respectful ↔ irreverent, enthusiastic ↔ matter-of-fact. Verify the
    citation and add it to `/brand` and the docs. Each brand pack gets a target position (1–5) per dimension, with a
    one-line rationale and `groundedIn` (public brand materials). W and Courtyard must differ on at least two.
- **Scoring tone:** LLM rubric when configured (structured output: position 1–5, a verbatim evidence quote located with
  `indexOf`, and one suggested rewrite of that sentence); deterministic lexical heuristic in mock mode, labeled
  "heuristic estimate". Dimension score = 5 − |position − target|, clamped.
- **Every dimension** (mechanics and tone) returns `{ score, evidence: spans[], suggestion?: string }`, shown on the
  check step as a scorecard ("Dimension 2: 3/5 — sentences average 19 words; W's ceiling is 14 — suggestion: …").
- **No invention in suggestions:** run each suggested rewrite through the extractor; if it contains any claim the
  original sentence didn't, drop the suggestion. Test it.
- Brand fidelity: voice floor unchanged (≥ 3/5 overall); voice still never overrides a failed gate. Blind-test machine
  guess keeps using the mechanics layer (deterministic) unless an LLM is configured.
- **Calibration tooling** (the human scoring itself happens Nov 16–20): `scripts/voice-calibration.ts` reads
  `eval-results/voice-human-scores.csv` (`rater,emailId,dimension,score`) and writes
  `eval-results/voice-calibration.json` with per-dimension exact agreement, within-1 agreement and quadratic-weighted
  Cohen's kappa (rater vs. rater, rater vs. tool). Commit a template CSV listing 15 chosen emails (mixed brands, from
  the main corpus and Holdout A) with empty scores. Do **not** fill in scores.
- Acceptance: updated voice tests; `/brand` explains both layers and cites the framework; e2e on the check step.

## E13b — Brand-pack hierarchy and creative zones (S11) — should

- Add an enterprise layer (`data/brand-packs/enterprise.ts`, absorbing `shared.ts`): Marriott-level do's, don'ts,
  banned phrases, retired names and required elements. Brand packs inherit and extend; a brand may add but not remove
  enterprise rules. Property overrides stay in the registry.
- Add `zones` per email element: `locked` (prices, fees, offer terms, footer: only source values or approved copy),
  `guided` (offer framing, CTA: brand copy templates), `free` (subject-line creativity, imagery choice). Use the zones
  in the LLM drafter's system prompt and show them on `/brand`.
- Third-brand test still passes with the inherited layer.

## E15 — Drafter prompt restructure (S7) — should

- Build the LLM drafter's system prompt from data in clearly headed sections: **Role, Goal, Process (numbered steps),
  Authoritative sources by content type** (generated from the content authority map and routing table), **Do not**
  (no training-data facts, no web, no invented prices/perks/links, no superlatives), **When unsure** (write
  `[NEEDS SOURCE: …]`; never guess), **Output format**.
- `scripts/export-drafter-prompt.ts` writes `docs/DRAFTER_PROMPT.md` (one brand's rendered prompt) so it can go in the
  deck. Test that every authority category appears in the prompt.

## E16 — Evaluations, the human study and the "faster" evidence (S8, S9, G4, G5)

Code and tooling now; the runs that need people or a hosted key happen when available.
1. Mock eval rerun across all sets (`npm run eval`), ablation and mutation reruns; update committed results.
2. **Hosted-model run:** if `ANTHROPIC_API_KEY` is set, run `npm run eval -- --llm` with `CLAIMCHECK_MODEL` at its
   default, and show `latest-llm.json` on `/evaluate` as its own tab (mode, model and date shown). If no key, stop at
   this step, print the exact commands, and continue with the rest.
3. **Fabrication test on the shipped model (G4):** models that reject `temperature` get a **pressure** axis instead:
   brief × pressure {neutral, "make it exciting", strong voice + missing facts} × 3 runs, on `CLAIMCHECK_MODEL`.
   Keep the temperature grid on `CLAIMCHECK_FABRICATION_MODEL` as a secondary run, clearly labeled as a different
   model. Results only after an actual run.
4. **Human study with a manual baseline (G5):**
   - Add a "manual review" condition to the human-study tools: the same email plus a printable **source packet** (the
     in-scope registry records for that campaign, as a marketer would gather them) and a timer; the reviewer marks
     problems by hand. ClaimCheck condition: the normal review flow.
   - Measures per participant and email: time to decision, planted mistakes caught, false flags, usefulness (1–5) for
     the tool condition; plus the existing blind test.
   - Counterbalance: half the participants do manual first. 4 emails per condition, drawn from sets with known planted
     mistakes.
   - **Persist study results outside Reset demo (C3):** store under `/.study/` (gitignored) with JSON/CSV export via
     `/api/study?format=json|csv`. Reset demo must not delete it.
   - `docs/HUMAN_STUDY.md`: protocol, consent line, participant instructions, analysis plan (paired comparison of time
     and catch rate, with intervals). No results until run.
5. **Holdout D guide:** do **not** write Holdout D yourself. Write `docs/HOLDOUT_D_GUIDE.md` for teammates who haven't
   read `lib/` or the lexicon (file format, id regex `HD-\d{2}`, how to annotate planted mistakes and correct claims,
   rules: commit before running). Extend the id regex and loader so their files drop in.

## E18 — Architecture, control matrix and review roadmap, in the app (S4, S5, S13) — should

- Add `connection` to each inventory entry: `mcp | api | sql | file | web | manual`, with the production analog
  (e.g. revenue management system → API; loyalty program terms → MCP connector to a content system; link repository →
  CMS API). Mark these as proposals, not facts about Marriott.
- On `/how-it-works` (and in the SME pack export), add:
  - An architecture diagram (inline SVG, accessible label): marketer → drafter (LLM, optional) → registry (via
    connector) → draft → extractor → deterministic verifier → human gate → email platform (dashed: not built, never
    sends).
  - A **control matrix** table: content type · system of record · connection · refresh cadence / maxAgeDays · owner ·
    control (approval, freshness check, drift monitor, exception register) · failure behavior (CLARIFY/ESCALATE and
    who is asked).
  - "Why the public website isn't the authority": it shows what is live today; emails are scheduled weeks ahead, and an
    approved future rate isn't published yet. The site is a cross-check for live property facts, not the source of
    truth for future send and stay dates.
  - **Review roadmap (S13):** Phase 1 a person approves every email (today); Phase 2 risk-tiered (all-PASS emails from
    approved templates are sampled, ESCALATE always goes to its owner); Phase 3 low-risk categories auto-clear with
    drift monitoring. Each phase gated on metrics computed from committed results (catch rate on fresh data, FP rate,
    human-study agreement). Legal escalation never goes away. The app itself still never sends.

## E19 — Recall list and remediation tiers (S14) — should

- When a registry change drifts approved emails (impact preview and `/approved`), add **severity** per affected claim
  from its new reason code and magnitude (price/points delta as a share of the approved value) and the email's audience
  segment.
- `data/remediation.ts` (labeled SAMPLE policy, `groundedIn` the SME interview): a matrix severity × member tier ×
  timing (before stay / during stay / after stay) → recommended response from existing recognition mechanisms
  (apology, bonus points, on-property credit, call from guest services), plus who acts (customer care, property
  staff).
- "Export recall list" (CSV) on `/approved`: affected email, claim, change, severity, segment, recommended response.
- Tests: severity mapping, matrix coverage, export format.

## E19b — Demo trim — should

- Demo path becomes four scenes: `w-upgrade-wrong-audience` (E10), `w-destination-fee`, `cy-december-rates`,
  `w-edit-after-check` (with the pre-flight). Everything else moves to "More checks" or `edge`.
- Rewrite `DEMO_SCRIPT.md` for a ~6-minute live demo with one architecture moment (the control matrix, or the MCP call
  if E17 is done). Update the Playwright smoke tests to match.

## E14 — Voice profile extraction (S3) — stretch

- `scripts/extract-voice.ts <brandId> <samples…>` (LLM required; refuses in mock mode with a clear message): from past
  emails and pasted public brand copy, propose values for the pack's voice fields and the tone-dimension targets, each
  with evidence quotes. Output is a **proposal file** for Brand Standards review (`proposals/voice-<brand>-<date>.json`
  and a readable diff against the current pack). It never writes `/data`.
- Optional `/brand` button "Draft a profile from samples" that shows the proposal and diff only.

## E17 — MCP server (S6) — stretch

- `mcp/claimcheck-server.ts` using the official `@modelcontextprotocol/sdk` (check its current API before writing),
  stdio transport, run with `npx tsx`.
- Tools (all read-only, Zod-validated, reusing `lib/api` handlers in-process): `claimcheck_scope`,
  `claimcheck_lookup_sources` (by claim type, brand, hotel and dates; returns only approved, in-scope, date-valid
  records with owners), `claimcheck_check_draft` (same result as `POST /api/v1/check`), `claimcheck_approval_status`.
- Never approves, writes state or sends. Covered by the independence and never-sends audits.
- `docs/MCP.md`: how to add it to Claude Desktop and Claude Code locally, and a demo script: "Draft a W holiday email
  using only ClaimCheck sources, then check it."
- Tests: each tool's output equals the corresponding API handler's for every scenario.

---

## 4. Docs to update at the end

- `PROJECT_WRITEUP.md` → v4: counts (sources, reason codes, scenarios, tests, sets), new sections for E9–E19,
  §12 numbers regenerated from results files, §14 limitations (from-price availability, audience segment not set on
  legacy corpora, freshness mapping is sample policy, calibration and study pending until run).
- `docs/TECHNICAL_REPORT.md`, `docs/ADD_A_BRAND.md` (enterprise layer, tone targets), `README.md`.
- `FEEDBACK_TRACE.md`: S1–S15 and G1–G5 → files, pages, tests, status.
- `DECISIONS.md`: every placement, mapping and snapshot diff decision above.
- `PROGRESS.md` and `NEXT_RUN_PLAN.md`: what's done, what's waiting on people or a key.

## 5. When to stop and ask instead of proceeding

- A change would alter decision-table precedence beyond the rows specified here.
- A held-out first run is poor and the obvious fix would be tuned to it.
- A requirement here conflicts with an invariant in `CLAUDE.md`.
- A run needs `ANTHROPIC_API_KEY` or human participants (skip that run, report it, keep going with the rest).
- Any task would require inventing data presented as real, or editing a committed corpus.

## 6. Definition of done (Nov 13 code freeze)

All Must milestones merged; lint, typecheck, Vitest and Playwright green; audits extended to new code; Holdout E (and F)
first runs recorded before their detectors; snapshot diffs explained; `/evaluate`, `/brand`, `/how-it-works` and
`/data-sources` show the new work; docs updated; a short summary at the end of `PROGRESS.md` listing what shipped, what
was cut, and the commands still to run with a key or with participants.
