import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry, type Registry } from "@/lib/domain/registry";
import { checkEmail } from "@/lib/pipeline";
import { buildAuditRecord } from "@/lib/review/audit";
import { GENESIS, sealAudit } from "@/lib/review/chain";
import { textHash } from "@/lib/review/hash";
import { approvalStatus } from "@/lib/api/v1";
import { runMonitoring } from "@/lib/review/monitor";
import { auditValidUntil, emptyState, type AuditRecord } from "@/lib/runtime/types";
import { addDays } from "@/lib/dates";
import { POST as monitorRunRoute } from "@/app/api/v1/monitor/run/route";
import { resetRateLimiter } from "@/lib/api/http";
import { sendWindowReport, sendWindowSummary } from "@/lib/temporal/send-window";
import { sendIntent } from "../helpers";

const byId = (id: string) => scenarios.find((s) => s.id === id)!;

function approve(
  id: string,
  registry: Registry = staticRegistry,
  overrideJustification: string | null = null,
  customSendDate?: string,
): AuditRecord {
  const s = byId(id);
  const campaign = customSendDate ? { ...s.campaign, sendDate: customSendDate } : s.campaign;
  const { claims, verdicts, emailChecks } = checkEmail(s.draft, campaign, registry);
  const audit = buildAuditRecord({
    id: `AUD-${id}`,
    reviewer: "Brand marketing reviewer",
    approvedBy: { personaId: "rev-brand", label: "Brand marketing reviewer", kind: "reviewer" },
    campaign,
    draft: s.draft,
    claims,
    verdicts,
    emailChecks,
    overrideJustification,
    reviewDurationMs: 1000,
    mode: "mock",
    registry,
    textHash: textHash(s.draft),
    sendWindow: sendWindowSummary(sendWindowReport(claims, campaign, registry)),
  });
  return sealAudit(audit, GENESIS);
}

const HOLIDAY_OFFER = "SRC-OFF-WRV-HOLIDAY";

describe("R6.10 Approval valid-until and scheduled monitoring", () => {
  describe("AuditRecord.validUntil and auditValidUntil backward compatibility", () => {
    it("computes and stores validUntil on new audit records", () => {
      const audit = approve("w-holiday-clean");
      expect(audit.validUntil).toBeDefined();
      expect(audit.validUntil).toBe("2026-12-15");
      expect(audit.validUntil).toBe(audit.sendWindow?.window?.end ?? null);
    });

    it("auditValidUntil computes validUntil on legacy audit records lacking the field", () => {
      const audit = approve("w-holiday-clean");
      const { validUntil: _dropped, ...legacy } = audit;
      expect((legacy as AuditRecord).validUntil).toBeUndefined();
      expect(auditValidUntil(legacy as AuditRecord)).toBe("2026-12-15");
    });
  });

  describe("approvalStatus with validUntil and expiry blocker", () => {
    it("surfaces validUntil in approvalStatus response", () => {
      const audit = approve("w-holiday-clean");
      const status = approvalStatus(audit.textHash!, [audit], staticRegistry, sendIntent(audit.campaign));
      expect(status).not.toBeNull();
      expect(status?.validUntil).toBe("2026-12-15");
    });

    it("blocks pre-send after validUntil with explicit expired blocker", () => {
      const audit = approve("w-holiday-clean");
      expect(audit.validUntil).toBe("2026-12-15");
      const expiredDate = addDays(audit.validUntil!, 1);

      const status = approvalStatus(
        audit.textHash!,
        [audit],
        staticRegistry,
        sendIntent(audit.campaign, expiredDate),
        expiredDate,
      );

      expect(status).not.toBeNull();
      expect(status?.sendable).toBe(false);
      expect(status?.blockers).toContain(`Approval expired on ${audit.validUntil}: re-check and re-approve.`);
    });
  });

  describe("runMonitoring pure function", () => {
    it("skips emails whose sendDate and validUntil are strictly in the past", () => {
      const audit = approve("w-holiday-clean"); // sendDate: 2026-11-10, validUntil: 2026-12-15
      const state = { ...emptyState(), audits: [audit] };
      // Today is 2027-01-01, long past sendDate and validUntil
      const result = runMonitoring(state, staticRegistry, "2027-01-01", "2027-01-01T00:00:00.000Z");
      expect(result.emailsChecked).toBe(0);
      expect(result.newAlerts).toHaveLength(0);
      expect(result.run.emailsChecked).toBe(0);
    });

    it("detects drift when a relied-upon source is retired and routes to source owner", () => {
      const audit = approve("w-holiday-clean");
      const state = { ...emptyState(), audits: [audit] };
      const retiredRegistry: Registry = {
        ...staticRegistry,
        sources: staticRegistry.sources.map((s) => (s.id === HOLIDAY_OFFER ? { ...s, status: "retired" as const } : s)),
      };

      const result = runMonitoring(state, retiredRegistry, "2026-11-04", "2026-11-04T12:00:00.000Z");
      expect(result.emailsChecked).toBe(1);
      const driftAlert = result.newAlerts.find((a) => a.kind === "drift");
      expect(driftAlert).toBeDefined();
      expect(driftAlert?.auditId).toBe(audit.id);
      expect(driftAlert?.detail).toMatch(/retired/);
      expect(driftAlert?.owners.length).toBeGreaterThan(0);
      // Source owner for HOLIDAY_OFFER
      const sourceOwner = staticRegistry.sources.find((s) => s.id === HOLIDAY_OFFER)?.ownerId;
      expect(driftAlert?.owners.some((o) => o.id === sourceOwner)).toBe(true);
    });

    it("detects expiring alert when validUntil is within 3 days and routes to approving reviewer", () => {
      const audit = approve("w-holiday-clean"); // validUntil is 2026-12-15
      const state = { ...emptyState(), audits: [audit] };
      // 2 days before 2026-12-15 is 2026-12-13
      const result = runMonitoring(state, staticRegistry, "2026-12-13", "2026-12-13T12:00:00.000Z");
      const expiringAlert = result.newAlerts.find((a) => a.kind === "expiring");
      expect(expiringAlert).toBeDefined();
      expect(expiringAlert?.auditId).toBe(audit.id);
      expect(expiringAlert?.detail).toContain("Approval valid until Dec 15, 2026 (expires in 2 days)");
      expect(expiringAlert?.owners).toEqual([
        { id: "rev-brand", role: "Brand marketing reviewer" },
      ]);
    });

    it("detects expired alert when validUntil is in the past and routes to approving reviewer", () => {
      // Planned send date is 2026-12-25 (future), but validUntil is 2026-12-15 (past, e.g. override)
      const baseAudit = approve("w-holiday-clean");
      const audit: AuditRecord = {
        ...baseAudit,
        campaign: { ...baseAudit.campaign, sendDate: "2026-12-25" },
        validUntil: "2026-12-15",
      };
      const state = { ...emptyState(), audits: [audit] };
      // Today is 2026-12-20: planned send date (2026-12-25) >= today, but validUntil (2026-12-15) < today
      const result = runMonitoring(state, staticRegistry, "2026-12-20", "2026-12-20T12:00:00.000Z");
      const expiredAlert = result.newAlerts.find((a) => a.kind === "expired");
      expect(expiredAlert).toBeDefined();
      expect(expiredAlert?.auditId).toBe(audit.id);
      expect(expiredAlert?.detail).toContain("Approval expired on Dec 15, 2026: re-check and re-approve.");
      expect(expiredAlert?.owners).toEqual([
        { id: "rev-brand", role: "Brand marketing reviewer" },
      ]);
    });

    it("detects stale system source blockers on today and routes to affected source owners", () => {
      const audit = approve("cy-airport-park-fly");
      const rateSource = audit.claims.flatMap((c) => c.sources).find((src) => src.id.startsWith("SRC-RATE"))!;
      expect(rateSource).toBeDefined();

      const staleRegistry: Registry = {
        ...staticRegistry,
        sources: staticRegistry.sources.map((s) => (s.id === rateSource.id ? { ...s, lastVerified: "2026-10-01" } : s)),
      };
      const state = { ...emptyState(), audits: [audit] };
      const result = runMonitoring(state, staleRegistry, "2026-11-04", "2026-11-04T12:00:00.000Z");
      const staleAlert = result.newAlerts.find((a) => a.kind === "stale");
      expect(staleAlert).toBeDefined();
      expect(staleAlert?.detail).toContain("must be re-verified");
      expect(staleAlert?.owners.length).toBeGreaterThan(0);
    });

    it("deduplicates alerts across runs and retains maximum 20 monitor runs", () => {
      const audit = approve("w-holiday-clean");
      const retiredRegistry: Registry = {
        ...staticRegistry,
        sources: staticRegistry.sources.map((s) => (s.id === HOLIDAY_OFFER ? { ...s, status: "retired" as const } : s)),
      };

      const state0 = { ...emptyState(), audits: [audit] };
      const res1 = runMonitoring(state0, retiredRegistry, "2026-11-04", "2026-11-04T12:00:00.000Z");
      expect(res1.newAlerts.length).toBeGreaterThan(0);

      // Feed state with res1 alerts and runs into run 2
      const state1 = {
        ...state0,
        alerts: res1.alerts,
        monitorRuns: res1.monitorRuns,
      };
      const res2 = runMonitoring(state1, retiredRegistry, "2026-11-04", "2026-11-04T12:05:00.000Z");
      expect(res2.newAlerts.length).toBe(0);
      expect(res2.alerts.length).toBe(res1.alerts.length);

      // Check max 20 runs capping
      let curState = state1;
      for (let i = 0; i < 25; i++) {
        const r = runMonitoring(curState, retiredRegistry, "2026-11-04", `2026-11-04T12:${String(i).padStart(2, "0")}:00.000Z`);
        curState = {
          ...curState,
          alerts: r.alerts,
          monitorRuns: r.monitorRuns,
        };
      }
      expect(curState.monitorRuns.length).toBe(20);
    });
  });

  describe("POST /api/v1/monitor/run route handler", () => {
    it("enforces authentication when CLAIMCHECK_API_KEY is configured", async () => {
      resetRateLimiter();
      const origKey = process.env.CLAIMCHECK_API_KEY;
      try {
        process.env.CLAIMCHECK_API_KEY = "test-secret-key-123";

        // Without auth header
        const unauthReq = new Request("http://localhost/api/v1/monitor/run", { method: "POST" });
        const unauthRes = await monitorRunRoute(unauthReq);
        expect(unauthRes.status).toBe(401);

        // With valid auth header
        const authReq = new Request("http://localhost/api/v1/monitor/run", {
          method: "POST",
          headers: { authorization: "Bearer test-secret-key-123" },
        });
        const authRes = await monitorRunRoute(authReq);
        expect(authRes.status).toBe(200);
        const data = await authRes.json();
        expect(data).toMatchObject({
          ok: true,
          emailsChecked: expect.any(Number),
          newAlerts: expect.any(Number),
          run: expect.objectContaining({
            emailsChecked: expect.any(Number),
            newAlerts: expect.any(Number),
          }),
        });
      } finally {
        if (origKey !== undefined) process.env.CLAIMCHECK_API_KEY = origKey;
        else delete process.env.CLAIMCHECK_API_KEY;
      }
    });

    it("returns monitoring run summary when authorized", async () => {
      resetRateLimiter();
      const req = new Request("http://localhost/api/v1/monitor/run", { method: "POST" });
      const res = await monitorRunRoute(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(typeof body.emailsChecked).toBe("number");
      expect(typeof body.newAlerts).toBe("number");
      expect(body.run).toBeDefined();
    });
  });
});
