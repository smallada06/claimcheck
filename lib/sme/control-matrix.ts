import { inventory } from "@/data/inventory";
import { owners } from "@/data/owners";
import { CLAIM_TYPE_LABEL } from "@/lib/domain/labels";
import { AUTHORITY_MAP, type ContentCategory } from "@/lib/authority/map";
import { routeVerdictOwner } from "@/lib/authority/routing";
import { ClaimType, type InventoryEntry, type OperatingModel, type ReasonCode } from "@/lib/domain/schemas";

export const CONNECTION_PROPOSAL_NOTE =
  "Proposed integration patterns and production analogs for review with data owners. They are not verified Marriott systems or live connections.";

const CATEGORY_CLAIM: Record<ContentCategory, ClaimType> = {
  legal: "legal_rule",
  brand: "brand_rule",
  loyalty: "loyalty_perk",
  enterprise_campaign: "loyalty_perk",
  rates_fees: "rate",
  property_offers: "offer",
  amenities_facts: "property_fact",
  links: "link",
  partner_marks: "partner_mark",
};

export interface ControlMatrixRow {
  inventoryId: string;
  contentType: string;
  systemOfRecord: string;
  connection: InventoryEntry["connection"];
  connectionLabel: string;
  refresh: string;
  owner: string;
  control: string;
  failureBehavior: string;
  claimType: ClaimType;
  reasonCode: ReasonCode;
  routedOwnerId: string;
  operatingModel: OperatingModel;
}

/** One row per inventory entry and authority category, including the cross-cutting ownership index. */
export function buildControlMatrix(
  entries: readonly InventoryEntry[] = inventory,
  model: OperatingModel = "managed",
): ControlMatrixRow[] {
  return entries.flatMap((entry) => {
    const categories = AUTHORITY_MAP.filter((rule) => rule.backedBy.includes(entry.id) || rule.modifiedBy.includes(entry.id));
    const pairs = categories.length
      ? categories.map((rule) => ({ label: rule.label, claimType: CATEGORY_CLAIM[rule.category] }))
      : ClaimType.options.map((claimType) => ({ label: `Owner routing: ${CLAIM_TYPE_LABEL[claimType]}`, claimType }));
    return pairs.map(({ label, claimType }) => {
      const routedType: ClaimType = entry.id === "INV-OPTINS" ? "offer" : claimType;
      const reasonCode: ReasonCode =
        entry.id === "INV-LEGAL" || entry.id === "INV-SUBST" ? "LEGAL_RULE"
        : entry.id === "INV-EXCEPTIONS" ? "EXCEPTION_ACTIVE"
        : entry.id === "INV-OPTINS" ? "NOT_PARTICIPATING"
        : entry.id === "INV-LINKS" ? "LINK_NOT_REGISTERED"
        : "EXPIRED";
      const verdict = reasonCode === "LEGAL_RULE" || reasonCode === "EXCEPTION_ACTIVE" ? "ESCALATE" : "CLARIFY";
      const routedOwnerId = routeVerdictOwner({ reasonCode, claimType: routedType, operatingModel: model }).ownerId;
      const routedOwner = owners.find((owner) => owner.id === routedOwnerId);
      if (!routedOwner) throw new Error(`No owner for ${entry.id}: ${routedOwnerId}`);
      const controls = ["Source approval", "Drift monitor"];
      if (entry.freshness.maxAgeDays !== null) controls.push("Freshness check");
      if (categories.some((rule) => rule.modifiedBy.includes("INV-EXCEPTIONS")) || entry.id === "INV-EXCEPTIONS") controls.push("Exception register");
      const connectionLabel =
        entry.connection === "mcp"
          ? "Model Context Protocol (MCP) connector"
          : "REST API direct integration";
      return {
        inventoryId: entry.id,
        contentType: label,
        systemOfRecord: entry.productionAnalog,
        connection: entry.connection,
        connectionLabel,
        refresh: `${entry.refreshCadence}; maximum age: ${entry.freshness.maxAgeDays !== null ? `${entry.freshness.maxAgeDays} day${entry.freshness.maxAgeDays === 1 ? "" : "s"}` : "event-driven"} (${entry.freshness.maintainedBy})`,
        owner: entry.ownerRole,
        control: controls.join("; "),
        failureBehavior: `${verdict}: hold approval and ask ${routedOwner.role} (${reasonCode}).`,
        claimType: routedType,
        reasonCode,
        routedOwnerId,
        operatingModel: model,
      };
    });
  });
}
