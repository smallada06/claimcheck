import { z } from "zod";
import { getOwner, type Registry } from "@/lib/domain/registry";
import { ClaimType } from "@/lib/domain/schemas";
import { API_VERSION, apiCheck, apiScope, bodyTooLarge, draftToCheck, approvalStatus, CheckRequest, ScopeRequest, SendIntent, unknownReferences, invalidRequest, type ApiError } from "@/lib/api/v1";
import { effectiveRegistry, readState } from "@/lib/runtime/store";
import { demoNow, demoToday } from "@/lib/runtime/clock";
import { selectSources } from "@/lib/scope/assess";
import type { AuditRecord } from "@/lib/runtime/types";

/**
 * MCP tool handlers call the pure v1 handlers and domain functions directly in-process.
 * They bypass HTTP authentication and rate limiting by design.
 */
export const LookupRequest = ScopeRequest.extend({ claimType: ClaimType });
/** The draft hash plus what is about to be sent (hotel, recipient segment, send date), as in the HTTP pre-send check. */
export const ApprovalRequest = SendIntent.extend({ textSha256: z.string().regex(/^[0-9a-f]{64}$/) });

type ToolJson = Record<string, unknown>;

/** MCP returns machine-readable JSON and the same JSON as text for clients without structured-content support. */
export function jsonResult(body: ToolJson, isError = false) {
  return { structuredContent: body, content: [{ type: "text" as const, text: JSON.stringify(body) }], ...(isError ? { isError: true } : {}) };
}

function parsed<T>(schema: z.ZodType<T>, input: unknown): { data: T } | { error: ApiError } {
  const result = schema.safeParse(input);
  return result.success ? { data: result.data } : { error: invalidRequest(result.error) };
}

function registryNow() {
  const state = readState();
  return { registry: effectiveRegistry(state), audits: state.audits };
}

/** Same validated request and pure handler as POST /api/v1/scope. */
export function scopeTool(input: unknown, registry: Registry = registryNow().registry) {
  const request = parsed(ScopeRequest, input);
  if ("error" in request) return jsonResult(request.error, true);
  const unknown = unknownReferences(request.data.campaign, registry);
  return unknown ? jsonResult(unknown, true) : jsonResult(apiScope(request.data.campaign, registry));
}

/** An approved-only view of the same source selection used by the scope API and verifier. */
export function lookupSourcesTool(input: unknown, registry: Registry = registryNow().registry) {
  const request = parsed(LookupRequest, input);
  if ("error" in request) return jsonResult(request.error, true);
  const { campaign, claimType } = request.data;
  const unknown = unknownReferences(campaign, registry);
  if (unknown) return jsonResult(unknown, true);
  const sources = selectSources(campaign, registry.sources, registry.participation).included
    .map(({ source }) => source)
    .filter((source) => source.claimType === claimType)
    .map((source) => {
      const owner = getOwner(source.ownerId, registry);
      return { ...source, owner: { id: owner.id, role: owner.role } };
    });
  return jsonResult({ apiVersion: API_VERSION, sources });
}

/** Same validated request and pure handler as POST /api/v1/check. */
export function checkDraftTool(input: unknown, registry: Registry = registryNow().registry, now: Date = new Date(demoNow(readState()))) {
  const request = parsed(CheckRequest, input);
  if ("error" in request) return jsonResult(request.error, true);
  const unknown = unknownReferences(request.data.campaign, registry);
  if (unknown) return jsonResult(unknown, true);
  const tooLarge = bodyTooLarge(draftToCheck(request.data));
  return tooLarge ? jsonResult(tooLarge, true) : jsonResult(apiCheck(request.data, registry, now));
}

/** Same hash, campaign and send-date semantics as GET /api/v1/approvals/{textSha256}. */
export function approvalStatusTool(input: unknown, registry?: Registry, audits?: AuditRecord[], today: string = demoToday(readState())) {
  const request = parsed(ApprovalRequest, input);
  if ("error" in request) return jsonResult(request.error, true);
  const current = registry && audits ? { registry, audits } : registryNow();
  const { textSha256, ...intent } = request.data;
  const status = approvalStatus(textSha256, current.audits, current.registry, intent, today);
  return status ? jsonResult(status) : jsonResult({ error: "not_found", message: "No approval on record for this exact text. Check and approve it in ClaimCheck first." }, true);
}
