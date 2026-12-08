import type { Brand, BrandFallbacks, BrandZones, RequiredElement } from "./schemas";

export interface EnterpriseBrandLayer {
  groundedIn: string;
  voiceDo: string[];
  voiceDont: string[];
  bannedPhrases: string[];
  ipRules: string[];
  requiredElements: RequiredElement[];
  zones: BrandZones;
  /** Authoritative retired-name rules remain in the source registry for the verifier. */
  retiredNamesSourceId: string;
  claimPolicies?: {
    renovationClaimMonths?: number;
  };
  fallbacks: BrandFallbacks;
}

export type BrandPack = Omit<Brand, "zones" | "fallbacks"> & {
  zones?: Partial<BrandZones>;
  fallbacks?: Partial<BrandFallbacks>;
  claimPolicies?: {
    renovationClaimMonths?: number;
  };
  removes?: never;
  overrides?: never;
};

const LATITUDE = { locked: 0, guided: 1, free: 2 } as const;
const union = (enterprise: string[], brand: string[]) => [...new Set([...enterprise, ...brand])];

/** Pure inheritance: enterprise rules cannot be removed or replaced by a brand pack. */
export function resolveBrand(enterprise: EnterpriseBrandLayer, pack: BrandPack): Brand {
  if ("removes" in pack || "overrides" in pack) throw new Error(`Brand ${pack.id} cannot remove or override enterprise rules`);
  const requiredElements = [...enterprise.requiredElements];
  for (const element of pack.requiredElements) {
    const existing = requiredElements.find((e) => e.id === element.id);
    if (existing && JSON.stringify(existing) !== JSON.stringify(element)) throw new Error(`Brand ${pack.id} cannot override enterprise element ${element.id}`);
    if (!existing) requiredElements.push(element);
  }
  const zones = { ...enterprise.zones };
  for (const key of Object.keys(pack.zones ?? {}) as (keyof BrandZones)[]) {
    const value = pack.zones?.[key];
    if (!value || !(key in zones) || !(value in LATITUDE)) throw new Error(`Invalid zone ${key} for brand ${pack.id}`);
    if (LATITUDE[value] > LATITUDE[zones[key]]) throw new Error(`Brand ${pack.id} cannot loosen enterprise zone ${key}`);
    zones[key] = value;
  }
  return {
    ...pack,
    voiceDo: union(enterprise.voiceDo, pack.voiceDo),
    voiceDont: union(enterprise.voiceDont, pack.voiceDont),
    bannedPhrases: union(enterprise.bannedPhrases, pack.bannedPhrases),
    ipRules: union(enterprise.ipRules, pack.ipRules),
    claimPolicies: {
      ...enterprise.claimPolicies,
      ...pack.claimPolicies,
    },
    fallbacks: {
      ...enterprise.fallbacks,
      ...pack.fallbacks,
    },
    requiredElements,
    zones,
  };
}
