import type { Brand } from "@/lib/domain/schemas";
import { resolveBrand } from "@/lib/domain/brand-resolver";
import type { BrandPack } from "@/lib/domain/brand-resolver";
import { courtyard } from "./courtyard";
import { enterprise } from "./enterprise";
import { wHotels } from "./w-hotels";

/**
 * Registered brand packs (sponsor feedback F15). Adding a brand = a new pack file + one line here, plus its properties
 * and sources in /data — no change under /lib, /app or /components. See docs/ADD_A_BRAND.md.
 */
export const brandPackAdditions: BrandPack[] = [wHotels, courtyard];
export const brandPacks: Brand[] = brandPackAdditions.map((pack) => resolveBrand(enterprise, pack));
