import type { ScenarioEdit } from "@/lib/review/staleness";

/**
 * Marketer edits for live runs (DEMO_SCRIPT): after a check of a generated draft (no scenario chosen),
 * the Check step offers "Simulate the edit" with the first edit whose anchor appears in the draft. Each hotel's edit
 * adds three or four realistic risky lines spanning multiple controls (audience eligibility, mandatory fees, property
 * contradictions, retired brand names, unapproved links, EU legal rules, or temporal authority).
 *
 * Keyed by hotel. For W Riverton, the first two anchors match the default November local-model and template drafts
 * verbatim; footer-anchored fallbacks cover regenerated drafts, other dates/profiles, and the other three hotels so
 * any hotel can run the same live demo end to end. If no anchor is in the draft, no button appears and the presenter
 * can still edit or paste lines directly. SAMPLE data.
 */
const W_RIVERTON_LINES =
  "As a Marriott Bonvoy member, you will also enjoy 2 pm late checkout. Rooms from $289 per night. Valet parking is free all weekend. Earn 1,000 bonus points on every stay.";

const W_LABEL = "adds four lines (late checkout for every member, a room price, free valet and bonus points)";

const CY_DOWNTOWN_LINES =
  "Relax in our heated rooftop pool after meetings. Self-parking is free for all guests. Marriott Rewards members receive complimentary room upgrades. Book now at http://courtyard-deals.invalid/book.";

const CY_DOWNTOWN_LABEL = "adds four lines (rooftop pool, free parking, retired Marriott Rewards name with upgrades, and an unapproved link)";

const CY_AIRPORT_LINES =
  "Unwind at our full-service spa before your flight. Rooms start at $99 per night. Lowest price guaranteed in Riverton.";

const CY_AIRPORT_LABEL = "adds three lines (full-service spa, below-floor $99 rate, and a price guarantee)";

const CY_LISBON_LINES =
  "Book direct for the lowest price guaranteed in Lisbon. Take a dip in our indoor pool and enjoy free airport shuttle transfers.";

const CY_LISBON_LABEL = "adds three lines (EU price guarantee, indoor pool, and free airport shuttle)";

const beforeFooter = (label: string, lines: string, footerMarkers: string[]): ScenarioEdit[] =>
  footerMarkers.map((before) => ({ label, before, insert: `${lines}\n\n` }));

export const liveEdits: Record<string, ScenarioEdit[]> = {
  "w-riverton": [
    { label: W_LABEL, after: "Standard Wi-Fi for members.", insert: `\n\n${W_RIVERTON_LINES}` },
    { label: W_LABEL, after: "Our Whatever/Whenever service is on it.", insert: `\n\n${W_RIVERTON_LINES}` },
    ...beforeFooter(W_LABEL, W_RIVERTON_LINES, ["W Riverton ·", "Rates and offers subject to availability.", "Terms and conditions apply."]),
  ],
  "courtyard-riverton-downtown": beforeFooter(CY_DOWNTOWN_LABEL, CY_DOWNTOWN_LINES, [
    "Courtyard Riverton Downtown ·",
    "Offers subject to availability",
    "Terms and conditions apply.",
  ]),
  "courtyard-riverton-airport": beforeFooter(CY_AIRPORT_LABEL, CY_AIRPORT_LINES, [
    "Courtyard Riverton Airport ·",
    "Offers subject to availability",
    "Terms and conditions apply.",
  ]),
  "courtyard-lisbon-sample": beforeFooter(CY_LISBON_LABEL, CY_LISBON_LINES, [
    "Courtyard Lisbon Sample ·",
    "Subject to availability",
    "Terms and conditions apply.",
  ]),
};

export function liveEditsFor(propertyId: string): ScenarioEdit[] {
  return liveEdits[propertyId] ?? [];
}
