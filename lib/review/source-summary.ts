import { formatMoney } from "@/lib/format";
import type { Source } from "@/lib/domain/schemas";
import { featureById } from "@/data/features";

/** One-line, human-readable summary of what a source says. */
export function sourceValueSummary(s: Source): string {
  switch (s.claimType) {
    case "rate":
      return `${formatMoney(s.value.amount, s.value.currency)} per night · ${s.value.roomType}`;
    case "fee":
      return s.value.kind === "none"
        ? `No ${s.value.feeName}`
        : `${formatMoney(s.value.amount, s.value.currency)} per ${s.value.per} ${s.value.feeName} (${s.value.kind})`;
    case "offer": {
      const v = s.value;
      const bits = [
        v.discountPercent ? `${v.discountPercent}% off` : null,
        v.packagePrice ? `${formatMoney(v.packagePrice.amount, v.packagePrice.currency)} / ${v.packagePrice.nights} nights` : null,
        v.mechanic === "third_night_free" ? "3rd night free" : v.mechanic === "two_for_one" ? "two-for-one" : null,
        v.includes.length ? `includes ${v.includes.map((f) => featureById.get(f)?.label.toLowerCase() ?? f).join(", ")}` : null,
      ].filter(Boolean);
      return bits.join(" · ") || v.terms;
    }
    case "loyalty_perk": {
      const v = s.value;
      if (v.exception) return `Exception: ${v.tier ? `${v.tier} ` : ""}${featureById.get(v.exception.replacesFeatureId)?.label.toLowerCase() ?? v.exception.replacesFeatureId} → ${v.exception.substitute.description} — ${v.exception.reason}`;
      if (v.multiplier) return `${v.multiplier}X points — ${v.conditions}`;
      if (v.kind === "elite_bonus" && v.percent) return `${v.percent}% bonus points (${v.tier} Elite) — ${v.conditions}`;
      if (v.percent) return `Members save ${v.percent}% — ${v.conditions}`;
      if (v.points) return `${v.points.toLocaleString("en-US")} bonus points — ${v.conditions}`;
      return v.conditions;
    }
    case "property_fact": {
      const yes = s.value.amenities.filter((a) => a.available).length;
      const no = s.value.amenities.length - yes;
      return `${yes} amenities available, ${no} explicitly not offered`;
    }
    case "brand_rule":
      if (s.value.ruleKind === "exclusive_terms") return `Exclusive terms: ${s.value.terms.join(", ")}`;
      if (s.value.ruleKind === "retired_terms") return `Retired names: ${[...new Set(s.value.terms.map((t) => t.term))].join(", ")} → use ${s.value.terms[0].replacement}`;
      return s.value.rules[0];
    case "legal_rule":
      return s.value.summary;
    case "link":
      return `${s.value.url} · ${s.value.label}`;
    case "partner_mark":
      return s.value.summary;
  }
}
