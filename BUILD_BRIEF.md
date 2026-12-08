# BUILD BRIEF — "ClaimCheck" POC for Marriott promo emails
### MSIS Capstone (Indiana University, Kelley) · Sponsor: Accenture · Target: Marriott International

You are building a complete, demo-ready proof of concept in this (currently empty) folder, working autonomously and end to end. Nobody will answer questions during this run. When you hit an ambiguity, make the most reasonable decision, record it in `DECISIONS.md` with a one-line rationale, and keep going. Do not stop to ask for confirmation. Do not stop after a milestone; continue to the next one until every milestone below is done, then polish.

---

## 0. How to work (read first)

1. **First actions:** `git init`, create `CLAUDE.md` (a short project summary + pointer to this brief), `PROGRESS.md` (the milestone checklist below, with checkboxes), and `DECISIONS.md`. Commit.
2. **Resumability:** this run may be cut off by usage limits and resumed later in a fresh session. After every milestone: update `PROGRESS.md`, run tests + build, and `git commit`. If you are a resumed session: read `CLAUDE.md`, `BUILD_BRIEF.md`, `PROGRESS.md` and `DECISIONS.md`, run the tests, then continue from the first unchecked item.
3. **Always leave the app runnable.** Milestones are ordered so that each one leaves a working demo. Never leave the main branch broken at a commit.
4. **Verify, don't assume:** after each milestone run `npm run typecheck`, `npm test` and `npm run build`. Fix failures before moving on. Start the dev server and hit the main routes with `curl` to confirm they render.
5. **Environment:** WSL (Ubuntu). Check `node -v`; if Node is missing or < 20, install Node 22 LTS via `nvm` (no sudo). Use npm.
6. **No secrets in git.** `.env.local` is gitignored; ship `.env.example`.

---

## 1. Project context (everything you need — you do not have access to the team's other documents)

**Capstone prompt (from Accenture):** "Whose Voice is it Anyway? Safeguarding Brand Identity & IP in AI." Generative AI is becoming the front door for customer communication, but brand and IP oversight hasn't kept pace. AI outputs misrepresent brands; companies have little visibility or control. Teams must pick a target, narrow to a use case, research it, and build a live proof of concept presented to Accenture employees (acting as clients). Final presentation: Dec 11, 2026.

**Team:** Aahan Bajaj, Toluwalase Iyelolu, Sphoorthi Malladad, Aashish Solipuram (technical lead for the POC).

**Target:** Marriott International. Multi-brand company; ~66% of rooms are franchised (outside owners run the hotel and pay to use the brand), ~32% managed. At franchised hotels, promo emails are often written by the owner's staff, and Marriott must approve local marketing before it goes out. Some brands (e.g., Bvlgari) retain rights to names/logos, which limits what AI may generate.

**Insight that defines the project (confirmed with Accenture, Oct 9):** Making AI *sound* like a brand is the easy part. The hard part is making sure **every factual claim** in a marketing email is backed by an approved source that applies to **this hotel and region** and is **valid on the send, booking and stay dates**. The team calls this **temporal authority**.

**Final problem statement:** *How do we help property marketers get approved content out faster, while showing who backs each claim and whether it is still current before anything is sent?*

**Scope (locked):**
- 1 channel: promotional emails
- 2 brands: **W Hotels** and **Courtyard by Marriott**
- 1 city / one test hotel scenario (one W property + one Courtyard property in the same city)
- Public data + clearly labeled **sample** data only. The team has NO access to Marriott internal data or systems.

**A "claim"** = any price, fee, offer, loyalty perk, or hotel fact in the email.

**Decisions Accenture approved (Oct 9):**
1. Every fact needs a valid, approved source.
2. Small scope (above).
3. One owner per content type: rates, loyalty perks, promotions, property facts, brand rules, legal rules each have their own owner.
4. Public and sample data only.
5. **Main success measure: the tool catches claims that have no valid approved source behind them.**

**Real-world evidence the app's "Why this matters" page should reference (summarize; don't overstate):**
- Air Canada (2024): a Canadian tribunal (Moffatt v. Air Canada) held the airline liable after its chatbot gave wrong fare/refund advice.
- UK ASA: banned "from" price ads by Hilton, Accor and Travelodge because advertised rates weren't genuinely available.
- Marriott (2023): Pennsylvania settlement of $225,000 over not showing resort fees up front.
- US FTC Rule on Unfair or Deceptive Fees (effective May 2025): ads for short-term lodging that show a price must show the total price including mandatory fees.
- Takeaway: companies are accountable for what their ads and chatbots say, even if AI wrote it.

**Designed review flow (from the team's deck — implement this faithfully):**
1. Enter details: brand, hotel, region, send date, booking window, stay window.
2. Pull approved sources: only those that match this hotel, region and dates.
3. Draft and split: write the email, then extract every price, offer, perk and hotel fact as a claim.
4. Check every claim: approved source? applies to this hotel? valid on these dates?

**Each claim gets exactly one of three results:**
- **PASS** — has a current, approved, in-scope source and the value matches. *(e.g., a confirmed Courtyard rate)*
- **CLARIFY** (ask the owner) — information is missing, expired, or not yet valid; routed to that claim type's owner. *(e.g., December rates not set yet)*
- **ESCALATE** (to a person) — sources conflict, the claim contradicts an approved source, or a legal/regulatory rule applies. *(e.g., "Lowest price guaranteed" in the EU)*

**Non-negotiable principles:**
- The tool **never invents** a price, offer, perk or fact. If it can't confirm one, it clarifies or escalates.
- **A human always makes the final send decision. The app never sends email.** It only exports an approved draft + audit record.
- Every result shows its **source and owner** (target: 100%).

**Evaluation plan the team committed to (implement as a built-in harness):**
- 24 test emails with mistakes planted on purpose (e.g., missing resort fee, expired offer, perk the hotel doesn't offer). Because mistake locations are known, catch rate is countable.
- Targets: planted mistakes caught **≥ 85%** (primary) · results showing source and owner **100%** · reviewers can tell W from Courtyard emails **≥ 80%** · time to review one email **≤ 5 min** · reviewer usefulness rating **≥ 4/5**.

---

## 2. What to build

A web app called **ClaimCheck** (subtitle: "Temporal authority checks for brand marketing emails — POC"). Audience for the demo: Accenture consultants. It must look professional, load fast, and work fully **offline with no API key** (deterministic mock mode), with an optional live LLM mode.

### Stack (decided — don't relitigate)
- Next.js (App Router, latest stable) + TypeScript (strict) + Tailwind CSS. shadcn/ui-style components are fine (write them locally; keep dependencies modest).
- Zod for all schemas. Data lives in versioned TypeScript/JSON files under `/data` (no external DB). Runtime state (clarification tickets, escalations, approvals, audit log, reviewer ratings) persists to a local JSON file under `/.runtime/` via server actions/route handlers, gitignored, with a "Reset demo" button.
- Vitest for unit tests. Playwright smoke test for the main flow if time allows (Milestone 8).
- Optional LLM via the official Anthropic TypeScript SDK. `ANTHROPIC_API_KEY` and `CLAIMCHECK_MODEL` (default `claude-sonnet-5-5`) from env. If no key, or any LLM call fails/times out, fall back to the deterministic implementation and show a small "Mock mode" badge. **The demo, tests and evaluation must all work in mock mode.**

### Architecture (keep the verifier independent from the generator)
```
/data          brands, properties, sources (authority registry), legal rules, owners, test corpus
/lib/domain    zod schemas + types
/lib/scope     source selection: which sources apply to (brand, property, region, dates)
/lib/extract   claim extraction (deterministic rules engine; optional LLM extractor whose output is validated and merged)
/lib/verify    temporal-authority checks + decision table → PASS / CLARIFY / ESCALATE
/lib/voice     brand voice scoring (secondary): heuristic rubric + optional LLM rubric
/lib/generate  draft generation (template-based mock; optional LLM constrained to in-scope sources)
/lib/eval      evaluation harness + metrics
/app           UI routes
```
**Defense in depth:** the generator may tag which source it used, but the verifier must re-extract claims from the final rendered text and verify them from scratch, never trusting the generator's tags. Say this on the "How it works" page — it's a key design point.

### Domain model (adapt names as needed)
- **Brand**: id (`w-hotels`, `courtyard`), name, voice descriptors, do/don't rules, banned phrases, required elements (e.g., unsubscribe/footer, terms link), brand-exclusive vocabulary (terms that must NOT appear in the other brand's emails), IP/asset rules.
- **Property**: id, brandId, name, city, region (`US` | `EU`), amenities list (what it does and does NOT have), mandatory fee (e.g., destination fee per night, or none), status.
- **Source** (an entry in the *authority registry*): id, claimType (`rate` | `fee` | `offer` | `loyalty_perk` | `property_fact` | `brand_rule` | `legal_rule`), title, value payload (typed by claimType), ownerId, scope {brandIds, propertyIds, regions}, `publishWindow` (when it may appear in sent marketing → checked against send date), `bookingWindow`, `stayWindow`, status (`approved` | `draft` | `retired`), version, provenance (`PUBLIC` with URL + citation, or `SAMPLE`), lastVerified date.
- **Owner**: id, role, team, e.g. Revenue Management (rates/fees), Marriott Bonvoy Loyalty team (loyalty perks), Regional/Property Marketing (offers/promotions), Property Operations (property facts), Brand Standards (brand rules), Legal & Compliance (legal rules). Use role names, not invented real people.
- **Campaign**: brandId, propertyId, region, audience, offer intent (free text), sendDate, bookingWindow, stayWindow.
- **Claim**: id, exact text span (start/end offsets in the email), claimType, normalized value (amount + currency + per-night/total; percent; points multiplier; perk name; date range; amenity), confidence, extractor (`rules` | `llm`).
- **Verdict**: claimId, result (PASS/CLARIFY/ESCALATE), reasonCode, human-readable explanation, matchedSourceId(s), ownerId (always present — if no source matched, the owner is the default owner for that claimType), list of individual checks with pass/fail (approved? in scope for property? in scope for region? publish window covers send date? booking window covers campaign booking window? stay window covers campaign stay window? value matches?), suggested fix (only ever using approved values).

### Decision table (implement exactly, make it a pure function, unit-test every row)
Evaluate in this order; first match wins.
| # | Condition | Result | reasonCode |
|---|---|---|---|
| 1 | Claim triggers a legal rule for the campaign region (e.g., superlative/guarantee language like "lowest price guaranteed", "best rate anywhere" without an approved substantiating source; EU price-comparison claims) | ESCALATE | `LEGAL_RULE` |
| 2 | Price shown for a property with a mandatory fee, and the email does not state the total price including that fee (US FTC fee rule) | ESCALATE | `FEE_DISCLOSURE` |
| 3 | Two or more approved, in-scope, date-valid sources disagree on the value | ESCALATE | `SOURCE_CONFLICT` |
| 4 | An approved, in-scope, date-valid source contradicts the claim (wrong price, wrong % off, wrong points multiplier, amenity the property explicitly lacks, other brand's exclusive perk/term) | ESCALATE | `CONTRADICTS_SOURCE` |
| 5 | Matching source exists but is `retired` or its windows have ended before the send/booking/stay dates | CLARIFY | `EXPIRED` |
| 6 | Matching source exists but is `draft`, or its windows start after the campaign dates (e.g., December rates not set yet) | CLARIFY | `NOT_YET_VALID` |
| 7 | Matching source exists but is out of scope (other property / other region / other brand) | CLARIFY | `OUT_OF_SCOPE` |
| 8 | Campaign dates only partially covered by the source's windows | CLARIFY | `PARTIAL_COVERAGE` |
| 9 | No source of this claim type mentions it at all | CLARIFY | `NO_SOURCE` |
| 10 | Approved, in scope, all windows cover campaign dates, value matches | PASS | `VERIFIED` |
Document the table on the "How it works" page. Note in `DECISIONS.md` any edge case you resolve.

### Pages / UX
Global: top nav, persistent subtle banner "Sample data for a university capstone — not Marriott data or systems." Use **text wordmarks only**; do not use or recreate real Marriott, W or Courtyard logos. Clean, consultant-grade design (neutral palette, one accent color per brand for chips/badges, generous whitespace, clear typography). Responsive down to laptop width; keyboard accessible; good empty and loading states.

1. **`/` Overview** — one-screen pitch: problem statement, the 4-step flow as a visual, the three verdicts, "Start a review" CTA, and live headline metrics from the latest evaluation run.
2. **`/review` Review workspace (the core demo; make it excellent)** — a stepper:
   - **Step 1 Campaign:** brand, property (filtered by brand), region, audience, offer intent, send date, booking window, stay window. Include 3–4 one-click **demo scenarios** (e.g., "W holiday weekend — clean", "Courtyard business promo — December rates not set", "W pool party — perk not offered", "EU price guarantee").
   - **Step 2 Sources:** show in-scope sources, and a collapsible list of excluded sources each with the reason excluded (out of scope / expired / draft / not yet valid). This visualizes temporal authority.
   - **Step 3 Draft:** either "Generate draft" (mock template or LLM, constrained to in-scope approved sources only) or "Paste my own draft" (important: franchise staff write their own). Editable subject, preheader, body.
   - **Step 4 Check:** email rendered with each claim **highlighted inline**, color-coded by verdict; clicking a highlight focuses its claim card. Side panel of claim cards: verdict chip, claim text, type, matched source (title, version, provenance), owner, the check list with ✓/✗, explanation, suggested fix. Summary bar: X pass / Y clarify / Z escalate, plus brand voice score (secondary, visually de-emphasized).
   - **Actions:** "Apply suggested fix" (only replaces with approved values, then re-checks), "Request clarification" (creates a ticket for the owner), "Escalate" (creates an escalation item), "Re-check".
   - **Step 5 Approve:** "Approve for send" is disabled while any CLARIFY/ESCALATE is unresolved. A reviewer may override only with a written justification (logged). On approval: export the email (HTML) and an **audit record** (JSON + human-readable Markdown) listing every claim, verdict, source, owner, dates checked, reviewer, timestamp. State clearly: "ClaimCheck never sends email."
   - A visible **review timer** (starts when Step 4 opens, stops at approval) to support the "≤ 5 min" metric; store durations.
3. **`/sources` Authority registry** — filterable table of all sources (type, owner, scope, windows, status, provenance). Detail drawer. A **timeline view** showing validity windows as bars with the campaign dates overlaid if a campaign is active. Simple editing of status/windows for demo purposes (writes to runtime overrides, not to `/data`).
4. **`/inbox` Owner inbox** — clarification tickets and escalations grouped by owner role; resolve with a note (e.g., owner "approves December rates" → flips a draft source to approved in runtime overrides → re-check passes). This makes the closed loop demoable.
5. **`/evaluate` Evaluation** — "Run evaluation" over the full test corpus in mock mode (and LLM mode if a key exists). Show: primary catch rate vs 85% target (big number, pass/fail), provenance coverage vs 100%, false-positive rate on correct claims, catch rate by error type, a per-email table (expandable to see planted vs. detected), a confusion matrix of expected vs. actual verdicts, and mean review time from stored sessions. Export results as CSV and JSON.
   - **Human study tools:** (a) "Brand blind test" — generates a randomized set of emails with brand names masked; reviewers guess W vs Courtyard; computes accuracy vs 80% target. (b) Usefulness survey (1–5 + comment) after each review; aggregate vs 4/5 target. (c) Printable voice rubric.
6. **`/how-it-works`** — architecture diagram (simple SVG/HTML), decision table, temporal authority explanation with a worked example, the generator/verifier separation, data labeling policy, limitations, and what a production version would need (connectors to rate/loyalty/offer systems, SSO roles, approval workflow integration, monitoring).
7. **`/why`** — the evidence cases above as cards, plus a short "risk if unchecked" framing. Keep claims accurate and modest.

### Sample data to create (clearly labeled SAMPLE)
- Fictional city **"Riverton"** (US), configurable from one constant. Properties: **"W Riverton"** and **"Courtyard Riverton Downtown"**. For EU/legal-rule tests add one sample EU variant property (e.g., "Courtyard Lisbon Sample", region EU) — note in DECISIONS.md that it exists only to exercise region rules.
- Amenities: W has rooftop pool ("WET deck" style), bar/lounge, spa, valet; Courtyard has fitness center, The Bistro, meeting space, **no pool, no spa, no valet**. Give W a mandatory destination fee (e.g., $35/night, sample); Courtyard none.
- Brand voice (team's interpretation of public positioning, labeled as such): **W** — bold, playful, provocative, nightlife/design/music, short punchy lines, confident second person; brand vocabulary like "Whatever/Whenever" service and "W Insider". **Courtyard** — practical, upbeat, efficient, for business and leisure travelers balancing productivity and comfort; plain language; avoids hype and nightlife slang. Each brand gets banned phrases and exclusive terms.
- Marriott Bonvoy loyalty perks as sample sources (member rate discount %, points multiplier promo with booking/stay windows, late checkout subject to availability, etc.).
- Rates: Nov 2026 approved rates for both properties; **December 2026 rates in `draft`** (the "not set yet" scenario); one **retired** fall offer; one offer with a future publish window; one deliberate **conflict** (two approved sources disagree on a holiday package price) to exercise SOURCE_CONFLICT.
- Legal rules: US FTC total-price/mandatory-fee rule (provenance PUBLIC with FTC citation); EU rule that superlative/price-guarantee/comparison claims require substantiation (provenance PUBLIC, cite EU Unfair Commercial Practices Directive at a general level); a general rule that "from $X" prices must be genuinely available for the stated dates (cite the ASA rulings at a general level). Keep citations to things you are confident exist; if unsure, mark the source SAMPLE rather than inventing a URL.
- Aim for ~35–50 sources total.

### Test corpus (the evaluation's credibility depends on this — follow carefully)
- **24 test emails** with planted mistakes (12 W, 12 Courtyard), plus **6 clean control emails** (3 per brand) with no mistakes, to measure false positives. Each email: campaign context + subject + body + a ground-truth file listing every planted mistake (exact text span, error type, expected verdict) **and** every correct claim with expected PASS.
- Planted error types (cover each at least twice): missing mandatory fee disclosure · expired offer · not-yet-valid rate (December draft) · perk/amenity the property doesn't offer · wrong price vs approved rate · wrong % or points multiplier · other brand's exclusive term/perk · stay dates outside offer window · unsubstantiated superlative/guarantee (incl. EU case) · retired source · out-of-scope offer (other property) · conflicting sources · fabricated claim with no source at all. Vary 1–3 mistakes per email; vary phrasing realistically ($199, USD 199, "199 dollars a night", "two-for-one", "double points", "2X points", "complimentary breakfast", etc.).
- **Anti-overfitting rules (mandatory):**
  - Write the corpus and ground truth **before** finalizing the extractor, then commit them. Do not edit the corpus afterward to make results look better (fixing a genuine typo in ground truth is OK — log it in DECISIONS.md).
  - The extractor and verifier must be generic: no code may reference test email IDs, and no special-casing of exact test strings. Add a unit test that greps `/lib` for corpus IDs and fails if any appear.
  - Additionally write **8 holdout emails** in a separate folder *after* the extractor is complete, phrased differently from the main corpus; report holdout results separately on `/evaluate`. Report all numbers honestly even if below target; if below target, list the failure modes rather than tweaking.
- Matching rule for scoring: a planted mistake counts as **caught** if a claim overlapping its span gets any non-PASS verdict; report "caught with correct verdict" as a stricter secondary metric. False positive = a ground-truth correct claim that gets non-PASS. Missed claim extraction counts as a miss.

### Deterministic mock implementations (must be genuinely decent)
- **Extractor:** rule-based, covering currency amounts and price phrasing, percentages, points multipliers, date ranges/month names, fees, "free/complimentary X", amenity nouns from a property-amenity lexicon, brand-exclusive terms, superlative/guarantee phrases, offer names from the registry. Normalize values. Unit-test each pattern family.
- **Generator:** template-based per brand voice, filling only from in-scope approved sources; never emits a value not present in a source. Optionally a "make it risky" toggle in demo mode that injects a planted error, to show detection live.
- **Voice scorer:** heuristic rubric (banned phrases, other-brand vocabulary, sentence length, exclamation density, required elements) → 1–5 per dimension with explanations.
- **LLM mode (optional):** used for drafting, an additional extraction pass (merged with rules output; LLM-only claims are still verified by the same deterministic verifier), and rubric voice scoring. Structured JSON outputs validated with Zod; timeouts and fallback. The verifier itself is always deterministic — say so in the UI.

---

## 3. Milestones (in priority order; check off in PROGRESS.md)

- **M0 Scaffold** — Next.js + TS + Tailwind + Vitest, lint/typecheck/test/build scripts, layout, nav, sample-data banner, README skeleton. Commit.
- **M1 Domain + data** — Zod schemas, owners, brands, properties, sources, legal rules. Unit tests validating all data against schemas. Commit.
- **M2 Scope + verifier** — source selection by brand/property/region/dates; decision table as pure function; unit tests for every row and the date-window edge cases (inclusive boundaries, partial overlap). Commit.
- **M3 Test corpus + ground truth** — 24 + 6 emails, committed before extractor finalization. Commit.
- **M4 Extractor + evaluation harness (CLI first)** — `npm run eval` prints the metrics table and writes `eval-results/latest.json`. Get honest numbers. Commit.
- **M5 Review workspace UI** — the full 5-step `/review` flow with inline highlights, claim cards, demo scenarios, approval gate, exports, timer. This is the demo centerpiece; spend the most design effort here. Commit.
- **M6 Sources registry + Owner inbox** — including runtime overrides and the closed loop (clarify → owner approves → re-check passes). Commit.
- **M7 Evaluate page + human study tools** — metrics dashboard, blind brand test, usefulness survey, CSV/JSON export, holdout set. Commit.
- **M8 Overview, How it works, Why pages + optional LLM mode + Playwright smoke test.** Commit.
- **M9 Polish** — visual consistency, empty/error states, accessibility pass, performance, README (setup, run, demo script, architecture, limitations), and `DEMO_SCRIPT.md`: a 5-minute click-by-click script for presenting to Accenture that shows (1) a clean pass, (2) December rates not set → clarify → owner approves → pass, (3) missing destination fee → escalate → apply fix, (4) EU guarantee → escalate, (5) evaluation results. Commit.
- **M10 If time remains** — iterate on extractor misses found in evaluation (generic improvements only, re-run, log before/after in DECISIONS.md), more demo scenarios, print-friendly audit report, Dockerfile.

---

## 4. Definition of done
- `npm install && npm run dev` works from a clean clone with no API key; all pages render.
- `npm test`, `npm run typecheck`, `npm run build`, `npm run eval` all pass/run cleanly.
- Every verdict in the UI shows source (or "no source found") and owner — provenance coverage 100%.
- Evaluation numbers are produced honestly from the committed corpus and shown on `/evaluate`, with holdout reported separately.
- The app never sends email and never displays a claim value that isn't in an approved source when it suggests a fix.
- README + DEMO_SCRIPT + DECISIONS + PROGRESS are up to date and the final state is committed.

Final message of the run: a concise summary of what was built, the evaluation results vs. targets, known limitations, and the exact commands to run the demo.
