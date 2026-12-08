import type { Feature, Source, SourceOf } from "@/lib/domain/schemas";
import { formatApprovedDate } from "@/lib/dates";
import { formatMoney } from "@/lib/format";

export type ClaimCategory = "rates" | "offers" | "loyalty" | "amenities" | "fees" | "links";

export interface CandidateBlock {
  id: string;
  category: ClaimCategory;
  label: string;
  text: string;
  sourceIds: string[];
}

export function formatRateBlock(rateSource: SourceOf<"rate">, mandatoryFeeSource?: SourceOf<"fee">): CandidateBlock {
  const s = rateSource;
  const f = mandatoryFeeSource;
  if (f) {
    const total = s.value.amount + f.value.amount;
    const text = `${s.value.roomType} rooms are ${formatMoney(total, s.value.currency)} per night total, including the ${formatMoney(f.value.amount, f.value.currency)} nightly ${f.value.feeName}.`;
    return {
      id: `lib-rate-${s.id}`,
      category: "rates",
      label: `${s.value.roomType} rate (${formatMoney(total, s.value.currency)}/night total)`,
      text,
      sourceIds: [s.id, f.id],
    };
  }
  const text = `${s.value.roomType} rooms are ${formatMoney(s.value.amount, s.value.currency)} per night.`;
  return {
    id: `lib-rate-${s.id}`,
    category: "rates",
    label: `${s.value.roomType} rate (${formatMoney(s.value.amount, s.value.currency)}/night)`,
    text,
    sourceIds: [s.id],
  };
}

export function formatOfferBlock(offerSource: SourceOf<"offer">): CandidateBlock {
  const o = offerSource;
  let text = "";
  const bookBy = o.bookingWindow ? ` Book by ${formatApprovedDate(o.bookingWindow.end)}.` : "";
  if (o.value.discountPercent) {
    let cond = "";
    if (o.value.conditions?.stayNights) {
      cond = " on Sunday–Thursday night stays";
    } else if (o.value.conditions?.arrivalDays) {
      cond = " on Friday or Saturday arrivals";
    }
    let adv = "";
    if (o.value.conditions?.advancePurchaseDays) {
      adv = ` at least ${o.value.conditions.advancePurchaseDays} days ahead`;
    }
    text = `Save ${o.value.discountPercent}%${cond} with ${o.value.offerName}${adv}.${bookBy}`;
  } else if (o.value.packagePrice) {
    const pp = o.value.packagePrice;
    const nights = pp.nights === 1 ? "one night" : `${pp.nights} nights`;
    text = `${o.value.offerName} package is ${formatMoney(pp.amount, pp.currency)} total for ${nights}.${bookBy}`;
  } else {
    text = `Book ${o.value.offerName}.${bookBy}`;
  }
  return {
    id: `lib-offer-${o.id}`,
    category: "offers",
    label: o.value.offerName,
    text,
    sourceIds: [o.id],
  };
}

export function formatLoyaltyBlock(perkSource: SourceOf<"loyalty_perk"> | Source): CandidateBlock | null {
  const s = perkSource;
  let text = "";
  const v = s.value as {
    kind?: string;
    percent?: number;
    perkName?: string;
    multiplier?: number;
    points?: number;
    tier?: string;
    featureId?: string;
    exception?: { substitute?: { approvedCopy?: string } };
  };
  if (v.kind === "member_discount") {
    text = `Members save ${v.percent}% with the Member Rate.`;
  } else if (v.kind === "points_multiplier") {
    const mult = v.multiplier === 2 ? "double" : `${v.multiplier}X`;
    text = `Marriott Bonvoy members earn ${mult} points with ${v.perkName}.`;
  } else if (v.kind === "bonus_points" && v.points) {
    text = `Marriott Bonvoy members earn ${v.points.toLocaleString()} bonus points per stay.`;
  } else if (v.kind === "elite_bonus") {
    text = `${v.tier} Elite members earn ${v.percent}% bonus points.`;
  } else if (v.kind === "benefit" && v.featureId === "wifi") {
    text = "Marriott Bonvoy members receive complimentary standard Wi-Fi.";
  } else if (v.kind === "benefit" && v.featureId === "late_checkout") {
    text = `${v.tier ?? "Gold"} Elite members and above enjoy late checkout.`;
  } else if (v.kind === "benefit" && v.featureId === "room_upgrade") {
    text = "Gold Elite members and above receive an elite room upgrade.";
  } else if (v.kind === "benefit" && v.featureId === "welcome_gift") {
    text = "Gold Elite members and above receive an elite welcome gift.";
  } else if (v.kind === "benefit" && v.featureId === "breakfast") {
    text = "Platinum Elite members and above receive complimentary breakfast.";
  } else if (v.kind === "property_exception" && v.exception?.substitute?.approvedCopy) {
    text = v.exception.substitute.approvedCopy;
  }
  if (!text) return null;
  return {
    id: `lib-loyalty-${s.id}`,
    category: "loyalty",
    label: s.title,
    text,
    sourceIds: [s.id],
  };
}

export function formatAmenityBlock(
  factSource: SourceOf<"property_fact">,
  amenity: { featureId: string; available: boolean; complimentary: boolean; detail?: string },
  feature?: Feature,
): CandidateBlock | null {
  if (!amenity.available) return null;
  const label = feature ? feature.label : amenity.featureId;
  const syn = feature?.synonyms[0] ?? label.toLowerCase();
  let text = "";
  if (amenity.featureId === "wifi") {
    text = "Enjoy complimentary Wi-Fi during your stay.";
  } else if (amenity.featureId === "pet_friendly") {
    text = "Our hotel is pet-friendly.";
  } else if (amenity.featureId === "ev_charging") {
    text = "Electric vehicle charging is available on site.";
  } else if (amenity.complimentary) {
    text = `Enjoy complimentary ${syn}.`;
  } else {
    text = `Our ${syn} is available during your stay.`;
  }
  return {
    id: `lib-amenity-${factSource.id}-${amenity.featureId}`,
    category: "amenities",
    label: `${label} (${amenity.complimentary ? "complimentary" : "available"})`,
    text,
    sourceIds: [factSource.id],
  };
}

export function formatFeeBlock(feeSource: SourceOf<"fee">): CandidateBlock | null {
  const s = feeSource;
  if (s.value.kind === "none") {
    return {
      id: `lib-fee-${s.id}`,
      category: "fees",
      label: "No resort fees",
      text: "No resort fees apply to your stay.",
      sourceIds: [s.id],
    };
  }
  if (s.value.kind === "optional") {
    return {
      id: `lib-fee-${s.id}`,
      category: "fees",
      label: `${s.value.feeName} (${formatMoney(s.value.amount, s.value.currency)}/${s.value.per})`,
      text: `Optional ${s.value.feeName} is ${formatMoney(s.value.amount, s.value.currency)} per ${s.value.per}.`,
      sourceIds: [s.id],
    };
  }
  return null;
}

export function formatLinkBlock(linkSource: SourceOf<"link">): CandidateBlock {
  const s = linkSource;
  let text = "";
  if (s.value.url.startsWith("tel:")) {
    text = `Call us at ${s.value.url.replace(/^tel:/, "")}.`;
  } else if (s.value.url.startsWith("mailto:")) {
    text = `Contact us at ${s.value.url.replace(/^mailto:/, "")}.`;
  } else {
    text = `Visit ${s.value.label}: ${s.value.url}`;
  }
  return {
    id: `lib-link-${s.id}`,
    category: "links",
    label: s.value.label,
    text,
    sourceIds: [s.id],
  };
}
