# ClaimCheck POC Architecture and Feature Handoff

**Snapshot:** 6 November 2026; evidence updated 14 and 16 November; final audit 18 November 2026; human reviewer study taken out of scope 28 November 2026 (the PDF copy matches this version)  
**Audience:** Capstone teammates preparing architecture and product slide decks  
**Project:** ClaimCheck, an Indiana University Kelley MSIS capstone sponsored by Accenture and framed around Marriott International marketing workflows  
**Status:** Working university proof of concept using fictional hotels and sample or cited public records. It is not connected to Marriott systems and never sends an email.

## 1. Executive summary

ClaimCheck helps a hotel marketer draft or paste a promotional email, then checks each factual promise against an approved authority registry before a person approves the exact text. Its central idea is **temporal authority**: a source is useful only if it is approved, applies to the chosen brand, hotel, region and audience, and covers the email's send date plus its booking and stay windows. A claim that looks true in a general sense can still be unsafe for this campaign—for example, a real elite benefit sent to all members, a rate that does not include a mandatory fee, or a valid offer whose publication window has closed.

The POC joins five capabilities into one workflow: **source-backed drafting**, **independent claim verification**, **owner-directed review**, **human approval with an audit record**, and **rechecking before send**. Optional AI can draft, find additional claims and score tone. The final verdicts come from deterministic rules and current registry data. The application exports approved copy and an audit record; an external email platform could call its dry-run API immediately before sending, but ClaimCheck has no send operation.

The prototype demonstrates an end-to-end control loop using two brand packs, four fictional hotels, 179 registry sources, 11 owner roles, 15 data-source inventory entries and 19 demo scenarios. The evaluation corpus and research tools test the checker, while the product UI demonstrates how a marketer, source owner and brand reviewer would act on its results.

### What the POC proves and what it does not

| Demonstrated in the running POC | Requires production integration or validation |
|---|---|
| Campaign-aware extraction and verification; source and owner trace; suggested fixes; reviewer and owner workflows; hash-locked approval; drift and freshness checks; dry-run API | Live Marriott systems of record; enterprise identity and SSO; real email-platform send hook; durable multi-user database; real owner SLAs; market-approved legal policy; representative live marketing evaluation |

## 2. Problem and user journey

Hotel marketing combines enterprise brand rules with property-specific facts and offers. A central team may own brand language, legal rules and loyalty terms, while a managed or franchised property owns local rates, fees, amenities and promotions. Source records also change over time. A marketer needs a fast answer to four questions: **What can I say? What backs it? Who can resolve a gap? Will it still be valid when the email goes out?**

The intended user journey is:

1. **Set campaign context.** Choose brand, hotel, region, audience or audience segment, offer intent, planned send date, booking window and stay window.
2. **See in-scope authority.** Inspect approved, applicable source records and why other records are excluded.
3. **Create copy.** Generate a template or optional LLM draft, paste plain text, paste HTML for canonical conversion, or insert blocks from the approved claim library. A live pre-flight panel gives early feedback while drafting.
4. **Check every claim.** The server extracts claims from subject, preheader and body; independently verifies them; shows verdict, reason, source, owner, decision trace, next step and any safe fix. It also checks whole-email requirements and shows a send-date window and audience eligibility sweep.
5. **Resolve and recheck.** Apply an individual safe fix or all safe fixes, revise copy, narrow the audience, or send unresolved items to the right owner. Any changed copy or campaign context needs a fresh check.
6. **Submit and approve.** A franchised-property marketer submits a checked revision to the brand review queue. A brand reviewer approves the exact checked text, returns it with comments, or uses a governed override. Escalation overrides require a second reviewer; legal blockers cannot be overridden.
7. **Maintain the approval.** The approved list shows validity, drift, audit integrity and recall severity. Monitoring raises owner alerts; an integration can ask the pre-send API whether the exact approved content is still sendable for the intended hotel, audience and date.

## 3. System architecture

The app is a single Next.js 16.4.6 and React 19.2.8 TypeScript application. Pages and client components present the workflow; Next server actions perform the review operations; route handlers expose integration checks, operational triggers and exports. Zod 4.6.7 validates domain and API data. The POC works without a model key or external network connection because drafting and extraction have deterministic paths.

```text
Property marketer / brand reviewer / record owner / evaluator
                       |
                       v
        Next.js pages and React review workspace
             |                         |
             | server actions          | dry-run HTTP API / stdio MCP
             v                         v
       Campaign + draft validation -> scope/source selection
             |                         |
             +-> template or optional LLM draft
             |                         |
             +-> rule extraction <-----+ optional LLM extra extraction
                       |
                       v
             deterministic verifier
           (legal -> conflict -> gap -> PASS)
                       |
             claim verdicts + whole-email checks
                       |
             safe fixes / owner tickets / reviewer queue
                       |
             human approval + exact-text hash + audit chain
                       |
             monitoring / drift / pre-send status
                       |
             export for an external email platform

   Read-mostly authority layer: data/* sample registry + brand packs
   Mutable demo layer: .runtime/state.json overrides, tickets, checks,
   submissions, approvals, alerts and activity
```

### 3.1 Code ownership by layer

| Layer | Main modules | Responsibility |
|---|---|---|
| Static authority data | `data/*`, `data/brand-packs/*` | Brand guidance, properties, sources, participation, owners, inventory, scenarios and labeled corpora |
| Domain contracts | `lib/domain/*` | Zod schemas, registry access, labels, brand inheritance and severity |
| Authority and scope | `lib/authority/*`, `lib/scope/assess.ts` | Decide which source or owner has authority for a claim and campaign |
| Extraction | `lib/extract/*` | Parse plain text or HTML and identify claim spans and types |
| Verification | `lib/verify/*`, `lib/pipeline.ts` | Recompute claim verdicts, email-level requirements, fixes and next steps |
| Time | `lib/temporal/*` | Source freshness and exact send-date sensitivity |
| Drafting and voice | `lib/generate/*`, `lib/llm/*`, `lib/voice/*` | Template and optional model drafting; claim library; voice scoring |
| Review governance | `lib/review/*`, `app/actions/*` | Check/approval locks, tickets, submissions, overrides, audits, drift and alerts |
| Demo persistence | `lib/runtime/*` | Validated local JSON state, serialized writes, SLA/demo clock and recovery |
| Integration | `lib/api/*`, `app/api/*`, `mcp/*` | Dry-run v1 endpoints, OpenAPI contract, exports, health and read-only MCP tools |
| Evaluation | `lib/eval/*`, `data/corpus/*`, `eval-results/*`, `scripts/*` | Labeled evaluation, ablation, mutation, study and fabrication protocols |

### 3.2 Trust boundaries

The drafter and verifier are independent. The verifier does not trust a draft's claimed citations or accept client-supplied verdicts. It re-extracts the final text and checks it against the effective registry. The optional model can add candidate claims only when its extracted quote appears in the text; model output is schema-validated. Each added claim is still judged by the deterministic verifier. A model draft with unsupported claims is discarded in favor of the template draft, except explicit `[NEEDS SOURCE: …]` placeholders that remain blocked until resolved. A failure, timeout or refusal in model mode falls back to deterministic behavior and is surfaced to the user.

The app has two source planes. Committed `data/*` files are the sample authority baseline. Demo edits in `.runtime/state.json` overlay allowed source fields such as status, windows and last-verified date; they do not rewrite the baseline. This distinction lets a demo show source change, owner resolution, drift and reset without changing the committed sample data.

## 4. Authority and data model

### 4.1 Core entities

| Entity | Key fields and meaning |
|---|---|
| `Campaign` | Brand, property, region, audience text, optional structured audience segment in legacy data, offer intent, send date, booking window and stay window. Current review approval and v1 check require the structured segment. |
| `EmailDraft` | Exact subject, preheader and body text. HTML input is converted to canonical text before checking. |
| `Claim` | A quoted span in one email part, with start/end offsets, claim type, parsed value and extraction provenance. |
| `Source` | Typed fact or rule with source ID, owner, status, version, scope, publish window, optional booking/stay windows, last-verified date, inventory ID, subject key and provenance. |
| `VerdictRecord` | `PASS`, `CLARIFY` or `ESCALATE`, a reason code, decision trace, matched source IDs, owner ID, explanation and suggested next step/fix. |
| `AuditRecord` | Approved exact text and campaign, reviewer, reviewed claims/results, source snapshots, email checks, validity, override details and hash-chain fields. |
| `Ticket` / `Submission` / `MonitoringAlert` | Owner work, franchise reviewer work, and post-approval drift or expiry work. |

The committed registry currently contains 179 sources: **25 rates, 9 fees, 20 offers, 18 loyalty perks, 4 property-fact records, 6 brand rules, 18 legal rules, 48 links and 31 partner-mark records**. Every source has an owner and a provenance classification. `SAMPLE` records say what they are modeled on; `PUBLIC` records carry a citation and URL. The four hotels are fictional: one managed W property, a franchised Courtyard, a managed Courtyard airport property and an EU Courtyard sample for regional-rule coverage. URLs used in the sample data use reserved `.example` domains.

The 15-entry data-source inventory maps source families to the system that would own them in production, their refresh cadence, stewardship role, and POC freshness policy. The 11 owner roles include managed and franchised variants for revenue, property operations and local marketing, plus enterprise loyalty, brand, legal, digital and partner-rights ownership. The route to an owner depends on claim type and the hotel's operating model.

### 4.2 Temporal authority test

For a source to back a campaign, the source must be approved; match the brand, property and region; have the hotel's required enterprise-campaign opt-in; include the planned send date in its publish window; and cover the **entire** booking and stay windows when those dimensions are bounded. Windows are inclusive. An empty scope means all values for that dimension. If a window is absent, that dimension is unbound. A partial overlap is insufficient to approve a promise made for the whole campaign. Since 14 November, when the claim's own sentence states a narrower period (a named month, "this month", a stated booking deadline or stay end), the campaign windows are first narrowed to that period for that claim, never widened, and the stated period is still checked against the record.

The source assessment distinguishes expired, not-yet-valid, out-of-scope, nonparticipating and partial-coverage cases so the user can see why an apparently relevant record was rejected. Freshness is a second time dimension: an approved record may have a valid window but be too old since its last verification. Person-attested records are checked against the send date; system-maintained feeds are checked at pre-send request time.

### 4.3 Authority hierarchy and brand packs

Authority is content-specific. Regional legal rules have first priority. Brand packs govern voice, names, restricted terms, assets, required elements and creative freedom. Loyalty sources govern program entitlements, with property exceptions represented explicitly. Enterprise campaign offers need property opt-in. Property sources govern local rates, fees, offers and amenity facts. The approved link repository governs URLs. Partner-mark records govern partner naming and use rights.

Brand packs inherit an enterprise baseline, then tighten or specialize it. Creative zones classify prices, fees, offer terms and footer as **locked**; offer framing and calls to action as **guided**; and subject line and imagery as **free** in the sample policy. W and Courtyard each supply copy templates, voice descriptors, banned/exclusive language, tone targets, fallback copy and styling. A new brand is registered through a new pack plus its property/source data; the checker is designed to avoid brand-ID conditionals in application logic.

## 5. Extraction and verification pipeline

### 5.1 Inputs and claim detection

The checker reads subject, preheader and body. Rule extraction detects prices and their roles (nightly, whole-stay, package, former, savings and per-person), fees and taxes, offer names and percentages, booking/stay dates and deadlines, loyalty benefits and tiers, amenities and property facts, brand terms, the full names of other hotels and brands (copy left over from another hotel's template), legal-risk language including named awards and star ratings, links, contacts, partner marks, distances and walking times, renovation claims, reviews and awards, competitor comparisons, urgency/scarcity claims, and offer conditions such as weekdays, minimum nights, advance purchase, blackout dates and refundability. The extractor associates related claims in a sentence so, for example, an offer condition is checked against the relevant offer rather than an unrelated record.

HTML paste goes through a canonicalization step that extracts visible text and link destinations, records image alt-text gaps and hidden-text observations, and identifies merge fields. The text produced by this step is what the POC checks and hashes. Image pixels and dynamically rendered content are outside its coverage. The merge-field logic distinguishes permitted personalization tokens from tokens that carry factual promises.

The optional LLM pass is an **extra extractor** for wording outside the rule patterns. It cannot independently make a claim pass. In LLM mode an **AI sentence pass** also asks the model which sentences state something checkable; a sentence that no claim covers and that the model marks checkable goes to a person as CLARIFY. The model can add scrutiny, never remove it, and a question with no figure is never flagged. Wording beside a passing claim that its source does not state (a schedule such as "open 24 hours a day", "every", "exclusive", an inclusion or a quantity) is checked as an **unverified detail** against the sources behind that sentence's other claims. If a claim is still missed by every pass, it cannot be verified; this is a known recall limit, and the check screen counts and highlights the sentences in which no claim was found so the reviewer reads them.

### 5.2 Deterministic verdict logic

`checkEmail()` extracts and merges candidate claims, runs `verifyClaims()`, then runs whole-email checks. The decision table is ordered and first-match-wins. Each claim gets one result and a reason:

| Priority | Result | Reasons and interpretation |
|---|---|---|
| Legal control | `ESCALATE` | Regional legal rule; missing mandatory-fee total price. These cannot be overridden. |
| Conflict or contradiction | `ESCALATE` | Unapproved or other-brand link; conflicting current sources; active property exception; ineligible audience; authoritative source contradicts the claim. |
| Information gap | `CLARIFY` | Expired or draft source, no opt-in, wrong scope, partial date coverage, stale source, unregistered link, unresolved placeholder or no source. |
| Supported claim | `PASS` | Approved, in-scope, date-valid source agrees with the value. |

The verifier uses 17 reason codes in total; if no evidence flag is set, it defaults to `CLARIFY / NO_SOURCE`. An explanation shows the relevant source and owner, or explicitly states that no source exists. The claim card also supplies a decision trace and a next action. These are policy decisions modeled for the POC, not a legal determination for a real campaign.

Checks go beyond exact number matching. For example, a stated nightly rate can match the rate grid but still escalate because the property has a mandatory nightly fee and the advertised total is missing. A loyalty benefit can exist but escalate if the campaign segment is too broad. A claimed free amenity can contradict a property fact that says the amenity is charged or unavailable. A link can be on a brand-approved domain yet still require clarification because its exact URL is absent from the repository; unsafe domains escalate. Suggested fixes draw from valid sources, approved fallback language, or explicit arithmetic from a sourced rate and fee. The **Apply all safe fixes** action rechecks after each round and undoes a round that causes an already passing claim to fail.

### 5.3 Whole-email and voice checks

Whole-email checks cover legally required unsubscribe and postal-address elements, plus brand-required terms and footer language. These appear beside claim results and participate in the approval gate. The POC detects their presence in text; it does not validate CRM consent, sender headers or delivery settings.

Brand voice is a separate scorecard. Six deterministic mechanics include concrete writing traits such as length, punctuation, reader address and brand register. Four tone dimensions compare the draft with the brand target: funny–serious, formal–casual, respectful–irreverent and enthusiastic–matter-of-fact. A configured LLM can score all four tone scales; otherwise a lexical heuristic does, and a scale with no cue words is shown as not assessed and left out of the score. The "on brand" label needs a voice score of 4.0/5 (`VOICE_FLOOR`, from `eval-results/voice-separation.json`); it is advisory and never blocks approval. Voice feedback guides editing, while factual and legal verdicts remain the release control. A proposal-only tool can infer a candidate voice profile from past examples for Brand Standards to review; it does not silently rewrite the active brand pack.

## 6. Review, approval and post-approval controls

### 6.1 Drafting, fixes and owner resolution

The review workspace has five stages: **Campaign**, **Sources**, **Draft**, **Check**, and **Approve**. It supports deterministic template generation, optional model drafting, manual text, HTML paste, source-backed claim blocks, live pre-flight, an email preview, per-claim fixes and owner requests. The audience sweep evaluates who could receive the current copy; choosing a safer segment changes campaign context and marks the prior check stale. The send-window view shows the date range on which time-sensitive claims pass while holding booking and stay windows fixed. It also identifies problems that changing the send date cannot solve.

An unresolved claim can become a clarification or escalation ticket. A batch request groups open items by owner, so one owner receives one ticket for related claims. The owner inbox shows the item, source context, sample FAQ/helpline and a business-hour SLA. An owner can resolve the record or ticket; the marketer must recheck. The demo can advance time to trigger overdue escalation. The registry lets an authorized source owner preview how an override would affect approved emails before applying it, and the Data sources page lets owners re-verify stale records.

### 6.2 Franchise queue and human gate

For franchised hotels, a checked draft must be submitted to the brand queue. The queue sorts risk, shows the submitted revision and differences from earlier revisions, accepts reviewer return comments, and supports resubmission. A reviewer cannot approve their own submission. Managed-property copy still requires a reviewer for approval, but the franchise-specific pending-submission rule does not apply.

The approval action runs inside a serialized state update. It checks the server's recorded SHA-256 for the exact subject, preheader and body **and** the campaign key; re-verifies the same checked claim set, including any LLM-found claims; recomputes a result digest; and rejects approval if text, campaign, registry-derived results or franchise submission changed since review. A clean approval has no unresolved claims or failed email elements. A reviewer can justify certain nonlegal unresolved items with at least 20 characters; legal blockers always require a copy fix and recheck. If the override includes an `ESCALATE` claim, the request waits in the queue for a different reviewer to co-sign or reject it. The audit records both reviewers when co-signed.

The approved output contains an HTML email export and a Markdown audit report. The audit captures exact text, campaign, reviewer, check time, claim outcomes, source titles/versions/windows, owner routes, email-level checks, override rationale and the workable send window. A SHA-256 text hash binds the approval to the approved copy. Each new audit record links to the previous hash and has an HMAC-SHA-256 signature, allowing the UI and pre-send gate to detect record alteration or a broken chain. Local key storage is a demo mechanism; production would use managed keys and write-once audit storage.

### 6.3 Drift, monitoring, recall and pre-send

An approval is valid only while its assumptions hold. `driftReport()` re-verifies stored approved claims against the effective registry and compares outcomes, source versions/status/windows, text integrity and newly failing email checks. It also looks for newly extracted claims, so a checker update does not silently hide a new risk. The approved view shows valid-until, drift, integrity and recall severity; it offers CSV and printable report exports.

Monitoring checks approved emails still relevant to upcoming send dates and raises alerts for worse or missing claims, stale relied-on sources, expiring or expired approval and integrity issues. Alerts route to the relevant source owner or reviewer; owners can acknowledge them. Runs can be triggered in the UI, by a CLI/cron job, by an API route, or by an optional in-process timer. The prototype does not implement a production scheduler or notification channel.

The dry-run pre-send status answers whether the **exact text** is approved and currently sendable for a specified property, audience segment and send date. It checks campaign match, text hash, audit chain, current claim outcomes, source freshness and send window. It returns blockers instead of sending. The external email platform would remain responsible for the final send action.

## 7. User-facing feature inventory

| Route | What a teammate should understand or show |
|---|---|
| `/` | Business framing, review flow, headline evidence and the five committed targets, each with an honest status (met, not shown to be met, or out of scope for the three that need people). |
| `/review` | Primary five-step journey; demo scenes; sources; draft generation/paste/HTML; claim library; pre-flight; claim cards with PASS scope notes; "not examined" sentence count and highlight; fixes; audience and send-window views; approval (with the not-examined notice). |
| `/queue` | Franchise submissions, risk sorting, return/resubmit revisions, brand approval and second-reviewer override co-sign. |
| `/inbox` | Owner clarification/escalation tickets, grouped items, SLAs and monitoring alerts. |
| `/approved` | Approved emails, valid-until, drift, monitoring, recall, audit integrity and exports. |
| `/sources` | Source registry, filters, timeline and impact preview for demo overrides. |
| `/data-sources` | Inventory, freshness, authority map, owner index, governance simulator and SME briefing pack export. |
| `/rollout` | Check the same email across selected hotels; compare claim and whole-email outcomes by property. |
| `/brand` | Enterprise-to-brand inheritance, creative zones, tone profiles and proposal-only voice extraction. |
| `/voice` | The same message in two brand voices with the facts held fixed, the drafter's wording per traveler profile, and one brand across hotels and regions; results are computed on load. |
| `/evaluate`, `/evaluate/rubric` | Results for eighteen sets in rules and local-model mode, intervals (the headline catch rate is judged by its 95% interval, as on the overview), fabrication results and the printable voice rubric. |
| `/impact` | Review time and cost per email under editable assumptions, fed by blind Holdout R's measured routing; the time and cost figures are assumptions, not measurements. |
| `/research` | Research definition, first runs, ablation, mutation results, threats to validity and AI risk mapping. |
| `/api-docs` | OpenAPI-backed integration explanation and live dry-run console. |
| `/how-it-works` | Architecture, decision table, proposed control matrix and review roadmap. |
| `/why` | Public examples that motivate the risk. |
| `/login` | Optional shared access-code gate for a hosted demo. |

The application also includes error and not-found pages, a reset-demo control, accessibility-minded components, and route-based export endpoints. Screen details above describe current POC behavior; external source connections drawn in the Data sources and How it works screens are proposed integrations.

## 8. Integration surfaces and deployment

### 8.1 HTTP and MCP contracts

The versioned v1 API checks copy and approval status without approving or sending. Its monitoring endpoint updates local alert state:

| Endpoint | Purpose |
|---|---|
| `POST /api/v1/check` | Validate campaign and text/HTML draft, return canonical text if HTML, exact-text SHA-256, claims, verdicts, owner/source references, whole-email checks, audience sweep and optional send window. Requires a structured audience segment. |
| `POST /api/v1/scope` | Show included sources and excluded sources with reasons for a campaign. |
| `GET /api/v1/approvals/{hash}` | Look up approval status for exact text with send date, property and segment in query parameters. |
| `POST /api/v1/approvals/lookup` | Look up exact-text approval from the draft itself, including HTML canonicalization. |
| `POST /api/v1/monitor/run` | Trigger a monitoring run and return run information; this is an operational trigger, not an approval or send action. |
| `GET /api/v1/openapi` | Machine-readable OpenAPI 3.1 contract. |

The local stdio MCP server wraps the same v1 logic with four read-only tools: scope, lookup sources, check draft and approval status. It can let a Claude client inspect sample authority and test copy, but it cannot approve, edit a source or send. Separate unversioned routes serve health, audit print/export, evaluation and study exports, recall export and SME pack export.

### 8.2 Runtime and security shape

The POC uses Node.js 20 or newer, Next.js App Router/server actions, TypeScript, Tailwind CSS 4 and Zod. A two-stage Node 22 Dockerfile builds and runs the app as a non-root user; `/api/health` provides the container health check. Default use requires no API key or database. Optional providers are Anthropic via its SDK or local Ollama; provider failures fall back to mock mode. Environment variables in `.env.example` control provider, model, access code, API key, session/audit secrets, rate limit behavior, proxy trust and optional monitoring interval.

Server-side persona permissions protect actions in the demo: marketers are scoped to their property, reviewers approve or return submissions, and record owners edit or re-verify their records. In local demos anyone can switch persona; the optional shared access code protects a hosted demo, but is not enterprise identity. API clients can use a bearer or `X-API-Key` credential when configured. Signed browser cookies support UI calls. Requests are schema-validated and rate-limited in memory; the API has a request-size guard. The Next config sets CSP and common security headers. None of these demo controls substitutes for SSO, central secrets, multi-instance rate limiting, or a production security review.

The `.runtime` JSON store is single-process and serializes in-process mutations. It writes via a temporary file, retains a previous copy, and moves malformed state aside with a recovery note. It is suitable for a repeatable demo, not concurrent production instances. Evaluation artifacts live under `eval-results` and are committed snapshots.

## 9. Evidence and evaluation status

The current committed rules-only evaluation (`eval-results/latest.json`, regenerated 18 November 2026 after the final audit, which changed only Holdout P's development row) covers **18 populated test sets and 231 synthetic emails**. On the **twelve older sets (135 emails)** it caught **204 of 204 planted mistakes**, assigned the expected verdict to **203 of 204**, produced **4 false positives among 762 labeled correct claims**, and attached a source/owner or explicit no-source route to **1,250 of 1,250 verdicts**. These are mostly post-fix development scores on sample data. Four sets added on 12–13 November are not fully caught: red-team Holdout M (35/67) and blind Holdout N (21/27, 1/90 false positives) are development scores, because both were known while the AI sentence pass and the unverified-detail rule were built. Holdout Q (39/50, 27/295) was written to develop source linking, and Holdout P (now 40/50, 26/297) was read on 14 November to build the date fix, so both are development scores too. The derived combined corpus row is excluded from those totals, and teammate-written Holdout D is empty.

**Blind Holdout R's frozen first runs are the blind measurement of the final checker.** Claude Opus 5.5 wrote 18 emails (51 planted mistakes, 305 correct claims) after source linking and the stated-period date fix, from the registry and a standalone copy of the decision table only, without the README, the checker, any other set or any result; they were committed before scoring (`147bd58`) and scored once per mode with no checker change (`bfad94f`). Rules only caught **43 of 51** (84.3%; 95% CI 72.0–91.8%) and flagged **30 of 305** correct claims (9.8%; 7.0–13.7%); with the local model and source linking, **46 of 51** (90.2%; 79.0–95.7%) and **35 of 305** (11.5%; 8.4–15.5%). This is higher than Holdout P's first run on the earlier checker, but on a different set, so it is not a strict before and after, and every interval except the model's false-alarm rate overlaps. **The 85% target is still not shown to be met** (the model's interval spans it). False alarms on new copy are about **1 in 10** true claims; 13 of the rules-only ones are date-coverage flags the date fix did not remove. The failures were counted, not read. Two influences are recorded: the reviewer asked for a mix of one-month and multi-month campaigns knowing Holdout P had failed on them, and the author's session showed a memory line with Holdout P's aggregate scores. The checker remains a **triage aid, not an approval gate**.

**Blind Holdout P's frozen first runs are the clean blind measurement of the earlier checker.** Claude Opus 5.5 wrote 18 emails in varied copywriter voices from the registry and decision table only, after the Holdout O fixes; they were committed before scoring (`9024a3d`) and scored once per mode with no checker change. Rules only caught **40 of 50** planted mistakes (80.0%; 95% CI 67.0–88.8%) and flagged **38 of 297** correct claims (12.8%; 9.5–17.1%); with the local model, **43 of 50** (86.0%; 73.8–93.0%, just above the 85% target but with an interval that spans it) and **66 of 297** (22.2%; 17.9–27.3%). **False alarms are the main unsolved problem**: about 13% of true claims flagged by rules and about 22% with the model, against under 1% on the twelve older sets. Rules only, the 38 are 16 CLARIFY PARTIAL_COVERAGE (11 on true room prices), 12 CLARIFY NO_SOURCE, 5 ESCALATE FEE_DISCLOSURE and 5 ESCALATE CONTRADICTS_SOURCE; the model adds 28, all CLARIFY NO_SOURCE, 27 of them on true claims the rules-only run did not extract (the result files do not record which extractor produced a claim). The 25 rules written from Holdout O's failures took Holdout O from 35/45 and 22/185 to 43/45 and 1/185, yet Holdout P scored about the same as Holdout O's first run (rules only, 77.8% → 80.0% caught, 11.9% → 12.8% false alarms): fixing the wording of one set does not generalize, and per-set development scores overstate what a reviewer would see on new copy. On new copy the checker is a **triage aid** that routes most mistakes and a noticeable share of true claims to a person, **not a gate that can approve copy on its own**. Open work: source matching that does not depend on wording patterns (the model proposing which registry record a sentence relies on, the deterministic verifier still deciding), a review of the PARTIAL_COVERAGE date-coverage rule, and measurement on real reviewer-labelled copy. Source matching was then built as source linking in LLM mode (the model proposes a record, deterministic guards decide); Holdout P's second run after it (not a first run) gave 40/50 with 37/297 rules only and 42/50 with 49/297 with the model, intervals overlapping. Holdout P was then read on 14 November to find the date-coverage cause; the stated-period date check was built from it, so its later scores are development scores, and its frozen first runs stay its blind result.

**Blind Holdout O's frozen first runs measured the checker before its fixes.** Claude Opus 5.5 wrote 16 emails from the registry and decision table only, after the 12–13 November checker work; they were committed before scoring and scored once per mode with no checker change. Rules only caught **35 of 45** planted mistakes (77.8%; 95% CI 63.7–87.5%) and flagged **22 of 185** correct claims; with the local model, **38 of 45** (84.4%; 71.2–92.3%) and **30 of 185**. Both catch rates are below the 85% target, and the false-alarm rate is much higher than on earlier sets. Those failures were then diagnosed by mechanism and only general rules were added (`c955d28`); Holdout O now scores **43 of 45** with **1 of 185** false positives rules only and **44 of 45** with **6 of 185** with the local model (3 of 185 at the final checker with linking), but those are **development scores** on a set the fixes were written from, not generalization; Holdout P's first run, above, is the clean number for that checker. Earlier first runs tell the same story: blind Holdout L caught **15 of 20** with **5 of 54** false positives before fixes, red-team Holdout K **8 of 32**.

The local model (`nemotron-3.5-lightning:30b` via Ollama) is the shipped LLM and has been run on every set at the final checker with source linking (`eval-results/latest-llm.json`, 0 failed model calls, 0 failed link calls): on the twelve older sets it keeps 204/204 with 6/762 false positives; on the development sets it scores Holdout M 59/67, Holdout N 24/27 (1/90 false positives), Holdout O 44/45 (3/185), Holdout P 42/50 (39/297) and Holdout Q 45/50 (26/295); on blind Holdout R it gives the frozen first-run counts, 46/51 with 35/305. Holdout P's frozen model-assisted first run was 43/50 with 66/297. Holdout M is one catch lower than before the fixes (60/67): the sentence pass reads only sentences in which the rules found nothing, so an unsupported statement in a sentence the rules now partly cover (`HM-07-m7`) is no longer sent to the model. The fabrication stress test ran on it for 180 drafts: **618 of 3,407** extracted claims (18.1%) did not pass the verifier, and it used a `[NEEDS SOURCE]` placeholder for only **9 of 360** missing facts, so the deterministic verifier gate, not the drafter, stops invented facts. No hosted model has been evaluated. A human reviewer study was out of scope for this project, so time saved, reviewer agreement, trust and human voice ratings are not measured; representative real campaigns with verdicts and teammate Holdout D are also outstanding.

Supporting tests include unit and integration tests for source scope, decision rules, extraction, ownership, approval locks, monitoring, API contracts and audit invariants; Playwright browser and accessibility tests; ablation studies; and systematic mutation/metamorphic tests. The evaluation interface and `docs/TECHNICAL_REPORT.md` show intervals, failure modes and protocols. Any slide using the 204/204 figure should label it **post-fix synthetic evaluation**, and pair it with blind Holdout R's frozen first run on the final checker (43/51 rules, 46/51 with the local model and linking; 30/305 and 35/305 false positives), and with Holdout P's on the earlier checker (40/50, 43/50; 38/297, 66/297), so the evidence is not overstated.

**Against the five committed targets** (lib/eval/targets.ts; shown on the overview until Dec 7): results showing source and owner are **met** (100% on every set); planted mistakes caught is **not shown to be met** (blind Holdout R: 84.3% rules only and 90.2% with the local model, and both 95% intervals span the 85% target); reviewers telling W from Courtyard (≥ 80%), time per review (≤ 5 minutes) and usefulness (≥ 4 of 5) are **out of scope**: they need people, and a human reviewer study was not part of this project.

## 10. Known POC boundaries and production path

The rule extractor has finite coverage; a missed phrase is not verified unless the optional model finds it. HTML image text and actual browser-rendered variants are not inspected. The POC checks that required elements appear in text, but it has no live CRM consent, sender-header, booking-inventory or link-target validation. A fee total can be mathematically checked without proving how prominently a real email displays it. From-price checks use approved comparable rates, not live room availability. Legal and freshness policies are simplified sample rules and need market and owner sign-off.

The practical production path is to connect the authority inventory to revenue, loyalty, campaign participation, property facts, CMS/link management and exception systems; replace local personas with trusted identity and separation of duties; move state to a transactional database and the audit chain to write-once storage with managed keys; schedule monitoring outside the app; connect tickets to real owners and SLAs; wire the dry-run status into an email-platform pre-send hook; and evaluate against representative, independently labeled marketing copy. The POC's source-connection diagram, review roadmap and recall remediation matrix are proposals to discuss with those system owners, not existing Marriott integrations or approved policies.

## 11. Four demo stories that explain the architecture

1. **Right benefit, wrong audience.** A W email promises Gold Elite perks to all members. The loyalty source exists, but the campaign segment is ineligible, so the claims escalate. The audience sweep identifies Gold Elite and above as safe; changing the segment requires rechecking.
2. **Right rate, missing fee.** A W room rate matches the rate grid, but the $35 nightly destination fee is missing from the advertised total. The legal fee-disclosure rule escalates; a sourced total-price fix can clear it.
3. **Rate record awaiting approval.** A Courtyard franchise promo uses a December rate that is still a draft source. The checker clarifies, routes to the franchisee revenue owner, and the marketer rechecks after the owner approves the source. The marketer then submits the revision to the brand review queue.
4. **Edit after check.** A marketer adds a free-valet promise after a clean check. The text hash changes, so approval is disabled. A new check finds the promise contradicts the property record.

The live demo script in `DEMO_SCRIPT.md` gives the precise click path. These stories are useful slide examples because each isolates one control: **audience**, **legal total**, **owner authority**, and **exact-text approval**.

## 12. Suggested slide structure and reusable context

### Twelve-slide narrative

| Slide | Main point | Evidence or visual to use |
|---|---|---|
| 1 | ClaimCheck checks whether marketing promises remain authorized at send time. | One-sentence thesis and email example. |
| 2 | The problem is fragmented ownership plus time-dependent facts. | Brand/property/legal/loyalty source map. |
| 3 | Temporal authority is the decision principle. | Scope and three date windows. |
| 4 | The end-to-end workflow starts with marketer context and ends with an external send decision. | Seven-step user journey. |
| 5 | Architecture separates drafting from verification and approval. | Diagram in section 3. |
| 6 | Registry records are typed, owned, scoped and versioned. | Data model and 179-source distribution. |
| 7 | Deterministic checks produce PASS, CLARIFY or ESCALATE. | Ordered decision table plus fee/audience examples. |
| 8 | The user can resolve findings through fixes and owner tickets. | Review workspace, inbox and queue screens. |
| 9 | Approval binds the exact text and results to a human decision. | Hash lock, reviewer gate, co-sign and audit chain. |
| 10 | Validity continues after approval. | Send window, drift, monitoring and pre-send blockers. |
| 11 | Evidence is promising on synthetic data, with clear generalization limits. | 204/204 post-fix versus blind Holdout R scored once at the final checker: 43/51 rules, 46/51 with the local model and linking, 30/305 and 35/305 false positives (about 1 in 10); the 85% target is not shown to be met. Earlier, blind Holdout P scored once after the Holdout O fixes: 40/50 rules, 43/50 with the local model, 38/297 and 66/297 false positives, about the same as Holdout O's first run (35/45, 22/185). A triage aid on new copy, not an approval gate; false alarms are the main open problem. |
| 12 | A pilot needs live sources, trusted identities and an email-platform hook. | Production path and owner decisions. |

### Copy-ready context for a slide-generation assistant

> Build a slide deck about ClaimCheck, a working university proof of concept for source-backed hotel marketing email review. It uses sample and public-cited data for two brand packs and four fictional hotels; it is not connected to Marriott and never sends email. The central concept is temporal authority: each factual claim must have an approved source matching brand, property, region, audience and send/booking/stay dates. The user journey is campaign setup, source inspection, draft creation, deterministic claim checking, owner resolution, human approval of exact text, and post-approval monitoring plus dry-run pre-send status. Optional AI assists drafting, extraction and tone, but cannot decide a factual verdict or approve. Show PASS/CLARIFY/ESCALATE, the 179-source registry, franchise queue and owner inbox, hash-locked audit chain, and send-window/drift controls. Use 204/204 caught only as a post-fix synthetic result, alongside the blind first-run Holdout R result, the blind measurement of the final checker: 43 of 51 caught by rules, 46 of 51 with the local model and source linking, with 30 and 35 of 305 correct claims flagged (about 1 in 10), so the 85% target is not shown to be met. Holdout P's first run measured the earlier checker: 40 of 50 caught by rules, 43 of 50 with the local model, with 38 and 66 of 297 correct claims flagged. Holdout P and Holdout R are different sets, so this is not a strict before and after. Fixes written from the earlier blind Holdout O (35 of 45 on its first run, 43 of 45 after) did not carry over to Holdout P. False alarms are the main unsolved problem; on new copy the checker is a triage aid that routes work to people, not a gate that approves copy on its own. The check screen also counts the sentences in which no claim was found. Label source connectors and enterprise deployment controls as proposed, not implemented.

## 13. Repository evidence map

| Topic | Primary files |
|---|---|
| Product and demo | `README.md`, `DEMO_SCRIPT.md`, `data/scenarios.ts` |
| Domain and authority | `lib/domain/schemas.ts`, `lib/domain/registry.ts`, `lib/scope/assess.ts`, `lib/authority/map.ts`, `data/sources.ts` |
| Extraction and verdicts | `lib/pipeline.ts`, `lib/extract/*`, `lib/verify/verify.ts`, `lib/verify/decision-table.ts`, `lib/verify/email-checks.ts` |
| Review and governance | `app/actions/review.ts`, `app/actions/registry.ts`, `lib/review/gate.ts`, `lib/review/chain.ts`, `lib/review/drift.ts`, `lib/review/monitor.ts` |
| Time and freshness | `lib/temporal/send-window.ts`, `lib/temporal/staleness.ts`, `data/inventory.ts` |
| API and MCP | `lib/api/v1.ts`, `lib/api/openapi.ts`, `app/api/v1/*`, `mcp/claimcheck-server.ts`, `docs/MCP.md` |
| Evaluation and limits | `eval-results/latest.json`, `eval-results/latest-llm.json`, `eval-results/first-run-o.json`, `eval-results/first-run-o-llm.json`, `eval-results/fabrication.json`, `docs/TECHNICAL_REPORT.md`, `docs/HOLDOUT_O_PROTOCOL.md` |
| Runtime and deployment | `lib/runtime/store.ts`, `lib/auth/permissions.ts`, `proxy.ts`, `next.config.ts`, `Dockerfile`, `.env.example` |

**Presentation rule:** Treat screenshots, sample rates, fictional property names, source counts and evaluation metrics as POC evidence. Do not portray the proposed source connectors, policy matrix or email-platform handoff as live Marriott infrastructure.
