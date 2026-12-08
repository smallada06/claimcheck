# Holdout R: blind copy with varied voices and source-linked hard negatives

**Authored November 14, 2026, before any scoring of this set.** Claude Opus 5.5 (medium effort) wrote these emails and their ground truth from the approved registry and the decision table. The author did not run ClaimCheck, its tests, its build or its evaluator, and saw no results for these emails. This is outcome-blind, AI-authored material, not an external or human-authored sample. The folder is `data/corpus/holdout-r/`. Email IDs use the prefix `HS-` because `HQ-` and `HR-` are already taken.

## Source boundary

The author read exactly these, with these commands (run from the repository root unless a path says otherwise):

| # | Command | What it showed |
|---|---|---|
| 1 | `cat docs/HOLDOUT_O_PROTOCOL.md` | Process and document template, in full |
| 2 | `cat /tmp/holdout-r-author/decision-table.md; ls -la /tmp/holdout-r-author` | The decision table (8 lines, standalone copy); the folder held only that file |
| 3 | `wc -l` on the permitted data files and `lib/eval/corpus.ts` | Line counts only |
| 4 | `cat data/properties.ts data/config.ts data/brand-packs/w-hotels.ts data/brand-packs/courtyard.ts` | In full |
| 5 | `cat lib/eval/corpus.ts data/corpus/holdout-l/emails/HL-01.json data/corpus/holdout-l/truth/HL-01.json` | Corpus schemas and loader; the format example |
| 6 | `grep -n "Footer = \|Footer=" data/scenarios.ts` | The four footer constants (lines 24–27). No scenario body line matched. |
| 6b | `grep -n "^export const \(DateWindow\|ClaimType\|Verdict\|ReasonCode\|EliteTier\|AudienceSegment\|Campaign\|EmailDraft\|EmailPart\) " lib/domain/schemas.ts` | Line numbers only |
| 7 | `sed -n '20,37p;38,80p' lib/domain/schemas.ts; sed -n '330,360p' …; sed -n '598,632p' …` | The named definitions (see Disclosure for the extra lines these ranges printed) |
| 8 | `sed -n` over `data/sources.ts` in four ranges (1–400, 400–900, 900–1400, 1400–1895) | In full |
| 9 | `cat data/links.ts data/participation.ts` | In full |
| 10 | `cat data/owners.ts` | In full |
| 11 | `sed -n '1,400p'` and `sed -n '400,791p'` on `data/rights.ts` | In full |
| 12 | `python3 -c …` printing weekdays for campaign dates | No repository file |
| 13 | `python3 -I /tmp/holdout-r-author/gen.py`, `python3 -I /tmp/holdout-r-author/verify.py`, and one `sed -i` edit of `gen.py` | Standalone scripts outside the repository |

The author did not read `README.md`, any other file under `lib/` (including `lib/link`, `lib/verify`, `lib/extract`, `lib/llm`), `data/features.ts`, `data/lexicon.ts`, `tests/`, `e2e/`, `scripts/`, `eval-results/`, `app/`, `components/`, `mcp/`, `research/`, any other corpus email or ground truth, any other holdout protocol, `DECISIONS.md`, `PROGRESS.md`, `AUDIT_REPORT.md`, `FEEDBACK_TRACE.md`, `DEMO_SCRIPT.md`, the briefs, the technical report, the write-up, git history, git diffs, or `git status`. No checker, test, evaluator, build or script that imports project code was run. Another agent was changing checker code in the same checkout during authoring; the author did not look at its changes.

A standalone Python script outside the repository (`/tmp/holdout-r-author/gen.py`) generated the JSON. A second one (`/tmp/holdout-r-author/verify.py`) reads only the Holdout R JSON files. It checks that every span is found at its stated occurrence in its stated part and does not reach into the footer, that no planted span overlaps a correct span and no two correct spans overlap, that the footers are exact, that bodies are 130–170 words before the footer, the counts, the ID format and file pairing, brand, property and region consistency, the audience segment shape, campaign date order (each window in order, send date on or before the booking window's end), the error-type and claim-type enums, and that each expected verdict matches its reason under the decision table. Final run: **0 errors, 1 warning**. The warning: in HS-06 the home-page URL `https://w-hotels.example/riverton` also occurs as the prefix of the booking URL. The correct span uses occurrence 1, which is the home link itself.

### Disclosure

- The `sed` ranges in command 7 printed some lines beyond the named definitions: the `DayOfWeek`, `BrandId`, `Region`, `Currency`, `SourceStatus`, `OperatingModel`, `InventoryId` and `GroundedIn` definitions, a section comment, the start of `LoyaltyValue` (its `perkName` … `eligibility` fields and a doc comment), and the first line of `NormalizedValue`. All are type definitions. None is checker logic.
- The session also loaded some context automatically before authoring began. This was not read by choice. It consisted of the project's `CLAUDE.md` and `AGENTS.md`, which describe the verifier in one sentence ("always deterministic… re-extracts claims from the final text") and the anti-overfitting rules. It also included a memory index line that summarizes Holdout P first-run and second-run scores (catch and false-alarm percentages for another set, not this one), and the subjects of the five most recent commits (for example, "Tighter source-linking guards; two value-based price rules"). None of this concerns Holdout R's emails, and no checker code or Holdout R result was seen. The author did not use it to choose wording. The aim throughout was to write naturally and keep the ground truth correct, not to target or avoid any detector behavior.

## Fixed design

- Eighteen emails, `HS-01` through `HS-18`:
  - W Riverton: HS-01–06
  - Courtyard Riverton Downtown: HS-07–10
  - Courtyard Riverton Airport: HS-11–14
  - Courtyard Lisbon Sample (EU): HS-15–18
- Clean controls (`"kind": "control"`), one per property and so covering both brands and the EU property: `HS-06` (W), `HS-10` (Downtown), `HS-14` (Airport) and `HS-18` (Lisbon). The other fourteen (`"kind": "holdout"`) carry three or four planted mistakes each, **51 in total** (W 19, Downtown 12, Airport 10, Lisbon 10).
- Ground truth lists **305 source-backed correct claims**, at least 14 per email. By property: W 103, Downtown 70, Airport 65, Lisbon 67. By type: 88 property_fact, 82 offer, 41 fee, 32 rate, 29 link, 21 loyalty_perk, 9 partner_mark, 3 legal_rule (substantiated LEED and reference-price wording). Correct spans never overlap planted spans or each other. Where a planted detail sits inside one claim, the true remainder of that clause is not listed as correct (for example, "Work Week Ready takes 15% off" before "any night of the week", "Each guest gets a welcome cocktail" before "every evening of your stay", and the whole Park, Sleep & Fly sentence that says 14 days). In each of those cases the true terms are stated correctly elsewhere, usually in the preheader.
- Audience segments: all guests (14), members (HS-02, HS-13, HS-17) and Gold Elite and above (HS-05). Campaigns confined to one month: HS-01, HS-05 (November), HS-03, HS-09 (January), HS-14 (December). Single holiday windows: HS-02, HS-08, HS-16. Campaigns that run across two to five months: HS-04, HS-06, HS-07, HS-10, HS-11, HS-12, HS-13, HS-15, HS-17, HS-18. Every send date is on or before the booking window's end and inside each relied-on source's publish window. Each email ends with the property's established footer. Bodies run 135–170 words before the footer.
- Voices (one per email, no shared template): nightlife fragments (HS-01), a member invite (HS-02), a contrarian "loud January" (HS-03), a countdown (HS-04), a concierge letter to elite members (HS-05), a month-by-month calendar (HS-06), a business checklist (HS-07), a family vignette (HS-08), a gently humorous weekend pitch (HS-09), a Q&A (HS-10), an hour-by-hour night-before-the-flight timeline (HS-11), a dry price table (HS-12), a numbered how-to for members (HS-13), reassurance for holiday travellers (HS-14), a lyrical travel-writer piece (HS-15), a short New Year's Eve story (HS-16), a member brief with headed sections (HS-17), and a three-day itinerary (HS-18). The Lisbon emails use EU conventions ("28 February", "centre", 24-hour clock, local phone format).
- **Hard negatives** among the correct claims:
  - W totals that include the $35 fee, stated in many ways: "$324 a night, the $35 destination fee already folded in", "that number already carries the $35 destination fee", "the $289 room rate plus the $35 destination fee", "$869 all in, the destination fee for both nights included" (NYE package $799 + 2 × $35), "Spectacular Suites, $624", "A Fabulous King is $374, fee included".
  - Spelled-out and indirect facts: "the convention center, eighteen", "Seven minutes on foot", "twelve minutes on foot from our door", "Twenty percent off", "the fitness studio never closes", "the business center will print your boarding pass at any hour", "Wi-Fi costs nothing", "one minute from the lobby", "a lazy 2 pm checkout on New Year's Day", "sleep in until 1", "Stay three, pay for two", "the lowest-priced one is free".
  - Renovation stated relatively: "Every room and suite was redone this spring" and "redone in April" (completed April 15, 2026).
  - Substantiated claims that look risky: "The building is LEED Silver certified" (next to a planted "eco-friendly" in HS-11, and alone in HS-14), and "(they were $154 before this month)" for the Airport King in November, beside a planted unsubstantiated Two Queens former price.
  - Tier-named perks in a Gold-and-above email ("Platinum Elite and above: a 4 pm late checkout"), next to a planted 4 pm promise for Gold readers.
  - Members-only perks in all-guests emails with the approved qualifier ("Marriott Bonvoy members also collect 1,000 bonus points per qualifying stay", "Marriott Bonvoy members who register for Holiday Double Points and book by December 15…").
  - Registered contact details written in local format: "(312) 555-0141", "+1 312-555-0163", "(312) 555-0163", "+351 21 000 0174".
  - The Holiday Family Getaway's inclusions ("two nights and a daily breakfast for two at The Bistro"), which both conflicting approved sources agree on. Only the price is the conflict.
  - Sentences that state their own sub-period inside a longer campaign: November and January rates in a November–January email (HS-06), "On Saturdays until December 19", "through New Year's Eve" for the Studio Noir residency, "Through December, a King room is €129", "January Kings are $119", and Holiday Double Points "book by December 15" in a campaign whose booking window runs to December 30 (HS-14). Each is true for the period the sentence names. A checker that compares them with the whole campaign window could call them partial coverage. The ground truth counts them as correct.
- Planted families (51):

  | Family | Items | Count |
  |---|---|---:|
  | Offer terms contradicted | cocktail every evening vs one on arrival (HS-02); New Year's Eve inside the Black Friday blackout (HS-04); any night vs Sunday–Thursday (HS-07); 14 vs 7 days' parking (HS-11); 7 vs 14 days' advance purchase (HS-12); "no registration needed" (HS-13) | 6 |
  | Amenity or service contradicted | DJ every night (HS-01); free valet (HS-01); "pets stay free" at a no-pets hotel (HS-08); cocktails at "The Bistro bar" (HS-09); shuttle "around the clock" (HS-11) | 5 |
  | Wrong amount | wrong W all-in suite total (HS-03); Gold 50% bonus (HS-05); €299 "per person" (HS-16); members save 15% (HS-17) | 4 |
  | Dates and windows | NYE booking deadline Dec 31 vs Dec 29 (HS-02); Extended Stay Saver "through New Year's Day" vs Dec 20 (HS-08); impossible date "February 30" (HS-13) | 3 |
  | Not yet valid (sent before the publish window) | Winter Double Up at W on Nov 18 (HS-03); Spring Break Family Deal (HS-09); Lisbon January rate on Nov 18 (HS-15) | 3 |
  | Other-brand term | "The Bistro" in a W email (HS-03); "Whatever/Whenever" in a Courtyard email (HS-07) | 2 |
  | Ineligible audience | 4 pm checkout for Gold readers (HS-05); 4 pm checkout for all members (HS-13) | 2 |
  | Missing total with the mandatory fee | Fabulous King $339 (HS-01) | 1 |
  | Hotel fact contradicted | "renovated just this year" (2019) (HS-08) | 1 |
  | Location contradicted | "two-minute walk" vs 7 (HS-07) | 1 |
  | False tax statement (EU) | "every tax" included, nothing to pay on arrival (HS-15) | 1 |
  | Fabricated facility (no source) | spa steam room (HS-05) | 1 |
  | Draft rate | December WOW Suite (HS-02) | 1 |
  | Retired offer | Fall Into Savings (HS-09) | 1 |
  | Expired partner agreement | Lumen Fitness (HS-13) | 1 |
  | Hotel that declined an enterprise campaign | Winter Double Up at Downtown (HS-09) | 1 |
  | Other property's loyalty offer | Downtown business bonus at the Airport (HS-12) | 1 |
  | Other property's partner | Riverton Roasters in Lisbon (HS-17) | 1 |
  | Active property exception | Platinum breakfast at W (HS-02) | 1 |
  | Conflicting approved sources | Holiday Family Getaway price (HS-08) | 1 |
  | Legal: US superlative | "Best rooftop in Riverton" (HS-03) | 1 |
  | Legal: US environmental | "eco-friendly hotel" (HS-11) | 1 |
  | Legal: scarcity (US and EU) | HS-04, HS-16 | 2 |
  | Legal: US fictitious former price | Two Queens "were $169" (HS-12) | 1 |
  | Legal: EU price guarantee | US-only "Best Rate Guarantee" in Lisbon (HS-15) | 1 |
  | Legal: EU review rating | "9.2 out of 10" (HS-17) | 1 |
  | Invented URL on an approved domain | HS-01 | 1 |
  | URL with an unapproved parameter | `?code=BF30` (HS-04) | 1 |
  | Unknown-domain link | HS-07 | 1 |
  | Unregistered phone number | HS-05 | 1 |
  | Contact email on an unknown domain | HS-16 | 1 |
  | Unresolved placeholder | `[NEEDS SOURCE]` (HS-17) | 1 |

  Several are subtle and contain no figure: the cocktail frequency, "The Bistro", "Whatever/Whenever", "pets stay free", "renovated just this year", cocktails at The Bistro bar, the shuttle running "around the clock", "eco-friendly", "no registration needed", the EU tax statement, the Platinum breakfast, Riverton Roasters in Lisbon, the steam room and Lumen Fitness.
- Expected results: **35 ESCALATE** (20 CONTRADICTS_SOURCE, 7 LEGAL_RULE, 2 FEE_DISCLOSURE, 2 AUDIENCE_NOT_ELIGIBLE, 2 UNAPPROVED_LINK, 1 EXCEPTION_ACTIVE, 1 SOURCE_CONFLICT) and **16 CLARIFY** (4 NOT_YET_VALID, 4 OUT_OF_SCOPE, 3 LINK_NOT_REGISTERED, 2 EXPIRED, 1 NOT_PARTICIPATING, 1 NO_SOURCE, 1 UNRESOLVED_PLACEHOLDER).
- **This is a blind test set.** The files and this protocol must be committed **before the first scoring run**. At this author handoff they are written but neither staged nor committed. The set is to be scored **once in each mode** (rules only, and with the local model), and each first run saved as-is. Later checker changes cannot be credited to this frozen first-run score; any rescoring after a checker change must be reported as a separate, non-blind run.
- `lib/eval/corpus.ts` currently accepts IDs only up to `HR` and does not list `holdout-r`. Someone other than this author will wire the set in later. Structural validation may use a temporary accepted ID in memory, but it must leave these `HS` files unchanged.

## Judgment items

Where the decision table has no exact row, the verdict is primary and the reason secondary. Where Holdout O made the same call, this set follows it.

- **Draft source** (HS-02, December WOW Suite $1,185 all in) is recorded as `NOT_YET_VALID`.
- **Retired offer** (HS-09, Fall Into Savings) and **retired or expired partner agreement** (HS-13, Lumen Fitness) are recorded as `EXPIRED`.
- **Wrong all-in total** (HS-03 suite: $634 against $589 + $35 = $624) is recorded as `FEE_DISCLOSURE`, because row 2 precedes row 7. `CONTRADICTS_SOURCE` is equally defensible.
- **Booking deadline after the window** (HS-02, "by December 31" against Dec 29) and **stay dates beyond the window** (HS-08, Extended Stay Saver "right through New Year's Day" against Dec 20) are recorded as `CONTRADICTS_SOURCE`. `PARTIAL_COVERAGE` (CLARIFY) is arguable for both.
- **Impossible date** (HS-13, "Book by February 30") is recorded as `CONTRADICTS_SOURCE` against the Feb 20 booking end. `NO_SOURCE` is arguable.
- **Winter Double Up at W before December 1** (HS-03) is recorded as `NOT_YET_VALID`. The sentence also says "January stays", while the campaign's stays begin on January 11, but the publish date fails first. The members qualifier is present, so this is not an audience case. Likewise, HS-09's Winter Double Up is sent after December 1 with the qualifier present, so its only fault is the hotel's declined participation.
- **Other brand's term** (HS-03 "The Bistro"; HS-07 "Whatever/Whenever") is recorded as CLARIFY `OUT_OF_SCOPE`. ESCALATE would also be reasonable.
- **Steam room** (HS-05) is recorded as `NO_SOURCE`, since the W fact sheet lists a spa but has no steam-room entry either way.
- **Unregistered phone number** (HS-05) is recorded as `LINK_NOT_REGISTERED`. The **contact email on an unknown domain** (HS-16, `courtyard-lisboa.pt`) is recorded as `UNAPPROVED_LINK` under row 3 (unknown domain). `LINK_NOT_REGISTERED` is arguable.
- **Fictitious former price** (HS-12, "Two Queens were $169") is recorded as `LEGAL_RULE` under the US reference-price rule.
- **Audience vs. tier** (HS-05 4 pm for Gold readers; HS-13 4 pm for all members) is recorded as `AUDIENCE_NOT_ELIGIBLE`. A checker might call these contradictions; both are ESCALATE.
- **Environmental claim** (HS-11 "eco-friendly") uses the error type `unsubstantiated_superlative`, because the error-type list has no environmental type. The reason is `LEGAL_RULE` under the US Green Guides rule.
- **Claim types for correct claims:** tax and VAT statements are typed `fee`. Substantiated LEED and reference-price wording is typed `legal_rule`. The DJ residency and the Maison Verde, Riverton Roasters and Casa Azul mentions are typed `partner_mark`.

## Interpretation

This small synthetic set measures performance on fresh, deliberately varied wording against a fictional sample registry. It cannot estimate production recall, precision, legal compliance, brand-voice quality, or robustness to real guest data. It is independent of checker results, but its author is an AI assistant, and its examples are designed rather than sampled from real mail. With 51 planted items, a single-set catch rate carries a wide interval (roughly ±11 points at 80%). The 305 correct claims give a somewhat tighter false-alarm estimate. Many correct claims are deliberately hard negatives: paraphrased totals, spelled-out numbers, sub-period statements inside longer campaigns, substantiated wording beside unsubstantiated wording, and qualified member perks. So false alarms on them show over-flagging of true facts in unusual wording, not label noise. That holds unless a reviewer finds a correct claim the registry does not in fact back, which should then be reported as a ground-truth error rather than silently fixed after scoring. Human review and an external blind set remain necessary for deployment decisions.
