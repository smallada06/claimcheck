import { owners } from "./owners";
import { properties } from "./properties";
import { scenarios } from "./scenarios";

export type PersonaKind = "marketer" | "reviewer" | "owner" | "admin";

export interface Persona {
  id: string;
  kind: PersonaKind;
  label: string;
  note: string;
  propertyIds?: string[];
  ownerIds?: string[];
  groundedIn: string;
}

export const PERSONAS_GROUNDED =
  "Roles modeled on a hotel franchisor's local-marketing approval process; role placeholders, not real people";

/**
 * Derived personas modeled on a hotel franchisor's local-marketing approval workflow.
 * Auto-derives marketer personas from properties and owner personas from owners.
 */
export const PERSONAS: Persona[] = [
  ...properties.map((p) => ({
    id: `mkt-${p.id}`,
    kind: "marketer" as const,
    label: `Property marketer · ${p.name}`,
    note: p.operatingModel === "managed" ? "Marriott-managed hotel staff" : "Franchisee staff",
    propertyIds: [p.id],
    groundedIn: PERSONAS_GROUNDED,
  })),
  {
    id: "rev-brand",
    kind: "reviewer" as const,
    label: "Brand marketing reviewer",
    note: "Marriott local-marketing approvals",
    groundedIn: PERSONAS_GROUNDED,
  },
  {
    id: "rev-lead",
    kind: "reviewer" as const,
    label: "Brand marketing lead",
    note: "Senior brand marketing approvals and override co-sign",
    groundedIn: PERSONAS_GROUNDED,
  },
  ...owners.map((o) => ({
    id: `owner-${o.id}`,
    kind: "owner" as const,
    label: o.role,
    note: o.team,
    ownerIds: [o.id],
    groundedIn: PERSONAS_GROUNDED,
  })),
  {
    id: "admin-demo",
    kind: "admin" as const,
    label: "Demo administrator",
    note: "Platform administration and demo controls",
    groundedIn: PERSONAS_GROUNDED,
  },
];

const firstCoreScenario = scenarios.find((s) => (s.group ?? "core") === "core") ?? scenarios[0];

/** Default persona: marketer for the hotel of the first demo-path scenario. */
export const DEFAULT_PERSONA_ID = `mkt-${firstCoreScenario.campaign.propertyId}`;

/** Returns the persona with the given ID, or the default persona if missing/unknown. */
export function getPersona(id: string | null | undefined): Persona {
  if (!id) return PERSONAS.find((p) => p.id === DEFAULT_PERSONA_ID)!;
  return PERSONAS.find((p) => p.id === id) ?? PERSONAS.find((p) => p.id === DEFAULT_PERSONA_ID)!;
}

/** Looks up a persona by ID without fallback. */
export function findPersona(id: string): Persona | undefined {
  return PERSONAS.find((p) => p.id === id);
}
