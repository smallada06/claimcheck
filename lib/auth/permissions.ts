import { owners } from "@/data/owners";
import { properties } from "@/data/properties";
import { getPersona, DEFAULT_PERSONA_ID, type Persona } from "@/data/personas";

export type AuthAction =
  | "check"
  | "draft"
  | "scope"
  | "preview"
  | "requestOwner"
  | "approve"
  | "cosignOverride"
  | "rejectOverride"
  | "submit"
  | "resubmit"
  | "returnSubmission"
  | "resolveTicket"
  | "editSource"
  | "reverify"
  | "tamperDemo"
  | "demoControls"
  | "runEvaluation"
  | "rate"
  | "runMonitoring"
  | "acknowledgeAlert";

export interface AuthContext {
  propertyId?: string;
  campaign?: { propertyId?: string };
  ownerId?: string;
  ownerIds?: string[];
  source?: { ownerId?: string };
  ticket?: { ownerId?: string };
  alert?: { owners?: Array<{ id: string; role: string }> };
  submitterId?: string;
}

export type CanResult =
  | {
      ok: true;
      reason?: undefined;
      requiredRole?: undefined;
      suggestPersonaId?: undefined;
    }
  | {
      ok: false;
      reason: string;
      requiredRole: string;
      suggestPersonaId?: string;
    };

export class PermissionDeniedError extends Error {
  readonly requiredRole: string;
  readonly suggestPersonaId?: string;

  constructor(message: string, requiredRole: string, suggestPersonaId?: string) {
    super(message);
    this.name = "PermissionDeniedError";
    this.requiredRole = requiredRole;
    this.suggestPersonaId = suggestPersonaId;
  }
}

/**
 * Hook for a future "approver ≠ submitter" separation of duties rule.
 * Marketers can never approve in ClaimCheck anyway, but this hook guards against
 * a future scenario where a reviewer submits their own draft.
 */
export function checkApproverNotSubmitter(approverPersonaId: string, submitterPersonaId?: string): boolean {
  if (!submitterPersonaId) return true;
  return approverPersonaId !== submitterPersonaId;
}

/**
 * Pure authorization check for ClaimCheck actions.
 */
export function can(
  personaInput: Persona | null | undefined,
  action: AuthAction,
  ctx?: AuthContext,
): CanResult {
  const persona = personaInput ?? getPersona(DEFAULT_PERSONA_ID);
  const propertyId = ctx?.propertyId ?? ctx?.campaign?.propertyId;
  const ownerId = ctx?.ownerId ?? ctx?.ticket?.ownerId ?? ctx?.source?.ownerId;

  switch (action) {
    case "check":
    case "draft":
    case "scope":
    case "preview": {
      if (persona.kind === "marketer") {
        if (propertyId && !persona.propertyIds?.includes(propertyId)) {
          const currentHotel = properties.find((p) => persona.propertyIds?.includes(p.id));
          const hotelName = currentHotel?.name ?? "another hotel";
          return {
            ok: false,
            reason: `You're signed in as the ${hotelName} marketer.`,
            requiredRole: "Property marketer (in scope) or reviewer",
            suggestPersonaId: `mkt-${propertyId}`,
          };
        }
      }
      return { ok: true };
    }

    case "requestOwner": {
      if (persona.kind === "reviewer") {
        return { ok: true };
      }
      if (persona.kind === "marketer") {
        if (propertyId && !persona.propertyIds?.includes(propertyId)) {
          return {
            ok: false,
            reason: "Property marketers can only request owner clarification for hotels in their scope.",
            requiredRole: "Property marketer (in scope) or Brand marketing reviewer",
            suggestPersonaId: `mkt-${propertyId}`,
          };
        }
        return { ok: true };
      }
      return {
        ok: false,
        reason: "Clarifications and escalations are requested by the marketer drafting the email or a brand reviewer.",
        requiredRole: "Property marketer or Brand marketing reviewer",
        suggestPersonaId: propertyId ? `mkt-${propertyId}` : "rev-brand",
      };
    }

    case "approve": {
      if (persona.kind === "reviewer") {
        if (!checkApproverNotSubmitter(persona.id, ctx?.submitterId)) {
          return {
            ok: false,
            reason: "Approver cannot be the same persona as the submitter.",
            requiredRole: "Different reviewer",
            suggestPersonaId: "rev-brand",
          };
        }
        return { ok: true };
      }
      return {
        ok: false,
        reason: "Approval needs a brand reviewer. The marketer who wrote the email can't approve it.",
        requiredRole: "Brand marketing reviewer",
        suggestPersonaId: "rev-brand",
      };
    }

    case "cosignOverride":
    case "rejectOverride": {
      if (persona.kind === "reviewer") {
        return { ok: true };
      }
      return {
        ok: false,
        reason: "Co-signing or rejecting an override request requires a brand reviewer.",
        requiredRole: "Brand marketing reviewer",
        suggestPersonaId: "rev-lead",
      };
    }

    case "submit":
    case "resubmit": {
      if (persona.kind === "marketer") {
        if (propertyId && !persona.propertyIds?.includes(propertyId)) {
          const currentHotel = properties.find((p) => persona.propertyIds?.includes(p.id));
          const hotelName = currentHotel?.name ?? "another hotel";
          return {
            ok: false,
            reason: `You're signed in as the ${hotelName} marketer. Marketers can only submit emails for their own hotel.`,
            requiredRole: "Property marketer (in scope)",
            suggestPersonaId: `mkt-${propertyId}`,
          };
        }
        return { ok: true };
      }
      return {
        ok: false,
        reason: "Only a property marketer can submit an email for brand review.",
        requiredRole: "Property marketer",
        suggestPersonaId: propertyId ? `mkt-${propertyId}` : undefined,
      };
    }

    case "returnSubmission": {
      if (persona.kind === "reviewer") {
        return { ok: true };
      }
      return {
        ok: false,
        reason: "Only a brand reviewer can return a submission.",
        requiredRole: "Brand marketing reviewer",
        suggestPersonaId: "rev-brand",
      };
    }

    case "resolveTicket": {
      const owner = owners.find((o) => o.id === ownerId);
      const ownerRole = owner?.role ?? "the record owner";
      if (ownerId && persona.ownerIds?.includes(ownerId)) {
        return { ok: true };
      }
      return {
        ok: false,
        reason: `Only ${ownerRole} can answer this request.`,
        requiredRole: ownerRole,
        suggestPersonaId: ownerId ? `owner-${ownerId}` : undefined,
      };
    }

    case "editSource":
    case "reverify": {
      const owner = owners.find((o) => o.id === ownerId);
      const ownerRole = owner?.role ?? "the record owner";
      if (ownerId && persona.ownerIds?.includes(ownerId)) {
        return { ok: true };
      }
      return {
        ok: false,
        reason: `Only ${ownerRole} can change this record.`,
        requiredRole: ownerRole,
        suggestPersonaId: ownerId ? `owner-${ownerId}` : undefined,
      };
    }

    case "runEvaluation": {
      // Model-backed evaluation runs (the fabrication stress test, the LLM-mode evaluation) make many model calls.
      if (persona.kind === "admin") {
        return { ok: true };
      }
      return {
        ok: false,
        reason: "Only a demo administrator can start a model-backed evaluation run.",
        requiredRole: "Demo administrator",
        suggestPersonaId: "admin-demo",
      };
    }

    case "tamperDemo": {
      if (persona.kind === "admin") {
        return { ok: true };
      }
      return {
        ok: false,
        reason: "Only a demo administrator can simulate audit trail tampering.",
        requiredRole: "Demo administrator",
        suggestPersonaId: "admin-demo",
      };
    }

    case "runMonitoring": {
      if (persona.kind === "reviewer" || persona.kind === "owner" || persona.kind === "admin") {
        return { ok: true };
      }
      return {
        ok: false,
        reason: "Monitoring can be triggered by brand reviewers, content owners, or demo administrators.",
        requiredRole: "Reviewer, owner, or administrator",
        suggestPersonaId: "rev-brand",
      };
    }

    case "acknowledgeAlert": {
      if (persona.kind === "reviewer" || persona.kind === "admin") {
        return { ok: true };
      }
      const alertOwnerIds =
        ctx?.alert?.owners?.map((o) => o.id) ?? (ctx?.ownerIds ?? (ctx?.ownerId ? [ctx.ownerId] : []));
      if (persona.kind === "owner") {
        if (alertOwnerIds.length === 0 || alertOwnerIds.some((id) => persona.ownerIds?.includes(id))) {
          return { ok: true };
        }
        const expectedRole = ctx?.alert?.owners?.[0]?.role ?? "the routed owner";
        return {
          ok: false,
          reason: `Only ${expectedRole}, a brand reviewer, or an administrator can acknowledge this alert.`,
          requiredRole: expectedRole,
          suggestPersonaId: alertOwnerIds[0] ? `owner-${alertOwnerIds[0]}` : "rev-brand",
        };
      }
      return {
        ok: false,
        reason: "Monitoring alerts can only be acknowledged by the routed owner, a brand reviewer, or an administrator.",
        requiredRole: "Routed owner, reviewer, or administrator",
        suggestPersonaId: alertOwnerIds[0] ? `owner-${alertOwnerIds[0]}` : "rev-brand",
      };
    }

    case "demoControls":
    case "rate": {
      return { ok: true };
    }
  }
}
