# ClaimCheck — plan for the next run (written Oct 21, 2026)

> **Status refresh, Oct 30 after E9–E19:** The original C-item text below is historical planning and includes
> superseded commands and baselines. Use the table here and `SME_BRIEF.md` for current status; the SME code
> milestones are complete, while measurements needing a key or people remain open.

| Item | Current status | Next action |
|---|---|---|
| C0 Prerequisites | Partial: no `ANTHROPIC_API_KEY`; reviewers and Holdout D author not confirmed | Supply key through `.env.local`, book participants, brief a teammate with `docs/HOLDOUT_D_GUIDE.md` |
| C1 LLM-mode hardening | Partial: hosted-results tab and clean no-key refusal exist; SDK fallback negotiation and low-vs-medium effort smoke check are not evidenced | With a key, verify SDK/model behavior, then `npm run eval -- --llm` and review `eval-results/latest-llm.json` |
| C2 Fabrication | Protocol complete, no hosted result | With a key, `npm run eval:fabrication` (45 shipped-model pressure drafts + 90 separate-model temperature drafts) |
| C3 Study persistence | Done: `/.study/` survives Reset demo and `/api/study?format=json\|csv` exports deidentified records | Keep study data outside demo resets |
| C4 Human study | Pending participants | Run `/evaluate/study` with `docs/HUMAN_STUDY.md`; score the separate blind test and voice-calibration template |
| C5 Holdout D | Loader and guide done; corpus pending a teammate | Teammate commits `data/corpus/holdout-d/` before first `npm run eval`; record the first run as-is |
| C6 Generic fixes | Optional, no new round authorized or needed for the SME brief | If later evidence warrants a fix, pre-register a fresh holdout and record verdict diffs |
| C7 Screenshot polish | Existing R2 polish landed; the particular C7 checklist has not been separately closed | Review those UI items in a later presentation pass |
| C8 Ship | Pending PR/merge, Docker test, hosting/storage decision | Review and merge after the evidence and hosting choice |
| C9 Presentation | Pending rehearsal and deck refresh | Refresh numbers, rehearse the four-scene `DEMO_SCRIPT.md`, record backup |

> **Update, Oct 28 (Release 4, branch `improvements/temporal-depth-and-rigor`):** added send-window analysis,
> approved-email drift monitoring with impact previews, a hash-chained audit trail, decision traces, a dry-run
> integration API, Wilson intervals, first runs from git, an ablation study, mutation/metamorphic testing with
> pre-registered held-out wording, `/research` and `docs/TECHNICAL_REPORT.md` (see PROGRESS.md "Release 4" and
> DECISIONS.md). Corpus verdicts are unchanged. **Still open from this plan:** C1–C2 (a hosted-model key — and now also
> measuring the LLM extraction pass on the held-out mutation operators, where rules stall at 37% / 5.5%), C3–C4 (persist
> and run the human study), C5 (blind Holdout D — report its first run as-is; then `npm run eval:first-runs` needs a
> Holdout D entry), C8 (PR and merge), C9 (rehearse the updated `DEMO_SCRIPT.md`, ~11 min with optional segments).

Everything in `BUILD_BRIEF.md` and `SUPPLEMENT_BRIEF.md` is built and committed. What's left to call the project
**complete** is mostly *measuring* things that need an API key or people. A little code supports those measurements,
then come the merge and the presentation (final presentation: **Dec 11, 2026**). The checklist at the end is also in
`PROGRESS.md` (items C0–C9). Resume from the first unchecked item.

---

## 1. Where things stand (verify this first)

| Fact | Value at hand-off |
|---|---|
| Branch / HEAD | `improvements/holdout-b-fixes` @ `3380e4b`, **23 commits ahead of `main` (not merged, not pushed)** |
| Unit tests | 259 / 259 (28 files) · Playwright 22 / 22 (smoke + axe) · typecheck, lint, build clean |
| Eval (mock) | Original + v2: 60/60 caught, 1/259 FP · Holdout v2 (fresh): 15/15, 4/54 FP (one annotation error, documented) · Holdout C 14/15 |
| Source + owner | 100% on every set |
| Not measured yet | LLM mode · fabrication stress test · blind test (≥ 80%) · review time (≤ 5 min) · usefulness (≥ 4/5) · a holdout written by someone other than the extractor's author |

Re-verify the baseline before changing anything (WSL, Node 22 via nvm):

```bash
npm test && npm run typecheck && npm run lint && npm run build && npm run eval
git checkout eval-results/latest.json   # eval rewrites timestamps; restore unless results should change
npm run test:e2e                        # optional, ~1 min
```

## 2. What "complete" means

1. Every target in the committed test plan has a **measured** number (or an honest "below target" with failure
   modes), not "not run yet".
2. LLM mode is exercised end to end with a real key, and its results are shown next to mock mode.
3. At least one holdout is written **blind** by a teammate and reported as-is.
4. The branch is merged to `main` through a reviewed PR.
5. The demo is rehearsed, has a recorded backup, and the deck evidence (`FEEDBACK_TRACE.md`, `AUDIT_REPORT.md`) matches
   the final numbers.

## 3. Decisions you need to make (before or at the start of the run)

| Decision | Options | Recommendation |
|---|---|---|
| LLM model for the app | `claude-sonnet-5-5` (current default, named in BUILD_BRIEF) · `claude-opus-5-5` | Keep Sonnet 5.5 as default; run the LLM eval on both if budget allows |
| API budget | Fabrication test = 90 drafts; LLM eval ≈ 81 emails × 1 extraction call | Expect single-digit to low-tens of dollars; cap it and read `usage` from the first few calls before running the full grid |
| Human study size | Number of reviewers / sessions | ≥ 5 reviewers, each: 1 blind test (8 emails) + 2 timed reviews + rating |
| Who writes Holdout D | A teammate who hasn't read `lib/` or `data/lexicon.ts` | Toluwalase, Sphoorthi or Aahan |
| Hosting for the presentation | Localhost (current) · hosted | Localhost + recorded backup. Hosting needs a storage change (see C8) |
| Tune after Holdout D? | Report only · one generic fix round | Report the first run as-is; any fix round must be logged before/after, and needs another fresh holdout afterwards |

---

## 4. Work items, in order

### C0 — Prerequisites (you, ~15 min)
- Put `ANTHROPIC_API_KEY` in `.env.local` (gitignored; never commit it). Optionally set `CLAIMCHECK_MODEL`,
  `CLAIMCHECK_LLM_TIMEOUT_MS=60000` (Opus) and `CLAIMCHECK_FABRICATION_MODEL` (default `claude-sonnet-4-6`).
- Book reviewer sessions (C4) and brief the Holdout D author (C5); both can run while code work happens.

### C1 — LLM-mode hardening (code, ~half a day; verify with the key)
- **Refusal fallbacks.** Current Claude API guidance for `claude-opus-5-5` / `claude-sonnet-5-5`: opt into server-side
  refusal fallbacks by default (`fallbacks: "default"` with beta `server-side-fallback-2026-07-01`, on the beta
  messages endpoint; Sonnet 5.5 accepts only the `"default"` form). Add this to `structured()` in `lib/llm/client.ts`.
  Keep handling `stop_reason: "refusal"`, and record which model served the response.
  - **Before writing code:** load the claude-api skill and check the TypeScript SDK shape for `fallbacks` with
    `messages.parse` + `zodOutputFormat`. Don't guess.
- **Effort.** Claude Opus 5.5 defaults to `medium` and can't disable thinking. Keep `output_config.effort` explicit
  (currently `low`), and confirm extraction quality at `low` against `medium` on a handful of emails.
- **Smoke test every LLM path with the key:**
  - drafting — placeholders used, only registered links, an invented claim discards the draft;
  - extraction — claims merge with the rule-based ones;
  - voice rubric scoring;
  - timeout fallback.
  Log the outcomes in `DECISIONS.md`.
- **Show LLM results on `/evaluate`.** `npm run eval -- --llm` writes `eval-results/latest-llm.json`, but nothing reads
  it. Add a mock-vs-LLM comparison per set (caught, exact verdict, FP, correct claims extracted) to the evaluate page,
  then commit `latest-llm.json`. Watch two spots in particular: the Holdout C "dedicated concierge" miss (the LLM pass
  is meant to close it) and any new false positives.
- **Tests:** the loader returns null without the file; the page renders with and without it; fallback parameters are
  sent only for supported models.
- **Accept when:** all checks pass, the LLM comparison is visible, and `latest-llm.json` is committed with the model
  name in it.

### C2 — Run the fabrication stress test (~1 hour plus reading)
- Run `npm run eval:fabrication` (90 drafts). It writes `eval-results/fabrication.json`; commit it as produced.
- Add the table and an honest reading to `AUDIT_REPORT.md` §3, `README.md` and `DEMO_SCRIPT.md` (the evaluate step).
  The question it answers: does a strong brand voice or a higher temperature raise invention? Does placeholder
  compliance hold up?
- If compliance is poor, a prompt change is allowed only as a logged second run. The first run stays committed as
  the baseline.

### C3 — Persist human-study results (code, ~half a day)
- **Why:** blind-test answers, review timings and ratings live only in `/.runtime` (gitignored), and **Reset demo
  wipes them**. Study numbers would vanish before the presentation.
- **Build:**
  - an "Export study data" action that writes `eval-results/human-study.json`: blind tests, sessions and ratings, with
    reviewer names reduced to initials or roles;
  - `/evaluate` shows committed study data merged with live runtime data, labeled by origin;
  - Reset demo never touches the committed file.
- **Also decide** whether the blind test should draw from more than the main corpus + Holdout A
  (`app/evaluate/blind/page.tsx`). The newer sets are fine to include, since the test is about voice, not claims.
- **Tests:** export shape, anonymization, merge logic.

### C4 — Run the human study (people; can run alongside C1–C3)
- **Protocol:** each reviewer takes the brand blind test once (`/evaluate/blind`, a fresh seed each), does 2 timed
  reviews from the demo scenarios (timer runs from Step 4 to approval), and rates usefulness after each approval.
- Export with C3, commit, and report against the targets: blind ≥ 80%, mean review ≤ 5 min, usefulness ≥ 4/5. Report
  below-target results as-is, with reviewer comments.

### C5 — Holdout D, written blind by a teammate (~2–3 h of their time, 30 min to run)
- **Brief for the author:**
  - read `data/sources.ts`, `data/links.ts`, `data/properties.ts` and the decision table on `/how-it-works`;
  - do **not** read `lib/` or `data/lexicon.ts`;
  - write 8 emails (both brands; mix old and new error types; their own phrasing) in `data/corpus/holdout-d/`, in the
    same JSON format as `data/corpus/holdout-v2/` (`previousEmail` for edit cases).
- **Wiring:**
  - commit the corpus **before** any run;
  - add the `HD-\d{2}` id pattern to `lib/eval/corpus.ts`;
  - add `"holdout-d"` to `CorpusSet`;
  - add the set to `scripts/eval.ts`, `app/actions/eval.ts`, `lib/eval/csv.ts`, the evaluate tabs and the overview
    "fresh" tile.
- Report the first run as-is in `AUDIT_REPORT.md`, `README.md` and `DECISIONS.md`, with failure modes listed.
- The anti-overfitting guard picks the new set up automatically (`tests/helpers.ts`).

### C6 — Known failure modes (optional; generic fixes only, after C5's first run)
- **Fabricated services with no trigger words** ("each room comes with a dedicated concierge"): extend the
  unreviewed-sentence safety net generically, or rely on the LLM pass measured in C1.
- **Main-set false positive** "book by December 15": the date inherits the promotion's partial coverage. Decide
  whether date claims should only fail on their own window.
- **Holdout v2's 4 false positives** are an annotation error. Leave the corpus unedited (already documented).
- Any change must be logged before/after on every set. A set that drove a fix is no longer fresh; say so on its tab.

### C7 — UI polish (small; from the B6 screenshot review)
- The check step's sticky summary bar wraps onto two rows at 1440 px since the brand-fidelity pill was added. Make the
  voice details and the fidelity pill one control, or move the timer and mode badge.
- Stale claim cards barely look dimmed; use a clearer visual plus a "stale" badge on each card.
- The inbox activity log uses real time while SLAs use the demo clock; label it, or log demo-clock time.
- "SLA passed 0m ago" right after a simulation reads oddly; consider simulating 24 h + 1 min.
- Re-run the axe tests after any color change.

### C8 — Ship (~half a day)
- **If hosting is chosen:**
  - upgrade Next.js 16.3.6 to the current patched 16.x for the `npm audit` advisories, then re-run everything;
  - replace `/.runtime` JSON storage with something that persists on the host (serverless filesystems are read-only
    or ephemeral).
  - Otherwise keep the localhost demo.
- Test the Dockerfile if Docker Desktop's WSL integration is enabled (`docker build -t claimcheck .`).
- **PR:** push `improvements/holdout-b-fixes` and open a PR to `main`. Summarize from the `PROGRESS.md` notes,
  `AUDIT_REPORT.md` and `FEEDBACK_TRACE.md`, and link the PR. Merge after a teammate reviews it.

### C9 — Presentation readiness (Dec 11, 2026)
- Refresh every number: `npm run eval`, then `npx tsx scripts/metrics-table.ts`. Update `README.md`,
  `AUDIT_REPORT.md` §3, `DEMO_SCRIPT.md` (the evaluate step) and the deck so they all agree.
- Deck evidence:
  - `FEEDBACK_TRACE.md`: one slide or row per F1–F15;
  - `AUDIT_REPORT.md` §1 (audit) and §3 (before/after);
  - screenshots from `scripts/demo-shots.ts`, with the server running: `bash /tmp/shots.sh --flow` or
    `npx tsx scripts/demo-shots.ts <dir>`.
- Rehearse `DEMO_SCRIPT.md` twice at 1440 px. Record a backup screen capture of the full script.
- On the day: `npm run build && npm start`, then **Reset demo**, then close other tabs.

---

## 5. Order and dependencies

```
C0 ──► C1 ──► C2
  └──► C3 ──► C4 (needs people)
  └──► C5 (teammate) ──► C6 (optional)
C7 any time · C8 after C1–C6 · C9 last
```

Rough effort: code about 2 days in total (C1, C3, C5 wiring, C7, C8); people time is the long pole (C4, C5).
Start booking reviewers and the Holdout D author immediately.

## 6. Rules that still apply (from CLAUDE.md and the briefs)

- After each item: typecheck, test, build (and eval when results change), update `PROGRESS.md`, log decisions,
  commit. Never commit a broken state.
- Never fabricate numbers: anything not run shows "not run yet". Report first runs of fresh sets as-is.
- Nothing under `/lib` may reference corpus ids or quote test strings. Never hard-code a brand id in `/lib`, `/app` or
  `/components`.
- The verifier stays deterministic. The app never sends email, never suggests a value or link outside approved sources,
  and never approves text that changed after its last check.

## 7. Prompt to resume next time

> Read `CLAUDE.md`, `NEXT_RUN_PLAN.md`, `PROGRESS.md` and `DECISIONS.md`. Verify the baseline in NEXT_RUN_PLAN §1, then
> work through items C0–C9 in order, continuing from the first unchecked item in `PROGRESS.md`. Commit after each item
> and log decisions in `DECISIONS.md`. Don't ask questions unless an item needs something only I can provide (API key,
> reviewers, hosting choice); otherwise make the most reasonable decision and log it.
