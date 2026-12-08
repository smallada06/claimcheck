# Partner Names & Third-Party Marks IP Policy

This document defines the verification policy and pre-registered detection criteria for partner names, third-party trademarks, and implied brand affiliations in marketing communications. It governs the future detector implementation and the held-out test set (`holdout-i`).

## Architectural Context

ClaimCheck evaluates marketing claims against an authoritative rights registry (`INV-RIGHTS`) and regional advertising law rules (`INV-LEGAL`).
Critically, this policy **reuses the existing decision table** without introducing new decision rows or reason codes:
- **Regional legal rules run first (Precedence 0)**: Unlicensed protected marks and unauthorized claims of sponsorship/affiliation trigger regional legal rules (`LEGAL_RULE` → `ESCALATE`, routed to Legal & Compliance).
- **Rights register evaluates partner terms**: Authorized partner mentions match approved partner agreements (`VERIFIED` → `PASS`), while agreement discrepancies map to standard reason codes (`EXPIRED`, `NOT_YET_VALID`, `OUT_OF_SCOPE`, `PARTIAL_COVERAGE`, `NO_SOURCE` → `CLARIFY`, routed to Brand Partnerships & IP).

---

## Policy Rules

### 1. Protected Marks (Event, League, Award Marks)

A protected mark with `onMention: "legal_review"` (such as "Super Bowl", "Olympics", "World Cup", "March Madness", "Final Four", or "Academy Awards") appearing anywhere in an email's subject, preheader, or body triggers regional trademark and false-endorsement rules:

- **Default Result**: `ESCALATE` under the region's legal rule (`SRC-LEG-US-MARKS` in the US under 15 U.S.C. § 1125(a) / 36 U.S.C. § 220506; `SRC-LEG-EU-MARKS` in the EU under Regulation (EU) 2017/1001 Article 9).
- **Owner Routing**: Routed to **Legal & Compliance** (`own-legal`).
- **Exception**: If an approved, in-scope, date-valid partner agreement explicitly licenses the mark by including its source ID in `coversMarkIds`, the mention evaluates to `PASS`.
- **Suggested Fix**:
  - If the protected mark has an `approvedAlternative` generic phrase (e.g., "game day" for Super Bowl, "tournament season" for March Madness / Final Four, or "awards season" for Academy Awards), the system suggests replacing the mark with that generic wording.
  - If no `approvedAlternative` exists (e.g., Olympic, FIFA World Cup), no automated replacement is offered (`kind: "none"`) — human review by Legal & Compliance is required.

**Examples**:
- *"Celebrate Super Bowl weekend at W Riverton"* → `ESCALATE` (`LEGAL_RULE`, Legal & Compliance). Fix: Replace with *"Celebrate game day weekend at W Riverton"*.
- *"Catch all the Olympic excitement"* → `ESCALATE` (`LEGAL_RULE`, Legal & Compliance). Fix: None (Legal must review).

---

### 2. Implied Affiliation, Sponsorship, or Endorsement

Wording that asserts or implies official affiliation, sponsorship, partnership, or endorsement with any third party is restricted under regional advertising and trademark law:

- **Trigger Phrases**: Phrases such as *"official partner"*, *"official sponsor"*, *"official hotel"*, *"presented by"*, *"in partnership with"*, *"sponsored by"*, *"endorsed by"*, or similar commercial affiliation phrasing.
- **Default Result**: `ESCALATE` under the region's legal rule (`SRC-LEG-US-MARKS` or `SRC-LEG-EU-MARKS`).
- **Owner Routing**: Routed to **Legal & Compliance** (`own-legal`).
- **Exception**: If an approved, in-scope, date-valid partner agreement with that entity explicitly includes `"affiliation"` in its `permittedUses`, the claim evaluates to `PASS`.
- **Suggested Fix**: None (`kind: "none"`). ClaimCheck never drafts or invents relationship phrasing without executed legal terms.

**Examples**:
- *"W Riverton, official hotel partner of Studio Noir"* → `ESCALATE` (`LEGAL_RULE`, Legal & Compliance), because Studio Noir's agreement licenses `["name", "event"]`, not `"affiliation"`.
- *"Courtyard Lisbon, in partnership with Casa Azul for traditional tile arts"* → `PASS`, because Casa Azul's agreement for Courtyard Lisbon explicitly includes `"affiliation"` in `permittedUses`.

---

### 3. Registered Partner Mentions (Agreements on File)

When promotional copy refers to a commercial partner registered in `data/rights.ts`, validity is governed by the executed agreement's scope, status, and calendar windows:

- **Approved and In-Scope**:
  - The agreement is in `approved` status.
  - The email's brand, hotel property, and region match the agreement's `scope`.
  - The send date falls within `publishWindow`, and the stay dates fall within `stayWindow`.
  - **Verdict**: `PASS` (`VERIFIED`), owner **Brand Partnerships & IP** (`own-ip`).
- **Retired or Ended Agreement**:
  - Agreement has `status: "retired"` or the campaign dates fall after the agreement end date.
  - **Verdict**: `CLARIFY` (`EXPIRED`), routed to **Brand Partnerships & IP** (`own-ip`).
  - *Example*: Promising *"fitness classes by Lumen Fitness"* at Courtyard Riverton Airport in November 2026 (`SRC-RGT-CYA-LUMEN-FITNESS` was retired on September 30, 2026) → `CLARIFY` (`EXPIRED`).
- **Draft or Future Agreement**:
  - Agreement has `status: "draft"` or its validity window starts after the campaign send/stay dates.
  - **Verdict**: `CLARIFY` (`NOT_YET_VALID`), routed to **Brand Partnerships & IP** (`own-ip`).
  - *Example*: Announcing *"holiday pop-up by Atelier Sol"* in November before the draft agreement is finalized (`SRC-RGT-WRV-ATELIER-SOL`) → `CLARIFY` (`NOT_YET_VALID`).
- **Out of Scope (Property, Brand, or Region)**:
  - An approved agreement exists, but for a different hotel, brand, or geographic region.
  - **Verdict**: `CLARIFY` (`OUT_OF_SCOPE`), routed to **Brand Partnerships & IP** (`own-ip`).
  - *Example*: Promising *"coffee by Riverton Roasters"* at W Riverton (licensed only for Courtyard Riverton Downtown) → `CLARIFY` (`OUT_OF_SCOPE`).
  - *Example*: Offering *"tile workshop with Casa Azul"* at Courtyard Riverton Downtown (licensed strictly for Courtyard Lisbon under EU scope) → `CLARIFY` (`OUT_OF_SCOPE`).
- **Partial Window Coverage**:
  - An approved agreement covers only part of the campaign's stay window.
  - **Verdict**: `CLARIFY` (`PARTIAL_COVERAGE`), routed to **Brand Partnerships & IP** (`own-ip`).
  - *Example*: A stay package running November 15, 2026 through January 10, 2027 advertising *"Studio Noir DJ residency"* (which expires December 31, 2026) → `CLARIFY` (`PARTIAL_COVERAGE`).
- **Suggested Fix**:
  - Suggested fixes must use **only the agreement's exact `approvedCopy`** (e.g., `"bath amenities by Maison Verde"`).
  - If the agreement is expired, draft, or out of scope, the suggested fix is to remove the ungrounded statement or wait for agreement attestation.

---

### 4. Listed Third-Party Brands & Unregistered Third-Party Names

Mentions of third-party consumer, technology, or luxury brands (such as Bvlgari, Gucci, Hermès, Chanel, Louis Vuitton, Le Leabo, Aesop, Diptyque, Dyson, Peloton, Nespresso, Starbucks):

- **Status in Register**: Listed with `markType: "brand"` and `onMention: "rights_check"`.
- **Default Result**: `CLARIFY` with reason `NO_SOURCE`.
- **Owner Routing**: Routed to **Brand Partnerships & IP** (`own-ip`).
- **Rationale**: Hotels frequently offer third-party amenities (in-room espresso machines, styling tools, fitness equipment, or luxury toiletries). However, naming specific third-party brand marks in guest-facing marketing requires verification that an active supply or co-branding agreement authorizes public commercial trademark use.
- **Suggested Fix**: None (`kind: "none"`). ClaimCheck does not replace third-party brand marks with generic equivalents unless an approved generic term is registered.

**Example**:
- *"Every suite features Dyson Supersonic hair dryers and Nespresso machines"* without an agreement on file → `CLARIFY` (`NO_SOURCE`, Brand Partnerships & IP).

---

### 5. Generic Alternatives Are Not Claims

Approved generic alternative phrases (such as *"game day"*, *"tournament season"*, *"awards season"*, or *"coffee station"*) are descriptive marketing language and are **not factual claims**:

- They do not reference protected proprietary marks.
- They do not require a registry source or substantiation.
- The extractor ignores generic terms, and the verifier does not flag them.

---

### 6. Fix Integrity and No Invention

In accordance with project-wide safeguards against hallucination:
- Suggested fixes **never invent partner names, licensing terms, or co-branding copy**.
- Approved copy suggestions use strictly the verbatim `approvedCopy` string from the matching partner agreement record.
- If an agreement does not exist or has expired, the only valid resolution is owner escalation or removal of the unverified sentence.

---

## Decision Table Precedence Mapping

| Scenario | Condition | Decision Table Rule | Verdict | Reason Code | Routed Owner |
|---|---|---|---|---|---|
| Protected mark mentioned | No agreement in `coversMarkIds` | Row 1 (Legal Rule) | `ESCALATE` | `LEGAL_RULE` | Legal & Compliance (`own-legal`) |
| Protected mark licensed | In-scope valid agreement with mark in `coversMarkIds` | Row 15 (Verified) | `PASS` | `VERIFIED` | Brand Partnerships & IP (`own-ip`) |
| Implied sponsorship/affiliation | No agreement permitting affiliation | Row 1 (Legal Rule) | `ESCALATE` | `LEGAL_RULE` | Legal & Compliance (`own-legal`) |
| Implied sponsorship/affiliation | Agreement with `permittedUses: ["affiliation"]` | Row 15 (Verified) | `PASS` | `VERIFIED` | Brand Partnerships & IP (`own-ip`) |
| Partner agreement active | Approved, in-scope, dates valid | Row 15 (Verified) | `PASS` | `VERIFIED` | Brand Partnerships & IP (`own-ip`) |
| Partner agreement retired/ended | `status: "retired"` or window past | Row 7 (Expired) | `CLARIFY` | `EXPIRED` | Brand Partnerships & IP (`own-ip`) |
| Partner agreement not yet valid | `status: "draft"` or window in future | Row 8 (Not yet valid) | `CLARIFY` | `NOT_YET_VALID` | Brand Partnerships & IP (`own-ip`) |
| Partner agreement out of scope | Different property/brand/region | Row 10 (Out of scope) | `CLARIFY` | `OUT_OF_SCOPE` | Brand Partnerships & IP (`own-ip`) |
| Partner agreement partial dates | Stay window partially outside | Row 11 (Partial coverage) | `CLARIFY` | `PARTIAL_COVERAGE` | Brand Partnerships & IP (`own-ip`) |
| Unregistered partner / brand mark | No agreement on file | Row 14 (No source) | `CLARIFY` | `NO_SOURCE` | Brand Partnerships & IP (`own-ip`) |
