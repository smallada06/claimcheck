/**
 * Situation → Complication → Question framing (sponsor feedback F1, Oct 16). Shown on the overview and in the SME
 * briefing pack. Evidence is summarized modestly; see /why for the cases.
 */
export const PROBLEM_STATEMENT =
  "How do we help property marketers get approved content out faster, while showing who backs each claim and whether it is still current before anything is sent?";

export const SCQ = {
  situation:
    "Marriott wants an enterprise-wide AI tool, starting with W Hotels and Courtyard, that helps property marketers at franchised and managed hotels get approved promotional content out faster — with outputs that are relevant, evidence-backed, timely and on-brand.",
  complication: [
    {
      title: "Legal and reputational risk",
      body: "Companies answer for what their channels say: Air Canada was held liable for its chatbot (2024); the UK ASA ruled against hotel “from” prices that applied to too few rooms or dates; Marriott settled with Pennsylvania for $225,000 over resort fees (2023); and the US FTC fee rule requires total prices for lodging (May 2025).",
    },
    { title: "Ungrounded AI invents facts", body: "A model that isn't tied to approved, current sources fills gaps with plausible prices, perks and links." },
    {
      title: "An upbeat voice invites “people-pleasing”",
      body: "Writing in an energetic brand voice nudges the model to promise what sounds good — a free upgrade, a lower price, a pool the hotel doesn't have.",
    },
    { title: "Adoption", body: "The tool must be fast and trustworthy enough that busy property marketers choose to use it." },
  ],
  question: PROBLEM_STATEMENT,
};

export interface SmeQuestionItem {
  number: number;
  topic: string;
  question: string;
  whyItMatters: string;
  inventoryIds: string[];
}

/** Structured open questions for a data-governance expert (shown on /data-sources and exported in the SME briefing pack). */
export const SME_AGENDA: SmeQuestionItem[] = [
  {
    number: 1,
    topic: "System of record & read access",
    question:
      "For each inventory entry, what is the system of record today (revenue management system, loyalty platform, property information system, CMS), and who can grant read access?",
    whyItMatters: "Replaces the POC's local JSON registry with read-only connectors to authoritative systems.",
    inventoryIds: ["INV-RATES", "INV-LOYALTY", "INV-FACTS", "INV-LINKS"],
  },
  {
    number: 2,
    topic: "Refresh cadence & latency",
    question:
      "How often does each source change, and what refresh cadence would keep ClaimCheck current — real time, daily batch, or on approval?",
    whyItMatters: "Prevents a rate or offer change made this morning from failing or passing against yesterday's snapshot.",
    inventoryIds: ["INV-RATES", "INV-PROMOS", "INV-CAMPAIGN-CAL"],
  },
  {
    number: 3,
    topic: "Staleness & attestation expiry",
    question:
      "How is staleness detected today? Is there a 'last verified' date or attestation for property facts, rates and offers — and an expiry date on claim evidence such as certificates and energy contracts?",
    whyItMatters: "Enforces temporal authority on undated facts (amenities, LEED certificates, green energy contracts) before they lapse.",
    inventoryIds: ["INV-FACTS", "INV-SUBST", "INV-PROMOS"],
  },
  {
    number: 4,
    topic: "Property exception governance",
    question:
      "Who approves exceptions to brand standards or loyalty entitlements at a property, and where are those approvals recorded?",
    whyItMatters: "Ensures temporary benefit substitutions (e.g., renovation credits replacing breakfast) are verified rather than flagged as contradictions.",
    inventoryIds: ["INV-EXCEPTIONS", "INV-LOYALTY"],
  },
  {
    number: 5,
    topic: "Franchised vs. managed boundaries",
    question:
      "At franchised hotels, which content does the owner's staff control versus Marriott, and how is that split recorded?",
    whyItMatters: "Routes rate, offer and amenity clarifications to the franchisee's team while keeping loyalty, brand and legal rules at enterprise level.",
    inventoryIds: ["INV-OWNERS", "INV-RATES", "INV-PROMOS", "INV-FACTS"],
  },
  {
    number: 6,
    topic: "Ownership index (RACI) & SLAs",
    question:
      "Is there a single ownership index (RACI) for marketing content types, and what response SLA do content owners commit to?",
    whyItMatters: "Guarantees 100% owner routing on CLARIFY/ESCALATE results and powers automatic SLA escalation when tickets go unanswered.",
    inventoryIds: ["INV-OWNERS"],
  },
  {
    number: 7,
    topic: "Approved link lifecycle",
    question:
      "Where do approved links live (CMS, link manager), and how are retired pages and campaign landing pages tracked?",
    whyItMatters: "Blocks invented URLs, off-brand domains and expired campaign landing pages before an email is approved.",
    inventoryIds: ["INV-LINKS"],
  },
  {
    number: 8,
    topic: "Enterprise campaign enrollment",
    question:
      "How are enterprise campaign opt-ins recorded per hotel, and when does a hotel's decision become final?",
    whyItMatters: "Stops a hotel from advertising an enterprise promotion (e.g., double points) that the property declined to join.",
    inventoryIds: ["INV-CAMPAIGN-CAL", "INV-OPTINS"],
  },
  {
    number: 9,
    topic: "Regional legal rule maintenance",
    question:
      "Which legal rules differ by region or market (fee display, email consent, environmental claims), who maintains them, and how quickly does a regulatory change reach marketers?",
    whyItMatters: "Keeps the top-precedence regional legal gate (US FTC fee rule, CAN-SPAM, EU UCPD, Directive 2024/825) current across markets.",
    inventoryIds: ["INV-LEGAL", "INV-SUBST"],
  },
  {
    number: 10,
    topic: "Approval audit trail & retention",
    question:
      "What audit trail is required for a marketing approval (who, when, which sources, which text), and how long must it be kept?",
    whyItMatters: "Defines retention and compliance standards for ClaimCheck's SHA-256 hash-locked approval and claim-by-claim provenance record.",
    inventoryIds: ["INV-OWNERS", "INV-LEGAL"],
  },
];

/** Open questions for a data-governance expert (included in the SME briefing pack). */
export const SME_QUESTIONS: string[] = SME_AGENDA.map((item) => item.question);
