import type { CampaignParticipation } from "@/lib/domain/schemas";

/**
 * Campaign participation (inventory INV-OPTINS, sponsor feedback F13): which hotels opted into which enterprise
 * campaign. A hotel with no "opted_in" record is not participating. SAMPLE data.
 */
const GROUNDED = "Opt-in model used for enterprise hotel promotions (each hotel enrolls or declines before launch); participation decisions invented.";

export const participation: CampaignParticipation[] = [
  {
    id: "OPT-DOUBLEUP-WRV",
    campaignId: "CMP-WINTER-DOUBLE-UP",
    propertyId: "w-riverton",
    status: "opted_in",
    decidedByRole: "Regional / Property Marketing",
    decidedOn: "2026-10-28",
    note: "Opted in to lift January–February weekend demand.",
    inventoryId: "INV-OPTINS",
    groundedIn: GROUNDED,
  },
  {
    id: "OPT-DOUBLEUP-CYR",
    campaignId: "CMP-WINTER-DOUBLE-UP",
    propertyId: "courtyard-riverton-downtown",
    status: "declined",
    decidedByRole: "Owner's Sales & Marketing Manager (franchisee)",
    decidedOn: "2026-10-30",
    note: "Owner declined: January is already close to capacity with group business.",
    inventoryId: "INV-OPTINS",
    groundedIn: GROUNDED,
  },
  {
    id: "OPT-DOUBLEUP-CYA",
    campaignId: "CMP-WINTER-DOUBLE-UP",
    propertyId: "courtyard-riverton-airport",
    status: "opted_in",
    decidedByRole: "Regional / Property Marketing",
    decidedOn: "2026-10-27",
    note: "Opted in: winter leisure travel through the airport is soft.",
    inventoryId: "INV-OPTINS",
    groundedIn: GROUNDED,
  },
  {
    id: "OPT-SPRING-WRV",
    campaignId: "CMP-SPRING-BONUS",
    propertyId: "w-riverton",
    status: "opted_in",
    decidedByRole: "Regional / Property Marketing",
    decidedOn: "2026-10-15",
    note: "Opted in for spring weekends.",
    inventoryId: "INV-OPTINS",
    groundedIn: GROUNDED,
  },
  {
    id: "OPT-SPRING-CYR",
    campaignId: "CMP-SPRING-BONUS",
    propertyId: "courtyard-riverton-downtown",
    status: "opted_in",
    decidedByRole: "Owner's Sales & Marketing Manager (franchisee)",
    decidedOn: "2026-10-16",
    note: "Owner opted in: spring is the hotel's softest leisure season.",
    inventoryId: "INV-OPTINS",
    groundedIn: GROUNDED,
  },
  {
    id: "OPT-SPRING-CYA",
    campaignId: "CMP-SPRING-BONUS",
    propertyId: "courtyard-riverton-airport",
    status: "declined",
    decidedByRole: "Regional / Property Marketing",
    decidedOn: "2026-10-18",
    note: "Declined: spring-break airport demand is already strong.",
    inventoryId: "INV-OPTINS",
    groundedIn: GROUNDED,
  },
];
