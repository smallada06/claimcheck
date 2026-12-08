import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { getPersona } from "@/data/personas";
import { staticRegistry, type Registry } from "@/lib/domain/registry";
import { checkEmail } from "@/lib/pipeline";
import { buildAuditRecord } from "@/lib/review/audit";
import { textHash } from "@/lib/review/hash";
import { navCounts } from "@/lib/review/nav-counts";
import { emptyState, type AuditRecord, type RuntimeState, type SubmissionRecord } from "@/lib/runtime/types";

const s = scenarios.find((x) => x.id === "w-holiday-clean")!;
const HOLIDAY_OFFER = "SRC-OFF-WRV-HOLIDAY";

function approve(): AuditRecord {
  const { claims, verdicts, emailChecks } = checkEmail(s.draft, s.campaign, staticRegistry);
  return buildAuditRecord({
    id: "AUD-nav",
    reviewer: "Test reviewer",
    campaign: s.campaign,
    draft: s.draft,
    claims,
    verdicts,
    emailChecks,
    overrideJustification: null,
    reviewDurationMs: 1000,
    mode: "mock",
    registry: staticRegistry,
    textHash: textHash(s.draft),
  });
}

const submission = (id: string, status: SubmissionRecord["status"]): SubmissionRecord => ({
  id,
  campaign: s.campaign,
  draft: s.draft,
  textHash: textHash(s.draft),
  submitterId: `mkt-${s.campaign.propertyId}`,
  submitterLabel: "Property marketer",
  submittedAt: "2026-11-10T15:00:00.000Z",
  status,
  checkDigest: "d",
  revision: 1,
  history: [],
});

const retired: Registry = { ...staticRegistry, sources: staticRegistry.sources.map((x) => (x.id === HOLIDAY_OFFER ? { ...x, status: "retired" } : x)) };

describe("masthead workflow counts", () => {
  it("are all zero on an empty demo", () => {
    expect(navCounts(emptyState(), staticRegistry, getPersona("rev-brand"))).toEqual({ queue: 0, inbox: 0, approved: 0 });
  });

  it("count the queue by whose move it is: pending for the reviewer, returned for the submitting marketer, nothing for an owner", () => {
    const state: RuntimeState = { ...emptyState(), submissions: [submission("a", "pending"), submission("b", "pending"), submission("c", "returned"), submission("d", "approved")] };
    expect(navCounts(state, staticRegistry, getPersona("rev-brand")).queue).toBe(2);
    expect(navCounts(state, staticRegistry, getPersona(`mkt-${s.campaign.propertyId}`)).queue).toBe(1);
    const owner = getPersona(`owner-${staticRegistry.owners[0].id}`);
    expect(owner.kind).toBe("owner");
    expect(navCounts(state, staticRegistry, owner).queue).toBe(0);
  });

  it("never count a reviewer's own co-sign request as waiting on them", () => {
    const req = (id: string, by: string, status: "awaiting_cosign" | "cosigned" = "awaiting_cosign") => ({
      id,
      campaign: s.campaign,
      draft: s.draft,
      textHash: textHash(s.draft),
      campaignKey: "k",
      resultDigest: "d",
      justification: "j",
      escalatedItems: [],
      requestedBy: { personaId: by, label: by },
      requestedAt: "2026-11-10T15:00:00.000Z",
      status,
    });
    const state: RuntimeState = { ...emptyState(), overrideRequests: [req("o1", "rev-brand"), req("o2", "rev-lead"), req("o3", "rev-lead", "cosigned")] };
    expect(navCounts(state, staticRegistry, getPersona("rev-brand")).queue).toBe(1);
    expect(navCounts(state, staticRegistry, getPersona("rev-lead")).queue).toBe(1);
  });

  it("count an approved email as drifted only once a source it relies on no longer holds", () => {
    const state: RuntimeState = { ...emptyState(), audits: [approve()] };
    expect(navCounts(state, staticRegistry, getPersona("rev-brand")).approved).toBe(0);
    expect(navCounts(state, retired, getPersona("rev-brand")).approved).toBe(1);
  });

  it("count open owner tickets and open monitoring alerts in the inbox, not acknowledged or resolved ones", () => {
    const alert = { auditId: "AUD-nav", kind: "drift" as const, detail: "d", subject: "s", hotel: "h", owners: [], createdAt: "2026-11-10T15:00:00.000Z" };
    const state: RuntimeState = {
      ...emptyState(),
      alerts: [
        { ...alert, id: "AL-1", status: "open" },
        { ...alert, id: "AL-2", status: "acknowledged" },
      ],
    };
    expect(navCounts(state, staticRegistry, getPersona("rev-brand")).inbox).toBe(1);
  });
});
