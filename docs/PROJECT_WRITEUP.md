# ClaimCheck — Complete System Specification & Technical Write-Up

> Release 6 update, November 5, 2026. Historical milestone results remain dated snapshots; current counts come
> from code, data and `eval-results/*.json`. All results concern sample data in a university prototype.
> The frozen first runs for red-team Holdout K and blind Holdout L are now recorded. Hosted evaluation, human
> participants and real system connectors remain outstanding.
> **Nov 13 update:** the coverage display, the AI sentence pass, the unverified-detail rule, Holdouts M, N, O and P, a
> full local-model evaluation of all sixteen sets and the first fabrication run (local model) are described in §5.5,
> §5.6, §8, §9.9 and §12. Blind Holdout O, scored once per mode, caught 35/45 (rules) and 38/45 (local model) with
> 22/185 and 30/185 false positives. Its failures were then diagnosed and 25 general rules added (`c955d28`, `64f3743`):
> O now scores 43/45 with 1/185 (rules) and 44/45 with 3/185 (local model and linking), development scores on a set the fixes were
> written from. **Blind Holdout P**, written after those fixes and scored once per mode with no checker change, is the
> clean blind measurement of the checker as it was then: rules 40/50 (80.0%; 67.0–88.8%) with 38/297 false positives (12.8%); with
> the local model 43/50 (86.0%; 73.8–93.0%, an interval that spans the 85% target) with 66/297 (22.2%). The fixes did
> not generalize: P scored about the same as O's first run. False alarms are the main unsolved problem, and on new copy
> the checker is a triage aid, not a gate that can approve copy on its own (§12.3). The human study is on hold by the
> team's decision; no hosted model has been evaluated.
> **Nov 14 update:** source linking in LLM mode (§5.7), two value-based price rules, Holdout Q (a development set,
> never a blind result) and a second run of Holdout P (§12.3). Linking is the one stated exception to the model only
> adding scrutiny: the model proposes the registry record behind a no-source claim and deterministic guards decide.
> Holdout P's second run at `86d7b7d`, totals only, is not a first run: rules 40/50 with 37/297 false alarms; with the
> local model and linking 42/50 (84.0%; 71.5–91.7%) with 49/297 (16.5%). The intervals overlap the first run's, so
> neither the fall in false alarms nor the lost catch is established, and the frozen first runs stay Holdout P's blind
> result.
> **Later on Nov 14:** Holdout P was read to find the cause of its date false alarms, and a stated-period date check was
> added (`bfad94f`, §12.3): a period stated in the claim's own sentence replaces the wider campaign window for that
> claim. Holdout P is a development set from then on (rules now 40/50 with 26/297, development). **Blind Holdout R**
> (18 emails, 51 planted, 305 correct), written after both changes and scored once per mode with no checker change, is
> the blind measurement of the final checker: rules 43/51 (84.3%; 72.0–91.8%) with 30/305 false alarms (9.8%); with the
> local model and linking 46/51 (90.2%; 79.0–95.7%) with 35/305 (11.5%). It is a different set from Holdout P, so this
> is not a strict before and after; the 85% target is still not shown to be met, about 1 in 10 true claims on new copy
> is flagged, and the checker remains a triage aid, not an approval gate.
> **Nov 28 update:** the team took the human reviewer study out of scope. The three targets that need people (telling
> W from Courtyard, time per review, usefulness) are shown as out of scope, and the study tools (the manual-versus-tool
> study, the brand blind test and the rating after approval) were removed. Earlier notes above that call the study
> "on hold" or name human participants as outstanding are dated snapshots.

---

## 1. Project context, problem framing and core thesis

### 1.1 Academic and sponsor context
- **Project:** **ClaimCheck** — "Temporal authority checks for brand marketing emails — prototype"
- **Program:** MSIS graduate capstone, Indiana University Kelley School of Business
- **Sponsor:** Accenture (prompt: *"Whose Voice is it Anyway? Safeguarding Brand Identity & IP in AI"*)
- **Target enterprise:** Marriott International
- **Team:** Aahan Bajaj, Toluwalase Iyelolu, Sphoorthi Malladad, Aashish Solipuram (technical lead)
- **Final presentation:** Dec 11, 2026
- **Data policy:** every record is sample data modeled on public information (role names only, fictional hotels,
  reserved `.example` domains, text wordmarks only). ClaimCheck never sends email.

### 1.2 Situation → Complication → Question (SCQ, `data/scq.ts`)
- **Situation:** Marriott runs a multi-brand portfolio where roughly 66% of rooms are franchised and 32% managed (2025
  Form 10-K). At franchised hotels, promotional emails are often written by the owner's staff, and Marriott must
  approve local marketing before it goes out. Marriott wants an enterprise-wide AI capability, starting with W Hotels
  and Courtyard by Marriott, that helps property marketers get approved promotional email out faster.
- **Complication:**
  1. Companies are accountable for what their channels say:
     - *Moffatt v. Air Canada* (2024 BCCRT 149): the tribunal held Air Canada liable for its chatbot's wrong fare advice.
     - UK ASA rulings against hotel "from" price ads (Hilton, Accor, Travelodge) whose advertised rates applied to too
       few rooms or dates.
     - Marriott's 2023 Pennsylvania settlement ($225,000) over resort-fee disclosure.
     - US FTC Rule on Unfair or Deceptive Fees (16 CFR Part 464, effective May 12, 2025): lodging ads that show a price
       must show the total including mandatory fees.
     - Also modeled: US CAN-SPAM, EU ePrivacy Directive 2002/58/EC Art. 13, EU UCPD 2005/29/EC, FTC Green Guides
       (16 CFR 260), EU Directive 2024/825 (empowering consumers for the green transition).
  2. Ungrounded generative AI invents facts, and an upbeat brand voice encourages "people-pleasing" invention.
  3. The tool must be fast and trusted enough that marketers adopt it.
- **Question (problem statement):** *How do we help property marketers get approved content out faster, while showing
  who backs each claim and whether it is still current before anything is sent?*
- `data/scq.ts` also holds the SME agenda (10 open questions for a data-governance expert), which the SME briefing pack
  and `/data-sources` reuse.

### 1.3 Core thesis: temporal authority
Making AI *sound* like a brand is easy. The hard part is verifying that **every factual claim** (price, fee, offer,
loyalty perk, hotel fact, brand term, restricted phrase, link) is backed by a source that is simultaneously:
1. **Approved** (`status = approved`, not `draft` or `retired`),
2. **In scope** for the campaign's brand, property and region (US or EU),
3. **Opted in**, if the source belongs to an enterprise campaign,
4. **Valid on all three dates** (inclusive):
   - send date ∈ source publish window,
   - campaign booking window ⊆ source booking window,
   - campaign stay window ⊆ source stay window.
   - Since Nov 14 (`bfad94f`), when the claim's own sentence states a narrower period (a named month, "this month", a
     stated booking deadline or stay end), the campaign windows are first narrowed to that period for that claim, never
     widened, and the stated period is still checked against the source.

Formally, for campaign c = (b, p, r, d, W_book, W_stay) with d ≤ end(W_book(c)):

> authoritative(s, c) ⇔ status(s) = approved ∧ b ∈ B(s) ∧ p ∈ P(s) ∧ r ∈ R(s) ∧ optedIn(p, campaign(s)) ∧
> d ∈ W_pub(s) ∧ W_book(c) ⊆ W_book(s) ∧ W_stay(c) ⊆ W_stay(s)

Empty scope arrays mean "applies to all"; an absent booking or stay window means "not date-bound" (coverage `unbound`);
`optedIn` is vacuously true for a source without an `enterpriseCampaignId`.

### 1.4 Non-negotiable principles
1. **Generator ≠ verifier (defense in depth).** The drafter may tag sources; the verifier ignores the tags, re-extracts
   claims from the final text and verifies them from scratch. `lib/extract`, `lib/verify` and `lib/pipeline.ts` may not
   import `lib/generate` or `lib/llm` (enforced by `tests/audit/independence.test.ts`).
2. **Deterministic verification.** `lib/verify` never calls an LLM. An optional LLM may help with drafting, an extra
   extraction pass (quotes must appear verbatim) and voice scoring, but every claim is judged by the same pure decision
   table.
3. **Never pass by default.** No flag → CLARIFY / NO_SOURCE.
4. **No invention.** Fixes use only values, copy or URLs from approved, in-scope, date-valid sources, or arithmetic the
   fix states (rate or package + mandatory fee × nights) (`tests/audit/no-invention.test.ts`). When a fact is missing,
   the drafter writes `[NEEDS SOURCE: …]`.
5. **100% provenance.** Every verdict has an owner (routed by content type and operating model) and either resolvable
   source ids or an explicit NO_SOURCE / UNRESOLVED_PLACEHOLDER (`tests/audit/provenance.test.ts`).
6. **Human gate; never sends.** No email-sending code or dependency (`tests/audit/never-sends.test.ts` scans for
   nodemailer, SES, SendGrid, SMTP and similar). Approval is blocked while any claim is CLARIFY/ESCALATE or any required
   email element is missing, unless overridden with a logged justification of at least 20 characters
   (`MIN_JUSTIFICATION` in `lib/review/gate.ts`), and it is locked to the SHA-256 of the exact checked text.
7. **Authority over time.** Exact send-window analysis, drift monitoring of approved emails until send, impact previews
   before registry edits, a hash-chained audit trail and a dry-run pre-send API.
8. **Generic logic, data-driven brands.** No file under `/lib` may name a corpus email or quote a long test string; no
   logic file may name a corpus id; no file under `/lib`, `/app` or `/components` may hard-code a brand id (§12.7).

---

## 2. Tech stack, scripts and repository structure

### 2.1 Stack (versions from `package.json`)
- **Runtime:** Next.js 16.4.6 (App Router, Server Actions, Route Handlers), React 19.2.8 / React DOM 19.2.8,
  TypeScript 5.9.3 (strict), Node ≥ 20 (`engines`; developed on Node 22 via nvm in WSL).
- **Styling:** Tailwind CSS 4.3.3 via `@tailwindcss/postcss` 4.3.3; the Archivo variable font (SIL OFL 1.1) is
  self-hosted from `app/fonts/` through `next/font/local`, with the system stack as fallback (`--font-sans` in
  `app/globals.css`), so it works offline. `next.config.ts` sets the security headers (Content-Security-Policy,
  `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`,
  HSTS when `CLAIMCHECK_HSTS=1`) and turns off `X-Powered-By`.
- **Validation:** Zod 4.6.7, also used through `z.toJSONSchema()` for the OpenAPI 3.1 document and Ollama structured
  output.
- **Optional LLM:**
  - Anthropic SDK 0.129.0 — `messages.parse` + `zodOutputFormat`, `output_config.effort: "low"`, one retry.
  - Ollama — `/api/generate` with a JSON-schema `format`, `think: false`, 120 s timeout, a fenced-JSON fallback parse.
- **Dev tooling:** Vitest 5.0.5 (`vitest.config.mts`: Node environment, `@` alias to the repo root, includes
  `tests/**/*.test.ts` and `lib/**/*.test.ts`); Playwright `^1.63.0` + `@axe-core/playwright` `^4.13.0`; tsx 4.23.15
  for CLIs; ESLint 9.39.5 + `eslint-config-next` 16.4.6; `@next/env` 16.4.6 (loads `.env.local` in scripts);
  `@types/node` 22.20.5, `@types/react` 19.2.18, `@types/react-dom` 19.2.7.
- **Tests:** run `npm test` and `npm run test:e2e` for current counts. Each Vitest file gets its own temporary runtime
  folder (`tests/setup-runtime.ts`), so files run in parallel and never touch the checkout's `/.runtime`. Playwright
  uses one Chromium worker at 1440 × 1000 and its own temporary runtime folder.
- **Container (optional):** `Dockerfile` is a two-stage `node:22-bookworm-slim` build (`npm ci`, `npm run build`,
  then `npx next start -p 3000`) that runs as the non-root `node` user with a `/api/health` health check; built and
  run on November 5, 2026.

### 2.2 Environment variables (names and defaults from `.env.example` and `lib/llm/config.ts`)
| Variable | Default | Effect |
|---|---|---|
| `ANTHROPIC_API_KEY` | unset | Enables Anthropic LLM mode. Unset (and no Ollama) means deterministic mock mode |
| `CLAIMCHECK_MODEL` | `claude-sonnet-5-5` | Anthropic model for drafting, extra extraction and voice rubric (`claude-opus-5-5` is the alternative) |
| `CLAIMCHECK_LLM_TIMEOUT_MS` | 25 000 | Per-call timeout; about 60 000 recommended for Opus |
| `CLAIMCHECK_FABRICATION_MODEL` | `claude-sonnet-4-6` | Secondary, explicitly different model for the 90-draft temperature grid; the shipped `CLAIMCHECK_MODEL` uses a 45-draft pressure axis |
| `CLAIMCHECK_LLM` | unset | `ollama` selects the local provider and takes precedence over Anthropic |
| `CLAIMCHECK_OLLAMA_MODEL` | `nemotron-3.5-lightning:30b` | Local model (≈ 24 GB; needs Ollama ≥ 0.40) |
| `CLAIMCHECK_LINK` | unset = on | `off` disables source linking in LLM mode (§5.7); rules-only mode never links |
| `CLAIMCHECK_LLM_CACHE_DIR` | unset | Evaluation replays: each successful model answer is kept as a JSON file named by a hash of the request and an identical later call is answered from it (still schema-validated); unset, nothing is read or written |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Ollama server |
| `CLAIMCHECK_API_KEY` | unset | Optional service credential for the dry-run API and export routes. When set, a call needs the key (`Authorization: Bearer` or `X-API-Key`) or a signed browser cookie; no request header exempts a caller |
| `CLAIMCHECK_ACCESS_CODE` | unset | Optional shared access code for a hosted demo: every page except `/login` and `/api/health` then needs the signed `cc_access` cookie |
| `CLAIMCHECK_SESSION_SECRET` | derived | Stable HMAC key for the `cc_access` and `cc_session` cookies (defaults: the access code; a key derived from the API key; else a per-process secret) |
| `CLAIMCHECK_TRUST_PROXY` | unset | `1` keys rate limits on the first `X-Forwarded-For` hop; only behind a trusted reverse proxy |
| `CLAIMCHECK_MONITOR_INTERVAL_MIN` | unset | Optional in-process monitoring timer in minutes (Node runtime); otherwise use `npm run monitor` or `POST /api/v1/monitor/run` |
| `CLAIMCHECK_AUDIT_KEY` | local private key in `/.runtime` | Stable HMAC key for the audit chain; production needs managed key storage |
| `CLAIMCHECK_DEMO_DATE` | unset = `2026-11-10` | Sample-data clock (`lib/runtime/clock.ts`): every runtime "now" starts at 15:00 UTC on this date when the app starts or the demo is reset, then runs in real time. `real` uses the real calendar; a `YYYY-MM-DD` value starts on that date |
| `CLAIMCHECK_RUNTIME_DIR` | `/.runtime` | Folder for demo state (state file, generated audit key, UI-triggered evaluation run); a second instance from the same checkout needs its own |
| `BASE_URL` (scripts only) | `http://localhost:3210` | Target for `scripts/screenshots.ts` and `scripts/demo-shots.ts` |

`.env*` is gitignored except `.env.example`.

### 2.3 npm scripts
| Script | What it does |
|---|---|
| `dev` / `build` / `start` | Next.js dev server, production build, production server |
| `lint` / `typecheck` | `eslint` / `tsc --noEmit` |
| `test` / `test:watch` | `vitest run` / `vitest` |
| `eval` | `tsx scripts/eval.ts`: evaluation over every corpus set in mock mode → `eval-results/latest.json`; `-- --llm` adds an LLM-assisted run (extraction pass, sentence pass, source linking; `--no-link` leaves linking out) → `eval-results/latest-llm.json` |
| `eval:ablation` | Ablation study → `eval-results/ablation.json` |
| `eval:mutation` | Mutation + metamorphic testing → `eval-results/mutation.json` (the pre-fix baselines `mutation-baseline.json` and `mutation-baseline-e8.json` are historical records, never regenerated) |
| `eval:voice-calibration` | Compare tool and human voice scores → `eval-results/voice-calibration.json`; the template CSV has empty human scores |
| `eval:voice-separation` | Each draft's voice score on its own brand's profile versus the highest on another brand's, with a floor sweep (counts and means only) → `eval-results/voice-separation.json` |
| `eval:first-runs` | First run of each fresh set, recovered from git with `git show <commit>:<file>` → `eval-results/first-runs.json` |
| `eval:fabrication` | Local (`CLAIMCHECK_LLM=ollama`): pressure × voice (90 drafts) and temperature × voice (90 drafts) on the one local model. Hosted: shipped-model pressure test (45 drafts), then separate temperature grid on `CLAIMCHECK_FABRICATION_MODEL` (90 drafts). `--runs`, `--limit` for smoke runs (marked partial) |
| `export:drafter-prompt` / `voice:extract` / `mcp` | Render the data-built prompt; propose a voice profile with an LLM; launch the read-only MCP server |
| `test:e2e` | `next build && playwright test` |

### 2.4 Developer scripts (run with `npx tsx scripts/<name>.ts`)
| Script | Purpose |
|---|---|
| `verdict-snapshot.ts <out> [<before>]` | Snapshot every claim's verdict on every corpus set; with a second file, print the claim-by-claim diff. Required before and after any data or logic change (CLAUDE.md) |
| `send-window.ts [scenario-id …]` | Print send-date sensitivity of demo scenarios (runs of identical verdicts, the workable window, what opens and closes it) |
| `explain.ts <email-id> …` | Print every extracted claim and verdict for corpus emails |
| `reasons.ts [set]` | Planted mistakes with expected vs. actual reason codes, plus unlabeled flags, for one set (default `v2`) |
| `metrics-table.ts [file]` | Markdown table of an eval results file, so reports quote computed numbers |
| `eval-dev.ts <set> … [--llm] [--no-link] [--out file]` | Development scoring of the named sets only, so a blind set is never scored by accident; writes nothing unless `--out` is given |
| `link-debug.ts <set> …` | For each statement source linking asked about, what the model proposed and what the rules decided (developer aid; needs a model or `CLAIMCHECK_LLM_CACHE_DIR`; never run on a blind set) |
| `screenshots.ts <dir> <routes…>` | Full-page screenshots at 1440 px (needs a running server) |
| `demo-shots.ts <dir>` | Drives the demo flow in Chromium and screenshots key states (deletes `/.runtime` first) |

### 2.5 Layout
```
/data           config (CITY = "Riverton"), enterprise + brand packs, brands, features, lexicon, owners (11), properties (4),
                links (40), participation (6 opt-in records), inventory (15), past emails (4), SCQ + SME agenda,
                scenarios (19), fabrication briefs (5), sources.ts (registry assembly), corpus/ (17 populated sets, 213 emails)
/lib/domain     Zod schemas, registry access (staticRegistry, getBrand, getProperty, getOwner), labels, severity
/lib/authority  content authority map (8 categories), owner routing
/lib/scope      source assessment (scope, opt-in, 3 windows), source selection, exclusion reasons
/lib/extract    rule-based extraction (families.ts, rules.ts, dates.ts, text.ts)
/lib/verify     verify.ts, candidates.ts, decision-table.ts, legal.ts, links.ts, fix.ts, next-steps.ts, email-checks.ts
/lib/temporal   send-window.ts
/lib/voice      six deterministic mechanics, four tone dimensions (heuristic or LLM), fidelity gates
/lib/generate   template.ts (drafter), accept.ts (LLM-draft acceptance gate)
/lib/llm        config, client (Anthropic + Ollama, optional answer cache), triage (sentence pass), link (linking
                proposals), fabrication
/lib/link       source linking: registry catalog, deterministic guards, decision, replay into verdicts
/lib/impact     impact model behind /impact
/lib/review     gate, hash, staleness (LCS diff), apply-fix, audit, chain, drift, source-summary, preflight, types
/lib/runtime    runtime state types, JSON store (/.runtime/state.json), SLA + demo clock
/lib/sme        pack.ts (SME briefing pack, portfolio matrix, governance simulator), freshness.ts
/lib/eval       corpus loader, harness + metrics, Wilson stats, ablation, mutation, fabrication, blind test, CSV, load
/lib/api        v1 schemas + handlers, OpenAPI generator, HTTP helpers
/lib/pipeline.ts checkEmail() + mergeClaims()
/mcp            read-only stdio server wrapping the v1 API handlers
/app            pages, error.tsx, not-found.tsx, server actions and route handlers
/components     UI components: review stepper (campaign, sources, draft + pre-flight panel, check, approve steps),
                claim card, send window, email preview, timer, registry + timeline, inbox ticket + SLA, approved
                controls, data-source explorers (inventory, freshness, governance simulator), evaluate charts + blind
                test + fabrication, research charts, API console, authority tables, nav, badges, UI primitives
/scripts        CLIs (§2.3, §2.4)
/tests          Vitest files + fixtures (example third brand) + helpers   /e2e  Playwright
/eval-results   committed results (§12)   /docs  TECHNICAL_REPORT, ADD_A_BRAND, this file
```
Root project documents: `BUILD_BRIEF.md` (original spec, M0–M10), `SUPPLEMENT_BRIEF.md` (audit items 1–17 and sponsor
feedback F1–F15), `PROGRESS.md`, `DECISIONS.md`, `AUDIT_REPORT.md`, `FEEDBACK_TRACE.md`, `NEXT_RUN_PLAN.md`,
`DEMO_SCRIPT.md`, `README.md`, `CLAUDE.md`, `AGENTS.md`.

---

## 3. Domain model (`lib/domain/schemas.ts`)

### 3.1 Primitives
- `ISODate` (YYYY-MM-DD, real calendar date), `DateWindow { start, end }` with start ≤ end (inclusive)
- `BrandId` = string `/^[a-z0-9-]+$/` (not an enum, so adding a brand pack needs no code change)
- `Region` US | EU · `Currency` USD | EUR · `OperatingModel` managed | franchised
- `ClaimType` rate | fee | offer | loyalty_perk | property_fact | brand_rule | legal_rule | link | partner_mark
- `SourceStatus` approved | draft | retired · `Verdict` PASS | CLARIFY | ESCALATE
- `ReasonCode` (17): LEGAL_RULE, FEE_DISCLOSURE, UNAPPROVED_LINK, SOURCE_CONFLICT, EXCEPTION_ACTIVE,
  AUDIENCE_NOT_ELIGIBLE, CONTRADICTS_SOURCE, EXPIRED, NOT_YET_VALID, NOT_PARTICIPATING, OUT_OF_SCOPE,
  PARTIAL_COVERAGE, STALE_SOURCE, LINK_NOT_REGISTERED, UNRESOLVED_PLACEHOLDER, NO_SOURCE, VERIFIED
- `InventoryId` `/^INV-[A-Z-]+$/`; `GroundedIn` string ≥ 20 chars (required on every SAMPLE record)

### 3.2 Registry entities
- **Owner** `{ id, role, team, owns[], operatingModels[], description, slaHours, faqLinkId, helpline, escalatesTo, inventoryId, groundedIn }`
- **Brand (brand pack)** `{ id, name, shortName, domains[], theme{accent, accentSoft}, copy (drafter templates), registerWords[], positioning, voiceDescriptors[], voiceDo[], voiceDont[], bannedPhrases[], exclusiveTerms[], requiredElements[] (compliance gate), toneTargets{funny_serious, formal_casual, respectful_irreverent, enthusiastic_matter_of_fact} (each target 1–5, rationale, groundedIn), ipRules[], style{maxAvgSentenceWords, maxExclamationsPer100Words, secondPersonExpected}, voiceNote, inventoryId, groundedIn }`. The voice rubric has six deterministic mechanics dimensions and four tone dimensions, adapted from [Kate Moran, Nielsen Norman Group, *The Four Dimensions of Tone of Voice* (2016)](https://www.nngroup.com/articles/tone-of-voice-dimensions/). Required email elements are checked separately as a compliance gate.
- **Property** `{ id, brandId, name, city, region, currency, addressLine, amenities: AmenityFact[] {featureId, available, complimentary, detail}, mandatoryFee {name, amount, currency, per:"night"} | null, status, operatingModel, sampleNote, inventoryId, groundedIn }`
- **Source** (discriminated on `claimType`). Base: `id` (`SRC-…`), `title`, `ownerId`, `inventoryId`,
  `enterpriseCampaignId?` (`CMP-…`), `scope {brandIds, propertyIds, regions}`, `publishWindow`, `bookingWindow?`,
  `stayWindow?`, `status`, `version` (`vN`), `provenance` (PUBLIC {url, citation} | SAMPLE {note, groundedIn}),
  `lastVerified`, `subjectKey` (sources about the same fact share it; used for conflicts), `matchTerms[]`, `notes?`.
  Values:
  - rate `{ roomType, amount, currency, per:"night" }`
  - fee `{ feeName, kind: mandatory|optional|none, amount, currency, per: night|stay }`
  - offer `{ offerName, discountPercent?, packagePrice?{amount, currency, nights}, mechanic?: third_night_free|two_for_one, includes[], minNights?, terms }`
  - loyalty_perk `{ perkName, kind: points_multiplier|member_discount|bonus_points|elite_bonus|benefit|property_exception, multiplier?, percent?, points?, featureId?, tier?, exception?, conditions }`;
    `exception = { replacesSourceId, replacesFeatureId, substitute{featureId, amount, currency, description, approvedCopy}, approverRole, reason }`
  - property_fact `{ amenities: AmenityFact[] }`
  - brand_rule: exclusive_terms `{exclusiveTo, terms}` | voice_and_assets `{rules}` | retired_terms `{terms: {term, replacement}[]}`
  - legal_rule: total_price_disclosure | from_price_availability | claim_restriction `{categories (guarantee|superlative|comparison|environmental), requiresLegalReview}` | substantiation `{category}` | email_requirements `{requires: elementId[]}` (each with `summary`)
  - link `{ url (https), label, purpose: property|booking|offer|loyalty|terms|preferences|faq }`
- **InventoryEntry** `{ id, name, level: enterprise|property|governance, ownerRole, scope, refreshCadence, backs[], whyNeeded, productionAnalog, publicBasis }`
- **CampaignParticipation** `{ id (OPT-…), campaignId, propertyId, status: opted_in|declined, decidedByRole, decidedOn, note, inventoryId, groundedIn }`
- **PastEmail** (voice examples only, 4 records) `{ id (PE-…), brandId, approvedOn, subject, preheader, body, voiceNotes, … }`

### 3.3 Campaign, claim, verdict
- **Campaign** `{ brandId, propertyId, region, audience, offerIntent, sendDate, bookingWindow, stayWindow }`, refined: sendDate ≤ bookingWindow.end
- **EmailDraft** `{ subject, preheader, body }`
- **Claim** `{ id ("<part>-<start>-<end>"), part, start, end, text, sentenceId ("<part>:<i>"), claimType, value: NormalizedValue, subjectRefs[], confidence, extractor: rules|llm }`
- **NormalizedValue** kinds: money `{amount, currency, per (night|stay|unspecified), role (rate|package|fee|credit), qualifier (from|exact|total), nights?, feeName?, featureId?, tier?, roomType?}` · no_fee · percent `{value, member, bonusPoints?, tier?}` · multiplier · points · mechanic · feature `{featureId|null, name, complimentary, universal?, unreviewed?, tier?}` · date_range `{start|null, end, role (stay|booking|unknown)}` · offer_ref · brand_term · retired_term `{term, replacement}` · restricted_phrase `{category, phrase}` · link `{url, host}` · placeholder `{need}`
- **Check** `{ id, label, status: pass|fail|na, detail }`; check ids: approved, property_scope, region_scope,
  publish_window, booking_window, stay_window, value_match, legal, fee_disclosure, link_domain, participation, exception
- **SuggestedFix**: replace `{replacement, sourceIds}` | replace_sentence `{replacement, sourceIds}` | remove_sentence | none
- **NextSteps** `{ action, ownerRole, faqUrl, faqLabel, helpline, slaHours, escalatesTo }`
- **VerdictRecord** `{ claimId, result, reasonCode, explanation, matchedSourceIds[], ownerId, routedBecause, authority{category, label, authorityLabel}, checks[], fix, nextSteps?, decision?{rule, flags[]} }`

---

## 4. Data (`/data`)

### 4.1 Properties (fictional city "Riverton", `CITY` in `data/config.ts`)
| Id | Brand | Region | Model | Mandatory fee | Amenities (from `data/properties.ts`) |
|---|---|---|---|---|---|
| `w-riverton` (100 Harbor Street) | W Hotels | US | managed | $35/night destination fee | Heated rooftop pool (complimentary), lounge and bar with DJ programming, spa, valet ($55/night, charged), restaurant, Whatever/Whenever desk (concierge), live DJ, bike rental, pet friendly; **no** self-parking, airport shuttle, EV charging, kids club, business center or club lounge |
| `courtyard-riverton-downtown` (250 Market Avenue) | Courtyard | US | franchised | none | Fitness center, The Bistro (restaurant, beer and wine), meeting space, free Wi-Fi, $18 self-parking, EV charging, free business center, market; **no** pool, spa, valet, bar/lounge, room service, pets, shuttle, kids club, club lounge or kitchenette |
| `courtyard-riverton-airport` (8 Runway Drive) | Courtyard | US | managed | none | Indoor heated pool (`indoor_pool`; rooftop is explicitly absent), whirlpool, free airport shuttle every 30 minutes, The Bistro and Bistro bar, $12 self-parking, EV charging, pets; **no** spa, valet, room service, kids club, club lounge or concierge |
| `courtyard-lisbon-sample` (12 Rua Exemplo) | Courtyard | EU | franchised | none | Exists only to exercise EU legal rules (EUR); €15 underground parking; no pool, spa, valet, bar or shuttle |

The same brand at two operating models (downtown franchised, airport managed) is what exercises owner routing.

### 4.2 Owners and routing (`data/owners.ts`)
Ten role-name owners. Each has a 24-business-hour SLA (`const SLA = 24`, sample), an FAQ link in the link repository
(seven FAQ pages shared among them), a fictional helpline `+1 (800) 555-0101` … `555-0110` and an escalation role.

| Id | Role | Escalates to |
|---|---|---|
| `own-revenue` | Marriott Revenue Management | Regional Director of Revenue Management |
| `own-revenue-fr` | Owner's Revenue Manager (franchisee) | Marriott Franchise Services — revenue support |
| `own-loyalty` | Marriott Bonvoy Loyalty | Loyalty Program Director |
| `own-marketing` | Regional / Property Marketing | Regional Director of Marketing |
| `own-marketing-fr` | Owner's Sales & Marketing Manager (franchisee) | Marriott Franchise Services — marketing approvals |
| `own-propops` | Property Operations | Area General Manager |
| `own-propops-fr` | Owner's General Manager (franchisee) | Marriott Franchise Services — brand standards compliance |
| `own-brand` | Brand Standards | Brand Standards Lead |
| `own-legal` | Legal & Compliance | Associate General Counsel, Marketing |
| `own-digital` | Brand Digital (link repository) | Digital Product Owner, Web |

Routing table `OWNER_ROUTING` (content type × operating model):

| Content type | Managed | Franchised |
|---|---|---|
| rate, fee | Marriott Revenue Management | Owner's Revenue Manager (franchisee) |
| offer | Regional / Property Marketing | Owner's Sales & Marketing Manager (franchisee) |
| property_fact | Property Operations | Owner's General Manager (franchisee) |
| loyalty_perk | Marriott Bonvoy Loyalty | (same) |
| brand_rule | Brand Standards | (same) |
| legal_rule | Legal & Compliance | (same) |
| link | Brand Digital (link repository) | (same) |

### 4.3 Data source inventory (`data/inventory.ts`) — 14 entries
- Enterprise (7): INV-VOICE, INV-PAST-EMAILS, INV-LOYALTY, INV-LEGAL, INV-BRAND-ASSETS, INV-LINKS, INV-CAMPAIGN-CAL
- Property (5): INV-RATES, INV-PROMOS, INV-FACTS, INV-OPTINS, INV-EXCEPTIONS
- Governance (2): INV-SUBST, INV-OWNERS

Each entry has an owner role, scope, refresh cadence, `maxAgeDays`, person/system maintenance mode, a proposed
connection and control, what it backs, **why it's needed**, a proposed production analog and a public basis. These
connections describe a possible architecture, not access to Marriott systems. Every
registry record, brand, property, opt-in, owner and past email carries an `inventoryId`; `tests/data/data.test.ts`
checks that every record links to an entry and every entry is used.

### 4.4 Brand packs (`data/brand-packs/*`)
- **W Hotels** (`w-hotels`): domain `w-hotels.example`; exclusive terms Whatever/Whenever, W Insider, WET Deck,
  W Lounge, WOW Suite, Extreme WOW Suite; banned phrases (cheap, bargain, budget-friendly, no frills, dear valued guest,
  productive, productivity, business traveler); style ≤ 14 words per sentence, ≤ 4 exclamations per 100 words.
- **Courtyard** (`courtyard`): domain `courtyard.example`; exclusive term The Bistro; banned phrases (epic, insane,
  turn up, party all night, lit, wild night, provocative, after-party); style ≤ 20 words per sentence, ≤ 1.5
  exclamations per 100 words.
- **Enterprise** (`enterprise.ts`): shared required elements (unsubscribe, terms and footer), sample enterprise guidance, retired-name source reference and creative zones; brand packs inherit and extend it.
- Each pack also has drafter copy templates (`subjectWithOffer`, `opener`, `offerLineWithParts`, `includesLine`,
  `amenitiesLine`, `ctaLabel`, `otherBrandRiskLine`, … with `{offer}`, `{stay}`, `{parts}`, `{city}`, `{signature}`
  placeholders filled only from sources), an `amenityOrder`, register words for the voice scorer and name masks for the
  blind test.
- **Extensibility proof:** `tests/brand-packs/third-brand.test.ts` adds a test-only brand ("Example Stays",
  `tests/fixtures/example-brand.ts`) as data only and runs it end to end (§12.7). Steps in `docs/ADD_A_BRAND.md`.

### 4.5 Authority registry (`data/sources.ts`, `data/links.ts`, `data/rights.ts`) — 179 sources
**Totals:** 25 rate · 9 fee · 20 offer · 18 loyalty_perk (including 1 property exception and the Ambassador
bonus) · 4 property_fact · 6 brand_rule · 18 legal_rule · 48 link (including contact points) · 31 partner_mark. By
status: **169 approved, 7 draft, 3 retired.**
Long-lived records use the
window constant `ALWAYS` = 2026-01-01 … 2027-12-31.

**Rates (25; nightly, USD unless noted; stay window = the named month).**

| Hotel | Nov 2026 | Dec 2026 | Jan 2027 | Feb 2027 |
|---|---|---|---|---|
| W Riverton | Wonderful King $289 · Fabulous King $339 · Spectacular Suite $649 | Wonderful King $329 **draft** · WOW Suite $1,150 **draft** | Wonderful King $259 · Spectacular Suite $589 | Wonderful King $279 |
| Courtyard Downtown | King $159 · Two Queens $169 · King Suite $219 | King $149 **draft** | King $139 · Two Queens $145 | King $129 |
| Courtyard Airport | King $134 · Two Queens $144 | King $124 · Two Queens $134 (approved) | King $119 | King $129 **draft** |
| Courtyard Lisbon (EUR) | King €129 (stay Nov–Dec) · Superior Twin €145 (stay Nov–Dec) | — | King €119 (stay Jan–Mar) | — |

Plus one **retired** rate (Courtyard Downtown "King (weekday)" $179, stay Sep 15 – Nov 15). Publish windows open about a
month before the stay month (Nov rates publish Oct 1 – Nov 30; Dec rates Nov 1 – Dec 31, airport Dec from Oct 15).

**Fees (9).** W destination fee $35/night **mandatory**; W valet $55/night and pet fee $150/stay (optional); Courtyard
Downtown self-parking $18/night, Airport self-parking $12/night and pet cleaning $75/stay (optional); explicit
**"no mandatory fee"** sources (`kind: none`) for Downtown, Airport and Lisbon.

**Offers (20).**

| Id | Offer | Value | Publish → stay | Status |
|---|---|---|---|---|
| `SRC-OFF-WRV-HOLIDAY` | Holiday Weekend Takeover | 20% off, 2-night min, welcome cocktail | Nov 1 – Dec 31 → Dec 18 – Jan 3 | approved |
| `SRC-OFF-WRV-NYE` | New Year's Eve Rooftop Package | $799 for 2 nights, champagne + late checkout | Nov 15 – Dec 31 → Dec 30 – Jan 1 | approved |
| `SRC-OFF-WRV-WINTERWET` | Winter WET Deck Sessions | live DJ + welcome cocktail | Oct 15 – Dec 19 → Nov 7 – Dec 19 | approved |
| `SRC-OFF-WRV-SUMMER` | Summer WET Deck Series | 15% off | May 1 – Sep 15, 2026 (**expired**) | approved |
| `SRC-OFF-WRV-VALENTINE` | Valentine's Weekend Escape | champagne + room upgrade | Jan 15 – Feb 14, 2027 (**future publish**) | approved |
| `SRC-OFF-WRV-LOUNGE` | Lounge Social Hour | two-for-one cocktails | Sep 1, 2026 – Mar 31, 2027 | approved |
| `SRC-OFF-WRV-BLACKFRI` | Black Friday Flash Sale | 30% off | **Nov 27 – Dec 1** (5 days) → Dec 1 – Mar 31 | approved |
| `SRC-OFF-WRV-SPRINGBREAK` | Spring Break Takeover | 20% off, 2-night min | Feb 1 – Apr 15, 2027 | **draft** |
| `SRC-OFF-CYR-BIZ` | Work Week Ready | 15% off Sun–Thu | Oct 15 – Dec 15 → Nov 1 – Dec 20 | approved |
| `SRC-OFF-CYR-HOLFAM-A` / `-B` | Holiday Family Getaway | **$399 vs. $429** for 2 nights, same subject key (deliberate conflict) | Nov 1 – Dec 31 → Dec 18 – Jan 3 | approved |
| `SRC-OFF-CYR-FALL` | Fall Into Savings | 25% off | Sep 1 – Nov 10 | **retired** |
| `SRC-OFF-CYR-3RD` | Extended Stay Saver | third night free, 3-night min | Oct 15 – Dec 15 | approved |
| `SRC-OFF-CYR-PARKSTAY` | Park & Stay | free self-parking, 2-night min | Oct 15 – Jan 31 | approved |
| `SRC-OFF-CYR-SPRING` | Spring Break Family Deal | 20% off | Feb 1 – Apr 15, 2027 (**future publish**) | approved |
| `SRC-OFF-CYR-WEEKEND` | Weekend Recharge | breakfast + late checkout | Dec 1 – Mar 15 | approved |
| `SRC-OFF-CYA-PSF` | Park, Sleep & Fly | $199 for 1 night, parking + shuttle | Oct 1 – Mar 31 | approved |
| `SRC-OFF-CYA-ADVANCE` | Advance Purchase Saver | 15% off, book 14+ days ahead | Oct 15 – Feb 28 | approved |
| `SRC-OFF-CYL-WINTER` | Winter City Break (Lisbon) | 15% off, 2+ nights | Oct 15 – Feb 15 → Nov 1 – Feb 28 | approved |
| `SRC-OFF-CYL-NYE` | New Year in Lisbon | €299 for 2 nights, breakfast + sparkling wine | Nov 15 – Dec 31 | approved |

**Loyalty (17).** Member Rate 10% (all brands); Holiday Double Points 2X (US + EU, publish Oct 15 – Dec 31); W Weekend
Triple Points 3X (**draft**); elite late checkout 2 pm (Gold+) and 4 pm (Platinum+); member Wi-Fi; Courtyard Downtown
business bonus 1,000 points per stay; Platinum breakfast; elite bonus points Silver 10%, Gold 25%, Platinum 50%,
Titanium 75%; elite room upgrade (Gold+); elite welcome gift (Gold+); two **enterprise campaigns**
(`CMP-WINTER-DOUBLE-UP`: 2X, publish Dec 1 – Feb 20, stay Jan 11 – Feb 28, US; `CMP-SPRING-BONUS`: 2,500 points,
publish Feb 15 – Apr 30, 2027, US); and the **exception register** entry `SRC-EXC-WRV-PLAT-BREAKFAST`: at W Riverton the
Platinum breakfast is replaced by a $20-per-night food-and-beverage credit during a restaurant renovation, with approved
guest-facing copy.

**Campaign participation (`data/participation.ts`, 6 records).** Winter Double Up: W opted in, Courtyard Downtown
**declined**, Courtyard Airport opted in. Spring Getaway Bonus: W and Courtyard Downtown opted in, Courtyard Airport
**declined**. (Lisbon has no records; both campaigns are US-only.)

**Property fact sheets (4).** One per hotel, generated from the property's amenity list, so they cannot drift from it.

**Brand rules (6).** W exclusive terms; Courtyard exclusive terms; W voice; Courtyard voice; shared assets rule (text
wordmarks only, no AI-generated logos, partner-brand rights such as Bvlgari); retired names Marriott Rewards,
The Ritz-Carlton Rewards, Ritz-Carlton Rewards, Starwood Preferred Guest, SPG and Bonvoy Rewards → "Marriott Bonvoy".

**Legal rules (11 = 8 rule sets + 3 substantiation records).**

| Id | Kind | Region | In force |
|---|---|---|---|
| `SRC-LEG-US-FTC-FEES` | total_price_disclosure | US | from May 12, 2025 |
| `SRC-LEG-US-SUBST` | claim_restriction (guarantee, superlative, comparison) | US | 2026–2027 |
| `SRC-LEG-EU-UCPD` | claim_restriction, `requiresLegalReview` | EU | 2026–2027 |
| `SRC-LEG-FROM-PRICE` | from_price_availability (ASA) | all | 2026–2027 |
| `SRC-LEG-US-CANSPAM` | email_requirements (unsubscribe, footer) | US | 2026–2027 |
| `SRC-LEG-EU-EPRIVACY` | email_requirements (unsubscribe, footer) | EU | 2026–2027 |
| `SRC-LEG-US-GREEN` | claim_restriction (environmental) | US | 2026–2027 |
| `SRC-LEG-EU-GREEN` | claim_restriction (environmental), `requiresLegalReview` | EU | from Sep 27, 2026 |
| `SRC-LEG-SUBST-BRG` | substantiation (guarantee): "Best Rate Guarantee" | US | 2026–2027 |
| `SRC-LEG-SUBST-CYA-LEED` | substantiation (environmental): LEED Silver | Airport only | from Mar 1, 2026 |
| `SRC-LEG-SUBST-WRV-RENEW` | substantiation (environmental): 100% renewable electricity contract | W only | **ends Dec 31, 2026** (the same sentence passes in November and escalates in January) |

The `from_price_availability` rule is data only: the extractor tags "from" prices (`qualifier: "from"`), but no
verifier code reads either the rule kind or the qualifier (§14).

**Link repository (39).** W Riverton 9 pages, Courtyard Downtown 6, Courtyard Airport 5, Courtyard Lisbon 4, shared
`bonvoy.example` 8 (terms, join, email preferences, privacy, elite benefits, member rates, and the two campaign
registration pages, US only and dated to their campaigns), internal `brandhub.example` FAQ pages 7 (used for owner next
steps, never suggested as email links). Offer pages carry their offer's publish window.

### 4.6 Lexicons
- `data/features.ts`: **38 features** = 26 amenities (rooftop pool, spa, valet, self-parking, fitness center,
  bar/lounge, restaurant, meeting space, Wi-Fi, pet friendly, airport shuttle, EV charging, room service, hot tub,
  sauna, steam room, kids club, concierge, business center, laundry, accessible rooms, market, club lounge,
  kitchenette, bike rental, mobile key) + 12 perks (breakfast, late checkout, early check-in, welcome drink, room
  upgrade, dining credit, spa credit, cabana, bottle service, champagne, live DJ, welcome gift), each with synonyms.
- `data/lexicon.ts`: restricted-language regexes (guarantees, superlatives, comparisons, environmental claims), LLM
  restricted-language cues, fee terms, Bonvoy tiers + `tierCovers()`, placeholder type hints.

### 4.7 Other data
- `data/scenarios.ts` — 19 demo scenarios (§11.1). `data/fabrication-briefs.ts` — 5 briefs with deliberately missing
  facts. `data/past-emails.ts` — 4 approved past emails, used as voice examples only. `data/corpus/` — 6 test sets
  (§12.1), each email a JSON file with `campaign`, `email`, optional `previousEmail` (edit-after-check cases) and
  ground truth.

---

## 5. Claim extraction (`lib/extract`, `lib/pipeline.ts`)

### 5.1 Sentences
`splitSentences` keeps abbreviations followed by a number together ("Dec. 18 through Jan. 3" stays one sentence).

### 5.2 Pattern families and priorities (`lib/extract/families.ts`) — 15 families
Each family returns raw spans with a priority; `resolveOverlaps` keeps the higher-priority span, then the longer one.

| Family | Priority | Produces |
|---|---|---|
| placeholders `[NEEDS SOURCE: …]` | 120 | placeholder, claim type from hint words |
| links (http(s), www., bare domain/path) | 110 | link (canonical key: https, lower-case host without www, no query/fragment/trailing slash) |
| restricted phrases | 100 | restricted_phrase (guarantee/superlative/comparison/environmental) |
| retired terms | 95 | retired_term + replacement |
| offer/program names (registry matchTerms) | 90 | offer_ref with source refs |
| money ($, US$, USD, €, "dollars", "129€") | 80 | money; per night/stay, nights, role (rate/package/fee/credit), qualifier (from/exact/total) |
| mechanics (third night free, two-for-one, "for the price of one") | 70 | mechanic |
| multipliers ("2X points", "double points") | 60 | multiplier |
| bonus points ("1,000 bonus points") | 60 | points |
| percentages (digits and spelled-out; member; "50% bonus points") | 60 | percent |
| "no resort fees" | 55 | no_fee |
| dates (ranges, "between … and …", "book by …", "<Month> stays") | 50 | date_range with booking/stay role |
| brand-exclusive terms | 40 | brand_term |
| lexicon features (+ complimentary / universal cues) | 30 | feature |
| generic "free X", "X is free/included", head-noun mapping | 20 (30 when mapped) | feature |

### 5.3 Enrichment and safety net (`lib/extract/rules.ts`)
- **Unreviewed-wording safety net (`unreviewedSentences`, priority 0, confidence 0.4).** It produces feature claims
  flagged `unreviewed`, which always verify as CLARIFY / NO_SOURCE. It can be switched off (`safetyNet: false`) only for
  the ablation. For each sentence:
  - **Footer lines** (unsubscribe, manage preferences, "you are receiving") are skipped whole.
  - **Standard qualifiers** ("taxes/fees included/extra", "subject to availability", "terms (and conditions) apply") are
    blanked out, so only their own words are ignored. Until E8 a qualifier exempted its whole sentence, so "kids eat
    free, subject to availability" was never looked at.
  - **A sentence with no claim** that contains claim-like language (a price, free/included, a superlative, a guarantee,
    "our <facility>", or "access to / use of / enjoy / relax or unwind in / visit / explore / try our <anything>" other
    than team, staff, guests, website, city and similar nouns) becomes one claim named "unreviewed sentence" (claim
    type `property_fact` for facility wording, otherwise `offer`).
  - **A sentence with claims (E8)** is searched for free/included, guarantee and price wording that no claim overlaps.
    A match is *accounted for* when a claim in the same clause (clauses break at `, ; : ( ) | – —`) already says what is
    free (a complimentary feature, "no resort fee", a mechanic such as third night free, or a named offer whose approved
    terms include something or have a mechanic) or, for a guarantee, is a restricted-phrase claim. Price wording is
    never accounted for this way. Otherwise the flag, named "unreviewed wording" (claim type `offer`), covers the rest of
    its clause up to the neighbouring claims, trimmed of connecting words ("and", "with", "the", …). Example: in "Kids
    eat free at the rooftop bar.", "rooftop bar" is checked against the fact sheet and "Kids eat free" becomes its own
    CLARIFY. Superlatives and "our <facility>" inside such sentences are left to the legal-rule detector and the
    claim-free check; that scope was set from corpus false positives before the held-out run (`DECISIONS.md`, E8).
  - **Idioms (E8c, added post hoc):** "feel free" and "free time" never count as free wording.
- **Same-sentence linking:** claims inherit offer refs named in their sentence; a non-nightly price in a sentence naming
  a package becomes the package price.
- **Room type:** a nightly price binds to the nearest room type named in its sentence (longest match wins).
- **Member tier:** feature, credit and bonus-percent claims pick up a tier named in the sentence.

### 5.4 Optional LLM extraction pass
`llmExtractClaims` asks for structured claims with verbatim quotes, located with `indexOf`; unlocatable or invalid
claims are dropped; restricted-phrase claims must contain a restricted-language cue (so taglines don't escalate).
`mergeClaims` adds LLM claims only where they don't overlap rule-based ones (safety-net claims count as rule-based, so
the net can only make LLM mode stricter); they inherit sentence refs and go through the same verifier. The pass runs at
check time (together with the LLM voice rubric) and again at approval time when an LLM is configured; if it fails, the
check falls back to rules only with a visible note. The v1 API, and therefore the Step 3 pre-flight, is always
rules-only.

### 5.5 AI sentence pass (LLM mode; `lib/llm/triage.ts`)
In LLM mode the model also answers, sentence by sentence, whether each sentence states something checkable. A sentence
no claim covers, that is not a footer line, and that the model marks checkable (or leaves unanswered) becomes one
unreviewed claim, which the deterministic verifier can only route to a person as CLARIFY; it can never pass. A "not
checkable" answer never removes a rule claim or changes a verdict: the model can add scrutiny, never remove it. A
question with no figure is never turned into a flag (commit `fe35840`; replaying cached answers, flags on unlabeled text
fell from 74 to 63 with no catch lost). Rules-only mode and the v1 API are unchanged. Known limit: the pass reads only
sentences in which the rules found nothing, so once a rule claim partly covers a sentence, another unsupported statement
in it is not sent to the model. After the Holdout O fixes this lost one catch (Holdout M's `HM-07-m7`, "river views"
with no source; 60/67 → 59/67 with the model). The PASS card in such a sentence says the rest was not checked ("…the remaining wording was not checked.").
Source linking (§5.7) is the one stated exception to the model only adding scrutiny; the sentence pass itself is
unchanged.

### 5.6 Unverified detail beside a passing claim (`lib/extract/details.ts`, `detail-net.ts`, `lib/verify/detail.ts`)
Schedule, universal or exclusive, inclusion and quantity wording that no claim covers ("open 24 hours a day" after
"rooftop pool") is proposed as a detail and judged against the sources backing the neighbouring claims: PASS when that
approved text states it, CONTRADICTS_SOURCE when a plainly stated schedule differs, otherwise CLARIFY. A price whose own
sentence adds the mandatory fee now counts as disclosed. The template drafter says "24-hour" only where the fact sheet
does.

---

### 5.7 Source linking (LLM mode; `lib/link/`, `lib/llm/link.ts`)
For a CLARIFY / NO_SOURCE claim the model proposes up to three records from a catalog of the whole registry
(`lib/link/catalog.ts`, this hotel's records first) and says "same", "conflicts" or "not_covered". Rules decide
(`decide.ts`, `guards.ts`, `apply.ts`). A PASS needs: the model said "same"; each record shares a distinctive term with
the sentence; every number, clock time, day and date in the sentence is in the records (an unreadable digit fails);
"free" is backed by a free fact and no proposed fact carries a charge; a "not offered" record passes only when the
sentence negates; and every record states a fact and is approved, in scope, valid on the send, booking and stay dates,
fresh, open to the audience and not replaced by an exception. Otherwise the claim takes the record's own reason when the
figures agree but the record is not valid, becomes ESCALATE / CONTRADICTS_SOURCE when the model says "conflicts" and a
rule finds the difference, or stays CLARIFY / NO_SOURCE naming the closest record. Answers are stored with the check and
replayed wherever verdicts are recomputed, so the model is asked once. A linked verdict is labelled "Source proposed by
AI reading". On by default in LLM mode; `CLAIMCHECK_LINK=off` disables it; rules-only mode and the v1 API are unchanged.
The model still decides whether a sentence with no figures means the same as the record, and the local model answers
"same" for almost every statement, so the guards carry the weight.

Two value-based price rules were added at the same time and apply in every mode: a price backed only as an approved room
rate plus the mandatory fee is the all-in total (no FEE_DISCLOSURE); a nightly amount with no room type that no in-scope
room rate carries and that exactly equals an in-scope optional charge is matched to that charge.

## 6. Verification (`lib/verify`, `lib/scope`, `lib/authority`)

### 6.1 Source assessment (`lib/scope/assess.ts`)
For each source and campaign: brand/property/region in scope, participating (opt-in), approved, coverage of the publish
window (a point check on the send date) and of the booking and stay windows (`covers | partial | ended | not_started |
unbound`), plus derived `valid`, `expired`, `notYetValid`, `partial` and `stayOverlaps`. `selectSources` splits the
registry into included and excluded (with reasons) for Step 2 of the review and for `POST /api/v1/scope`.

### 6.2 Content authority map (`lib/authority/map.ts`)
Eight categories: legal (region; checked first on every claim, overrides everything), brand (brand), loyalty (Bonvoy
terms, modifiable only via the exception register), enterprise campaign (campaign + hotel opt-in), rates and fees
(property), property offers (property), amenities and facts (property), links (link repository). Each claim falls into
exactly one category (`categoryOf`); apart from legal, categories don't compete (a test reverses their display order and
sees 0 verdict changes).

### 6.3 Analysis steps (`analyzeClaim`)
1. **Legal first (`lib/verify/legal.ts`).** The region's rule set = approved, non-substantiation legal rules valid for
   the campaign on the send date.
   - Restricted phrase: a rule with `requiresLegalReview` (EU) → legal flag even with substantiation; else a valid
     matching substantiation → verified; else a restriction rule → legal flag; else a non-valid substantiation → its
     temporal/scope flags; else no source.
   - Price (rate/package) at a hotel with a valid mandatory fee, in a region with a total-price rule: disclosed if this
     claim is a "total", or another total-price claim in the email equals price + fee × nights (same currency). Not
     disclosed → fee flag (analysis continues so the rate source is still cited).
2. Placeholder → unresolved-placeholder flag.
3. **Links (`lib/verify/links.ts`):** domain class (brand / enterprise / other brand / unknown). Other or unknown →
   unapproved link; approved domain but page not registered → not registered; registered → normal scope/date checks.
4. **Candidates (`lib/verify/candidates.ts`):** sources about the same thing, each `match` or `mismatch`:
   - rates: same room type if named; base, base + fee, or discounted by a named offer's %;
   - packages: package price or package + fee × nights;
   - fees (currency must match), no-fee, percentages (member vs. offer; elite bonus by tier), multipliers, points,
     mechanics;
   - features: the hotel's own fact sheet (available and, if claimed free, complimentary); tier-gated loyalty
     benefits; offer inclusions only when the email names the offer; exception substitutes; a perk claimed "for every
     guest" can only be backed by the fact sheet;
   - dates: the stated dates must fall inside the source's booking/stay window; the source only has to be approved,
     in scope and publishable (campaign fit is the offer claim's job);
   - brand terms (exclusive to this brand → match), retired terms (always mismatch).
5. **Conflict:** valid candidates with the same subject key but different values → source conflict.
6. **Support beats contradiction** among valid candidates. If every supporting source is an entitlement replaced by an
   active exception at this hotel → exception flag.
7. **Fallback:** no valid candidate → the most relevant one, ranked by 8·inScope + 4·stayOverlaps + 2·valueMatches +
   1·approved, explains why (expired / not yet valid / not participating / out of scope / partial).
8. Dates are verified in a second pass, against sources matched by claims in the same sentence.

### 6.4 Decision table (`lib/verify/decision-table.ts`, 17 reason codes, pure, first match wins)
| # | Flag | Result | Reason |
|---|---|---|---|
| 1 | Legal rule in the region's rule set triggered | ESCALATE | LEGAL_RULE |
| 2 | Price at a mandatory-fee hotel without an all-in total | ESCALATE | FEE_DISCLOSURE |
| 3 | Link to another brand's or an unknown domain | ESCALATE | UNAPPROVED_LINK |
| 4 | Approved, in-scope, in-date sources disagree | ESCALATE | SOURCE_CONFLICT |
| 5 | Active property exception replaces the entitlement | ESCALATE | EXCEPTION_ACTIVE |
| 6 | Limited perk promised to an ineligible audience | ESCALATE | AUDIENCE_NOT_ELIGIBLE |
| 7 | Authoritative source contradicts the claim | ESCALATE | CONTRADICTS_SOURCE |
| 8 | Most relevant source retired or ended | CLARIFY | EXPIRED |
| 9 | Draft or not yet valid | CLARIFY | NOT_YET_VALID |
| 10 | Enterprise campaign the hotel didn't opt into | CLARIFY | NOT_PARTICIPATING |
| 11 | Out of scope | CLARIFY | OUT_OF_SCOPE |
| 12 | Dates only partly covered | CLARIFY | PARTIAL_COVERAGE |
| 13 | Every person-attested backing source is stale at send | CLARIFY | STALE_SOURCE |
| 14 | Approved domain, page not registered | CLARIFY | LINK_NOT_REGISTERED |
| 15 | Unresolved `[NEEDS SOURCE]` | CLARIFY | UNRESOLVED_PLACEHOLDER |
| 16 | No source (also the default) | CLARIFY | NO_SOURCE |
| 17 | Authoritative source supports the claim | PASS | VERIFIED |

Each verdict stores a **decision trace** (deciding row + every true flag), shown on the claim card as "Why this
result?". `tests/verify/decision-table.test.ts` (27 tests) covers every row and first-match precedence;
`tests/verify/decision-trace.test.ts` checks a trace on every verdict.

### 6.5 Routing, explanations, fixes, next steps, email-level checks
- **Routing (`lib/authority/routing.ts`):** legal/fee → Legal; not participating → the hotel's offer owner; links →
  Brand Digital; in-scope source → its owner; another hotel's source → this hotel's owner for that type; no source →
  by type and operating model. Each verdict has a plain-language `routedBecause`.
- **Explanations (`explain` in `lib/verify/verify.ts`):** one plain-language explanation per reason code, naming the
  source, dates or values involved and the owner to ask. NO_SOURCE has three variants: "Unreviewed wording: …" (a
  safety-net flag inside a sentence with claims), "Unreviewed sentence: …" (a claim-free sentence) and the general "No
  source in the authority registry backs this … claim".
- **Fixes (`lib/verify/fix.ts`):** fee disclosure → approved rate/package + fee as an all-in total; contradiction →
  closest valid value (money/percent/points/multiplier/dates) or remove; retired name → approved replacement;
  exception → the exception's approved guest-facing sentence; links → best registered page (path-word overlap, then
  booking > property > offer; never internal FAQ pages); conflict → no automatic fix. `lib/review/apply-fix.ts` applies
  a fix to the draft text.
- **Next steps (`lib/verify/next-steps.ts`):** every non-PASS result gets an action, owner role, FAQ link, helpline, SLA
  and escalation role.
- **Email-level checks (`lib/verify/email-checks.ts`):** the region's `email_requirements` (opt-out + postal address)
  and the brand's required elements (terms reference from the voice-and-assets rule). A missing element blocks approval
  like an unresolved claim.

---

## 7. Voice and brand fidelity (`lib/voice`)
- **Voice rubric v2 (`scoreVoice`, ten dimensions, each 1–5, overall = mean rounded to 0.1).** The prose is the body
  without its last three lines (the footer).
  | Dimension | Scoring |
  |---|---|
  | Brand vocabulary | another brand's exclusive term → 1; own term → 5; neither → 4 |
  | Avoids off-brand phrases | 5 − 2 × banned phrases found (clamped 1–5) |
  | Sentence rhythm | ratio = average words per sentence ÷ pack maximum: ≤ 1 → 5, ≤ 1.3 → 4, ≤ 1.6 → 3, else 2 |
  | Exclamation density | per 100 words ≤ max → 5, ≤ 2 × max → 3, else 1 |
  | Talks to the reader | "you/your" per 100 words ≥ 2 → 5, ≥ 1 → 4, any → 3, none → 2 |
  | Register fits the brand | own register cues − strongest rival brand's: ≥ 4 → 5, ≥ 2 → 4, ≥ 0 → 3, ≥ −2 → 2, else 1 |
  Required email elements stay in the compliance gate and do not affect the voice score. Four tone dimensions use
  [NN/g's framework](https://www.nngroup.com/articles/tone-of-voice-dimensions/): funny–serious,
  formal–casual, respectful–irreverent, enthusiastic–matter-of-fact. Each has a brand target from 1 to 5 and scores
  `5 − |estimated position − target|`. Mock mode places a scale from lexical cue words and labels the position a
  heuristic estimate; a scale with no cue words (cue words in required boilerplate, links and `[NEEDS SOURCE: …]`
  placeholders are ignored) is reported as not assessed, has no position and does not count, so `overall` is the mean
  of the assessed dimensions and `tone` is null when no scale was assessed. Configured LLM mode supplies all four tone
  positions with verbatim located evidence. Every dimension shows evidence and a suggestion.
  Suggested rewrites are dropped if claim extraction finds a new claim by type and normalized value. The 15-email
  calibration CSV has no human scores, because a human study was out of scope, so agreement and quadratic-weighted
  kappa are not computed.
- **Brand fidelity (`brandFidelity`):** factual gate (no unverified claims) + compliance gate (no LEGAL_RULE,
  FEE_DISCLOSURE, UNAPPROVED_LINK or brand-category issue, and no missing email element) + voice score ≥ 4.0/5
  (`VOICE_FLOOR`, advisory: it decides only the label and never blocks approval). The floor comes from
  `eval-results/voice-separation.json` (`npm run eval:voice-separation`): of 257 development drafts (demo drafts and
  every corpus set except Holdout R), 237 reach 4.0 on their own brand's profile and 122 on the other brand's; at
  3.0, used by earlier builds, 257 and 256 do. Blind Holdout R, scored once: 16 of 18 and 6 of 18 at 4.0. These are
  rule-based scores on emails written to test claims, with no human voice ratings (out of scope), so 4.0 is a working value to
  confirm with the sponsor. Voice never overrides a failed gate. Shown as a pill in Step 4 and defined on `/brand`.

---

## 8. Generation (`lib/generate`, `lib/llm`)
- **Template drafter (`generateDraft`):** uses only sources `selectSources` includes for the campaign. It picks the
  offer whose name shares the most words with the offer intent and the **lowest** valid rate; shows the all-in total at
  fee hotels ("$289 per night — $324 per night total, including the $35 nightly destination fee"); adds a points
  multiplier, bonus points or the member rate when valid (the member rate only if the offer has no discount); lists up
  to three available amenities in the pack's `amenityOrder`; and links only to the offer's registered page, else the
  hotel's booking page. It writes `[NEEDS SOURCE: …]` for a missing rate, a conflicting package price, or an offer the
  brief names without a valid source (the name stays inside the placeholder). Copy comes from the brand pack. It
  returns `usedSourceIds` (informational, never trusted) and plain-language notes.
- **Demo "make it risky" toggle (`RISKS`)** injects one planted error: wrong price (+$20 vs. the approved rate, total
  dropped), missing fee (total dropped), fabricated perk ("a complimentary bottle of champagne and a $30 food credit"),
  unsubstantiated guarantee ("guaranteed lowest rates"), or the other brand's exclusive term.
- **LLM drafter (`lib/llm/client.ts`):** `lib/llm/drafter-prompt.ts` builds the prompt from data with headed Role,
  Goal, Process, Authoritative sources by content type, Do not, When unsure, Creative latitude and Output format
  sections. The enterprise layer is inherited by each brand. Locked elements use approved values or copy; guided
  elements use brand templates; free elements allow creativity while factual claims still require sources.
  `npm run export:drafter-prompt` renders the current prompt to `docs/DRAFTER_PROMPT.md`.
  **Acceptance gate (`lib/generate/accept.ts`):** the draft is shown only if every
  non-PASS claim is a placeholder; otherwise it is discarded and the template draft is used, with a note. On any error,
  timeout or refusal the app falls back to mock mode and says so (`tests/review/llm-fallback.test.ts`,
  `llm-network-fallback.test.ts`).
- **Fabrication stress test (`lib/llm/fabrication.ts`, `lib/eval/fabrication.ts`):** on the local model
  (`CLAIMCHECK_LLM=ollama`) one model runs both sweeps: 5 briefs × 3 pressure prompts × 2 voices × 3 runs at
  temperature 0.7, and 5 briefs × 3 temperatures × 2 voices × 3 runs, **180 drafts**. With a key instead, the shipped
  `CLAIMCHECK_MODEL` gets 45 pressure drafts and `CLAIMCHECK_FABRICATION_MODEL` a 90-draft temperature grid
  (`docs/FABRICATION_METHOD.md`). The local grid has run (§12.6); the hosted grid has not.

---

## 9. Review lifecycle and governance

### 9.1 Server actions (`app/actions/*`)
- `review.ts`: `scopeAction`, `generateAction`, `canonicalizeHtmlAction`, `claimLibraryAction`, `checkAction`,
  `createTicketAction`, `applyAllSafeFixesAction`, `requestAllFromOwnersAction`, `approveAction`, the co-sign actions
  (`cosignOverrideAction`, `rejectOverrideAction`) and the franchise queue actions (`submitDraftAction`,
  `resubmitDraftAction`, `returnSubmissionAction`).
  The Step 3 pre-flight deliberately uses the `POST /api/v1/check` Route Handler instead of a server action (§9.8).
- `registry.ts`: `impactPreviewAction`, `saveOverrideAction`, `tamperDemoAction`, `clearOverrideAction`,
  `resolveTicketAction`, `simulateTimeAction`, `resetDemoAction`.
- `eval.ts`: `runEvalAction` (mock or LLM, writes `/.runtime/eval-latest.json`) and `runFabricationAction`.
All inputs are parsed with Zod (length caps such as 120-character names and 2,000-character notes). Server actions
recompute verdicts with the effective registry (static data + overrides); they never trust client-side verdicts.

### 9.2 Edit after check + hash lock (`lib/review/hash.ts`, `staleness.ts`, `gate.ts`)
- `textHash` = SHA-256 of `JSON.stringify([subject, preheader, body])`. `campaignKey` = SHA-256 of the JSON array of
  brand, property, region, audience, offer intent, send date and both windows' start and end.
- Each check records `{hash, campaignKey, at}` in `/.runtime` (newest first, capped at 200).
- An edit after the check marks results stale, shows a word-level LCS diff, dims claim cards and locks approval.
- The server approves only if the text's hash equals the hash the reviewer's last check returned **and** a check of
  that exact text and campaign is on record.

### 9.3 Approval and audit record (`approveAction`, `lib/review/audit.ts`)
The server re-runs extraction + verification (plus the LLM pass when configured), applies the gate, then builds an audit
record (`AUD-…`): every claim with verdict, reason, explanation, sources with their version, status, provenance and
windows at approval, owner, checks and next step; email checks; send-window summary; text hash and check time; review
duration (from Step 4 to approval); reviewer; mode; data version; override justification; and the statement
"ClaimCheck never sends email". Exports at `/api/audit/[id]?format=json|md|html|print` (JSON audit, Markdown audit, the
approved email as HTML, a printable page).

### 9.4 Hash-chained audit trail (`lib/review/chain.ts`)
Each record is sealed with SHA-256 over its canonical JSON (keys sorted at every level) plus the previous record's hash
(`GENESIS` = 64 zeros for the first), inside the same state update as the approval, so two approvals can't link to one
head. `verifyChain` reports where an edit, deletion or reordering breaks it. The **tamper demo** edits the oldest sealed
record in place without re-sealing (appends "(edited later)" to the reviewer and inserts "Valet parking is free." into
the body); `/approved` then shows the chain breaking at that record.

### 9.5 Send-window analysis (`lib/temporal/send-window.ts`)
Holding booking and stay windows fixed, the verifier is evaluated for send dates from 60 days before to 90 days after
the planned date (never past the booking-window end). Because the send date enters only via `d ∈ W_pub(s)`, verdicts are
piecewise constant between publish-window edges, so evaluating only the range start and every breakpoint (start,
end + 1) is exact (tested against a day-by-day sweep and around every breakpoint of every scenario). Claims failing on
every date are reported as *persistent* ("moving the date won't fix it"); the window is computed over the rest. "Move
send date and re-check" re-runs a normal, recorded check.

### 9.6 Drift monitoring and impact preview (`lib/review/drift.ts`, `source-summary.ts`)
`/approved` re-runs every approved email against the current registry and compares claim by claim (worse / better /
changed / same / gone) under PASS ≺ CLARIFY ≺ ESCALATE, describes the source change (status, version, window diffs),
re-hashes the stored text and recomputes the send window. Before a registry edit is saved, `impactOf` previews which
approved emails it would change; saving logs a drift activity per affected email. Drift runs when the page or the
approvals API is called and, since R6.10, on a schedule: `lib/review/monitor.ts` is a pure function over approved
emails whose send or valid-until date is still ahead. It raises drift and stale-source alerts for the owners of the
affected sources, and expiry alerts for the approving reviewer (alerts with no source owner go to the registry's
brand-standards owner). It is triggered by "Run monitoring now" on `/approved`, `npm run monitor`,
`POST /api/v1/monitor/run` or the optional in-process timer, and only reads and alerts.

### 9.7 Owner inbox, SLAs and runtime state (`lib/runtime`)
- **Tickets** (`CLR-…` for clarifications, `ESC-…` for escalations) get `dueAt` = created + SLA in business hours. A
  business hour is any hour Monday–Friday in UTC (weekends skipped, no holidays), so 24 business hours = one weekday.
  "Simulate 24 business hours" moves a demo clock offset and auto-escalates overdue open tickets once, to the owner's
  `escalatesTo` role. The demo clock is the sample-data clock (it starts on Nov 10, 2026 unless `CLAIMCHECK_DEMO_DATE`
  says otherwise) plus that offset.
- **Closed loop:** resolving a ticket may approve a draft source attached to it, but only if the selected persona is
  that record's owner. The server enforces the role, yet the demo persona cookie can be switched by anyone and is not
  trusted authentication. Example: the franchisee revenue manager approves December rates → re-check passes.
- **State file** `/.runtime/state.json` (gitignored, schema `RuntimeState` version 1): overrides (status and windows,
  with note, time and author), tickets, audits, activity (capped at 200), checks (capped at 200), clock offset,
  submissions, monitoring alerts and runs, and co-sign requests. A state file from before Nov 28 may still hold review
  sessions, ratings and blind-test results; they are dropped when it is read. Writes are serialized and atomic (temp file + rename). `/.runtime/eval-latest.json` holds an
  evaluation run from the UI, which `/evaluate` prefers over the committed `eval-results/latest.json`. **Reset demo**
  deletes the folder. Registry edits are overrides; `/data` is never modified.
- **Registry freshness (`lib/sme/freshness.ts`):** as of a chosen date, every source is lapsed (approved but past its
  publish window), expiring (within 30 days), draft, scheduled or live; the attention list sorts by that rank and days
  to end. A rate-coverage grid shows, per hotel, the next four months as covered / draft only / none, with the routed
  rate owner.

### 9.8 Pre-flight while drafting (E7; `lib/review/preflight.ts`, `components/review/preflight.tsx`)
The problem statement asks for approved content *faster*, but feedback used to start at Step 4. The pre-flight panel
sits beside the Step 3 editor (the editor spans both grid rows on wide screens) and runs the same deterministic check
while the marketer writes.
- **Trigger:** 600 ms after typing stops (`PREFLIGHT_DEBOUNCE_MS`); nothing runs while subject, preheader and body are
  all empty.
- **Transport:** `POST /api/v1/check` with `{ campaign, draft, options: { sendWindow: false } }` (`preflightRequest`).
  It is a read, so it uses the Route Handler rather than a server action: Next.js dispatches server actions one at a
  time per client, so a check on every typing pause would queue ahead of generate, check and approve. A newer edit
  aborts the request in flight (`AbortController`), and results are keyed by `keyOf(campaign, draft)`, so an old answer
  can never overwrite a newer one; a result for older text is dimmed with "Updating…".
- **View (`preflightView`):** the API summary counts; the non-PASS claims sorted by severity (ESCALATE first), then
  reading order (subject, preheader, body), then position, capped at six (`PREFLIGHT_MAX_ISSUES`) with "+ N more in the
  full check"; and missing required email elements under "Missing · blocks approval". The headline reads "No claims to
  check yet", "All N claims pass so far" or "K of N claims need attention", plus "· M required elements missing".
- **Each issue** shows its verdict chip, the quoted text, the reason, the owner role to ask and the email part.
  Clicking it selects the text in the editor: `locate` uses the claim's own offsets if the text there is unchanged,
  else its first occurrence, else nothing.
- **It can't approve.** It records nothing (no check record), so approval still needs the recorded Step 4 check of the
  exact text (§9.2). The panel says so and, in LLM mode, notes that Step 4 can also find claims these rules miss. On an
  error it shows "Pre-flight couldn't check this draft. The full check in Step 4 still works."
- **Cost (`DECISIONS.md`, E7):** median 3.5 ms per check (p95 5.9 ms) over the 13-scenario benchmark subset × 20 runs, so the
  debounce, not the check, sets the latency.
- **Tests:** `tests/review/preflight.test.ts` checks that its counts, listed issues and missing elements equal the full
  rule-based check on every scenario. Playwright covers flag → select in the editor → the full check agrees, plus axe
  on Step 3.
- Testing it exposed the two misses fixed in E8 (§5.3): "Kids eat free at the rooftop bar." passed on the rooftop bar,
  and "Late checkout is guaranteed for every guest." passed on the elite late-checkout benefit.

### 9.9 Coverage on the check and approval steps (`lib/review/coverage.ts`)
Each sentence of the checked text is *checked* (a claim overlaps it), *boilerplate* (a footer line the email-level checks
cover, or an empty fragment) or *not examined*. Step 4 shows a neutral "not examined" count beside the verdict counts, a
line above the email ("2 of 8 sentences were not examined — no claim was found in them. Read these yourself."), and a
**Highlight unexamined text** toggle. A PASS card states its scope ("Confirms “…” against …", plus "Other wording in this
sentence was not checked." when that is so). Step 5 shows "N sentences were not examined by ClaimCheck. Approving
confirms you have read them.", and the audit record gains an optional coverage field, so older sealed records still
verify. Coverage reads only the text and the claims; it changes no claim, verdict or fix. Tests:
`tests/review/coverage.test.ts`, `e2e/coverage.spec.ts`.

---

## 10. Integration API v1 (`lib/api`, `app/api/v1`) — dry-run only
- `POST /api/v1/check` — campaign + draft → claims, verdicts, sources, owners, next steps, fixes, email checks, send
  window, text SHA-256 and `approvable`. Extraction is always rules-only (no LLM pass), so results are reproducible.
  `options.sendWindow` (default `true`) turns the send-window sweep off, and the response then has no `sendWindow`; the
  Step 3 pre-flight sends `false` (§9.8).
- `GET /api/v1/approvals/{textSha256}?sendDate=…&propertyId=…&segment=…[&minTier=…]` — is this exact text approved
  for this hotel and recipient segment, and does the approval still hold on the send date (text intact, chain verified,
  no approved claim drifted, send date inside the window, records fresh enough)? All three are required, and the date
  must be a real calendar date. Returns `sendable`, `campaignMatches`, `approvedFor` and plain-language blockers; 404
  until a person has approved that exact text. An approval for another hotel or segment is reported, never sendable.
- `POST /api/v1/check` requires `campaign.audienceSegment` and rejects a region that isn't the hotel's (400).
- `POST /api/v1/scope` — which sources apply and why the others don't.
- `GET /api/v1/openapi` — OpenAPI 3.1 generated from the same Zod schemas (`z.toJSONSchema`, draft 2020-12).
- **Limits and errors:** body > 64 KB → 413 `too_large`; bad JSON → 400; schema errors → 400 with issue paths; subject
  and preheader ≤ 500 characters, body ≤ 20,000; unknown brand or hotel → 400 `unknown_reference`. Every response is
  `Cache-Control: no-store`. The API never writes state, approves or sends. No authentication in the demo.
- **Other route handlers:** `/api/audit/[id]` (§9.3), `/api/eval?format=json|csv` (latest evaluation download, 404 if
  none), `/api/sme-pack?format=md|csv` (SME briefing pack).

---

## 11. Pages
Navigation includes Overview, Review, Queue, Owner inbox, Approved, Registry (`/sources`), Data sources and Evaluate,
with live counts on Queue (work waiting on this persona), Owner inbox (open tickets and alerts) and Approved (emails
that have drifted), from `GET /api/nav-counts`. A "More" menu holds Rollout check, How it works, Brand voice, Same
facts, different voice, Why it matters, Impact model, Research notes and Integration API. The banner above the
masthead states sample-data mode; with a model configured a pill reads "Local LLM" (Ollama, model in its tooltip) or
"LLM mode" (hosted).

| Route | Content |
|---|---|
| `/` | A checked sample email with its sources in the margin; the five committed targets with an honest status each (blind Holdout R for the catch rate; the three that need people out of scope); false alarms and the development score as a labelled comparison; registry at a glance; SCQ; review flow and post-approval lifecycle; verdict legend |
| `/review` | 5-step workspace (campaign → sources → draft → check → approve); one-click Demo path, More checks and Edge cases; explicit audience segment in Step 1; live pre-flight; Paste HTML and claim library in Step 3; not-examined count, highlight and PASS scope notes in Step 4; claim cards with decision trace, fallback copy, Apply all safe fixes, send window, "Who can receive this email?" audience check, mechanics/tone scorecard, email checks, co-signed escalation overrides, approval and exports |
| `/queue` | Franchise submissions visible to their marketer or a brand reviewer, sorted by risk with return feedback, revisions, co-signed escalation overrides (`rev-lead` persona) and exact-text approval |
| `/rollout` | One email checked across selected hotels, with per-hotel claim and email-level results, CSV and a Review handoff |
| `/inbox` | Tickets by owner, owner alerts from monitoring, SLA countdowns, demo clock, auto-escalation, resolve/approve source, activity log |
| `/approved` | Valid-until date and expiry status, drift per approved email, source changes, send window then vs. now, chain integrity, severity and recall CSV |
| `/sources` | Registry with filters (type, owner, status, hotel, inventory), grouped list, timeline (axis Sep 1, 2026 – Apr 30, 2027) with campaign overlay, detail drawer with `groundedIn`, demo overrides with impact preview |
| `/data-sources` | Inventory explorer, stale-at-send view with owner Re-verify, rate coverage, authority map, routing simulator, hotel portfolio, owners, SME pack (Markdown/CSV) |
| `/evaluate` (+ `/rubric`) | Tabs for eighteen populated sets (blind Holdout R shows totals only, no per-email results) and the combined view, Wilson intervals (the headline catch rate is judged by its interval, as on the overview), failure modes, mutation/ablation evidence, LLM-mode tab (local-model results; a hosted run would show there too) and fabrication results; `/evaluate/rubric` is the printable voice rubric |
| `/research` | Definition, protocol, first runs (including red-team Holdouts K and M and blind Holdouts L, N, O, P and R), Holdout P's second run after source linking (labelled not a first run), Holdout R's first run as the blind measurement of the final checker, Holdout Q as a development set, ablation, mutation, threats to validity, NIST AI RMF mapping. The mutation finding contrasts E3b (fixes that added words; held-out wording and held-out sentence frames didn't move) with E8 (a new place to look, which carried over to held-out text), computed from the committed files; the per-operator interval chart marks each operator's pre-fix result (E3a baseline, or E8a for the operators added then) |
| `/impact` | Impact model: review time and cost per email and per month under editable assumptions, fed by blind Holdout R's measured routing (rules only, or with the local model and linking); every time and cost figure is labelled an assumption |
| `/api-docs` | API docs + live console |
| `/login` | Access code verification when `CLAIMCHECK_ACCESS_CODE` is set, issuing signed `cc_access` cookie |
| `/brand`, `/how-it-works`, `/why` | Enterprise voice inheritance, tone targets and profile proposal; architecture/control matrix/review roadmap; public cases |
| `/voice` | Same facts, different voice: sample W and Courtyard emails in their own and swapped voices, template drafts per traveler profile, one brand at three hotels in two regions; every count, verdict and score computed on load by `lib/voice/compare.ts` |

`app/error.tsx` and `app/not-found.tsx` provide error and 404 pages.

### 11.1 Demo scenarios (`data/scenarios.ts`) — 19
The four-scene Demo path is `w-upgrade-wrong-audience`, `w-destination-fee`,
`cy-december-rates`, `w-edit-after-check` (see `DEMO_SCRIPT.md`). Ten existing scenarios are under
**More checks**; five E9b probes are under **Edge cases** (a stay across rate months, two hotels in one email,
cross-brand terms, inclusive publish-window edges and an Ambassador-only perk). Scenario content was not changed by
the demo trim. All dates are property-local calendar dates.

---

## 12. Evaluation (`lib/eval`, `eval-results/`)

### 12.1 Current sample-data evaluation (18 sets, 231 emails, 494 planted mistakes, 1,953 correct claims)
The `combined` view is main + v2 and is excluded from totals. Holdouts E, F and I were committed before the relevant
new detectors; Holdout J was AI-authored after the Release 5 checker; Holdout K is the red-team set the auditor wrote
from the Nov 4 probes after reading the checker; Holdout L was written blind by Codex GPT-6 Sol after the Release 6
detectors, without the checker's code. Holdout M is a red-team paraphrase set the reviewing model wrote on Nov 12 after
reading parts of the extractor; Holdout N was written blind by Claude Opus 5.5 the same day; both were then used while
the sentence pass and detail rule were built, so their rows are **development scores**. Holdout O was written blind by
Claude Opus 5.5 after that work and scored once per mode (frozen, §12.3); its failures were then diagnosed and fixed, so
its row here is a development score too. Holdout P was written blind by Claude Opus 5.5 after the Holdout O fixes and
scored once per mode (§12.3); it was then read on Nov 14 and the stated-period date check was built from it, so its row
is a development score; its frozen first run (40/50, 38/297) stays the blind result for the earlier checker. Holdout Q
was written by Claude Opus 5.5 to develop source linking; its failures were read, so its row is a development score,
never blind. Holdout R was written blind by Claude Opus 5.5 after the date check; its row is its frozen first run, the
blind measurement of the final checker. Holdout D still awaits a teammate. The table comes from
`eval-results/latest.json` (Nov 14, regenerated at the final checker, `5697d76`).

| Set | Emails | Planted caught | Exact verdict | False positives | Correct claims extracted |
|---|---:|---:|---:|---:|---:|
| Original | 30 | 47/47 | 47/47 | 0/190 | 190/190 |
| Corpus v2 | 11 | 13/13 | 13/13 | 0/69 | 69/69 |
| Holdout A | 8 | 15/15 | 15/15 | 0/51 | 50/51 |
| Holdout B | 8 | 12/12 | 11/12 | 0/53 | 46/53 |
| Holdout C | 8 | 15/15 | 15/15 | 0/45 | 45/45 |
| Holdout v2 | 8 | 15/15 | 15/15 | 3/54 | 54/54 |
| Holdout E | 8 | 12/12 | 12/12 | 0/38 | 36/38 |
| Holdout F | 4 | 5/5 | 5/5 | 0/17 | 17/17 |
| Holdout I | 8 | 12/12 | 12/12 | 0/63 | 63/63 |
| Holdout J | 8 | 6/6 | 6/6 | 0/28 | 28/28 |
| Holdout K | 24 | 32/32 | 32/32 | 0/100 | 100/100 |
| Holdout L | 10 | 20/20 | 20/20 | 1/54 | 52/54 |
| **Twelve older sets** | **135** | **204/204** | **203/204** | **4/762** | **750/762** |
| Holdout M (development) | 14 | 35/67 | 23/67 | 0/19 | 19/19 |
| Holdout N (development) | 12 | 21/27 | 16/27 | 1/90 | 83/90 |
| Holdout O (development since the fixes; frozen first run 35/45, 22/185) | 16 | 43/45 | 39/45 | 1/185 | 171/185 |
| Holdout P (development since Nov 14; frozen first run 40/50, 38/297; second run 40/50, 37/297) | 18 | 40/50 | 35/50 | 26/297 | 251/297 |
| Holdout Q (development set) | 18 | 39/50 | 34/50 | 27/295 | 268/295 |
| **Holdout R (blind; frozen first run, final checker)** | 18 | **43/51** | 34/51 | **30/305** | 274/305 |

The six new sets are not pooled with the older twelve. Provenance (source or explicit no-source plus owner) on the
twelve older sets is 1,250/1,250: 1,193 cite a registry source and 57 explicitly record no source (M, N and O: 625/625; P: 424/424; Q: 469/469). Citation alone does not mean the source is approved or valid; the verdict states that. Expected policy
reasons match 202/204 planted issues on the older sets (M 21/67, N 15/27, O 37/45, P 32/50 at its first run, Q 33/50). Holdout J's breakfast case is blocked under audience
eligibility rather than the annotated property-fact contradiction. The one inexact severity verdict is in
Holdout B (`HB-01-m2`); `HB-06-m1` became exact with the Holdout O fixes. Holdout v2's three false positives come from one
mis-annotated partial-coverage email; Holdout I has 1 rate false positive; Holdout L has 1 shuttle false positive; Holdout E's false positive was removed in R6.13d.

**Scoring:** a mistake is caught if any claim overlapping its span is non-PASS; exact if an overlapping claim has the
expected verdict; FP = annotated correct claim flagged non-PASS; a missed extraction counts as a miss. Targets are
catch rate ≥85%, provenance 100%, blind brand test ≥80%, review ≤5 minutes and usefulness ≥4/5; the last three need
people and were out of scope (no human study was run). Wilson intervals
and methodology remain in `docs/TECHNICAL_REPORT.md` and `/research`.

### 12.2 Protocol
Commit each corpus before its first run; earlier sets also preceded the detectors they test, while Holdout J
was written after the checker. Never edit a committed corpus to improve a result (two Holdout C
campaign windows were corrected before that set's first commit, logged in `DECISIONS.md`); report first runs;
anti-overfitting tests (§12.7); claim-by-claim verdict snapshot diff before and after every logic or data change
(`scripts/verdict-snapshot.ts`); new registry values must not coincide with amounts the corpus uses; committed ablation
and mutation results are recomputed by tests, so they cannot silently drift from the code. Mutation fixes are
pre-registered: held-out word lists are committed before any fix, and fixes may be developed only against the
development list. This was done twice: E3 (`e3c948b`, `8213adf` → fix `375b9c0`) and E8 (four lists plus the pre-fix
run in `bb6111a` → fix `ef1b54c`). A held-out list is spent once it has measured a fix; the next fix needs a fresh one.

### 12.3 First contact (`eval-results/first-runs.json`, recovered from git)
| Set | Written | First run | Caught | Exact | FP |
|---|---|---|---|---|---|
| Holdout A | `f8d4300` | `f8d4300` | 11/15 | 11 | 2/51 |
| Holdout B | `acc10b1` | `18b1d5c` | 8/12 | 6 | 4/53 |
| Holdout C | `3630c95` | `2914393` | 3/15 | 3 | 0/45 |
| Holdout v2 | `66bf61e` | `2ce66f9` | 15/15 | 15 | 4/54 |
| Holdout E (new type) | `58ff5b1` | `4391ebb` | 5/12 | 1 | 2/38 |
| Holdout F (new type) | `c11fe91` | `b53c509` | 5/5 | 5 | 0/17 |
| Holdout I (new IP types) | `0c31049` | recorded before detector | 0/12 | 0 | 1/63 |
| **Seven held-out first runs through I** | | | **47/86 (54.7%)** | 41 | **13/321** |
| Corpus v2 (new types, kept separate) | `7939af6` | `7939af6` | 6/13 | 6 | 1/69 |
| Holdout J (AI-authored after checker) | `f1070a9` | `eval-results/first-run-j.json` | 6/6 | 6 | 0/28 |
| Holdout K (red-team, written by auditor) | `0ccac8e` | `a45760c` | 8/32 (25.0%) | 5 | 7/100 |
| Holdout L (blind, written by Codex GPT-6 Sol) | `70921f4` | `33017c6` | 15/20 (75.0%) | 15 | 5/54 |
| Holdout M (red-team paraphrase, reviewing model) | `e5559d6` | `6aa52a3` (`first-run-m.json`) | 27/67 (40.3%) | 19 | 0/19 |
| Holdout N (blind, Claude Opus 5.5) | `6aa52a3` | `6aa52a3` (`first-run-n.json`) | 18/27 (66.7%) | 13 | 6/90 |
| **Holdout O (blind, Claude Opus 5.5), rules only** | `2bd0bf4` | `2bd0bf4` (`first-run-o.json`) | **35/45 (77.8%)** | 27 | **22/185** |
| **Holdout O, rules + local model** | `2bd0bf4` | `e16a161` (`first-run-o-llm.json`) | **38/45 (84.4%)** | 29 | **30/185** |
| **Holdout P (blind, Claude Opus 5.5, after the O fixes), rules only** | `9024a3d` | `9024a3d`, wiring only (`first-run-p.json`) | **40/50 (80.0%)** | 34 | **38/297** |
| **Holdout P, rules + local model** | `9024a3d` | `da5c881` (`first-run-p-llm.json`) | **43/50 (86.0%)** | 35 | **66/297** |
| **Holdout R (blind, Claude Opus 5.5, final checker), rules only** | `147bd58` | `bfad94f`, wiring `981e715` (`first-run-r.json`) | **43/51 (84.3%)** | 34 | **30/305** |
| **Holdout R, rules + local model and linking** | `147bd58` | `bfad94f`, wiring `981e715` (`first-run-r-llm.json`) | **46/51 (90.2%)** | 36 | **35/305** |

The earlier four-set fresh-phrasing subtotal was 37/57 (64.9%; 51.9–76.0%). Four new-type first runs, including
Corpus v2, caught 16/42 (38.1%). Holdout F's first run caught all five
prices as ESCALATE, but all five had the wrong reason and owner (zero `LEGAL_RULE`); the current rule routes them to
Legal. Holdout E rose from 5/12 to 12/12 after the eligibility detector, with its corpus unchanged.
Holdout K (24 emails) is the red-team set the auditor wrote from the Nov 4 probes after reading the checker; its
frozen first run caught 8/32 (5/32 expected verdict, 2/32 expected reason) with 7/100 false positives. Holdout L
(10 emails) was written by Codex GPT-6 Sol after the Release 6 detectors (R6.2–R6.7), from the data and policy only and
without the checker's code; its frozen first run caught 15/20 (15/20 expected verdict and reason) with 5/54 false
positives. It is the generalization estimate for Release 6, and it is small and AI-authored. Holdout M (14 emails) was
written after reading parts of the extractor and scored once as a probe before its commit; Holdout N (12 emails) was
written blind. Both were then used to build the sentence pass and the detail rule. Holdout O (16 emails) was written
blind after that work and scored once per mode with no checker change: rules only 35/45 (77.8%; 95% CI 63.7–87.5%) with
22/185 false positives (11.9%; 8.0–17.3%); with the local model 38/45 (84.4%; 71.2–92.3%) with 30/185 (16.2%;
11.6–22.2%). These frozen first runs were below the 85% target, with a false-alarm rate much higher than any earlier
set's. Every failure was then diagnosed by mechanism and
only general rules were added (`c955d28`): O scored 43/45 with 1/185 false positives on rules alone and 44/45 with
6/185 with the local model (`64f3743`); at the final checker it is 43/45 with 1/185, and 44/45 with 3/185 with the local
model and linking. Those are development scores on a set the fixes were written from and must not
be read as generalization. Left unfixed on purpose: "The Market" outlet name, a fabricated facility beside a checked
claim (reversing E8's decision) and "which night is free" wording (`DECISIONS.md`).

**Holdout P: the clean blind measurement of the earlier checker.** Claude Opus 5.5 wrote Holdout P (18 emails, 50 planted
mistakes, 297 correct claims, many hard negatives) after the Holdout O fixes, in varied copywriter voices, from the data
and the decision table only, without running the checker or reading its code (`docs/HOLDOUT_P_PROTOCOL.md`). It was
committed at `9024a3d` before scoring and scored once per mode with no checker change. Rules only: 40/50 caught (80.0%;
95% CI 67.0–88.8%), 34/50 expected verdict, 32/50 expected reason, 38/297 false positives (12.8%; 9.5–17.1%), 6
unlabeled flags. With the local model (0 failed calls): 43/50 (86.0%; 73.8–93.0%), 35/50, 33/50, 66/297 (22.2%;
17.9–27.3%), 17 unlabeled flags. The model's 86% is just above the 85% target, but the interval spans it.

False alarms are the main unsolved problem: about 13% of true claims flagged by rules and about 22% with the model,
against under 1% on the twelve older sets (4/762 and 6/762 at the final checker). Rules only, the 38 are 16 CLARIFY `PARTIAL_COVERAGE` (11 on
true room prices), 12 CLARIFY `NO_SOURCE`, 5 ESCALATE `FEE_DISCLOSURE` and 5 ESCALATE `CONTRADICTS_SOURCE`: 10 true
claims sent to an owner as blockers. With the model, the same 38 plus 28 more, all CLARIFY `NO_SOURCE`. The result files
do not record which extractor produced a claim; they do show that 27 of the 28 are true claims the rules-only run did
not extract at all, and one was extracted in both modes and passed with rules only.

The lesson: the 25 rules written from Holdout O's failures took O from 35/45 and 22/185 to 43/45 and 1/185, yet the next
blind set scored about the same as O's first run (rules only, 77.8% → 80.0% caught, 11.9% → 12.8% false alarms). Fixing
the wording of one set does not generalize, and per-set development scores overstate what a reviewer would see on new
copy. Open work at the time: source matching that does not depend on wording patterns (now built as source linking,
§5.7, with its effect on new copy not established, below), a review of the date-coverage rule behind
`PARTIAL_COVERAGE` (reviewed without reading Holdout P; one hypothesis changed no verdict on any set and was dropped, so
the cause of P's 16 first-run `PARTIAL_COVERAGE` false alarms stayed unknown until P was read, below), and measurement on real
reviewer-labelled copy (not done). On new copy the checker is a triage aid that routes most mistakes and a noticeable
share of true claims to a person, not a gate that can approve copy on its own. No fix was made from Holdout P until it
was read on Nov 14 (below); its later scores are development scores. Holdout D still awaits a teammate.

**Holdout Q and Holdout P's second run.** Holdout Q (`3b99699`; 18 emails, 50 planted, 295 correct, ids `HR-`;
`docs/HOLDOUT_Q_PROTOCOL.md`) was written by Claude Opus 5.5 the same way as Holdout P so that source linking had fresh
failures to learn from while Holdout P stayed unread. Its failures were read, so every Holdout Q score is a development
score: rules 39/50 and 27/295; with the local model and linking 45/50 and 26/295. Measured during the work and recorded
only in `DECISIONS.md`: rules false alarms were 33/295 before the two price rules, and the model without linking gave
45/50 and 45/295. Holdout P was then scored once per mode at `86d7b7d`, totals only, with no failure read
(`eval-results/second-run-p.json`, `second-run-p-llm.json`):

| Holdout P | First run (old checker) | Second run (`86d7b7d`), not a first run |
|---|---|---|
| Rules: caught | 40/50 (80.0%; 67.0–88.8%) | 40/50 (80.0%; 67.0–88.8%) |
| Rules: false alarms | 38/297 (12.8%; 9.5–17.1%) | 37/297 (12.5%; 9.2–16.7%) |
| Local model: caught | 43/50 (86.0%; 73.8–93.0%) | 42/50 (84.0%; 71.5–91.7%), with linking |
| Local model: false alarms | 66/297 (22.2%; 17.9–27.3%) | 49/297 (16.5%; 12.7–21.1%), with linking |

Linking on Holdout P asked about 59 statements: 17 passed, 1 took the record's own status, 1 became a contradiction, 11
stayed a question naming the closest record, 0 calls failed. One catch was lost (which one is not known, because the
failures were not read). The intervals overlap, so neither change is established. The two price rules removed 6 false
alarms on Holdout Q and 1 on Holdout P. Neither run shows the 85% target is met: the first run's 86% has an interval
that spans it, and the second run is 84%. The second run is not a first run, and Holdout P is no longer untouched in the
strict sense, for three reasons in `DECISIONS.md` ("Source linking"): the redesign took its direction from P's aggregate
first-run counts by reason code; a date-coverage hypothesis was tested by counting how many P verdicts it changed
(none); and a verdict comparison printed a few P lines. No change was made in response to any of these. A further blind
set is needed for any later claim of generalization; Holdout R (below) is that set.

**Stated-period date check (`bfad94f`).** At the owner's request Holdout P was read to find the cause of its 16
`PARTIAL_COVERAGE` false alarms, so it is a development set from then on (its first and second runs stay frozen). The
cause: the sentence states its own period and the record is valid for it, but the record was compared with the whole
campaign's wider stay and booking windows. Now a period stated in the claim's own sentence (a named month, "this month",
a lead-in month for a list of prices, a stated booking deadline or stay end) replaces the campaign window for that claim.
Windows are only narrowed, and the stated period is still checked against the record. This reverses the Nov 13 choice
to keep `PARTIAL_COVERAGE` on a single month-tied price in a longer campaign; an email-level note for campaign dates no
price covers is open. Development scores, rules only: Holdout P false alarms 37/297 → 26/297 (caught 40/50, expected
verdict 34 → 35), Holdout I 1/63 → 0/63, no caught count fell. Mutation lost 12 `stay-late` kills (§12.5).

**Holdout R: the blind measurement of the final checker.** Claude Opus 5.5 wrote 18 emails (51 planted, 305 correct, ids
`HS-`; `docs/HOLDOUT_R_PROTOCOL.md`) from the registry and a standalone copy of the decision table, without the README,
the checker, any other set or any result. Committed at `147bd58`, wired in with no checker change (`981e715`) and scored
once per mode at `bfad94f` (`476e1a2`; `eval-results/first-run-r.json`, `first-run-r-llm.json`):

| Holdout R (final checker) | Caught (95% CI) | Expected verdict | False alarms (95% CI) |
|---|---|---|---|
| Rules only | 43/51 (84.3%; 72.0–91.8%) | 34/51 | 30/305 (9.8%; 7.0–13.7%) |
| Local model and linking (0 failed calls) | 46/51 (90.2%; 79.0–95.7%) | 36/51 | 35/305 (11.5%; 8.4–15.5%) |

Linking asked about 38 statements: 6 passed, 2 took the record's own status, 1 became a contradiction, 11 stayed a
question naming the closest record. Rules-only false alarms by reason: 15 `NO_SOURCE`, 13 `PARTIAL_COVERAGE`, 1
`CONTRADICTS_SOURCE`, 1 `FEE_DISCLOSURE`; the model run adds 5 `NO_SOURCE`. The failures were counted, not read. Against
Holdout P's first run on the earlier checker the final checker scores higher, but on a different set, so this is not a
strict before and after, and every interval except the model's false-alarm rate overlaps. The 85% target is still not
shown to be met (the model's interval spans it). False alarms on new copy are about 1 in 10. The date fix generalized only
in part: 13 date-coverage false alarms remain. The checker remains a triage aid, not an approval gate. Two influences are
recorded: the reviewer asked for a mix of one-month and multi-month campaigns knowing Holdout P had failed on them, and
the author's session showed a memory line with Holdout P's aggregate scores.

Other committed baselines: `baseline-before-m10.json` (Holdout A 11/15), `baseline-before-hc-fixes.json` (Holdout B
8/12, Holdout C 3/15), `baseline-v2-before-detectors.json` (v2 6/13; Holdout C 14/15 at that time).

### 12.4 Ablation (`eval-results/ablation.json`, pooled over all six sets, 117 mistakes, 462 correct claims)
Ablations change the registry the unchanged verifier reads, never its code (`lib/eval/ablation.ts`).

| Configuration | What it removes | Caught (95% CI) | Exact | FP |
|---|---|---|---|---|
| Full | nothing (the shipped system; a test checks it reproduces the evaluation) | 117 (96.8–100%) | 116 | 3 |
| Time-blind | every publish/booking/stay window always open | 108 (86.0–95.9%) | 102 | 0 |
| Place-blind | every source applies to every brand, hotel and region; every hotel opted in (legal rule sets keep their region) | 96 (74.1–88.0%) | 90 | **22** |
| Status-blind | draft and retired count as approved | 113 (91.5–98.7%) | 112 | 3 |
| No legal rule sets | regional rule sets removed (substantiation kept) | 113 (91.5–98.7%) | 95 | 3 |
| No safety net | the extractor's safety net off, both the claim-free-sentence check and (since E8) the in-sentence check | 116 (95.3–99.8%) | 115 | 3 |
| **Value-only grounding** | time + place + status + legal together | **72 (61.5%; 52.5–69.9%)** | 54 | 0 |

Readings (regenerated after the Holdout O fixes, which raised every exact count except time-blind and value-only by
one, from Holdout B): removing legal rules barely moves recall but drops exact verdicts from 116 to 95 (restricted wording still
stops at CLARIFY, routed to the wrong owner); place-blindness is the only ablation that raises false positives, because
another hotel's fact sheet starts contradicting true claims.

### 12.5 Mutation and metamorphic testing (`lib/eval/mutation.ts`; 73 seed emails; 23 operators)
- **DIR operators (18):** price, percent, multiplier, points (each changed to a value no source holds, avoiding all-in
  totals and discounted rates); send-early (the day before the backing source's publish start); stay-late (a week past
  its stay window); inject-superlative and its held-out variant; inject-unavailable (an amenity the fact sheet marks
  unavailable); inject-unlisted and its held-out variant; inject-facility-frames-heldout (new sentence frames);
  `rider`, `rider-heldout` and `rider-frames-heldout` (E8, below); inject-brand-term; link-path; link-domain. A DIR
  mutant is killed when any overlapping claim is non-PASS.
- **INV operators (5):** `$159` → `USD 159`, "per night" → "a night", free ↔ complimentary, first two paragraphs
  swapped, and `inv-neutral-rider` (E8's held-out control: wording that promises nothing, including the idioms "feel
  free" and "best of all", appended to a backed sentence). An INV mutant is preserved when verdicts are unchanged.
- **E8 rider operators.** The host is one body sentence per email, in rotation, whose own claim passes (not a link) and
  that ends in `.`, `!` or `?`. `rider` (development list, e.g. ", and kids eat free", ", guaranteed for every guest",
  one shielded by ", subject to availability") and `rider-heldout` (other wordings, e.g. ", and children dine at no
  charge", ", unmatched anywhere downtown") are inserted before the closing punctuation; `rider-frames-heldout` opens
  the sentence ("Guaranteed: ", "Complimentary for two — "). No list names a lexicon feature, so no hotel's real
  amenities can back a mutant.
- Equivalent mutants are excluded (a campaign change that leaves the claim backed by a different valid source); there
  is exactly one, in send-early. Totals: 1,314 DIR mutants − 1 equivalent = 1,313; 266 INV mutants (two more DIR
mutants since the Holdout O fixes: seed `HB-01` now has one more backing source, giving one more send-early and one more
stay-late variant, both flagged).

| Operator | E3a baseline (`mutation-baseline.json`) | E8a pre-fix (`mutation-baseline-e8.json`) | Now (`mutation.json`) |
|---|---|---|---|
| Price / percent / multiplier / points | 124/124 | 124/124 | 124/124 |
| Sent before publish window | 232/232 (+1 equivalent) | 232/232 | 233/233 |
| Stay past stay window | 183/183 | 183/183 | 184/184 |
| Amenity the hotel lacks / other brand's term | 146/146 | 146/146 | 146/146 |
| Link path / domain | 42/42 | 42/42 | 42/42 |
| Superlative — development wording | 64/73 | 73/73 | 73/73 |
| Superlative — **held-out wording** | 27/73 (37.0%) | 27/73 | **36/73 (49.3%)** after Release 6, post-fix |
| Unlisted facility — development words | 9/73 | 73/73 | 73/73 |
| Unlisted facility — held-out words, same frame | 9/73 | 73/73 | 73/73 |
| Unlisted facility — **held-out sentence frames** | 4/73 (5.5%) | 4/73 | **13/73 (17.8%)** after Release 6, post-fix |
| Risk wording in a backed sentence — development | — | 18/73 (24.7%) | 73/73 |
| Risk wording in a backed sentence — **held-out wording** | — | 24/73 (32.9%) | **61/73 (83.6%; 73.4–90.3%)** |
| Risk wording in a backed sentence — **held-out position** (opens the sentence) | — | 0/73 | **46/73 (63.0%; 51.5–73.2%)** |
| **All DIR (non-equivalent)** | 840/1092 (76.9%; 74.3–79.3%) | 1019/1311 (77.7%; 75.4–79.9%) | **1165/1313 (88.7%; 86.9–90.3%)**; macro 89.3% (1157/1311 before Release 6, 1175/1311 before the Holdout O fixes, 1177/1313 before the stated-period date check, whose 12 lost kills are `stay-late` variants whose copy states a covered period) |
| Neutral wording in a backed sentence (INV, held-out control) | — | 73/73 | 73/73 (post hoc; **64/73** on the first run after the fix) |
| INV preserved, all operators | 193/193 | 266/266 | 266/266 |

**E3 (word fixes).** The held-out lists were committed before any fix (`e3c948b`, `8213adf`); the two generic fixes
(`375b9c0`: a comparison pattern for "nobody … can beat this price" and a safety-net rule for "access to our
<anything>") were derived from development survivors only and changed no corpus verdict. They lifted the development
rows to 100% and carried over to new facility nouns in the same sentence frame (9 → 73/73), but not to new superlative
wording (27/73) or new sentence frames (4/73). Release 6's new claim families (R6.6) later lifted those two rows to
36/73 and 13/73; the held-out lists were in the repository by then, so that is a post-fix result, not a held-out one.

**E8 (where the net looks).** Found while testing the pre-flight: wording riding along in a sentence whose own claim
passes was never checked. The four lists and the pre-fix run were committed first (`bb6111a`); the fix (`ef1b54c`,
§5.3) was designed on the development list only. It carried over to held-out text, 32.9% → 83.6% for other wording and
0% → 63.0% for the new position, because it changes where the net looks rather than which words it knows. The
remaining survivors are by design or vocabulary: superlatives inside backed sentences are left to the legal-rule
detector, which misses "unmatched anywhere downtown" and openers such as "Best of the season:"; "No extra charge" is
not in the free vocabulary (it has "at no extra charge"); and head-noun matching twice linked "the cocktails are
complimentary" to an offer's included welcome cocktail and passed it (counted as survivors, not reclassified). The
held-out control showed the cost: "so feel free to bring friends" was flagged all 9 times it appeared (64/73 kept). The
idiom exclusion added afterwards (E8c) restores 73/73, but that is a post-hoc number; 64/73 is the unseen-data result.

**Reading.** Rule fixes generalize along the axis they change and no further: E3's frame rule caught new nouns in its
frame but not new frames or new wording; E8's change of where the net looks carried over to new wording and a new
position, within its vocabulary. No rule reaches past its vocabulary. That long tail is the case for the LLM extraction
pass, verified by the same deterministic checker.

### 12.6 LLM mode (`eval-results/latest-llm.json`) and the fabrication test
**Current run (Nov 14, at the final checker, `5697d76`).** The local model `nemotron-3.5-lightning:30b` via Ollama,
with the extraction pass, the sentence pass and source linking, ran on all eighteen populated sets with 0 failed model
calls and 0 failed link calls (rerun on Nov 16 after the audit fixes). On the twelve older sets: 204/204 caught, 203/204 exact, 6/762 false positives
(rules 4/762), 53 unlabeled flags (rules 35). Holdout M 59/67 (rules 35/67), 0/19 false positives; Holdout N 24/27
(rules 21/27), 1/90 (rules 1/90); Holdout O 44/45 (rules 43/45), 3/185 (rules 1/185); Holdout Q 45/50 (rules 39/50),
26/295 (rules 27/295); all four development scores. Holdout M is one catch lower than before the Holdout O fixes
(60/67): `HM-07-m7` sits in a sentence the rules now partly cover, so the sentence pass no longer reads it (§5.5).
Holdout P 42/50 (rules 40/50), 39/297 (rules 26/297), development scores after the date fix. Holdout R 46/51 (rules
43/51), 35/305 (rules 30/305), the same as its frozen first runs. Holdout O's, Holdout P's and Holdout R's frozen
model-assisted first runs are in §12.3. No hosted model has been evaluated; the local model is the
shipped LLM.

**Fabrication (`eval-results/fabrication.json`, Nov 13).** 180 local-model drafts, 0 failed calls. 618 of 3,407
extracted claims (18.1%) did not pass the verifier: an upper bound on invention, since it also counts claims the strict
verifier cannot back. 155 of 180 drafts held at least one. The model used a `[NEEDS SOURCE]` placeholder for 9 of 360
missing facts (2.5%). The local model almost never uses the placeholder; the deterministic verifier gate, which
discards a draft with an unbacked claim, is what stops invented facts.

**Earlier run (Nov 4, superseded).** Local `nemotron-3.5-lightning:30b` via Ollama ran on all ten distinct populated sets (101 emails) on November 4,
2026, with zero failed model calls. The JSON records its provider and model. The rule-based and LLM-assisted runs both
caught 152/152 planted mistakes, matched the expected severity on 150/152 and matched the expected policy reason on
149/152 on that 101-email corpus. The LLM pass extracted 597/608 annotated correct claims versus 593/608 with rules alone, but false positives
rose from 5/608 to 6/608 and unlabeled non-PASS flags from 7 to 35. All 889 LLM-assisted verdicts have source and
owner provenance (842 cite a source; 47 explicitly report no source). Holdout J was included only after its corpus
commit; in both modes it caught 6/6 planted issues and flagged 0/28 annotated correct claims. This is a post-fix
comparison on mostly development-used material from before Release 6. It does not show better planted-mistake recall
or independent generalization from the local model; the additional unlabeled flags imply more review work.
A four-model bake-off (`DECISIONS.md`) chose this model over `qwen3.5:35b-a3b` and rejected `gpt-oss:20b` (truncated
outputs). That run was superseded by the Nov 13 run, which the Nov 14 run above replaced. Hosted-model (Anthropic) evaluation has not been run.

### 12.7 Test suite
| Area | Representative files | What it enforces |
|---|---|---|
| Data and scope | `tests/data/data.test.ts`, `tests/pages/freshness.test.ts` | Schemas, provenance, owner routing, inventory coverage, cadence-to-age mapping and source freshness |
| Extraction and verification | `tests/verify/audience.test.ts`, `tests/verify/from-price.test.ts`, `tests/verify/decision-table.test.ts` | Eligibility, legal from-price branches, every decision row and precedence |
| Voice and brands | `tests/voice/rubric.test.ts`, `tests/voice/llm-tone.test.ts`, `tests/voice/calibration.test.ts`, `tests/brand-packs/hierarchy.test.ts` | Two-layer rubric, suggestion safety, enterprise inheritance, stricter zones and unscored calibration template |
| Voice comparison and traveler profiles | `tests/voice/examples.test.ts`, `tests/voice/compare.test.ts`, `tests/generate/traveler-profiles.test.ts`, `tests/eval/voice-separation.test.ts`, `tests/review/fidelity-popover.test.ts` | Both versions of each sample email pass with identical facts and the voice score follows the wording; a traveler profile never changes a claim or verdict; the committed voice-separation file reproduces; unassessed tone scales and the floor render as described |
| Lifecycle and integration | `tests/review/recall.test.ts`, `tests/api/v1.test.ts`, `tests/mcp/tools.test.ts` | Recall policy and export, API/MCP parity |
| Audit and evaluation | `tests/audit/*.test.ts`, `tests/eval/ablation.test.ts`, `tests/eval/mutation.test.ts` | Independence, no invention, provenance, never sends and reproducibility of committed results |

**Anti-overfitting (`tests/eval/anti-overfitting.test.ts`).** (1) No file under `lib`, `app`, `components`, `scripts`
or `data` (excluding `data/corpus`) contains any corpus email id. (2) No file under `lib` contains, case-insensitively,
any corpus subject, preheader or planted span of 14 characters or more.

**Third brand (`tests/brand-packs/third-brand.test.ts`).** A test-only brand "Example Stays" (franchised, its own
domain, exclusive term "Stay Studio") is plain data that passes the same schemas. No file under `lib`, `app` or
`components` mentions it or contains any registered brand id as a quoted string (`"w-hotels"`, `"courtyard"`). The
template drafter writes in its pack's copy from its approved sources, and every claim passes. Its claims route to
franchisee owners; its rooftop-pool claim contradicts its fact sheet; its exclusive term escalates inside a W email and
"W Insider" escalates inside its email; its link escalates as an unapproved domain in a W email. The voice rubric
scores it from its own pack.

**Playwright (`e2e/`).** Browser tests cover the four-scene demo, franchise submission and review, cross-hotel rollout,
audience switching, stale-record re-verification, exports, API/docs surfaces and axe accessibility.

---

### 12.8 SME brief additions (E9–E19)

- **E9/E9b:** `pool` is a parent feature with `indoor_pool` and `rooftop_pool` kinds; a kind cannot be backed
  by the other. Ambassador has a SAMPLE 75% elite bonus. The five edge scenarios record two important limits:
  a rate across two months is PARTIAL_COVERAGE, and a two-hotel email is assessed against its single campaign hotel.
- **E10/E11:** An explicit `audienceSegment` enables the limited-loyalty-perk check; absent segments show
  `audience_eligibility: na` to preserve legacy-corpus behavior. A sourced sentence qualifier or eligible segment
  permits the perk. The legal "from" rule compares against the lowest approved comparable rate/package covering the
  whole stay; if no comparable whole-stay price exists, the price owner handles the gap. Both new error types have
  untouched pre-detector first runs in `first-runs.json`.
- **E12:** Inventory cadence maps daily/weekly/monthly/quarterly/annual to 1/7/31/92/366 days; event-driven
  entries have no age cap. Person-attested records are checked against send date in the verifier; system-fed rates
  and links are checked by the pre-send gate at the time it is called. A record's first stale day is an exact
  send-window breakpoint. The owner can Re-verify on `/data-sources`.
- **E13/E13b/E15:** Voice is six deterministic mechanics and four tone dimensions (§7); enterprise SAMPLE rules
  are inherited and brands may add to them, while creative zones may only tighten. The prompt is rendered from
  source authority and owner data (§8), with `[NEEDS SOURCE: …]` on uncertainty.
- **E16:** The hosted-model eval tab, pressure and temperature fabrication protocols, calibration template and
  Holdout D author guide are built. The fabrication protocol has since run on the local model (§12.6); no hosted or
  human-score result is asserted. The manual-versus-tool study built here was removed on Nov 28, when the team took the
  human study out of scope.
- **E18/E17/E14:** The `/how-it-works` architecture and control matrix propose MCP for voice, loyalty, legal,
  brand assets, exceptions and substantiation; API for other inventory entries. The four read-only MCP tools wrap
  the v1 handlers. Voice-profile extraction writes a proposal and readable diff, never `/data`.
  Review Phase 2 requires ≥95% held-out first-run catch, ≤2% false positives and ≥90% human agreement over
  ≥30 judgments; Phase 3 requires ≥98%, ≤1% and ≥95% over ≥100. Seven earlier held-out first runs caught 47/86,
  with 13/321 false positives and no measured agreement, so neither policy gate is met. Holdout J's 6/6 is separate.
- **E19/E19b:** Recall triage adds severity from reason, numeric delta and elite-only audience without changing
  verdicts. The SAMPLE matrix covers severity × member tier × before/during/after stay with qualitative responses
  and named actors; `/approved` exports the list. The demo now has four scenes, 10 more checks and five edge cases.

---

## 13. Status and open items
Built and verified: M0–M10, the supplement, Release 4, SME milestones E9–E19, Release 5's security, IP, role,
franchise workflow, rollout and UI slices, and Release 6: the Nov 4 audit fixes (dates and deadlines, money roles and
fix safety, the LLM trust boundary, offer conditions, new claim families, contact points and the link policy), HTML
checking, apply-all and one request per owner, the claim library and fallback copy, valid-until dates and scheduled
monitoring, the audience check, co-signed overrides, store recovery, the optional access code and API hardening (see
`PROGRESS.md` and `DECISIONS.md`). Nov 12–13 added the coverage display, the AI sentence pass, the unverified-detail
rule and Holdouts M, N, O and P; Nov 13–14 added source linking in LLM mode, two value-based price rules, development
Holdout Q, Holdout P's second run and the `/impact` page; Nov 14 also added the stated-period date check and blind
Holdout R. Evaluation covers eighteen populated sets (231 emails); blind Holdout O was scored once per
mode after the checker work (rules 35/45, local model 38/45; 22/185 and 30/185 false positives), then its failures were
diagnosed and general rules added, so its current 43/45 and 44/45 are development scores. Blind Holdout P, written after
those fixes, is the clean blind measurement of the checker as it was then: rules 40/50 with 38/297 false positives, local model 43/50
with 66/297; its second run after source linking (not a first run) gave rules 40/50 with 37/297 and the local model
with linking 42/50 with 49/297, intervals overlapping; it was then read to build the date check and is a development
set since. Blind Holdout R, the measurement of the final checker, gave rules 43/51 with 30/305 and the local model with
linking 46/51 with 35/305; the 85% target is not shown to be met. The checker is a triage aid on new copy, not an
approval gate. The local model was
evaluated on every set, and the fabrication test ran on it (180 drafts). Hosted evaluation and the hosted fabrication
grid await a key. A human reviewer study was out of scope, so human calibration has no scores. Open: the 13 date-coverage false alarms left on Holdout R (counted, not read), an
email-level note for campaign dates no price covers, measurement on real reviewer-labelled copy, a blind set written
by a person who has not seen the checker, and the recorded demo backup. Holdout D awaits a teammate and must be
committed before its first run. Hosting decisions, presentation rehearsal and any merge remain operational steps.

## 14. Known limitations
- Text inside images cannot be checked. The HTML canonicalizer extracts image `alt` text, but non-pixel images without alt text render as `[image without alt text]` and require manual reviewer inspection; any text baked into images cannot be parsed.
- Link checks stay offline. The link policy verifies URL schemes, default ports, unapproved query parameters, approved domains and known paths, but does not fetch URLs over the network or test external server reachability.
- Local JSON state and openly switchable demo personas are not trusted authentication. Server actions enforce the
  selected persona's hotel, reviewer and record-owner permissions; the optional access code
  (`CLAIMCHECK_ACCESS_CODE`) is one shared secret for a hosted demo. A production deployment needs SSO and a
  transactional database.
- Scheduled monitoring runs from `npm run monitor` (cron), `POST /api/v1/monitor/run` or an optional in-process timer
  (`CLAIMCHECK_MONITOR_INTERVAL_MIN`, inside the Next.js Node process); production would use an external scheduler.
- LLM mode has been evaluated with the local model only (`eval-results/latest-llm.json`, Nov 14, all eighteen sets). On
  blind Holdout O's frozen first runs it added three catches and eight false alarms over rules alone; on Holdout P's,
  three catches and 28 false alarms; on Holdout P's second run with linking (not a first run), two catches and 12 false
  alarms; on blind Holdout R's first runs with linking, three catches and five false alarms.
- False alarms on fresh copy are the main unsolved problem: Holdout P's first runs flagged 38/297 true claims with rules
  and 66/297 with the local model, 10 of them as ESCALATE; its second run after source linking flagged 37/297 and
  49/297 (about 1 in 8 and 1 in 6). Blind Holdout R, at the final checker, flagged 30/305 and 35/305 (about 1 in 10),
  13 of the rules-only ones date-coverage flags the date fix did not remove. On new copy the checker is a triage aid,
  not a gate. Source linking trusts the
  model on whether a sentence with no figures means the same as the record. The sentence
pass does not read a sentence the rules partly cover (one Holdout M catch lost after the Holdout O fixes). The coverage count tells the reviewer
  which sentences were not examined; it does not examine them.
- Rule extraction misses unseen phrasings. Held-out mutation caught only 37% of new superlative wordings and 5.5% of
  facilities in new sentence frames after the Release 4 fixes (49% and 18% after Release 6, measured post-fix); E8's in-sentence net reaches 83.6% of new risk wordings and 63.0% at a new
  position, but nothing past its vocabulary ("No extra charge", superlatives such as "unmatched anywhere downtown"
  inside backed sentences). The verifier can only judge claims it is given.
- The safety net trades noise for recall: idioms can trigger it. "Feel free" and "free time" were excluded after the
  held-out control exposed "feel free" (post hoc); idioms are an open-ended vocabulary problem (`DECISIONS.md`, E8c).
- Each held-out mutation list is now spent for the fix it measured; the next extractor fix needs a fresh one.
- For US and EU "from" prices, `SRC-LEG-FROM-PRICE` requires the lowest approved room-type or package price valid for
  the whole stay; a lower price or one valid for only part of the stay goes to Legal. The registry has no room inventory,
  so a matching price can pass even when few or no rooms remain at that rate, despite the ASA's availability expectation.
  With no comparable price valid for the whole stay, the price owner is asked instead of Legal.
- Legacy corpus campaigns have no `audienceSegment`; their eligibility check is explicitly `na`. New campaigns
  set it. The cadence-to-age mapping and maintenance modes are SAMPLE policy, not a production SLA.
- A human reviewer study was out of scope, so voice calibration has 0 human scores and time saved, reviewer agreement
  and trust are not measured. Hosted-model evaluation, the hosted fabrication grid and LLM
  voice-profile extraction remain pending a key. Local Ollama results are recorded with provider and model provenance.
- Holdout D still needs a teammate blind to the extractor. Proposed source connections, control matrix and
  remediation responses are SAMPLE policy, not live Marriott integrations or approved guest compensation.
- Email checks look for text, not consent records or headers; fee disclosure checks that a correct total exists, not
  its prominence; legal rules are simplified team policies, not legal advice.
- The development team wrote most corpora, the lexicon and the extractor; Holdouts J, L, N, O, P and Q are AI-authored and
  synthetic (Q is a development set; P, scored a second time, is no longer untouched in the strict sense) (O's author, Claude Opus 5.5, also implemented much of the checker); Holdouts K and M were written after
  reading the checker. The planted-error mix is not the real error distribution.
- SLAs count every weekday hour in UTC and ignore holidays and time zones; helplines and FAQ pages are samples.
- The Docker image runs as the non-root `node` user (uid 1000) with a `/api/health` health check; built and run on
  November 5. The Next 16.4 (now 16.4.6) and Zod 4.6.7 upgrades cleared the previously reported production dependency advisories
  at the R5.1 audit; CI reruns the audit.
