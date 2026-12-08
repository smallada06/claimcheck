import type { TravelerProfile } from "@/lib/domain/schemas";

/**
 * Display labels for the traveler profiles. A profile changes the wording and emphasis of a draft, never which facts
 * it states. Keyed by every profile id, so adding a profile without a label fails typecheck.
 */
export const travelerProfiles: Record<TravelerProfile, { label: string; note: string }> = {
  business: { label: "Business traveler", note: "In town for work" },
  leisure: { label: "Leisure traveler", note: "Travelling on their own time" },
};
