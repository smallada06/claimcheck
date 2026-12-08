/**
 * Ask the masthead to re-read its live workflow counts (components/site-nav.tsx). Pages that call `router.refresh()`
 * after a server action already get fresh counts from the layout; this is for actions that change a count without a
 * refresh (sending an owner request, submitting to the queue, approving from the review workspace). Client-safe.
 */
export const NAV_COUNTS_EVENT = "claimcheck:nav-counts";

export function refreshNavCounts(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(NAV_COUNTS_EVENT));
}
