import { brands } from "@/data/brands";
import { features } from "@/data/features";
import { owners, routeOwner } from "@/data/owners";
import { participation } from "@/data/participation";
import { properties } from "@/data/properties";
import { sources } from "@/data/sources";
import type { Brand, BrandId, CampaignParticipation, ClaimType, Feature, OperatingModel, Owner, Property, Source } from "./schemas";

/** Read-only, typed access to the static data in /data. */
export interface Registry {
  brands: Brand[];
  properties: Property[];
  owners: Owner[];
  features: Feature[];
  sources: Source[];
  /** Which properties opted into which enterprise campaigns. */
  participation: CampaignParticipation[];
}

export const staticRegistry: Registry = { brands, properties, owners, features, sources, participation };

export function getBrand(id: BrandId, reg: Registry = staticRegistry): Brand {
  const b = reg.brands.find((x) => x.id === id);
  if (!b) throw new Error(`Unknown brand ${id}`);
  return b;
}

export function findBrand(id: BrandId, reg: Registry = staticRegistry): Brand | undefined {
  return reg.brands.find((x) => x.id === id);
}

export function getProperty(id: string, reg: Registry = staticRegistry): Property {
  const p = reg.properties.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown property ${id}`);
  return p;
}

export function findProperty(id: string, reg: Registry = staticRegistry): Property | undefined {
  return reg.properties.find((x) => x.id === id);
}

export function getOwner(id: string, reg: Registry = staticRegistry): Owner {
  const o = reg.owners.find((x) => x.id === id);
  if (!o) throw new Error(`Unknown owner ${id}`);
  return o;
}

/** The owner for a claim type when no source matched, routed by the hotel's operating model (managed by default). */
export function defaultOwnerFor(claimType: ClaimType, operatingModel?: OperatingModel): string {
  return routeOwner(claimType, operatingModel);
}

export function getSource(id: string, reg: Registry = staticRegistry): Source | undefined {
  return reg.sources.find((s) => s.id === id);
}
