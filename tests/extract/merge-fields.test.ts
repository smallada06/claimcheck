import { describe, expect, it } from "vitest";
import { MERGE_FIELD_SAFE_LIST } from "@/data/lexicon";
import { extractClaims } from "@/lib/extract";
import { checkEmail } from "@/lib/pipeline";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { mergeTemplateTokens } from "@/lib/review/rollout";
import { properties } from "@/data/properties";

describe("Merge fields (R6.8.2)", () => {
  const scenario = scenarios.find((s) => s.id === "w-holiday-clean")!;

  it("ignores all safe-listed merge fields case-insensitively across all three formats", () => {
    for (const field of MERGE_FIELD_SAFE_LIST) {
      const upper = field.toUpperCase();
      const mixed = field.charAt(0).toUpperCase() + field.slice(1);

      const draft = {
        subject: `Offer for {{${field}}}`,
        preheader: `Update from *|${upper}|*`,
        body: `Visit us at %%${mixed}%% for great rates.`,
      };

      const claims = extractClaims(draft, { referenceDate: "2026-11-10" });
      const mergeClaims = claims.filter((c) => c.value.kind === "merge_field");
      expect(mergeClaims, `safe-listed field '${field}' should be ignored`).toHaveLength(0);
    }
  });

  it("extracts non-safe-list merge fields as brand_rule claims verifying to CLARIFY / NO_SOURCE", () => {
    const draft = {
      subject: "Your special promo {{promo_code}}",
      preheader: "Exclusive offer *|DYNAMIC_DISCOUNT|*",
      body: "Use code %%checkout_token%% for your reservation.",
    };

    const { claims, verdicts } = checkEmail(draft, scenario.campaign, staticRegistry);
    const mergeClaims = claims.filter((c) => c.value.kind === "merge_field");
    expect(mergeClaims).toHaveLength(3);

    const expectedNames = ["promo_code", "DYNAMIC_DISCOUNT", "checkout_token"];
    for (let i = 0; i < mergeClaims.length; i++) {
      const c = mergeClaims[i];
      const v = verdicts[claims.indexOf(c)];

      expect(c.claimType).toBe("brand_rule");
      expect(c.value.kind).toBe("merge_field");
      if (c.value.kind === "merge_field") {
        expect(c.value.name).toBe(expectedNames[i]);
      }
      expect(v.result).toBe("CLARIFY");
      expect(v.reasonCode).toBe("NO_SOURCE");
      expect(v.explanation).toBe(
        "content inserted at send time can't be checked; replace it with approved copy or ask Brand Standards to add it to the safe list"
      );
      expect(v.ownerId).toBe("own-brand");
      expect(v.fix.kind).toBe("none");
      expect(v.fix.description).toContain("Content inserted at send time can't be checked");
    }
  });

  it("applies merge field extraction to plain-text drafts as well", () => {
    const textDraft = {
      subject: "Plain text with {{unapproved_variable}}",
      preheader: "Preheader without tokens",
      body: "Book King rooms for $159 per night.",
    };

    const { claims, verdicts } = checkEmail(textDraft, scenario.campaign, staticRegistry);
    const unapproved = claims.find((c) => c.text === "{{unapproved_variable}}");
    expect(unapproved).toBeDefined();
    expect(unapproved!.claimType).toBe("brand_rule");
    const v = verdicts[claims.indexOf(unapproved!)];
    expect(v.result).toBe("CLARIFY");
    expect(v.reasonCode).toBe("NO_SOURCE");
  });

  it("keeps rollout template expansion for {{hotel_name}} and {{city}} working", () => {
    const property = properties[0];
    const template = {
      subject: "Welcome to {{hotel_name}} in {{city}}",
      preheader: "Hello {{first_name}}",
      body: "Experience {{hotel_name}} in beautiful {{city}}. Code: {{custom_token}}.",
    };

    const { draft: merged, unknownTokens } = mergeTemplateTokens(template, property);
    expect(merged.subject).toBe(`Welcome to ${property.name} in ${property.city}`);
    expect(merged.body).toContain(`Experience ${property.name} in beautiful ${property.city}.`);
    // first_name and custom_token are not hotel_name or city, so kept untouched and recorded in unknownTokens
    expect(merged.body).toContain("Code: {{custom_token}}.");
    expect(unknownTokens).toEqual(["custom_token", "first_name"]);
  });
});
