import type { DateWindow } from "@/lib/domain/schemas";

export const STAY_TIMINGS = ["before_stay", "during_stay", "after_stay"] as const;
export type StayTiming = (typeof STAY_TIMINGS)[number];

/** Calendar dates are property-local and both stay-window endpoints are inclusive. */
export function stayTiming(stay: DateWindow, today: string): StayTiming {
  if (today < stay.start) return "before_stay";
  if (today > stay.end) return "after_stay";
  return "during_stay";
}
