import { inventoryById } from "@/data/inventory";
import { addDays } from "@/lib/dates";
import type { InventoryEntry, Source } from "@/lib/domain/schemas";

/**
 * Source freshness (E12): a record may back a claim for `maxAgeDays` after its `lastVerified` date, per its inventory
 * entry. Records a person re-attests are judged on the campaign's send date (decision-table STALE_SOURCE); records a
 * system keeps current (rate feed, link checker) are judged when the pre-send gate is asked, because a feed that
 * refreshes daily can't be judged for a send weeks ahead.
 */

export function freshnessPolicy(s: Pick<Source, "inventoryId">): InventoryEntry["freshness"] | undefined {
  return inventoryById.get(s.inventoryId)?.freshness;
}

/** First date on which the record is too old to back a claim; null when its data has no age limit. */
export function staleFrom(s: Pick<Source, "inventoryId" | "lastVerified">): string | null {
  const p = freshnessPolicy(s);
  return p?.maxAgeDays ? addDays(s.lastVerified, p.maxAgeDays + 1) : null;
}

/** Is the record too old on `date`? Optionally only for one kind of maintenance. */
export function isStaleOn(s: Pick<Source, "inventoryId" | "lastVerified">, date: string, maintainedBy?: "person" | "system"): boolean {
  const from = staleFrom(s);
  if (!from) return false;
  if (maintainedBy && freshnessPolicy(s)?.maintainedBy !== maintainedBy) return false;
  return date >= from;
}
