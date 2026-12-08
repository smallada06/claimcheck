import { routeOwner } from "@/data/owners";
import type { ClaimType, OperatingModel, ReasonCode, Source } from "@/lib/domain/schemas";
import type { ContentCategory } from "./map";

export interface RoutingInput {
  reasonCode: ReasonCode;
  /** The claim's own type (used when no source applies). */
  claimType: ClaimType;
  /** The hotel's operating model; managed when unknown. */
  operatingModel?: OperatingModel;
  /** The source the verdict is based on, if any, and whether it is in scope for this hotel. */
  focus?: { source: Pick<Source, "ownerId" | "claimType">; inScopeForHotel: boolean };
  /** Owner of the legal rule that fired, for legal results. */
  legalOwnerId?: string;
  /** Content category of the claim. */
  category?: ContentCategory;
}

export interface Routing {
  ownerId: string;
  /** Plain-language reason this owner was chosen. */
  because: string;
}

const MODEL_TEXT: Record<OperatingModel, string> = { managed: "Marriott-managed", franchised: "franchised" };

/**
 * Pure: who must answer this verdict (sponsor feedback F12). Legal results go to Legal; a hotel's own content goes to
 * the owner routed for its operating model (managed → Marriott teams, franchised → the owner's staff); enterprise
 * content goes to its enterprise owner; opt-in questions go to whoever decides campaign participation at the hotel.
 */
export function routeVerdictOwner(i: RoutingInput): Routing {
  const model = i.operatingModel ?? "managed";
  switch (i.reasonCode) {
    case "LEGAL_RULE":
    case "FEE_DISCLOSURE":
      return { ownerId: i.legalOwnerId ?? routeOwner("legal_rule", model), because: "A legal rule for this region applies, so Legal decides." };
    case "NOT_PARTICIPATING":
      return { ownerId: routeOwner("offer", model), because: `Campaign opt-ins are decided by the hotel's marketing owner (${MODEL_TEXT[model]} hotel).` };
    case "UNAPPROVED_LINK":
    case "LINK_NOT_REGISTERED":
      return { ownerId: routeOwner("link", model), because: "Links are owned by the approved link repository." };
    case "AUDIENCE_NOT_ELIGIBLE":
      return { ownerId: routeOwner("loyalty_perk", model), because: "Who is entitled to a loyalty benefit is decided by the loyalty program." };
    default:
      if (i.category === "legal") {
        return { ownerId: i.legalOwnerId ?? routeOwner("legal_rule", model), because: "A legal rule for this region applies, so Legal decides." };
      }
      break;
  }
  if (i.focus?.inScopeForHotel) return { ownerId: i.focus.source.ownerId, because: "Owner of the source this result is based on." };
  if (i.focus) {
    return {
      ownerId: routeOwner(i.focus.source.claimType, model),
      because: `The matching source belongs to another hotel or brand, so this ${MODEL_TEXT[model]} hotel's own owner must decide.`,
    };
  }
  const owner = routeOwner(i.claimType, model);
  return { ownerId: owner, because: `No source matched; routed by content type for a ${MODEL_TEXT[model]} hotel.` };
}
