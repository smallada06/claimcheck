import type { RequiredElement } from "@/lib/domain/schemas";
import type { EnterpriseBrandLayer } from "@/lib/domain/brand-resolver";
import { sources } from "../sources";

/** Shared POC interpretation of enterprise email guardrails, not an official Marriott standard. */
export const unsubscribe: RequiredElement = {
  id: "unsubscribe", label: "Unsubscribe link",
  patterns: ["unsubscribe", "manage (your )?(email )?preferences", "opt out"],
};
export const terms: RequiredElement = {
  id: "terms", label: "Terms & conditions reference",
  patterns: ["terms (and|&) conditions", "terms apply", "see (full )?terms", "restrictions apply", "conditions apply"],
};
export const footer: RequiredElement = {
  id: "footer", label: "Sender footer (property name / address)",
  patterns: [
    "\\d+ [A-Z][A-Za-z0-9.'-]+(?: [A-Z][A-Za-z0-9.'-]+)* (Street|St\\.?|Avenue|Ave\\.?|Boulevard|Blvd\\.?|Road|Rd\\.?|Drive|Dr\\.?|Lane|Ln\\.?|Place|Plaza|Square|Parkway|Way)\\b",
    "\\d+ (?:Rua|Avenida|Rue|Via|Calle) [A-Za-z0-9.'-]+(?: [A-Za-z0-9.'-]+)*\\b",
    "(?:Rua|Avenida|Rue|Via|Calle) [A-Za-z0-9.'-]+(?: [A-Za-z0-9.'-]+)* \\d+\\b",
  ],
};

const retiredSource = sources.find((source) => source.id === "SRC-BR-RETIRED-NAMES");
if (!retiredSource || retiredSource.claimType !== "brand_rule" || retiredSource.value.ruleKind !== "retired_terms") {
  throw new Error("Enterprise retired-name source is missing");
}

export const enterprise: EnterpriseBrandLayer & { retiredNames: typeof retiredSource.value.terms } = {
  groundedIn: "Team's interpretation of public brand positioning and common marketing compliance practice for this POC; sample guidance, not a Marriott standard.",
  voiceDo: ["Use only approved, current source values for factual claims"],
  voiceDont: ["Use unsupported guarantees or unapproved links"],
  bannedPhrases: ["guaranteed best price", "unlimited complimentary upgrades"],
  ipRules: ["Use approved text and assets; check partner rights before naming a partner."],
  requiredElements: [unsubscribe, terms, footer],
  retiredNamesSourceId: retiredSource.id,
  retiredNames: retiredSource.value.terms,
  zones: {
    prices: "locked", fees: "locked", offerTerms: "locked", footer: "locked",
    offerFraming: "guided", cta: "guided", subjectLine: "free", imagery: "free",
  },
  claimPolicies: {
    renovationClaimMonths: 24,
  },
  fallbacks: {
    rate: "Find current rates for your dates on our booking page.",
    offer: "Check our booking page for current promotions.",
    loyalty_perk: "Learn more about member benefits on our website.",
    property_fact: "Contact our front desk team for details about hotel amenities.",
    link: "Visit our website for more information.",
    default: "Contact us or visit our website for current details.",
  },
};
