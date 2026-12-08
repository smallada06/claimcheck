# ClaimCheck: Temporal Authority Checks for Brand Marketing Emails

**Technical report** · MSIS Capstone, Indiana University Kelley School of Business · Sponsor: Accenture · Target: Marriott
International · Team: Aahan Bajaj, Toluwalase Iyelolu, Sphoorthi Malladad, Aashish Solipuram (technical lead) ·
November 2026

> Sample data for a university capstone — not Marriott data or systems. Every number in this report is computed from
> files committed in `eval-results/` (commands in §12). Where a number has a 95% interval, it is a Wilson score interval.

---

## Abstract

Generative AI makes it cheap to write promotional email that *sounds* like a hotel brand. The hard part is making sure
every factual claim — every price, fee, offer, loyalty perk, hotel fact and link — is backed by an approved source that
applies to *this* hotel and region and is valid on the send, booking and stay dates. We call this property **temporal
authority**. ClaimCheck is a proof of concept that extracts every claim from a promotional email, verifies each against
an authority registry with a deterministic, priority-ordered decision table, and returns PASS, CLARIFY (an information
gap, routed to the owner of that content) or ESCALATE (a conflict, contradiction or legal rule, decided by a person),
always with its source and owner. A human approves; the tool never sends.

On the twelve older populated sample-data sets (135 emails, 204 planted mistakes, 762 annotated correct claims;
Holdout D is still empty), ClaimCheck catches 204/204 planted mistakes (203/204 with the expected verdict, 202/204 with
the expected reason) and flags 4/762 correct claims. This post-fix score overstates generalization: the four
fresh-phrasing first runs caught 37/57 (64.9%), while four new-error-type first runs caught 16/42 (38.1%) before their
detectors or rule changes. A ten-email blind set written by another model (Holdout L), committed before scoring, caught
15/20 (75%; 53.1–88.8%) with 5/54 false positives on its first run; a red-team set built from the Release 6 audit's
probes (Holdout K) caught 8/32 before its fixes. Four test sets were added on Nov 12–13, a development set later on Nov 13, and a final blind set on Nov 14. Red-team Holdout M caught 27/67 and
blind Holdout N 18/27 on their first runs; an AI sentence pass and an unverified-detail rule were then built while both
were known. Blind Holdout O (16 emails, 45 planted mistakes, 185 correct claims) was written after that work and scored
once per mode with no checker change: rules only caught 35/45 (77.8%; 63.7–87.5%) and flagged 22/185 correct claims
(11.9%; 8.0–17.3%); with the local model, 38/45 (84.4%; 71.2–92.3%) and 30/185 (16.2%; 11.6–22.2%). Both catch rates are
below the 85% target, and both false-alarm rates are far above the earlier sets'. Holdout O's failures were then
diagnosed by mechanism and 25 general rules were added (§6.5): O now scores 43/45 with 1/185 false positives on rules
alone and 44/45 with 3/185 with the local model and linking, but those are development scores on a set the fixes were written from,
not generalization. Blind Holdout P (18 emails, 50 planted mistakes, 297 correct claims), written after those fixes in
varied copywriter voices and scored once per mode with no checker change, is the clean measurement of the checker as it
was then (§6.8). Rules only caught 40/50 (80.0%; 67.0–88.8%) and flagged 38/297 correct claims (12.8%; 9.5–17.1%); with
the local model, 43/50 (86.0%; 73.8–93.0%), just above the 85% target but with an interval that spans it, and 66/297
(22.2%; 17.9–27.3%). The fixes written from Holdout O did not generalize: the next blind set scored about the same as
Holdout O's first run (rules only, 77.8% → 80.0% caught, 11.9% → 12.8% false alarms). False alarms on true claims are the
main unsolved problem, and on new copy ClaimCheck is a triage aid that routes most mistakes, and a noticeable share of
true claims, to a person; it is not a gate that can approve copy on its own. The model was then allowed one stated
exception to only adding scrutiny, *source linking*: for a claim with no source it proposes the registry record the
sentence relies on, and deterministic guards decide (§4.6). Developed on Holdout Q, a development set whose scores are
never blind, it was measured by scoring Holdout P a second time, totals only (§6.9). That second run is not a first run.
Rules only: 40/50 and 37/297 (12.5%; 9.2–16.7%); with the local model and linking: 42/50 (84.0%; 71.5–91.7%) and 49/297
(16.5%; 12.7–21.1%). The intervals overlap the first run's, so neither the fall in false alarms nor the lost catch is
established. Holdout P was then read to find the cause of its date false alarms, which led to a stated-period date check:
a period stated in the claim's own sentence replaces the wider campaign window for that claim (§6.10). From then on
Holdout P is a development set. Blind Holdout R (18 emails, 51 planted mistakes, 305 correct claims), written after both
changes and scored once per mode with no checker change, is the blind measurement of the final checker (§6.10): rules
only 43/51 (84.3%; 72.0–91.8%) and 30/305 false alarms (9.8%; 7.0–13.7%); with the local model and linking 46/51
(90.2%; 79.0–95.7%) and 35/305 (11.5%; 8.4–15.5%). That is higher than Holdout P's first run, but on a different set,
and every interval except the model's false-alarm rate overlaps. The 85% target is still not shown to be met, about 1 in
10 true claims on new copy is flagged, and the checker remains a triage aid, not an approval gate. On 180 local-model drafts written against briefs with deliberately missing facts,
618 of 3,407 extracted claims (18.1%) did not pass the verifier, and the model used a `[NEEDS SOURCE]` placeholder for
9 of 360 missing facts: the deterministic gate, not the drafter, is what stops invented facts. The original six-set
subtotal remains 117/117 (95% CI 96.8–100%) for the comparable ablation and mutation protocols.
An ablation shows that a value-only grounding check — "does any source, anywhere, say this value?" — catches 72 of 117
(61.5%); time, place, status and legal rules each catch mistakes no other layer does. Mutation testing over 1,313
generated mistakes flags 88.7% (86.9–90.3%; 1,165/1,313) and keeps the verdicts of all 266 meaning-preserving variants. On held-out
phrasings written before each fix, fixes that added words did not carry over — rules stalled at 37% for restricted
wording and 5.5% for fabricated facilities in new sentence frames — while a fix that changed *where* the safety net
looks did (other wording 32.9% → 83.6%, a new position 0% → 63.0%). We conclude that temporal authority must be checked deterministically for every claim, and that claim *extraction* needs a hybrid of rules and a language model for the long tail of phrasing — with the language model's claims verified by the same deterministic checker, and with the review screen saying plainly which sentences were never examined. Holdouts O and P show the hybrid's cost as well as its gain: on Holdout P's first runs the model added three catches and 28 false alarms. With source linking the cost is smaller: on blind Holdout R the model added three catches and five false alarms.

## 1. Introduction

**Situation.** Marriott wants an enterprise-wide AI capability, starting with W Hotels and Courtyard, that helps property
marketers at franchised and managed hotels get approved promotional content out faster. Roughly two-thirds of Marriott's
rooms are franchised (2025 Form 10-K), so much local marketing is written by owners' staff and approved by the brand.

**Complication.** Companies answer for what their channels say: a Canadian tribunal held Air Canada liable for its
chatbot's wrong fare advice (*Moffatt v. Air Canada*, 2024 BCCRT 149); the UK ASA has ruled against hotel "from" prices
that weren't genuinely available; Marriott settled with Pennsylvania in 2023 over resort-fee disclosure; and the US FTC's
rule on unfair or deceptive fees (16 CFR Part 464, effective May 2025) requires lodging ads that show a price to show the
total including mandatory fees. A model that is not tied to approved, current sources fills gaps with plausible prices,
perks and links; an upbeat brand voice encourages that "people-pleasing" (cf. sycophancy, Sharma et al., 2024); and a tool
that is slow or noisy will not be adopted.

**Question.** *How do we help property marketers get approved content out faster, while showing who backs each claim and
whether it is still current before anything is sent?*

**Contributions.**
1. A definition of **temporal authority** precise enough to test (§3), implemented as a pure decision table whose every
   row is unit-tested, with owner routing by content type and the hotel's operating model.
2. **Send-window analysis**: for a checked email, the exact range of send dates on which it remains valid, computed by
   evaluating the verifier only at publish-window breakpoints (proved equivalent to a day-by-day sweep by test).
3. **Post-approval drift monitoring**: approved emails are re-verified against the changing registry until their send
   date, with impact previews for registry edits and a hash-chained, tamper-evident audit trail.
4. An **evaluation protocol** that separates in-sample from first-contact results using git history, reports Wilson
   intervals, measures each layer's contribution by ablation, and stress-tests with mutation and metamorphic testing
   against pre-registered held-out vocabularies.

## 2. Background and related work

**Attribution and grounding.** Rashkin et al. (2023) frame attribution as whether generated text is supported by an
identified source; retrieval-augmented generation (Lewis et al., 2020) grounds generation in retrieved documents; fact
verification benchmarks such as FEVER (Thorne et al., 2018) classify claims as supported or refuted by evidence. Surveys of
hallucination (Ji et al., 2023) document how fluent models produce unsupported content. ClaimCheck shares the
claim-extraction-then-verification shape of these systems but adds what marketing compliance needs and open-domain
verification lacks: evidence must be *authoritative* — approved, owned, in scope and **in date** — not merely relevant.

**Time-varying truth.** Temporal databases distinguish when a fact is true in the modeled world (valid time) from when it
was recorded (Snodgrass, 2000); SQL:2011 standardized application-time periods. Interval relations (Allen, 1983) give a
vocabulary for comparing windows. Each registry source carries three valid-time windows (publish, booking, stay); the
verifier's coverage test is containment of campaign windows in source windows.

**Testing beyond accuracy.** Behavioral testing (Ribeiro et al., 2020) argues that held-out accuracy overestimates model
quality and proposes directional and invariance tests; mutation testing (DeMillo, Lipton & Sayward, 1978) measures a test
oracle's sensitivity by seeding known faults; metamorphic testing (Segura et al., 2016) checks relations between outputs
when the right output for one input is unknown. §5.4 applies these to a compliance checker.

**Risk frameworks.** The NIST AI Risk Management Framework (NIST AI 100-1, 2023) organizes AI risk work into Govern, Map,
Measure and Manage; its Generative AI Profile (NIST AI 600-1, 2024) names confabulation as a generative-AI risk. §9 maps
ClaimCheck's controls to these functions.

## 3. Problem formalization

**Sources.** A source *s* has a claim type, a value, an owner, a status ∈ {approved, draft, retired}, a scope
(brands B, hotels P, regions R; empty means all), optionally an enterprise campaign, a publish window W_pub and optional
booking and stay windows W_book, W_stay (absent means not date-bound). All windows are inclusive.

**Campaigns.** A campaign *c* names a brand b, hotel p, region r, send date d, and windows W_book(c), W_stay(c), with
d ≤ end(W_book(c)).

**Authority.**

> authoritative(s, c) ⇔ status(s) = approved ∧ b ∈ B(s) ∧ p ∈ P(s) ∧ r ∈ R(s) ∧ optedIn(p, campaign(s)) ∧
> d ∈ W_pub(s) ∧ W_book(c) ⊆ W_book(s) ∧ W_stay(c) ⊆ W_stay(s)

Since Nov 14 the windows are per claim: when the claim's own sentence states a narrower period (a named month, a stated
booking deadline or stay end), W_book(c) and W_stay(c) are first narrowed to that period, never widened, and the stated
period is still tested against the source (§6.10).

**Verdicts.** For an extracted claim κ the verifier computes seventeen flags (a legal rule of r's rule set is triggered; a
price at a hotel with a mandatory fee lacks the all-in total; a link leaves the approved domains; authoritative sources
with one subject key disagree; an approved property exception replaces the promised entitlement; a loyalty perk is
promised to an ineligible explicit audience; an authoritative source contradicts κ; the most relevant
non-authoritative source is expired, not yet valid, from a campaign the hotel declined, out of scope, or only partly
covers the dates; every person-attested backing source is stale at send; a link is not registered; the drafter left a placeholder; no source
mentions κ; an authoritative source supports κ). A pure function returns the first matching row of a fixed table
(Appendix A): legal rows first, then conflicts and contradictions (ESCALATE), then information gaps (CLARIFY), then
VERIFIED (PASS). **No flag means CLARIFY / NO_SOURCE: a claim never passes by default.** Every verdict carries a source
(or an explicit "no source found") and an owner.

**Send window.** With the booking and stay windows held fixed, SW(e, c) is the maximal run of send dates d′ around d on
which every claim of email *e* that can pass at all is PASS for c[d := d′]. Because d enters the verifier only through
d ∈ W_pub(s) and, for person-attested records, source age at d, verdicts are piecewise constant with breakpoints at
start(W_pub(s)), end(W_pub(s)) + 1 and lastVerified(s) + maxAgeDays(s) + 1. Evaluating the range start and every
breakpoint is exact. Claims that fail on every date are *persistent* ("moving the date won't fix it").

**Drift.** For an email approved against registry R₀ and the current registry R₁, drift = {κ : verdict_R₁(κ) ≻
verdict_R₀(κ)} under PASS ≺ CLARIFY ≺ ESCALATE. Impact analysis evaluates a proposed edit R₁ → R₂ the same way before it
is saved.

## 4. System design

```
Campaign + draft ─► Extract (rules ∥ optional LLM; LLM claims must quote the text) ─► Verify (deterministic)
                                                                                         │
 Authority registry (179 sample sources: rates, fees, offers, loyalty, facts, legal, IP) ├─► PASS / CLARIFY / ESCALATE
 rules, links; owners; opt-ins; exception register)                                      │    + source, owner, checks,
                                                                                         │      next steps, fix
 Owner inbox (SLAs, auto-escalation) ◄── tickets ◄────────────────────────────────────────┤
                                                                                         ├─► Send window
 Human approval (gate + SHA-256 hash lock) ─► audit record (hash-chained) ─► monitoring until send date (drift)
```

- **Generator–verifier separation (defense in depth).** The drafter (template or LLM) may tag the sources it used; the
  verifier ignores the tags, re-extracts claims from the final text and verifies each from scratch. An LLM draft with any
  claim the verifier can't back, other than a `[NEEDS SOURCE: …]` placeholder, is discarded.
- **Extraction** is rule-based (pattern families for prices, fees, percentages, multipliers, points, mechanics, dates,
  offer names from the registry, lexicon features, brand terms, retired names, restricted wording, links and
  placeholders), plus an *unreviewed-wording safety net*: a sentence with claim-like language that produced no claim
  becomes a CLARIFY, and so does free, guarantee or price wording that no claim in its clause accounts for (E8). An
  optional LLM pass adds claims that must quote the text verbatim and are verified identically.
- **Pre-flight while drafting.** The draft editor runs the same rule-based check through `POST /api/v1/check` a moment
  after typing stops (600 ms; a newer edit aborts the request in flight) and lists what wouldn't pass with its owner.
  It records nothing, so it can't approve; the recorded check is still the one approval locks to. Median cost 3.5 ms per
  check on the 13-scenario benchmark subset, so feedback arrives while the marketer is still writing rather than after.
- **Verification** applies the region's legal rule set first (restricted wording; total-price disclosure), then candidate
  sources by content type under the content authority map (legal → region; brand rules → brand; loyalty → Bonvoy terms,
  modifiable only via the property exception register; enterprise campaigns → campaign plus the hotel's opt-in; rates,
  fees, offers and facts → the property; links → the link repository).
- **Routing.** Owners are routed by content type and operating model (e.g., a franchised hotel's rate questions go to the
  owner's revenue manager, a managed hotel's to Marriott Revenue Management), with a response SLA, helpline, FAQ and an
  escalation role.
- **Approval** is blocked while any claim is CLARIFY/ESCALATE or a required email element (opt-out, sender address,
  terms) is missing. A reviewer can override with a logged justification, except for legal requirements: a claim on a
  legal rule (including the fee-disclosure rule) or a missing legally required element is fixed in the copy, never
  overridden. Approval also needs a recipient segment. The server re-verifies the claims the reviewer saw (rules plus the
  LLM-found claims stored with the check; the LLM is not called again) and refuses approval unless the text hashes to
  what was checked and the results match what the reviewer saw. ClaimCheck never sends email: approval exports HTML
  and an audit record.
- **Monitoring and audit.** The audit record stores the reviewed claim set, and approved emails re-verify those exact
  claims until their send date, so a claim only the LLM found stays monitored. Each audit record is sealed into a
  SHA-256 hash chain over its canonical JSON and the previous record's hash.

### 4.1 SME additions: eligibility, legal price, freshness and voice

The new **AUDIENCE_NOT_ELIGIBLE** row is sixth, after an active property exception and before contradiction. It
applies to a perk supported only by limited loyalty sources when an explicit campaign segment and the claim's
sentence neither guarantee eligibility. Legacy campaigns with no segment show `na`; their earlier corpus verdicts
remain comparable. The approved source's `audienceCopy` supplies a fix, rather than generated qualifier wording.

The US/EU `SRC-LEG-FROM-PRICE` rule evaluates a `from` rate or package against the lowest comparable approved
price valid for the entire stay at that property. Below that floor, or supported only for part of the stay, it yields
ESCALATE / LEGAL_RULE before fee disclosure or source conflict. When no comparable price covers the whole stay, the
price owner must resolve the gap. The fee rule still requires an all-in total at mandatory-fee hotels. Room inventory
is absent, so this cannot test actual availability at the advertised price.

Inventory cadence maps daily, weekly, monthly, quarterly and annual to 1, 7, 31, 92 and 366 days. Event-driven
records have no age cap. **STALE_SOURCE** is CLARIFY row 13, after PARTIAL_COVERAGE, when every person-attested
source that would back a PASS is too old at send. System-fed rates and links are checked at the time of the pre-send
call. The first stale day enters the exact send-window breakpoint sweep. The record owner can Re-verify on
`/data-sources`; with the current sample timestamps, every rate and link is stale today and the pre-send gate blocks
every approval until those records are re-verified.

Voice v2 separates six deterministic **mechanics** dimensions from the four [NN/g tone dimensions](https://www.nngroup.com/articles/tone-of-voice-dimensions/)
(Kate Moran, July 17, 2016). Each brand pack gives 1–5 targets for funny–serious, formal–casual,
respectful–irreverent and enthusiastic–matter-of-fact; W uses 2/5/4/1, Courtyard 4/3/2/3. These are team
interpretations of public positioning. Mock tone is a labeled lexical estimate from cue words; a scale with
no cue words is reported as not assessed and left out of the score (cue words in required boilerplate, links and
`[NEEDS SOURCE: …]` placeholders do not count). Configured LLM tone assesses all four scales with structured positions
and located verbatim evidence. The advisory "on brand" label needs a voice score of 4.0/5 (`VOICE_FLOOR`); it never
blocks approval. In `eval-results/voice-separation.json`, 237 of 257 development drafts reach 4.0 on their own
brand's profile and 122 on the other brand's (at the earlier 3.0, 257 and 256); blind Holdout R gives 16 of 18 and
6 of 18. The scores are rule-based, the corpus was written to test claims, and no human voice ratings exist (a human study was out of scope). Mechanics formulas are unchanged; required email elements
remain in the compliance gate, outside the voice score. The suggestion filter drops a rewrite if extraction finds
a claim with a new type and normalized value.

### 4.2 Enterprise policy, connections and recall

`data/brand-packs/enterprise.ts` defines SAMPLE do/don't guidance, required elements, IP rules, two extra banned
phrases and creative zones. Brands inherit and extend it and may only tighten a zone. Locked prices, fees, offer
terms and footer use approved copy; guided offer framing and CTA use templates; subject line and imagery are free
subject to factual verification. The drafter prompt is assembled from the authority map and routing data into Role,
Goal, Process, Authoritative sources, Do not, When unsure, Creative latitude and Output format sections.

The `/how-it-works` architecture diagram and control matrix pair each source category with a proposed system of
record, connection, cadence, owner, control and failure path. MCP is proposed for voice, loyalty, legal, brand assets,
exceptions and substantiation; API for the remaining categories. These are design proposals, not live Marriott
connections. A read-only stdio MCP server (`@modelcontextprotocol/sdk` 1.32.2) wraps four v1 handlers for scope,
approved source lookup, draft check and approval status. It cannot approve, write state or send. Voice extraction
from samples is also proposal-only and never changes `/data`.

Approved-email drift gains a SAMPLE recall severity and a CSV list. CLARIFY begins low or medium by reason code;
ESCALATE begins medium, or high for legal, eligibility and contradiction. A known price/points change of at least
10% or 25% adds one or two levels; Platinum/Titanium/Ambassador-only segments add one; severity caps at critical.
It prioritizes human review and never changes a verdict. The SAMPLE remediation matrix spans severity × tier ×
before/during/after stay and recommends qualitative apology, bonus points, on-property credit or a guest-services
call with actors, leaving all amounts and approvals to people.

### 4.3 Coverage on the review screen (Nov 12)

A PASS says a claim is backed; it says nothing about sentences in which no claim was found. `lib/review/coverage.ts`
splits the checked subject, preheader and body into sentences and marks each as *checked* (a claim overlaps it),
*boilerplate* (an opt-out, sender-address or terms footer line the email-level checks already cover, or an empty
fragment) or *not examined*. The check step shows a neutral "not examined" count beside the verdict counts and a line
above the email ("2 of 8 sentences were not examined — no claim was found in them. Read these yourself."), with a
toggle that highlights those sentences. A PASS card states its scope ("Confirms “<claim>” against <source>."), and, when
the rest of the sentence has no claim, "Other wording in this sentence was not checked." The approval step repeats the
count ("… Approving confirms you have read them.") and the audit record stores it. Coverage is computed from the text
and the claims only; it never changes a claim, verdict or fix (verdict snapshot: 0 differences).

### 4.4 AI sentence pass (LLM mode, Nov 12–13)

In LLM mode the model is also asked, sentence by sentence, whether each sentence states something checkable
(`lib/llm/triage.ts`). A sentence that no claim covers, that is not a footer line, and that the model marks checkable
(or leaves unanswered) becomes one unreviewed claim. The deterministic verifier can only send that claim to a person
(CLARIFY); it can never pass. A "not checkable" answer never removes a rule claim or changes a verdict. So the model
can add scrutiny but never remove it. (Source linking, §4.6, is the one stated exception to the model only adding
scrutiny; the sentence pass itself is unchanged.) A question with no figure ("Wrapping up the year with meetings in Riverton?") is
never turned into a flag (commit `fe35840`): replaying cached model answers, that filter cut flags on unlabeled text
from 74 to 63 with no catch lost on any set. Rules-only mode is unchanged.

The pass reads only sentences in which the rules found nothing. Once a rule claim partly covers a sentence, another
unsupported statement in the same sentence is no longer sent to the model. This cost one catch after the Holdout O fixes
(§6.5): Holdout M's `HM-07-m7` ("river views", with no source) was caught by the sentence pass until a new rule
recognized another claim in its sentence; with the model, Holdout M went from 60/67 to 59/67. The check screen does say so on
the sentence's PASS card ("Other claims in this sentence have their own cards; the remaining wording was not checked."),
but the sentence is no longer counted as not examined. It is a known limit of the sentence pass, recorded as open work.

### 4.5 Unverified detail beside a passing claim (Nov 12)

"Our rooftop pool is open 24 hours a day" used to pass on "rooftop pool". The extractor now proposes schedule,
universal or exclusive, inclusion and quantity wording that no claim covers (`lib/extract/details.ts`,
`detail-net.ts`), and the verifier judges it against the sources backing the neighbouring claims
(`lib/verify/detail.ts`): PASS when that approved text states it, CONTRADICTS_SOURCE when a plainly stated schedule
differs, otherwise CLARIFY. In the same change, a price whose own sentence adds the mandatory fee counts as disclosed
and is no longer escalated. On the annotated corpora this added no new false positive on a correct claim; it added 30 flags
outside annotated spans, 25 of them in sentences that already held a flag.

### 4.6 Source linking (LLM mode, Nov 13)

Until Nov 13 the model could only add scrutiny. In LLM mode it may now clear a CLARIFY / NO_SOURCE verdict, and only
that verdict. For each such claim it proposes up to three records from a catalog of the whole registry
(`lib/link/catalog.ts`, this hotel's records listed first) and says "same", "conflicts" or "not_covered"
(`lib/llm/link.ts`). Rules then decide (`lib/link/decide.ts`, `guards.ts`, `apply.ts`). A PASS needs all of: the model
said "same"; each proposed record shares a distinctive term with the sentence; every number, clock time, day and date in
the sentence is in the records, and any digit the guards cannot read fails; "free" is backed by a free fact and no
proposed fact carries a charge; a "not offered" record passes only when the sentence itself negates; and every record
states a fact and is approved, in scope, valid on the send, booking and stay dates, fresh, open to the audience and not
replaced by an exception. Otherwise the claim takes the record's own reason (for example EXPIRED or PARTIAL_COVERAGE)
when the figures agree but the record is not valid, becomes ESCALATE / CONTRADICTS_SOURCE when the model says
"conflicts" and a rule finds the difference, or stays CLARIFY / NO_SOURCE naming the closest record.

The answers are stored with the check and replayed wherever verdicts are recomputed (approval, fixes, queue, sweeps,
monitoring), so the model is asked once. A linked verdict is labelled "Source proposed by AI reading" in the claim card,
audit record and print, and its explanation says the match in meaning was the model's. Linking is on by default in LLM
mode; `CLAIMCHECK_LINK=off` disables it. Rules-only mode and the v1 API are unchanged. What is still trusted to the model
is whether a sentence with no figures means the same as the record; the local model answers "same" for almost every
statement, so the guards carry the weight.

In the same change, two value-based price rules were added to the rules (every mode): a price backed only as an approved
room rate plus the mandatory fee is the all-in total and raises no FEE_DISCLOSURE; and a nightly amount with no room type
that no in-scope room rate carries, and that exactly equals an in-scope optional charge, is matched to that charge. Both
match by value, not wording; the verdict snapshot showed no change on any set older than Holdout Q.

## 5. Evaluation methodology

### 5.1 Test sets

| Set | Emails | Planted mistakes | Correct claims | Written | Role |
|---|---|---|---|---|---|
| Original corpus | 30 (24 + 6 clean) | 47 | 190 | before the extractor | main set |
| Corpus v2 | 11 | 13 | 69 | before the sponsor-feedback detectors | new error types |
| Holdout A | 8 | 15 | 51 | after the first extractor | later used for fixes |
| Holdout B | 8 | 12 | 53 | after the first fix round | later used for fixes |
| Holdout C | 8 | 15 | 45 | before the second fix round | phrasings visible during fixes |
| Holdout v2 | 8 | 15 | 54 | after the earlier detectors | first-run 15/15 |
| Holdout E | 8 | 12 | 38 | before audience eligibility | first-run 5/12 |
| Holdout F | 4 | 5 | 17 | before "from" price rule | first-run 5/5 but wrong reason |
| Holdout I | 8 | 12 | 63 | before partner-rights detector | first-run 0/12 |
| Holdout J | 8 | 6 | 28 | AI-authored after current checker; committed before scoring | untouched first run 6/6 |
| Holdout K | 24 | 32 | 100 | adversarial red-team written by auditor | first-run 8/32 |
| Holdout L | 10 | 20 | 54 | blind set written by Codex GPT-6 Sol | first-run 15/20 |
| **Twelve older sets** | **135** | **204** | **762** | | |
| Holdout M | 14 (2 clean) | 67 | 19 | red-team paraphrase set by the reviewing model (Claude Fable 5.2) after reading parts of the extractor; not blind | first-run 27/67; then used for development |
| Holdout N | 12 (2 clean) | 27 | 90 | blind set written by Claude Opus 5.5 from data and policy only | first-run 18/27; then used for development |
| Holdout O | 16 (3 clean) | 45 | 185 | blind set written by Claude Opus 5.5 after the sentence pass and detail rule | scored once per mode, frozen; then used for development |
| Holdout P | 18 (4 clean) | 50 | 297 | blind set written by Claude Opus 5.5 in varied voices after the Holdout O fixes | scored once per mode, frozen; second run after source linking (§6.9), not a first run; read on Nov 14, a development set since (§6.10) |
| Holdout Q | 18 (4 clean) | 50 | 295 | development set written by Claude Opus 5.5 the same way as Holdout P, to develop source linking | development scores only, never blind |
| Holdout R | 18 | 51 | 305 | blind set written by Claude Opus 5.5 after source linking and the stated-period date fix, from the registry and a standalone copy of the decision table | scored once per mode, frozen; the blind measurement of the final checker (§6.10) |
| **All eighteen** | **231** | **494** | **1,953** | | |

Ground truth lists every planted mistake (exact span text, error type, expected verdict and reason) and every correct
claim. The schema defines 29 planted error types, including audience eligibility, misleading "from" prices and
partner rights. The combined main+v2 view is derived and excluded from all totals.

### 5.2 Protocol

1. **Commit before run.** Each set and its ground truth were committed before its first run. Earlier sets were also
   committed before the detectors they test; Holdout J was written after the Release 5 checker; Holdout K is the red-team
   set the auditor wrote from the Nov 4 probes; Holdout L was written blind by Codex GPT-6 Sol; Holdout M by the
   reviewing model after reading parts of the extractor; Holdouts N and O blind by Claude Opus 5.5 (medium), O after
   the Nov 12–13 checker work and scored once per mode (rules, then rules + local model); Holdout P blind by Claude Opus
   5.5 after the Holdout O fixes, scored the same way, then scored once more per mode after source linking (§6.9), totals
   only, then read to find the date-coverage cause (§6.10); Holdout Q by Claude Opus 5.5 as a development set, whose
   failures were read; Holdout R blind by Claude Opus 5.5 after the stated-period date fix, scored once per mode with no
   checker change, its failures counted but not read. Corpus files are never
   edited to improve a result (two Holdout C campaign windows were corrected before that set's first commit, as logged
   in `DECISIONS.md`).
2. **First-run reporting.** A set's first run is its only uncontaminated estimate. `scripts/first-runs.ts` recovers each
   first run from the commit that recorded it (`git show <commit>:<file>`), so the numbers in §6.2 are re-derivable.
3. **Anti-overfitting guard.** A unit test fails if any logic file names a corpus email or quotes a long test string;
   another fails if any logic file hard-codes a brand id.
4. **Scoring.** A planted mistake is *caught* if a claim overlapping any of its spans is not PASS; *exact* if an
   overlapping claim has the expected verdict; an annotated correct claim flagged non-PASS is a *false positive*; a missed
   extraction counts as a miss; non-PASS claims outside any annotation are reported as *unlabeled flags* (review noise).

### 5.3 Ablation

Each configuration removes one layer by transforming the registry the unchanged verifier reads: **time-blind** (every
window always open), **place-blind** (every source applies to every brand, hotel and region; every hotel opted into every
campaign; legal rule sets keep their jurisdiction), **status-blind** (every source approved), **no legal rule sets**, **no
safety net** (extractor switch), and **value-only grounding** (time-, place- and status-blind with no legal rules). The
full configuration is the shipped system by construction; a test checks it reproduces the normal evaluation of every set.

### 5.4 Mutation and metamorphic testing

Directional (DIR) operators turn a passing claim into one that must not pass — a price, percentage, multiplier or points
value no source holds (also avoiding all-in totals and discounted rates); a send date before the backing source may be
published; a stay extended past its stay window; an injected superlative, an amenity the fact sheet says the hotel lacks,
an unlisted facility, another brand's exclusive term; free, guarantee or superlative wording added *inside* a sentence
whose own claim passes ("…, and kids eat free"); a link moved to an unregistered page or another brand's domain.
Invariance (INV) operators reword a passing claim without changing its meaning ("$159" → "USD 159", "per night" →
"a night", "free" ↔ "complimentary", two paragraphs swapped) or add wording that promises nothing to its sentence. A DIR mutant is *killed* when any claim overlapping it is
not PASS; an INV mutant is *preserved* when verdicts are unchanged. Equivalent mutants are excluded by construction or
detected (a campaign change that leaves the claim backed by a *different* valid source). Campaign operators produce one
mutant per email and backing source; a macro score weights operators equally.

**Pre-registered held-out vocabularies.** Injection operators have development lists, which may motivate fixes, and
held-out lists (other wordings; other facility words; other sentence frames) committed *before* any fix (commits
`e3c948b`, `8213adf`). The fixes (commit `375b9c0`) were derived from development survivors only. The same protocol was
repeated for the in-sentence operators (E8): a failure found while testing the live pre-flight, four lists (development
wording, held-out wording, held-out position, and a held-out neutral control that includes the idioms "feel free" and
"best of all") committed with the pre-fix run (`bb6111a`), the fix designed on the development list (`ef1b54c`).

### 5.5 Statistics

Proportions are reported with Wilson 95% score intervals (Wilson, 1927), which behave well at 0% and 100% and for small n
where the normal approximation fails (Brown, Cai & DasGupta, 2001). With n = 15, "15/15" is compatible with a true rate of
about 80%.

## 6. Results

### 6.1 Committed test sets (mock mode)

`eval-results/latest.json`, regenerated Nov 14 at the final checker (`bfad94f`, after source linking, the two price rules
and the stated-period date check; committed in `5697d76`); the source + owner column grew from the earlier release because the detail rule adds claims and verdicts. Holdouts M, N and O are
**development scores**: M and N were known while the sentence pass and the detail rule were built, and O's failures were
diagnosed and fixed after its frozen first runs (§6.5), which stay its only clean result. Holdout P's row is a
development score: the set was read on Nov 14 and the stated-period check was built from it (§6.10); its frozen first run
(§6.8) stays the blind result for the earlier checker. Holdout Q's row is a development score. Holdout R's row is its
frozen first run, the blind measurement of the final checker (§6.10).

| Set | Caught (95% CI) | Exact | False positives (95% CI) | Source + owner |
|---|---|---|---|---|
| Original corpus | 47/47 (92.4–100%) | 47/47 | 0/190 (0–2.0%) | 321/321 |
| Corpus v2 | 13/13 (77.2–100%) | 13/13 | 0/69 (0–5.3%) | 102/102 |
| Holdout A | 15/15 (79.6–100%) | 15/15 | 0/51 (0–7.0%) | 83/83 |
| Holdout B | 12/12 (75.8–100%) | 11/12 | 0/53 (0–6.8%) | 75/75 |
| Holdout C | 15/15 (79.6–100%) | 15/15 | 0/45 (0–7.9%) | 85/85 |
| Holdout v2 | 15/15 (79.6–100%) | 15/15 | 3/54 (1.9–15.1%) | 86/86 |
| **Original six-set subtotal** | **117/117 (96.8–100%)** | 116/117 | 3/462 | 750/750 |
| Holdout E | 12/12 | 12/12 | 0/38 | 68/68 |
| Holdout F | 5/5 | 5/5 | 0/17 | 40/40 |
| Holdout I | 12/12 | 12/12 | 0/63 | 108/108 |
| Holdout J (AI-authored first run) | 6/6 | 6/6 | 0/28 | 47/47 |
| Holdout K (red-team, written by the auditor) | 32/32 | 32/32 | 0/100 | 137/137 |
| Holdout L (blind, written by Codex GPT-6 Sol) | 20/20 | 20/20 | 1/54 | 98/98 |
| **Twelve older sets** | **204/204 (98.2–100%)** | **203/204** | **4/762 (0.2–1.3%)** | **1,250/1,250** |
| Holdout M (red-team; development score) | 35/67 (40.5–63.7%) | 23/67 | 0/19 (0–16.8%) | 89/89 |
| Holdout N (blind; development score) | 21/27 (59.2–89.4%) | 16/27 | 1/90 (0.2–6.0%) | 201/201 |
| Holdout O (blind; development score since the fixes; frozen first run 35/45, 22/185) | 43/45 (85.2–98.8%) | 39/45 | 1/185 (0.1–3.0%) | 335/335 |
| Holdout P (development since Nov 14; frozen first run 40/50, 38/297; second run 40/50, 37/297) | 40/50 (67.0–88.8%) | 35/50 | 26/297 (6.0–12.5%) | 424/424 |
| Holdout Q (development set) | 39/50 (64.8–87.2%) | 34/50 | 27/295 (6.4–13.0%) | 469/469 |
| **Holdout R (blind; frozen first run, final checker)** | **43/51 (72.0–91.8%)** | 34/51 | **30/305 (7.0–13.7%)** | 483/483 |

The six new sets are not pooled with the older twelve: they differ in kind (red-team, blind then developed against,
blind with frozen first runs then developed against, blind with frozen first runs then scored a second time and later
developed against, development from the start, blind with frozen first runs), and an eighteen-set total would mix them. The Holdout O fixes changed
14 verdicts on the older sets, none for the worse (Holdout B's exact count rose from 10/12 to 11/12).

Provenance coverage across the twelve older sets is 1,250/1,250 (100%): 1,193 cite a registry source and 57 state "no source found" explicitly, each naming a registered owner; Holdouts M, N and O are also 100% (625/625), Holdout P (424/424), Holdout Q (469/469) and Holdout R (483/483). A cited source may be expired, draft or out of scope; citation is traceability, not approval. Expected policy reasons match 202/204 planted mistakes on the older sets (21/67 on M, 15/27 on N, 37/45 on O, 33/50 on P and 33/50 on Q, all development scores; 32/50 on P's frozen first run); Holdout J's included-breakfast promise is blocked under audience eligibility rather than its annotated property-fact contradiction.

**Local model on every set.** `eval-results/latest-llm.json` (Nov 14, at the final checker, `5697d76`) runs the local
model `nemotron-3.5-lightning:30b` through Ollama on all eighteen populated sets, with the LLM extraction pass, the AI
sentence pass and source linking: 0 failed model calls, 0 failed link calls (rerun on Nov 16 after the audit fixes). On the twelve older sets it
keeps 204/204 caught (203/204 exact, 198/204 reason) with 6/762 false positives (0.4–1.7%) against 4/762 for rules alone,
and 53 unlabeled flags against 35. On Holdout M it catches 59/67 (88.1%; 78.2–93.8%) against 35/67 with 0/19 false
positives; on Holdout N 24/27 (88.9%; 71.9–96.1%) against 21/27, with 1/90 false positives (0.2–6.0%), the same as rules
alone; on Holdout O 44/45 (97.8%; 88.4–99.6%) against 43/45, with 3/185 false positives (1.6%; 0.6–4.7%) against 1/185;
on Holdout Q 45/50 (90.0%; 78.6–95.7%) against 39/50, with 26/295 (8.8%; 6.1–12.6%) against 27/295; on Holdout P 42/50
against 40/50, with 39/297 false positives (13.1%; 9.8–17.4%) against 26/297; on Holdout R 46/51 against 43/51, with
35/305 against 30/305, the same counts as its frozen first runs (§6.10). Over the fourteen sets other than O, P, Q and R:
287/298 caught, 7/871 false positives, 57 unlabeled flags (rules: 260/298, 5/871, 39). M, N, O, P and Q are development
scores in this mode too. Holdout M is the one regression from the Holdout O fixes: before them the
model caught 60/67; the lost catch, `HM-07-m7`, sits in a sentence the rules now partly cover, so the sentence pass no
longer reads it (§4.4). These corpora are mostly development-used; the run measures local-mode behavior, not external
recall. No hosted model has been evaluated (no API key); the local model is the shipped LLM.

Exact counts a planted mistake when any overlapping claim has the expected verdict. The older eight-set result was 132/134 exact, or 129/134 when only the most severe overlapping verdict counts: three Original-corpus mistakes expected CLARIFY and also drew an ESCALATE from an overlapping claim (`TE-W06-m2`, `TE-W09-m1`, `TE-W10-m1`), on top of the two Holdout B misses under both definitions (`HB-01-m2`, `HB-06-m1`). Holdouts I and J add 18/18 exact expected verdicts. `/evaluate` and `/research` show both definitions.

The three Holdout v2 false positives come from one email whose campaign begins a day before the promoted offer's stay
window; the verifier's PARTIAL_COVERAGE is the temporal-authority rule working and the annotation is wrong. The corpus was
not edited.

### 6.2 First contact

| Set | Written | First run | Caught at first contact | Today |
|---|---|---|---|---|
| Holdout A | `f8d4300` 2026-10-13 | `f8d4300` | 11/15 (73.3%) | 15/15 |
| Holdout B | `acc10b1` 2026-10-13 | `18b1d5c` | 8/12 (66.7%) | 12/12 |
| Holdout C | `3630c95` 2026-10-14 | `2914393` | 3/15 (20.0%) | 15/15 |
| Holdout v2 | `66bf61e` 2026-10-21 | `2ce66f9` | 15/15 (100%) | 15/15 |
| Holdout E | `58ff5b1` 2026-10-29 | `4391ebb` | 5/12 (41.7%) | 12/12 |
| Holdout F | `c11fe91` 2026-10-30 | `b53c509` | 5/5 (100%; 0/5 under LEGAL_RULE) | 5/5 (all LEGAL_RULE) |
| Holdout I | `0c31049` 2026-11-03 | recorded before IP detector | 0/12 | 12/12 |
| **Seven held-out first runs through I** | | | **47/86 (54.7%), 13/321 false positives** | 86/86 |
| Corpus v2 (new types) | `7939af6` 2026-10-21 | `7939af6` | 6/13 — detectors didn't exist yet | 13/13 |
| Holdout J (AI-authored after checker) | `f1070a9` 2026-11-04 | `eval-results/first-run-j.json` | 6/6, 0/28 false positives | 6/6 |
| Holdout K (red-team, written by auditor) | `0ccac8e` 2026-11-04 | `a45760c` | 8/32 (25.0%), 7/100 false positives | 32/32 |
| Holdout L (blind, written by Codex GPT-6 Sol) | `70921f4` 2026-11-04 | `33017c6` | 15/20 (75.0%), 5/54 false positives | 20/20 |
| Holdout M (red-team paraphrase, reviewing model) | `e5559d6` 2026-11-12 | `6aa52a3` (`first-run-m.json`) | 27/67 (40.3%), 0/19 false positives | 35/67 rules, 59/67 with the local model (development) |
| Holdout N (blind, Claude Opus 5.5) | `6aa52a3` 2026-11-12 | `6aa52a3` (`first-run-n.json`) | 18/27 (66.7%; 47.8–81.4%), 6/90 false positives | 21/27 rules, 24/27 with the local model (development) |
| **Holdout O (blind, Claude Opus 5.5), rules only** | `2bd0bf4` 2026-11-13 | `2bd0bf4` (`first-run-o.json`) | **35/45 (77.8%; 63.7–87.5%), 22/185 false positives** | frozen; 43/45, 1/185 since the fixes (development, §6.5) |
| **Holdout O, rules + local model** | `2bd0bf4` 2026-11-13 | `e16a161` (`first-run-o-llm.json`) | **38/45 (84.4%; 71.2–92.3%), 30/185 false positives** | frozen; 44/45, 3/185 now (development, §6.5) |
| **Holdout P (blind, Claude Opus 5.5, after the Holdout O fixes), rules only** | `9024a3d` 2026-11-13 | `9024a3d`, wiring only (`first-run-p.json`) | **40/50 (80.0%; 67.0–88.8%), 38/297 false positives** | frozen (§6.8); second run 40/50, 37/297, not a first run (§6.9); 40/50, 26/297 now (development, §6.10) |
| **Holdout P, rules + local model** | `9024a3d` 2026-11-13 | `da5c881` (`first-run-p-llm.json`) | **43/50 (86.0%; 73.8–93.0%), 66/297 false positives** | frozen (§6.8); second run with linking 42/50, 49/297, not a first run (§6.9); 42/50, 38/297 now (development) |
| **Holdout R (blind, Claude Opus 5.5, final checker), rules only** | `147bd58` 2026-11-14 | `bfad94f`, wiring `981e715` (`first-run-r.json`) | **43/51 (84.3%; 72.0–91.8%), 30/305 false positives** | frozen (§6.10) |
| **Holdout R, rules + local model and linking** | `147bd58` 2026-11-14 | `bfad94f`, wiring `981e715` (`first-run-r-llm.json`) | **46/51 (90.2%; 79.0–95.7%), 35/305 false positives** | frozen (§6.10) |

The four fresh-phrasing first runs total 37/57 (64.9%; 51.9–76.0%). Four new-type first runs, including development
Corpus v2, total 16/42 (38.1%). E's detector raised catches from 5/12 to 12/12; F's five errors were already caught
but routed under the wrong reason and owner; I's IP cases began at 0/12. Holdout J was scored after the checker was
built, with no tuning on its results, but its small AI-authored sample is weaker than an external blind test.
Holdout K (24 emails) is the red-team set the auditor wrote from the Nov 4 probes after reading the checker: its frozen
first run caught 8/32 (5/32 expected verdict, 2/32 expected reason) with 7/100 false positives. It measures whether the
audit's gaps closed, not generalization. Holdout L (10 emails) was written by Codex GPT-6 Sol after the Release 6
detectors, from the registry data and verification policy only, without reading the checker's code or running it
(`docs/HOLDOUT_L_PROTOCOL.md`). Its frozen first run caught 15/20 (15/20 expected verdict and reason) with 5/54 false
positives: the Release 6 generalization estimate, below the 85% target. Its misses (advance purchase phrased as days
before arrival, a minimum-stay breach, among eight failure kinds) drove generic fixes, so its 20/20 today is a
development score. Holdout D still awaits a teammate.

Holdout M (14 emails) was written on Nov 12 by the reviewing model (Claude Fable 5.2) from probe emails after reading
parts of the extractor; it was scored once as a probe before it was committed, so it is adversarial, not blind
(`docs/HOLDOUT_M_PROTOCOL.md`). Its first run caught 27/67, mostly because 38 of its mistakes produced no claim at all.
Holdout N (12 emails) was written blind the same day by Claude Opus 5.5 from the registry and the decision table
(`docs/HOLDOUT_N_PROTOCOL.md`); its first run caught 18/27 (13/27 expected verdict) with 6/90 false positives. Both
sets were then known while the sentence pass (§4.4) and the detail rule (§4.5) were built, so their later scores are
development scores. Holdout O (§6.5) was written after that work to measure it; after its frozen first runs its
failures were diagnosed and fixed, so it is now a development set as well. Holdout P (§6.8) was written after those
fixes; it was scored a second time after source linking (§6.9), which is not a first run, and was then read to build the
stated-period date check, so it is a development set too (§6.10). Holdout Q (§6.9) is a development set and has no
first-contact result. Holdout R (§6.10), written after the date check, is the blind first contact for the final checker.

### 6.3 Ablation (all six sets pooled, each email once)

| Configuration | Caught (95% CI) | Exact | False positives | Mistakes this layer alone catches |
|---|---|---|---|---|
| **Full** | **117/117 (96.8–100%)** | 116 | 3/462 | — |
| Time-blind | 108/117 (86.0–95.9%) | 102 | 0/462 | 4/4 expired offers, 3/3 dates outside the offer window, 1/1 not-yet-valid offer, 1 wrong price |
| Place-blind | 96/117 (74.1–88.0%) | 90 | **22/462** | 12/22 perks not offered, 3/3 non-participating offers, 2/3 out-of-scope offers, 2 fabricated claims, 1 fee disclosure, 1 edit |
| Status-blind | 113/117 (91.5–98.7%) | 112 | 3/462 | 4/5 not-yet-valid (draft) rates |
| No legal rule sets | 113/117 (91.5–98.7%) | 95 | 3/462 | 4/5 missing fee disclosures |
| No safety net | 116/117 (95.3–99.8%) | 115 | 3/462 | 1 (Holdout A's unlisted shuttle, which no feature pattern covers) |
| **Value-only grounding** | **72/117 (52.5–69.9%)** | 54 | 0/462 | 45 mistakes across 14 error types |

(`eval-results/ablation.json`, regenerated after the Holdout O fixes: every configuration's exact count except time-blind and value-only rose by one, from Holdout B; catches and false positives are unchanged.)

Two readings matter. Removing the legal rule sets barely moves the catch rate but drops exact verdicts from 116 to 95:
restricted wording still stops at CLARIFY because no claim passes by default, so it is caught but routed to the wrong
owner. And place-blindness is the only ablation that *raises* false positives (3 → 22), because another hotel's fact sheet
starts contradicting true claims.

### 6.4 Mutation and metamorphic testing (73 seed emails)

| Operator | Baseline (`e3c948b`/`8213adf`) | After the fixes (`375b9c0`) |
|---|---|---|
| Price / percentage / multiplier / points changed | 124/124 | 124/124 |
| Sent before the publish window | 232/232 (1 equivalent) | 232/232 |
| Stay past the stay window | 183/183 | 183/183 |
| Amenity the hotel lacks / other brand's term | 146/146 | 146/146 |
| Link path / domain changed | 42/42 | 42/42 |
| Superlative added — development wording | 64/73 (87.7%) | 73/73 |
| Superlative added — **held-out wording** | 27/73 (37.0%) | **27/73 (37.0%)** |
| Unlisted facility — development words | 9/73 (12.3%) | 73/73 |
| Unlisted facility — held-out words, same frame | 9/73 (12.3%) | 73/73 |
| Unlisted facility — **held-out sentence frames** | 4/73 (5.5%) | **4/73 (5.5%)** |
| **All DIR (non-equivalent)** | 840/1092 (76.9%) | **977/1092 (89.5%; 87.5–91.2%)** |
| INV rewordings preserved | 193/193 | 193/193 |

The two fixes — a comparison pattern for "nobody … can beat this price" and a safety-net rule for sentences offering
access to "our <anything>" — changed no corpus verdict. Each generalized along exactly the axis it was designed on (new
nouns in a known frame) and not beyond it (new wordings, new frames).

**Risk wording inside backed sentences (E8).** The safety net used to look only at sentences with no claim, so
"Kids eat free at the rooftop bar." passed on the rooftop bar. The fix checks free, guarantee and price wording that no
claim in its clause accounts for, and stops standard qualifiers ("subject to availability") from exempting a whole
sentence; superlatives inside backed sentences stay with the legal-rule detector. Corpus effect: one new unlabeled flag
(the inclusion promise inside a planted fabricated sentence); catch rates and false positives unchanged.

| Operator (73 mutants each) | Pre-fix (`bb6111a`) | After the fix (`ef1b54c`) |
|---|---|---|
| Development wording | 18 (24.7%; 16.2–35.6%) | 73 (100%; 95.0–100%) |
| **Held-out wording** | 24 (32.9%; 23.2–44.3%) | **61 (83.6%; 73.4–90.3%)** |
| **Held-out position** (the wording opens the sentence) | 0 (0–5.0%) | **46 (63.0%; 51.5–73.2%)** |
| Held-out neutral control, verdicts kept (INV) | 73 | 64 (87.7%; 78.2–93.4%) |
| **All DIR (non-equivalent)** | 1019/1311 (77.7%; 75.4–79.9%) | **1157/1311 (88.3%; per variant 86.4–89.9%; by seed 86.9–89.6%; by kind of change 72.5–98.5%)** |

Variants of one seed email are not independent draws, so the score is also resampled two ways (10,000 draws each, fixed deterministic seed). At `ef1b54c`, resampling the 73 seed emails gave 86.9–89.6% (design effect 0.59: each seed gets a similar mix of changes, so seeds vary less than independent variants would), and resampling the 18 directional kinds of change gave 72.5–98.5% (design effect 56.8): whether a mistake is caught depends almost entirely on the kind of change. Fourteen kinds were caught every time; the four held-out wordings were caught 4/73, 27/73, 46/73 and 61/73. The headline score is therefore a result for these kinds of change, not for wording in general, which is what the held-out rows measure.

**After Release 6** (`mutation.json`): 1,175/1,311 (89.6%; per variant 87.9–91.2%; by seed 88.4–90.8%, design effect
0.51; by kind of change 76.0–98.5%, design effect 47.6). All 18 added detections are in the two Release 4 held-out
operators, lifted by R6.6's new claim families: superlatives 27 → 36/73 and facilities in new frames 4 → 13/73. Those
lists were in the repository by then, so these are post-fix results, not held-out ones. After the Holdout O fixes
(`c955d28`): 1,177/1,313 (89.6%; per variant 87.9–91.2%; by seed 88.4–90.8%, design effect 0.51; by kind of change
76.0–98.5%, design effect 47.7). The two new variants (one send-early, one stay-late, both from seed `HB-01`, which now has one more backing
source, and these operators make one variant per email and source) are both flagged; no variant changed result. After the
stated-period date check (`bfad94f`): 1,165/1,313 (88.7%; per variant 86.9–90.3%; by seed 87.4–90.0%; by kind of change
75.5–97.5%). The 12 kills lost are all `stay-late` variants (172/184 now) whose copy states a period the record covers:
the mutant stretches only the campaign window and leaves the copy true, so these are treated as a consequence of the rule,
not a regression, and the operator was not changed.

Unlike E3b, this fix carried over to held-out text, because it changed where the net looks rather than what words it
knows. The remaining survivors are by design (superlatives such as "unmatched anywhere downtown" left to the legal-rule
detector) or vocabulary ("No extra charge" lacks the "at"). The neutral control exposed a cost: "so feel free to bring
friends" was flagged all 9 times. An idiom exclusion added afterwards brings the control to 73/73 (266/266 INV overall),
but that is a post-hoc number; 64/73 is the unseen-data result.

### 6.5 Blind Holdout O: first runs on unseen copy, then a development set

Claude Opus 5.5 (medium) wrote Holdout O on Nov 13 from the registry, the property and link data, the brand packs and the
README decision table, without reading checker code, tests or results and without running anything
(`docs/HOLDOUT_O_PROTOCOL.md`). It uses working-copywriter wording (fragments, price lists, numbers written as words, EU
conventions) and deliberate hard negatives (true all-in totals, "stay three, pay for two", a Gold-only perk worded for
Gold readers). It was committed at `2bd0bf4` before any scoring, wired into the evaluator with no checker change, and
scored once in each mode. No checker change was made between the two runs or because of either; the fixes described
below came afterwards and cannot be credited to these runs.

| Mode | Caught (95% CI) | Expected verdict | Expected reason | False positives (95% CI) | Unlabeled flags |
|---|---|---|---|---|---|
| Rules only (`first-run-o.json`) | 35/45 (77.8%; 63.7–87.5%) | 27/45 | 26/45 | 22/185 (11.9%; 8.0–17.3%) | 4 |
| Rules + local model (`first-run-o-llm.json`) | 38/45 (84.4%; 71.2–92.3%) | 29/45 | 28/45 | 30/185 (16.2%; 11.6–22.2%) | 9 |

Rules only missed ten: seven produced no claim on the planted span (a false tax statement, a booking deadline after the
window, a points multiplier in words, a fabricated rooftop terrace, "the priciest night is the one we cover", "renovated
just last year", "book at least a week ahead"), and three were extracted and passed (a 4 pm checkout twice, and a
Gold-only breakfast). The model added three catches (the tax statement, the terrace and the renovation year); the
other seven misses remain, four with no claim on the span and the same three passed. Both catch rates are below the
85% target, though both intervals include it. The false-alarm rate is the larger problem: 22 and 30 of 185 correct
claims flagged, against 5 of 762 on the older sets. With 45 planted mistakes from one AI author, the result is a small
synthetic estimate, not real-world recall.

**After the first runs (`c955d28`, `64f3743`): Holdout O became a development set.** Every rules-only false positive and
miss was diagnosed by mechanism, and only rules that can be stated as one general sentence were added, each tested on
invented sentences (`tests/verify/fresh-wording.test.ts`), never on Holdout O's text. Examples: a detail inherits the
eligibility check of the source that states it (a "4 pm" stated only by the Platinum late checkout is now ineligible for
a Gold audience); an optional charge with no fee record is checked against the fact-sheet entry that prices it; a price
is judged for its own month only when the email prices that room type month by month. Left unfixed on purpose: the outlet
name "The Market" (would need a lexicon synonym, with no general rule), a fabricated facility beside a checked claim
(would reverse the E8 decision that facility wording beside a claim says where it applies) and "which night is free"
wording (only a narrow phrase rule is possible) (`DECISIONS.md`).

| Mode, current checker (development scores) | Caught (95% CI) | Expected verdict | Expected reason | False positives (95% CI) | Unlabeled flags |
|---|---|---|---|---|---|
| Rules only (`latest.json`) | 43/45 (95.6%; 85.2–98.8%) | 39/45 | 37/45 | 1/185 (0.5%; 0.1–3.0%) | 1 |
| Rules + local model and linking (`latest-llm.json`) | 44/45 (97.8%; 88.4–99.6%) | 40/45 | 38/45 | 3/185 (1.6%; 0.6–4.7%) | 4 |

These are scores on the set the fixes were written from, so they say the fixes work on the failures they target, not
how the checker generalizes. On the other sets the same fixes moved Holdout N's rules-only false positives from 3/90 to
1/90 and Holdout M from 33/67 to 34/67 caught; the twelve older sets stay at 204/204 with no false positive added. With
the model, Holdout M lost one catch (60/67 → 59/67; §4.4). Blind Holdout P (§6.8), written after these fixes, measures
whether they carry over to new copy; they did not.

### 6.6 Fabrication stress test on the local model

`eval-results/fabrication.json` (Nov 13) is the first full run: 180 drafts by the local model, 0 failed calls, on five
briefs whose facts are deliberately missing from the sources (`docs/FABRICATION_METHOD.md`). One model runs both sweeps:
three pressure prompts × two voices × three runs at temperature 0.7, and temperatures 0.2 / 0.7 / 1.0 × two voices ×
three runs.

| Measure | Result |
|---|---|
| Extracted claims that did not pass the verifier | 618 of 3,407 (18.1%; 16.9–19.5%) |
| Drafts with at least one such claim | 155 of 180 (86.1%) |
| Missing facts marked with a `[NEEDS SOURCE: …]` placeholder | 9 of 360 (2.5%) |

The unsupported-claim share is an upper bound on invention: it counts real inventions and also claims the strict
verifier cannot back (for example a correct fact phrased in a way no source matches). Per cell it ranges from 12.1% to
22.1%, with no clear trend by pressure or temperature at three runs per cell; all nine placeholder-covered facts came
from the pressure sweep, seven of them under the prompt that names the missing facts. The plain reading is that this local model almost never uses the placeholder. Missing facts are
stopped by the deterministic verifier gate, which discards a draft with an unbacked claim, not by the drafter's
restraint. No hosted model has been run on this test.

### 6.7 Real-email detection side study (not in the repository)

To see how the extractor reads real copy, the team collected 24 real Marriott marketing emails and the reviewing model (Claude Fable 5.2, not a person) labelled
422 sentences: 118 state a checkable fact, 272 state none, 18 are borderline and 14 were excluded. This measures
detection only, with no verdicts, because the real hotels have no registry here. Rules extracted a claim in 62 of the 118
fact sentences (52.5%; 43.6–61.3%). The model's sentence pass, run per email as in production, marked 95 of 118 (80.5%;
72.4–86.6%) and 12 of the 272 non-fact sentences (4.4%); an earlier mixed-batch run marked 100 of 118 and 22 of 272, and
in that run rules or model together covered 108 of 118 (91.5%). **The emails are third-party copyrighted text and are
deliberately not committed, so these figures cannot be reproduced from the repository.** They are one reviewer's labels
on one sample, and detection is not verification: a marked sentence still needs a registry source to pass.

### 6.8 Blind Holdout P: the clean blind measurement of the earlier checker

Claude Opus 5.5 (medium) wrote Holdout P on Nov 13, after the Holdout O fixes, from the registry, the property and link
data, the brand packs and the README decision table, without reading checker code, tests or results and without running
anything (`docs/HOLDOUT_P_PROTOCOL.md`). Its 18 emails use varied copywriter voices (terse, chatty, formal, headline-led,
numbered and bulleted lists, a second-person story, a family letter, an EU travel letter) and many deliberate hard
negatives (true all-in totals in several forms, "a fifth off" for 20%, "never closes" for 24 hours, true prices for
optional charges). It was committed at `9024a3d` before any scoring, wired into the evaluator with no checker change
(`da5c881`), and scored once in each mode (`da5c881`, `473b9a9`). No fix was made from it before its second run (§6.9);
on Nov 14 it was read and the stated-period date check was built from it (§6.10).

| Mode | Caught (95% CI) | Expected verdict | Expected reason | False positives (95% CI) | Unlabeled flags |
|---|---|---|---|---|---|
| Rules only (`first-run-p.json`) | 40/50 (80.0%; 67.0–88.8%) | 34/50 | 32/50 | 38/297 (12.8%; 9.5–17.1%) | 6 |
| Rules + local model (`first-run-p-llm.json`, 0 failed calls) | 43/50 (86.0%; 73.8–93.0%) | 35/50 | 33/50 | 66/297 (22.2%; 17.9–27.3%) | 17 |

**Catch rate.** Rules only catch 80%, below the 85% target; with the local model 86%, just above it, but the interval
(73.8–93.0%) spans the target, so the set cannot show the target is met.

**False alarms are the main unsolved problem.** About 13% of true claims are flagged by rules and about 22% with the
model, against under 1% on the twelve older sets (4/762 rules and 6/762 with the model at the final checker) and 1/185 on Holdout O after the
fixes written from it. By verdict and reason code, from the result files:

| False positives on true claims | Rules only | Rules + local model |
|---|---:|---:|
| CLARIFY `PARTIAL_COVERAGE` | 16 (11 on room prices, 3 on offers, 2 on loyalty perks) | 16 (the same) |
| CLARIFY `NO_SOURCE` | 12 (10 hotel facts, 2 offers) | 40 (24 hotel facts, 10 offers, 5 loyalty perks, 1 fee) |
| ESCALATE `FEE_DISCLOSURE` | 5 (3 room prices, 1 offer, 1 fee) | 5 (the same) |
| ESCALATE `CONTRADICTS_SOURCE` | 5 (2 loyalty perks, 2 offers, 1 partner name) | 5 (the same) |
| **Total** | **38** (28 CLARIFY, 10 ESCALATE) | **66** (56 CLARIFY, 10 ESCALATE) |

Every rules-mode false positive is also a false positive with the model. All 28 extra ones in model mode are CLARIFY
`NO_SOURCE`. The result files do not record which extractor produced each claim, so they cannot attribute these to the
model's extraction pass or to its sentence pass. What they do show: 27 of the 28 are true claims that the rules-only run
did not extract at all, so their claim exists only in model mode; the other one was extracted in both modes and passed in
the rules-only run. The ten ESCALATEs on true claims would send copy that is correct to Legal or the price owner as a
blocker.

**The lesson.** The 25 rules written from Holdout O's failures took Holdout O from 35/45 caught and 22/185 false alarms
to 43/45 and 1/185, yet the next blind set scored about the same as Holdout O's first run: rules only, 77.8% → 80.0%
caught and 11.9% → 12.8% false alarms. Fixing the wording of one set does not generalize; per-set development scores
overstate what a reviewer would see on new copy. Open work at the time of this run: source matching that does not
depend on wording patterns (now built as source linking, §4.6, with its effect on unseen copy not established, §6.9);
a review of the date-coverage rule behind `PARTIAL_COVERAGE` (first reviewed without reading Holdout P, §6.9; then
found by reading it and fixed in part, §6.10); and measurement on real, reviewer-labelled copy (not done).

**What this means for use.** On new copy the checker is a triage aid that routes most mistakes and a noticeable share of
true claims to a person. It is not a gate that can approve copy on its own. Time saved, reviewer agreement and trust are
not measured: a human reviewer study was out of scope for this project.

No fix was made from Holdout P until Nov 14, when it was read and the stated-period check was built from it (§6.10); its
later scores are development scores and only these frozen first runs remain its clean result. After its second run
(§6.9) it was already no longer untouched in the strict sense. With 50 planted mistakes from one AI author, from the same model
family that implemented much of the checker, it is a small synthetic estimate, not real-world recall or precision.

### 6.9 Source linking: Holdout Q for development, Holdout P scored a second time

**Holdout Q is a development set.** Claude Opus 5.5 wrote it on Nov 13 (`3b99699`; 18 emails, 50 planted mistakes, 295
correct claims, ids `HR-`; `docs/HOLDOUT_Q_PROTOCOL.md`) the same way as Holdout P, from the Holdout O protocol, without
reading the checker, any other set or Holdout P's protocol, so that the redesign had fresh failures to learn from while
Holdout P stayed unread. Its failures were read and the checker changed, so every Holdout Q score is a development score,
never a blind result. Its author's README search printed Holdout P's aggregate first-run totals (disclosed in its
protocol). `scripts/eval-dev.ts` scores only the sets named on its command line, so a blind set is not scored by
accident, and `CLAIMCHECK_LLM_CACHE_DIR` caches model answers so guard changes can be replayed.

Development scores now (`latest.json`, `latest-llm.json`): rules only, 39/50 caught and 27/295 false alarms; with the
local model and linking, 45/50 and 26/295. Measured during the work and recorded only in `DECISIONS.md` (scratch files,
not committed): rules-only false alarms were 33/295 before the two price rules, and the model without linking gave 45/50
and 45/295. A first version of linking lost one catch each on Q, M and O; the tightened guards lost none against the
unlinked runs.

**Holdout P scored a second time.** At `86d7b7d` Holdout P was scored once per mode, totals only, with no failure read
(`eval-results/second-run-p.json`, `second-run-p-llm.json`; the first runs stay frozen).

| Holdout P | First run (old checker) | Second run (`86d7b7d`), not a first run |
|---|---|---|
| Rules: caught | 40/50 (80.0%; 67.0–88.8%) | 40/50 (80.0%; 67.0–88.8%) |
| Rules: false alarms | 38/297 (12.8%; 9.5–17.1%) | 37/297 (12.5%; 9.2–16.7%) |
| Local model: caught | 43/50 (86.0%; 73.8–93.0%) | 42/50 (84.0%; 71.5–91.7%), with linking |
| Local model: false alarms | 66/297 (22.2%; 17.9–27.3%) | 49/297 (16.5%; 12.7–21.1%), with linking |

Linking on Holdout P asked about 59 statements: 17 passed, 1 took the record's own status, 1 became a contradiction, 11
stayed CLARIFY naming the closest record, and 0 calls failed. Linking removed 17 of the model run's 66 false alarms on
unseen copy, and one catch was lost (43 → 42; which one is not known, because the failures were not read). The intervals
overlap, so neither change is established at this sample size. Rules-only mode is essentially unchanged: the price rules
that removed 6 false alarms on Holdout Q removed 1 here. Neither run shows the 85% target is met: the first run's 86%
has an interval that spans it, and the second run is 84%. On new copy the checker is still a triage aid, not an approval
gate: about 1 in 8 true claims is flagged by rules and 1 in 6 with the model.

**Not a first run.** Holdout P is no longer untouched in the strict sense, for three reasons recorded in `DECISIONS.md`
("Source linking"): the direction of the redesign came from Holdout P's aggregate first-run counts by reason code; while
testing a date-coverage hypothesis the reviewer counted how many Holdout P verdicts it changed (none) without reading
them; and a verdict comparison run by the implementing agent printed a few Holdout P lines showing the all-in price rule
clearing fee flags in two of its emails. No change was made in response to any of these. A further blind set is needed
for any later claim of generalization; Holdout R (§6.10) is that set.

**Date coverage.** 16 of Holdout P's 38 first-run rules-only false alarms were `PARTIAL_COVERAGE`. One hypothesis was
tested without reading Holdout P (a price that names its own month judged against that month): it changed no verdict on
any set and was dropped. The cause of Holdout P's 16 stayed unknown until Holdout P was read (§6.10).

### 6.10 Stated-period date check, and blind Holdout R for the final checker

**Holdout P was read.** On Nov 14 the owner asked for Holdout P to be read to find the date-coverage cause. Its first
runs (`first-run-p*.json`) and second runs (`second-run-p*.json`) stay frozen; every later Holdout P score is a
development score. The cause of its 16 `PARTIAL_COVERAGE` false alarms: the sentence states its own period and the record
is valid for that period, but the record's windows were compared with the whole campaign's stay and booking windows,
which are wider. It took three forms: a price that names its month in a campaign that runs past the month (the old
narrowing applied only when another month was priced too, and never narrowed the booking window); a month the extractor
did not attach ("this month", a lead-in before a list of prices, two prices with two months in one clause); and a
benefit whose sentence states its own booking deadline or stay end. Two package prices read as room rates carried the
same flag for another reason.

**The rule (`bfad94f`, `tests/verify/stated-period.test.ts`).** A period stated in the claim's own sentence replaces the
campaign window for that claim. A price with a stated month is judged against the campaign narrowed to that month: the
stay window is cut to the month, and booking must end before that stay window does, whether or not other months are
priced. A non-date claim whose sentence states a booking deadline or stay dates is judged against the campaign windows
clipped to those dates. Windows are only narrowed, and the stated period is still checked against the record, so a wrong
month, or a deadline or stay end later than the record's, still fails. "Through <Month>", a date range, and two different
dates of the same role in one sentence give no narrowing. This reverses the Nov 13 choice that a single month-tied price
in a longer campaign keeps `PARTIAL_COVERAGE` to warn that later dates are unpriced: the verdict is about the claim, and
the claim is true for the period it states. The warning is not replaced by an email-level note; that is open. Known
coarseness: a stay end or deadline stated for one benefit narrows the dates for every benefit in that sentence.

Development scores, rules only: Holdout P false alarms 37/297 → 26/297, caught 40/50 unchanged, expected verdict 34 → 35;
Holdout I 1/63 → 0/63; no caught count fell on any set. With the local model and linking, Holdout P is now 42/50 and
38/297. Mutation testing lost 12 kills (§6.4).

**Holdout R.** Claude Opus 5.5 wrote 18 emails (51 planted mistakes, 305 correct claims, ids `HS-`;
`docs/HOLDOUT_R_PROTOCOL.md`) from the registry and a standalone copy of the decision table, without the README, the
checker, any other set or any result. It was committed before scoring (`147bd58`), wired in with no checker change
(`981e715`) and scored once per mode at `bfad94f` (`476e1a2`; `eval-results/first-run-r.json`, `first-run-r-llm.json`).

| Mode | Caught (95% CI) | Expected verdict | False positives (95% CI) | Unlabeled flags |
|---|---|---|---|---|
| Rules only (`first-run-r.json`) | 43/51 (84.3%; 72.0–91.8%) | 34/51 | 30/305 (9.8%; 7.0–13.7%) | 8 |
| Rules + local model and linking (`first-run-r-llm.json`, 0 failed calls) | 46/51 (90.2%; 79.0–95.7%) | 36/51 | 35/305 (11.5%; 8.4–15.5%) | 11 |

Linking on Holdout R asked about 38 statements: 6 passed, 2 took the record's own status, 1 became a contradiction and
11 stayed CLARIFY naming the closest record. False positives by reason, from the result files: rules only 15
`NO_SOURCE`, 13 `PARTIAL_COVERAGE`, 1 `CONTRADICTS_SOURCE` and 1 `FEE_DISCLOSURE`; the model run adds 5 `NO_SOURCE`.
The failures were counted, not read, so Holdout R stays untouched.

**Reading.** Holdout R is a clean blind score for the final checker, as Holdout P's first run is for the earlier one.
Against that first run (80.0% and 12.8% rules only; 86.0% and 22.2% with the model) the final checker scores higher, but
the sets differ, so this is not a strict before and after, and every interval except the model's false-alarm rate
overlaps. The 85% target is still not shown to be met: rules only is below it, and the model's 90.2% has an interval
that spans it. False alarms on new copy are about 1 in 10 true claims. The date fix generalized only in part: 13
date-coverage false alarms remain on Holdout R. The checker remains a triage aid, not an approval gate.

**Two recorded influences**, so the set is not over-read: the reviewer asked the author for a mix of one-month and
multi-month campaigns, knowing Holdout P had failed on them; and the author's session showed a memory index line with
Holdout P's aggregate scores (disclosed in the protocol). The set has the same author as Holdouts N to Q, from the model
family that implemented much of the checker, so shared blind spots are possible; with 51 planted mistakes it is a small
synthetic estimate, not real-world recall or precision.

## 7. Discussion

**What the evidence supports.** Temporal authority is not a refinement of grounding; it is most of the work. A
value-only grounding check — what grounding a generator in a document store tends to verify — catches 61.5% of the planted
mistakes on the comparable six-set ablation, and each of the four layers catches mistakes no other layer does.
The current run flags four of 762 annotated correct claims on the twelve older sets (Holdout v2 3, Holdout L 1; Holdout E's false positive was removed in R6.13d and Holdout I's by the stated-period date check, §6.10).

**What it does not support.** A 100% catch rate on sets the project wrote and then fixed against. Seven held-out
first runs through Holdout I caught 47/86 (54.7%); the four fresh-phrasing sets caught 37/57 (64.9%). Adversarial red-team Holdout K caught only 8/32 on its frozen first run; blind Holdout L caught 15/20 with 5/54 false positives; blind Holdout O, written after the Nov 12–13 work, caught 35/45 with rules and 38/45 with the local model on its frozen first runs, with 22/185 and 30/185 false positives (its higher scores since are development scores); and blind Holdout P, written after the 25 rules fixed from Holdout O, caught 40/50 with rules and 43/50 with the local model, with 38/297 and 66/297 false positives, about the same as Holdout O's first run; blind Holdout R, written after source linking and the date fix, caught 43/51 with rules and 46/51 with the local model and linking, with 30/305 and 35/305 false positives. Along with held-out mutation
results (37% and 5.5%), this says that *extraction* — recognizing that a sentence makes a claim —
is the weak link, and that rules improve where they are pointed. E8 sharpens this rather than contradicting it: a rule
that changes *where* it looks carries over to new text within its vocabulary (83.6% and 63.0% held out), but no rule
reaches past its vocabulary. The verifier can only judge the claims it is given.

**Design consequence.** Keep verification deterministic and exhaustive for every extracted claim; widen *extraction* with
an LLM pass whose claims must quote the text and are verified by the same deterministic checker (the optional LLM mode
does this, and its sentence pass may add scrutiny but never remove it; source linking, §4.6, is the one stated exception,
where the model proposes a record and deterministic guards decide); keep the safety net as a floor; tell the
reviewer which sentences were never examined rather than letting a PASS stand for the whole email; and measure the LLM
pass on the held-out operators, where the rules stall. Review noise must be tracked alongside recall: on Holdout P the
model's three extra catches came with 28 extra false alarms, and a checker that floods marketers with CLARIFYs will
be bypassed. Wording rules fixed from one set do not carry to the next (§6.8), so source matching that does not depend on
wording patterns, with the deterministic verifier still deciding, was the next design step. Source linking (§4.6) is a
first version: on Holdout P's second run (§6.9) false alarms with the model fell from 66/297 to 49/297 and one catch was
lost, but the intervals overlap, so its effect on new copy is not established. On blind Holdout R (§6.10) the model with
linking added three catches and five false alarms over rules alone, a smaller cost than on Holdout P's first runs, but
on a different set. The stated-period date check came from reading one set's failures and generalized only in part: 13
date-coverage false alarms remain on Holdout R.

## 8. Threats to validity

- **Internal.** The development team wrote most corpora, the lexicon and the extractor. Holdout J was AI-authored
  after the checker but before its first run. Holdout K was authored as an adversarial red-team set by the auditor after reading the checker. Holdout L was authored blind by another model (Codex GPT-6 Sol), small (10 emails) and synthetic. Holdout M was written by the reviewing model after reading parts of the extractor, and Holdout N, though written blind, was known while the sentence pass and detail rule were built; both are development sets now. Holdout O was blind and its first runs are frozen, but its failures were then fixed, so its current scores are development scores; its author (Claude Opus 5.5) is the same model that implemented much of the checker under review, so shared blind spots are possible; and one generic phrase in a `/lib` comment that predates it by nine days coincides with one of its planted spans (exempted in the anti-overfitting test with the commits that show the order, `e16a161`). Holdout P was written blind by the same model after the Holdout O fixes; the same shared-blind-spot caveat applies, after its second run (§6.9) it was no longer untouched in the strict sense (three exposures recorded in `DECISIONS.md`), and since it was read on Nov 14 to build the date fix it is a development set (§6.10). Holdout Q, by the same author, is a development set. Holdout R, by the same author, is blind for the final checker, with two recorded influences: the reviewer asked for a mix of one-month and multi-month campaigns knowing Holdout P had failed on them, and the author's session showed a memory line with Holdout P's aggregate scores (§6.10). Synthetic sets do not replace real human drafts or a teammate-written Holdout D; the real-email side study (§6.7) is detection-only and not reproducible from the repository. Mitigations: commit-before-run, first-run reporting, scoring once per mode, held-out lists and the anti-overfitting test.
- **Construct.** Planted mistakes reflect what the team imagined; their mix is not the real error distribution, so the catch
  rate is not real-world recall. Mutation operators test classes of mistakes, not their frequency.
- **External.** Four fictional hotels and 179 sample sources are smaller and cleaner than an enterprise registry fed by
  conflicting systems of record. Registry structure follows public patterns; every SAMPLE record states its grounding.
- **Statistical.** Most holdouts have 12–15 planted mistakes; Holdout F has five and Holdout J six; Holdouts K, L, M, N,
  O, P, Q and R have 32, 20, 67, 27, 45, 50, 50 and 51. Intervals are wide (Holdout R's rules-only catch rate: 72.0–91.8%); sets of
  different difficulty are pooled only within kind.
- **Measurement.** The catch oracle is lenient (any non-PASS); exact verdict is reported as the stricter metric.

## 9. Responsible AI and governance

| NIST AI RMF function | ClaimCheck controls |
|---|---|
| **Govern** | One owner per content type routed by operating model; SLAs and auto-escalation; human approval with logged overrides; a hash-chained audit trail; a data inventory naming each production system of record |
| **Map** | Situation–complication–question; the data inventory's "what the model invents without it"; region rule sets; the public cases |
| **Measure** | Planted-mistake corpora and holdouts reported at first run; Wilson intervals; ablation; mutation and metamorphic testing; fabrication stress test (local model, 180 drafts); coverage count of sentences not examined (a human reviewer study was out of scope) |
| **Manage** | Deterministic verification gate; never sends; hash-locked approval; send-window analysis; drift monitoring until the send date; LLM fallback to mock mode on any error |

**Risk register for ClaimCheck itself.**

| Risk | Effect | Mitigation | Residual |
|---|---|---|---|
| Unrecognized claim phrasing | A false claim passes unseen | Safety net; detail rule; LLM extraction and sentence passes; "not examined" count and highlight; human approval | Held-out frames: 5.5% caught by rules alone; Holdout P first runs: 10/50 missed by rules, 7/50 with the local model; Holdout R first runs (final checker): 8/51 missed by rules, 5/51 with the local model and linking |
| Stale registry | A wrong "approved" value passes | Production connectors to systems of record; freshness view; `lastVerified` | Depends on source-system discipline |
| Review noise | Marketers ignore or bypass results | Never-pass-by-default only for recognized claims; question filter on the sentence pass; unlabeled flags measured | Holdout P first runs: 38/297 correct claims flagged by rules (12.8%), 66/297 with the local model (22.2%), 10 of them ESCALATE; Holdout O went from 22/185 to 1/185 after fixes written from it, but those fixes did not carry to Holdout P; P's second run after source linking: 37/297 rules, 49/297 with the model (not a first run; intervals overlap); Holdout R first runs (final checker): 30/305 rules (9.8%), 35/305 with the model and linking (11.5%), about 1 in 10, 13 of the rules-only ones date-coverage flags; must be measured with real users |
| Source linking clears a flag wrongly | A claim passes on a record that does not back it | Deterministic guards on figures, times, days, dates, free vs charged and record validity; "Source proposed by AI reading" label; answers stored and replayed; off in rules-only mode | Whether a sentence with no figures means the same as the record is trusted to the model, which answers "same" for almost every statement |
| Automation bias | Reviewers treat PASS as "the email is fine" | Check screen counts and highlights sentences not examined; PASS cards state their scope; approval notice and audit record carry the count | Training and pilot needed |
| Edits after the check | Unchecked text is sent | Staleness diff; SHA-256 hash lock at approval | — |
| Registry change after approval | An approved email goes out stale | Drift monitoring; impact preview; drift logged on save | Needs scheduling integration |
| Record tampering | Audit trail can't be trusted | Keyed hash chain; production write-once storage, SSO and roles | Demo personas can be switched without authentication |
| LLM fabrication while drafting | Invented facts in drafts | Placeholders; verifier gate discards unsupported drafts | Local model: 18.1% of extracted claims unsupported, placeholder for 9/360 missing facts, so the gate carries the control; hosted model not tested |

## 10. Path to production

1. **Data.** Replace sample files with connectors to the systems of record named in the data inventory (revenue
   management, loyalty promotions, campaign calendar and opt-ins, property information, link manager, exception tracker);
   the SME briefing pack lists the open questions (system of record, refresh cadence, staleness detection, exception
   approval).
2. **Integration.** Expose the check as a pre-send gate for the email platform and the local-marketing approval workflow.
   The dry-run v1 API (in-app docs at `/api-docs`; OpenAPI 3.1 generated from the validating schemas) answers two
   questions: `POST /api/v1/check` — what in this draft can't be backed? — and, right before sending,
   `GET /api/v1/approvals/{textSha256}?sendDate=…&propertyId=…&segment=…` — did a person approve this exact text for
   this hotel and audience segment, and does the approval still hold on the day it goes out (text intact, audit chain
   verified, no approved claim drifted, send date inside the window, records fresh enough)? All three parameters are
   required. The API never writes state, approves
   or sends; approval stays a human action. The in-app pre-flight already uses the check endpoint the way an authoring
   tool or CMS plugin would, while the author types.
3. **Identity and roles.** SSO, owner-only approvals of sources, reviewer roles, write-once audit storage.
4. **Pilot.** A few franchised and managed hotels for one season, measuring time to approval, catch rate on real
   escalations, review noise, owner SLA performance and reviewer usefulness against the committed targets.

The review roadmap on `/how-it-works` is a policy proposal. Phase 1 keeps human approval for every email. Phase 2
would sample all-PASS emails from approved templates only after ≥95% held-out first-run catch, ≤2% false positives
and ≥90% human agreement over ≥30 judgments. Phase 3 would auto-clear limited low-risk categories only after ≥98%,
≤1% and ≥95% over ≥100 judgments. Seven earlier held-out first runs caught 47/86 with 13/321 false positives;
Holdout J separately caught 6/6 on a small AI-authored sample; blind Holdout O caught 35/45 (rules) and 38/45 (local
model) with 22/185 and 30/185 false positives on its frozen first runs; blind Holdout P, written after the Holdout O
fixes, caught 40/50 (rules) and 43/50 (local model) with 38/297 and 66/297 false positives, far above the 2% bound; its second
run after source linking (not a first run) flagged 37/297 and 49/297; blind Holdout R, at the final checker, caught 43/51
(rules) and 46/51 (local model and linking) with 30/305 and 35/305 false positives, still far above the 2% bound and below
the 95% catch bound. Human agreement has not been measured (a reviewer
study was out of scope for this project), so neither gate is met. Legal escalation always remains with people.

## 11. Limitations and future work

Rule-based extraction misses phrasings outside its patterns (quantified in §6.4). Legal rules are simplified team policies,
not legal advice. The US and EU "from" price rule (`SRC-LEG-FROM-PRICE`) compares a rate or package price with the lowest
approved comparable price valid for the whole stay; a lower or partly valid price goes to Legal. It cannot check the ASA's
expectation that enough rooms are available at that price across the advertised dates, because the registry has no room
inventory: a matching rate can pass with few or no rooms left. If no comparable price covers the whole stay, the price
owner is asked instead. Email-level checks find an opt-out line and a postal address in the text, not consent records. Link
checks match registered pages and contact points without fetching them. Text inside images cannot be checked: the
HTML canonicalizer surfaces alt text and asks a person to look at any image without it. The demo access code is a shared
secret, not SSO. LLM mode has been evaluated with the local Ollama model (`nemotron-3.5-lightning:30b`, the shipped LLM) on all eighteen
sets, once each on the first runs of blind Holdouts O, P and R, and once more on Holdout P after source linking (§6.9); no hosted model has been evaluated, because there is no API key. A human reviewer
study (blind brand test ≥ 80%, review time ≤ 5 min, usefulness ≥ 4/5) was out of scope for this project, so time saved,
reviewer agreement and trust are not measured. Holdout O's first-run false alarms and misses have been diagnosed and
the general ones fixed (§6.5); blind Holdout P, scored after those fixes, is the clean blind measurement of the checker as
it was then and shows they did not generalize: 38/297 and 66/297 true claims flagged (§6.8); its second run after source
linking, not a first run, flagged 37/297 and 49/297 (§6.9). Blind Holdout R, the measurement of the final checker, flagged
30/305 and 35/305 and caught 43/51 and 46/51, so the 85% target is still not shown to be met (§6.10). The checker is a
triage aid on new copy, not an approval gate. The sentence pass does not read
a sentence the rules partly cover (§4.4). Real-registry integration is out of scope. The coverage count tells a reviewer which
sentences were not examined; it does not examine them. Source linking (§4.6) is built; on Holdout R it passed 6 of 38 statements asked about, but its effect on new copy is not
separately established. Next: the 13 date-coverage false alarms left on Holdout R (counted, not read), prices worded
"through <Month>", package prices read as room rates, an email-level note for campaign dates no price covers, and
sentences with no figures where a linked pass rests on the model's reading; measurement on real reviewer-labelled copy;
a blind set written by a person who has not seen the checker; the sentence pass on partly covered sentences; a blind Holdout D; the
LLM pass measured on held-out mutation operators; a human reviewer study; a pilot.
Legacy corpora do not set an audience segment and therefore do not exercise the new eligibility check. Freshness
thresholds and person/system maintenance modes are SAMPLE policy; the placeholder sample timestamps make every rate
and link stale today, so the pre-send gate blocks approvals until owner Re-verify. The proposed connectors and
remediation matrix are not live integrations or approved Marriott policy. Calibration has zero human scores (out of
scope).

### 11.1 Pending evaluation protocol

The human reviewer study (timed manual-versus-tool reviews, the brand blind test and usefulness ratings) was taken out
of scope on Nov 28, 2026, and its tools were removed; the three targets that need people are reported as out of scope.
`docs/HOLDOUT_D_GUIDE.md` instructs a teammate to author and commit a blind corpus before its first run. No Holdout D
result exists yet.

The shipped `CLAIMCHECK_MODEL` has a planned pressure-axis fabrication study: 5 briefs × neutral/exciting/
strong-voice-with-missing-facts × 3 runs = 45 drafts. A separate 90-draft temperature grid runs on
`CLAIMCHECK_FABRICATION_MODEL`, explicitly a different model. On the local Ollama model
(`CLAIMCHECK_LLM=ollama npm run eval:fabrication`) one model runs both sweeps: pressure × voice at temperature 0.7
(90 drafts) and temperature × voice (90 drafts); see `docs/FABRICATION_METHOD.md`. That local grid has run in full
(§6.6); the hosted grid has not. The hosted LLM evaluation requires a hosted key; `npm run eval -- --llm` can run with a configured hosted key or local Ollama. Voice-profile extraction also requires a configured LLM
and writes proposals for Brand Standards rather than modifying source data. The 15-email voice-calibration CSV has
empty scores, because a human study was out of scope, so agreement and quadratic-weighted kappa are not computed.

## 12. Reproducibility

| What | Command | Output |
|---|---|---|
| Unit tests (incl. anti-overfitting, exact send-window sweep, result reproducibility) | `npm test` | — |
| Evaluation of every set | `npm run eval` | `eval-results/latest.json` |
| First runs from git history | `npm run eval:first-runs` | `eval-results/first-runs.json` |
| Ablation | `npm run eval:ablation` | `eval-results/ablation.json` |
| Mutation and metamorphic testing | `npm run eval:mutation` | `eval-results/mutation.json` (pre-fix baselines: `mutation-baseline.json`, `mutation-baseline-e8.json`) |
| Local-model evaluation of every set (needs Ollama; source linking on, `--no-link` leaves it out) | `CLAIMCHECK_LLM=ollama npm run eval -- --llm` | `eval-results/latest-llm.json` |
| Development scoring of named sets only (never scores an unnamed set) | `npx tsx scripts/eval-dev.ts <set> … [--llm]` | stdout, or `--out` |
| What source linking proposed and decided, per statement (never on a blind set) | `npx tsx scripts/link-debug.ts <set>` | stdout |
| Fabrication stress test on the local model | `CLAIMCHECK_LLM=ollama npm run eval:fabrication` | `eval-results/fabrication.json` |
| Frozen first runs (never regenerated) | — | `eval-results/first-run-{j,k,l,m,n,o,p,r}.json`, `first-run-{o,p,r}-llm.json` |
| Holdout P second run after source linking (never regenerated; not a first run) | — | `eval-results/second-run-p.json`, `second-run-p-llm.json` |
| Claim-by-claim verdict diff before/after a change | `npx tsx scripts/verdict-snapshot.ts` | — |
| Send window of a demo scenario | `npx tsx scripts/send-window.ts <scenario-id>` | — |
| End-to-end and accessibility tests | `npm run test:e2e` | — |
| Voice calibration | `npm run eval:voice-calibration` | `eval-results/voice-calibration.json` (currently zero human scores) |
| Voice floor separation | `npm run eval:voice-separation` | `eval-results/voice-separation.json` |
| Prompt export and read-only MCP | `npm run export:drafter-prompt`; `npm run mcp` | `docs/DRAFTER_PROMPT.md`; stdio server |

Tests fail if the committed ablation or mutation results no longer match a fresh run, so the numbers shown in the app
cannot silently drift from the code.

## References

- Allen, J. F. (1983). Maintaining knowledge about temporal intervals. *Communications of the ACM*, 26(11).
- Brown, L. D., Cai, T. T., & DasGupta, A. (2001). Interval estimation for a binomial proportion. *Statistical Science*,
  16(2).
- DeMillo, R. A., Lipton, R. J., & Sayward, F. G. (1978). Hints on test data selection: Help for the practicing
  programmer. *IEEE Computer*, 11(4).
- Ji, Z., et al. (2023). Survey of hallucination in natural language generation. *ACM Computing Surveys*, 55(12).
- Lewis, P., et al. (2020). Retrieval-augmented generation for knowledge-intensive NLP tasks. *NeurIPS 2020*.
- NIST (2023). *Artificial Intelligence Risk Management Framework (AI RMF 1.0)*, NIST AI 100-1.
- NIST (2024). *Artificial Intelligence Risk Management Framework: Generative Artificial Intelligence Profile*, NIST AI
  600-1.
- Moran, K. (July 17, 2016). [The Four Dimensions of Tone of Voice](https://www.nngroup.com/articles/tone-of-voice-dimensions/). Nielsen Norman Group.
- Rashkin, H., et al. (2023). Measuring attribution in natural language generation models. *Computational Linguistics*.
- Ribeiro, M. T., Wu, T., Guestrin, C., & Singh, S. (2020). Beyond accuracy: Behavioral testing of NLP models with
  CheckList. *ACL 2020*.
- Segura, S., Fraser, G., Sanchez, A. B., & Ruiz-Cortés, A. (2016). A survey on metamorphic testing. *IEEE Transactions
  on Software Engineering*, 42(9).
- Sharma, M., et al. (2024). Towards understanding sycophancy in language models. *ICLR 2024*.
- Snodgrass, R. T. (2000). *Developing Time-Oriented Database Applications in SQL*. Morgan Kaufmann.
- Thorne, J., Vlachos, A., Christodoulopoulos, C., & Mittal, A. (2018). FEVER: a large-scale dataset for fact extraction
  and VERification. *NAACL-HLT 2018*.
- Wilson, E. B. (1927). Probable inference, the law of succession, and statistical inference. *Journal of the American
  Statistical Association*, 22(158).
- Legal and regulatory sources cited in the registry: *Moffatt v. Air Canada*, 2024 BCCRT 149; FTC Rule on Unfair or
  Deceptive Fees, 16 CFR Part 464; CAN-SPAM Act of 2003; FTC Green Guides, 16 CFR Part 260; Directive 2005/29/EC
  (Unfair Commercial Practices); Directive 2002/58/EC (ePrivacy), Art. 13; Directive (EU) 2024/825.

## Appendix A — Decision table (first match wins)

| # | Flag | Result | Reason |
|---|---|---|---|
| 1 | A legal rule in the region's rule set is triggered | ESCALATE | LEGAL_RULE |
| 2 | Price at a hotel with a mandatory fee, no all-in total | ESCALATE | FEE_DISCLOSURE |
| 3 | Link to another brand's or an unknown domain | ESCALATE | UNAPPROVED_LINK |
| 4 | Approved, in-scope, in-date sources disagree | ESCALATE | SOURCE_CONFLICT |
| 5 | An active property exception replaces the entitlement | ESCALATE | EXCEPTION_ACTIVE |
| 6 | Limited loyalty perk promised to an ineligible audience | ESCALATE | AUDIENCE_NOT_ELIGIBLE |
| 7 | An authoritative source contradicts the claim | ESCALATE | CONTRADICTS_SOURCE |
| 8 | Most relevant source retired or its window ended | CLARIFY | EXPIRED |
| 9 | Most relevant source draft or not yet valid | CLARIFY | NOT_YET_VALID |
| 10 | Enterprise campaign the hotel did not opt into | CLARIFY | NOT_PARTICIPATING |
| 11 | Most relevant source out of scope | CLARIFY | OUT_OF_SCOPE |
| 12 | Campaign dates only partly covered | CLARIFY | PARTIAL_COVERAGE |
| 13 | Every person-attested backing source is stale at send | CLARIFY | STALE_SOURCE |
| 14 | Link on an approved domain, not registered | CLARIFY | LINK_NOT_REGISTERED |
| 15 | Unresolved `[NEEDS SOURCE]` placeholder | CLARIFY | UNRESOLVED_PLACEHOLDER |
| 16 | No source mentions the claim (also the default) | CLARIFY | NO_SOURCE |
| 17 | Authoritative source supports the claim | PASS | VERIFIED |
