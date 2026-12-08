import { z } from "zod";
import { API_VERSION, ApiError, MAX_BODY_CHARS, ApprovalLookupRequest, ApprovalStatus, CheckRequest, CheckResponse, ScopeRequest, ScopeResponse } from "./v1";

/**
 * OpenAPI 3.1 description of the v1 API, generated from the same Zod schemas that validate requests and type responses,
 * so the document can't drift from the implementation (JSON Schema 2020-12 is OpenAPI 3.1's schema dialect).
 */

function schema(s: z.ZodType, io: "input" | "output") {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(s, { target: "draft-2020-12", io }) as Record<string, unknown>;
  return rest;
}

const SEGMENT_SHAPE =
  "kind is all_guests, members, or min_tier; minTier is required exactly when kind is min_tier and must be omitted otherwise. minTier is Silver, Gold, Platinum, Titanium, or Ambassador.";

function campaignRequestSchema(s: z.ZodType, segmentRequired: boolean) {
  const result = schema(s, "input") as { properties: { campaign: { properties: { audienceSegment: { description?: string }; travelerProfile: { description?: string } } } } };
  result.properties.campaign.properties.travelerProfile.description =
    "Optional reader profile (business or leisure) for drafted copy. It changes wording and emphasis only, never which facts are stated, and never changes a verdict.";
  result.properties.campaign.properties.audienceSegment.description = segmentRequired
    ? `Required recipient segment: the audience_eligibility check needs it, so a member- or tier-limited perk isn't passed for a list that doesn't qualify. ${SEGMENT_SHAPE}`
    : `Optional recipient segment (source selection doesn't depend on it). ${SEGMENT_SHAPE}`;
  return result;
}

const json = (ref: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${ref}` } } });
const error = (description: string) => ({ description, content: json("ApiError") });

export function openApiDocument(exampleRequest?: unknown) {
  return {
    openapi: "3.1.0",
    info: {
      title: "ClaimCheck API",
      version: API_VERSION,
      description:
        "Temporal authority checks for brand marketing emails (university prototype). The check, scope and pre-send endpoints are dry-run and never write state; the one write is POST /api/v1/monitor/run, which records a monitoring run and its owner alerts for a scheduler. Nothing in the API approves or sends email. Approval is a human action in the ClaimCheck review workspace. Sample data — not Marriott data or systems. When CLAIMCHECK_API_KEY is set, service credentials and per-client rate limits apply.",
    },
    security: [{}, { bearerAuth: [] }, { apiKey: [] }],
    paths: {
      "/api/v1/check": {
        post: {
          operationId: "checkEmail",
          summary: "Check every claim in a promotional email",
          description:
            "Extracts every price, fee, offer, loyalty perk, hotel fact and link from the draft and verifies each against the authority registry for this hotel, region and the send, booking and stay dates. Returns one verdict per claim with its source and owner, the email-level checks, whether anything blocks approval, the send window, and the audience sweep (who can receive this email).",
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CheckRequest" }, ...(exampleRequest ? { example: exampleRequest } : {}) } } },
          responses: {
            "200": { description: "Verdicts", content: json("CheckResponse") },
            "400": error("Invalid JSON, schema violation (including a missing audienceSegment), unknown brand/hotel, or a region that isn't the hotel's"),
            "401": error("Unauthorized: missing or invalid API key (when CLAIMCHECK_API_KEY is configured)"),
            "413": error(`Payload too large: request bodies are limited to 64 KB, and the email body to ${MAX_BODY_CHARS.toLocaleString("en-US")} characters (for HTML, after it is canonicalized to text)`),
            "429": error("Rate limited: client exceeded requests per minute limit"),
          },
        },
      },
      "/api/v1/scope": {
        post: {
          operationId: "scopeCampaign",
          summary: "List the sources that apply to a campaign",
          description: "Step 2 of the review flow: approved, in-scope, in-date sources for this hotel, region and dates, plus this brand's excluded sources with the reasons.",
          requestBody: { required: true, content: json("ScopeRequest") },
          responses: {
            "200": { description: "Sources", content: json("ScopeResponse") },
            "400": error("Invalid request"),
            "401": error("Unauthorized: missing or invalid API key (when CLAIMCHECK_API_KEY is configured)"),
            "413": error("Payload too large: request bodies are limited to 64 KB"),
            "429": error("Rate limited: client exceeded requests per minute limit"),
          },
        },
      },
      "/api/v1/approvals/{textSha256}": {
        get: {
          operationId: "approvalStatus",
          summary: "Pre-send check: is this exact text approved, and does the approval still hold?",
          description:
            "Call right before sending, with the SHA-256 of JSON [subject, preheader, body] (returned by /api/v1/check as textSha256) and what is about to be sent: the send date, hotel and recipient segment. Sendable only if a person approved this exact text for this hotel and segment, the stored text still matches, the audit chain verifies, no approved claim has drifted against the current registry, sendDate is inside the send window, and the records relied on are fresh enough on that date.",
          parameters: [
            { name: "textSha256", in: "path", required: true, schema: { type: "string", pattern: "^[0-9a-f]{64}$" } },
            { name: "sendDate", in: "query", required: true, schema: { type: "string", format: "date" }, description: "The real calendar date (YYYY-MM-DD) the platform will send on." },
            { name: "propertyId", in: "query", required: true, schema: { type: "string" }, description: "The hotel the email is sent for." },
            { name: "segment", in: "query", required: true, schema: { type: "string", enum: ["all_guests", "members", "min_tier"] }, description: "Who receives the email." },
            { name: "minTier", in: "query", required: false, schema: { type: "string", enum: ["Silver", "Gold", "Platinum", "Titanium", "Ambassador"] }, description: "Required exactly when segment is min_tier." },
          ],
          responses: {
            "200": { description: "Approval status", content: json("ApprovalStatus") },
            "400": error("Malformed hash, or a missing or invalid sendDate, propertyId or segment"),
            "401": error("Unauthorized: missing or invalid API key (when CLAIMCHECK_API_KEY is configured)"),
            "404": error("No approval for this exact text"),
            "429": error("Rate limited: client exceeded requests per minute limit"),
          },
        },
      },
      "/api/v1/approvals/lookup": {
        post: {
          operationId: "lookupApproval",
          summary: "Pre-send check by draft content: is this draft approved, and does the approval still hold?",
          description:
            "Call right before sending, with the draft (plain text or HTML) and what is about to be sent: the send date, hotel and recipient segment. Canonicalizes HTML if provided, hashes the canonical text, and answers exactly like GET /api/v1/approvals/{textSha256}.",
          requestBody: { required: true, content: json("ApprovalLookupRequest") },
          responses: {
            "200": { description: "Approval status", content: json("ApprovalStatus") },
            "400": error("Invalid request: missing draft, sendDate, propertyId or segment"),
            "401": error("Unauthorized: missing or invalid API key (when CLAIMCHECK_API_KEY is configured)"),
            "404": error("No approval for this exact text"),
            "413": error("Payload too large: request bodies are limited to 64 KB"),
            "429": error("Rate limited: client exceeded requests per minute limit"),
          },
        },
      },
      "/api/v1/monitor/run": {
        post: {
          operationId: "runMonitoring",
          summary: "Run one monitoring pass over approved emails (for a scheduler)",
          description:
            "Re-checks every approved email against the current registry for drift, expiry and stale sources, records the run and raises new owner alerts. The only v1 endpoint that writes state; it never approves and never sends. No request body.",
          responses: {
            "200": {
              description: "The run summary",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["ok", "run", "emailsChecked", "newAlerts", "alerts"],
                    properties: {
                      ok: { type: "boolean", const: true },
                      run: { type: "object", description: "The recorded monitoring run." },
                      emailsChecked: { type: "integer", minimum: 0 },
                      newAlerts: { type: "integer", minimum: 0, description: "How many alerts this run raised." },
                      alerts: { type: "array", items: { type: "object" }, description: "The new owner alerts." },
                    },
                  },
                },
              },
            },
            "401": error("Unauthorized: missing or invalid API key (when CLAIMCHECK_API_KEY is configured)"),
            "429": error("Rate limited: client exceeded requests per minute limit"),
          },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "API Key",
          description: "Optional API key as a Bearer token in the Authorization header.",
        },
        apiKey: {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
          description: "Optional API key passed directly in the X-API-Key header.",
        },
      },
      schemas: {
        CheckRequest: campaignRequestSchema(CheckRequest, true),
        CheckResponse: schema(CheckResponse, "output"),
        ScopeRequest: campaignRequestSchema(ScopeRequest, false),
        ScopeResponse: schema(ScopeResponse, "output"),
        ApprovalStatus: schema(ApprovalStatus, "output"),
        ApprovalLookupRequest: schema(ApprovalLookupRequest, "input"),
        ApiError: schema(ApiError, "output"),
      },
    },
  };
}
