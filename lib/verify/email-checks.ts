import { EU_STREET_PREFIXES, STREET_ABBREVIATIONS, STREET_TYPES } from "@/data/lexicon";
import { defaultOwnerFor, findProperty, type Registry } from "@/lib/domain/registry";
import type { Campaign, EmailDraft, Property, Region, RequiredElement } from "@/lib/domain/schemas";
import { legalRuleSet } from "./legal";

/**
 * Email-level checks: requirements that apply to the message as a whole rather than to one claim. The region's legal
 * rule set says which elements every commercial email must contain (e.g., an opt-out and the sender's postal address
 * under US CAN-SPAM); the brand pack adds its own required elements (e.g., a terms reference). Pure and deterministic.
 * A failing check blocks approval exactly like an unresolved claim.
 */
export interface EmailCheck {
  /** Required-element id ("unsubscribe", "footer", "terms"). */
  id: string;
  label: string;
  status: "pass" | "fail";
  detail: string;
  /** Who requires it: a legal rule for the campaign's region, or the brand standard. */
  basis: "legal" | "brand";
  /** The legal rule or brand standard that requires the element. */
  sourceIds: string[];
  ownerId: string;
}

const present = (el: RequiredElement, text: string) => el.patterns.some((p) => new RegExp(p, "i").test(text));

function normalizeAddress(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => STREET_ABBREVIATIONS[w] ?? w)
    .join(" ");
}

export function isPropertyAddress(text: string, property: Property | undefined): boolean {
  if (!property?.addressLine) return false;
  const cleanAddr = property.addressLine.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  const normalizedAddr = normalizeAddress(cleanAddr);
  if (!normalizedAddr) return false;
  const normalizedText = normalizeAddress(text);
  return normalizedText.includes(normalizedAddr);
}

export function isPlausibleAddress(text: string, region: Region): boolean {
  const streetTypesRe = STREET_TYPES.join("|");
  const usPattern = new RegExp(
    `\\b\\d+\\s+[A-Za-z0-9.'-]+(?:\\s+[A-Za-z0-9.'-]+)*\\s+(?:${streetTypesRe})\\b[.,\\s]+[A-Za-z][A-Za-z0-9.'-]*(?:\\s+[A-Za-z][A-Za-z0-9.'-]*)*\\b`,
    "i",
  );
  if (usPattern.test(text)) return true;

  if (region === "EU") {
    const euPrefixesRe = EU_STREET_PREFIXES.join("|");
    const euPatternA = new RegExp(
      `\\b\\d+[.,\\s]+(?:${euPrefixesRe})\\s+[A-Za-z0-9.'-]+(?:\\s+[A-Za-z0-9.'-]+)*[.,\\s]+[A-Za-z][A-Za-z0-9.'-]*(?:\\s+[A-Za-z][A-Za-z0-9.'-]*)*\\b`,
      "i",
    );
    if (euPatternA.test(text)) return true;

    const euPatternB = new RegExp(
      `\\b(?:${euPrefixesRe})\\s+[A-Za-z0-9.'-]+(?:\\s+[A-Za-z0-9.'-]+)*[.,\\s]+\\d+[.,\\s]+[A-Za-z][A-Za-z0-9.'-]*(?:\\s+[A-Za-z][A-Za-z0-9.'-]*)*\\b`,
      "i",
    );
    if (euPatternB.test(text)) return true;
  }

  return false;
}

export function emailChecks(draft: EmailDraft, campaign: Campaign, registry: Registry): EmailCheck[] {
  const brand = registry.brands.find((b) => b.id === campaign.brandId);
  const elements = brand?.requiredElements ?? [];
  const text = [draft.subject, draft.preheader, draft.body].join("\n");
  const prop = findProperty(campaign.propertyId, registry);
  const model = prop?.operatingModel;
  const out = new Map<string, EmailCheck>();

  for (const rule of legalRuleSet(campaign.region, campaign, registry)) {
    if (rule.value.ruleKind !== "email_requirements") continue;
    for (const id of rule.value.requires) {
      const el = elements.find((e) => e.id === id);
      if (!el) continue;
      const prior = out.get(id);
      if (prior) {
        prior.sourceIds.push(rule.id);
        continue;
      }
      let ok = present(el, text);
      if (id === "footer") {
        ok = isPropertyAddress(text, prop) || isPlausibleAddress(text, campaign.region);
      }
      out.set(id, {
        id,
        label: el.label,
        status: ok ? "pass" : "fail",
        detail: ok ? `Present. Required by ${rule.title.split(" — ")[0]}.` : `Missing. ${rule.value.summary}`,
        basis: "legal",
        sourceIds: [rule.id],
        ownerId: rule.ownerId,
      });
    }
  }

  // The brand standard's own required elements (those no legal rule already covers).
  const standard = registry.sources.find(
    (s) => s.claimType === "brand_rule" && s.value.ruleKind === "voice_and_assets" && brand && s.scope.brandIds.includes(brand.id),
  );
  for (const el of elements) {
    if (out.has(el.id)) continue;
    let ok = present(el, text);
    if (el.id === "footer") {
      ok = isPropertyAddress(text, prop) || isPlausibleAddress(text, campaign.region);
    }
    out.set(el.id, {
      id: el.id,
      label: el.label,
      status: ok ? "pass" : "fail",
      detail: ok ? `Present. Required by the ${brand?.name} email standard.` : `Missing. Every ${brand?.name} email must include it (brand standard).`,
      basis: "brand",
      sourceIds: standard ? [standard.id] : [],
      ownerId: standard?.ownerId ?? defaultOwnerFor("brand_rule", model),
    });
  }
  return [...out.values()];
}

/** Email-level checks that fail (each one blocks approval like an unresolved claim). */
export function failingEmailChecks(checks: EmailCheck[]): EmailCheck[] {
  return checks.filter((c) => c.status === "fail");
}
