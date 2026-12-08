import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

import { approveAction, checkAction, createTicketAction, scopeAction } from "@/app/actions/review";
import {
  clearOverrideAction,
  resetDemoAction,
  resolveTicketAction,
  reverifySource,
  saveOverrideAction,
  simulateTimeAction,
  tamperDemoAction,
} from "@/app/actions/registry";
import { runMonitoringAction, acknowledgeAlertAction } from "@/app/actions/monitor";
import { readState, updateState } from "@/lib/runtime/store";
import { sources } from "@/data/sources";
import { properties } from "@/data/properties";
import { owners } from "@/data/owners";
import { scenarios } from "@/data/scenarios";
import { asPersona } from "../helpers";

describe("Server Action Permission Guards", () => {
  const propA = properties[0].id;
  const propB = properties[1].id;
  const ownerA = owners[0].id;
  const ownerB = owners[1].id;

  beforeEach(async () => {
    asPersona(`mkt-${propA}`);
    await resetDemoAction();
  });

  describe("scopeAction and checkAction", () => {
    const scenario = scenarios[0];

    it("rejects marketer checking a campaign out of their scope without modifying state", async () => {
      asPersona(`mkt-${propB}`);
      const beforeState = readState();

      await expect(scopeAction(scenario.campaign)).rejects.toThrow(/You're signed in as/);
      await expect(checkAction({ campaign: scenario.campaign, draft: scenario.draft })).rejects.toThrow(/You're signed in as/);

      const afterState = readState();
      expect(afterState.activity.length).toBe(beforeState.activity.length);
    });

    it("allows marketer checking a campaign within their scope", async () => {
      asPersona(`mkt-${scenario.campaign.propertyId}`);
      const scope = await scopeAction(scenario.campaign);
      expect(scope).toBeDefined();

      const result = await checkAction({ campaign: scenario.campaign, draft: scenario.draft });
      expect(result).toBeDefined();
    });
  });

  describe("createTicketAction", () => {
    const scenario = scenarios[0];

    it("rejects marketer for an out-of-scope hotel", async () => {
      asPersona(`mkt-${propB}`);
      const beforeState = readState();

      await expect(
        createTicketAction({
          kind: "clarification",
          campaign: scenario.campaign,
          claimText: "Special rate",
          claimType: "rate",
          result: "CLARIFY",
          reasonCode: "NO_SOURCE",
          explanation: "Need clarification",
          ownerId: ownerA,
          sourceIds: [],
          note: "Please verify",
        }),
      ).rejects.toThrow(/Property marketers can only request owner clarification/);

      const afterState = readState();
      expect(afterState.tickets.length).toBe(beforeState.tickets.length);
    });

    it("rejects an owner persona", async () => {
      asPersona(`owner-${ownerA}`);
      await expect(
        createTicketAction({
          kind: "clarification",
          campaign: scenario.campaign,
          claimText: "Special rate",
          claimType: "rate",
          result: "CLARIFY",
          reasonCode: "NO_SOURCE",
          explanation: "Need clarification",
          ownerId: ownerA,
          sourceIds: [],
          note: "Please verify",
        }),
      ).rejects.toThrow(/Clarifications and escalations are requested by/);
    });

    it("creates ticket with requestedById and requestedBy when marketer is in scope", async () => {
      asPersona(`mkt-${scenario.campaign.propertyId}`);
      const beforeCount = readState().tickets.length;

      const ticket = await createTicketAction({
        kind: "clarification",
        campaign: scenario.campaign,
        claimText: "Test claim",
        claimType: "rate",
        result: "CLARIFY",
        reasonCode: "NO_SOURCE",
        explanation: "Test explanation",
        ownerId: ownerA,
        sourceIds: [],
        note: "Please verify",
      });

      const state = readState();
      expect(state.tickets.length).toBe(beforeCount + 1);
      expect(ticket.requestedById).toBe(`mkt-${scenario.campaign.propertyId}`);
      expect(ticket.requestedBy).toContain("Property marketer");
    });
  });

  describe("approveAction", () => {
    const cleanScenario = scenarios.find((s) => s.id === "w-holiday-clean") ?? scenarios[0];

    it("rejects marketer and does not mutate audit log", async () => {
      asPersona(`mkt-${cleanScenario.campaign.propertyId}`);
      const beforeState = readState();

      const check = await checkAction({ campaign: cleanScenario.campaign, draft: cleanScenario.draft });

      const res = await approveAction({
        campaign: cleanScenario.campaign,
        draft: cleanScenario.draft,
        overrideJustification: null,
        startedAt: Date.now(),
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toMatch(/Approval needs a brand reviewer/);
        expect(res.requiredRole).toBe("Brand marketing reviewer");
        expect(res.suggestPersonaId).toBe("rev-brand");
      }

      const afterState = readState();
      expect(afterState.audits.length).toBe(beforeState.audits.length);
    });

    it("rejects owner and admin personas", async () => {
      const check = await checkAction({ campaign: cleanScenario.campaign, draft: cleanScenario.draft });

      asPersona(`owner-${ownerA}`);
      const resOwner = await approveAction({
        campaign: cleanScenario.campaign,
        draft: cleanScenario.draft,
        overrideJustification: null,
        startedAt: Date.now(),
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
      });
      expect(resOwner.ok).toBe(false);

      asPersona("admin-demo");
      const resAdmin = await approveAction({
        campaign: cleanScenario.campaign,
        draft: cleanScenario.draft,
        overrideJustification: null,
        startedAt: Date.now(),
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
      });
      expect(resAdmin.ok).toBe(false);
    });

    it("succeeds for reviewer and records reviewer and approvedBy session identity", async () => {
      asPersona("rev-brand");
      const check = await checkAction({ campaign: cleanScenario.campaign, draft: cleanScenario.draft });

      const res = await approveAction({
        campaign: cleanScenario.campaign,
        draft: cleanScenario.draft,
        overrideJustification: null,
        startedAt: Date.now(),
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        const state = readState();
        const audit = state.audits.find((a) => a.id === res.audit.id);
        expect(audit).toBeDefined();
        expect(audit?.reviewer).toBe("Brand marketing reviewer");
        expect(audit?.approvedBy).toEqual({
          personaId: "rev-brand",
          label: "Brand marketing reviewer",
          kind: "reviewer",
        });
      }
    });
  });

  describe("saveOverrideAction, clearOverrideAction, and reverifySource", () => {
    const targetSource = sources[0];
    const targetOwner = targetSource.ownerId;
    const differentOwner = owners.find((o) => o.id !== targetOwner)?.id ?? "other-owner";

    it("rejects non-matching owner for saveOverrideAction and leaves state untouched", async () => {
      asPersona(`owner-${differentOwner}`);
      const beforeState = readState();

      await expect(
        saveOverrideAction({
          sourceId: targetSource.id,
          status: "retired",
          publishWindow: targetSource.publishWindow,
          bookingWindow: null,
          stayWindow: null,
          note: "Unauthorized edit",
        }),
      ).rejects.toThrow(/Only .* can change this record/);

      const afterState = readState();
      expect(afterState.overrides).toEqual(beforeState.overrides);
      expect(afterState.overrides[targetSource.id]).toBeUndefined();
    });

    it("rejects marketer and reviewer for saveOverrideAction", async () => {
      asPersona("rev-brand");
      await expect(
        saveOverrideAction({
          sourceId: targetSource.id,
          status: "retired",
          publishWindow: targetSource.publishWindow,
          bookingWindow: null,
          stayWindow: null,
          note: "Reviewer edit",
        }),
      ).rejects.toThrow(/Only .* can change this record/);
    });

    it("allows matching owner for saveOverrideAction and sets by and byId", async () => {
      asPersona(`owner-${targetOwner}`);
      await saveOverrideAction({
        sourceId: targetSource.id,
        status: "retired",
        publishWindow: targetSource.publishWindow,
        bookingWindow: null,
        stayWindow: null,
        note: "Authorized edit",
      });

      const state = readState();
      const ov = state.overrides[targetSource.id];
      expect(ov).toBeDefined();
      expect(ov.status).toBe("retired");
      expect(ov.byId).toBe(`owner-${targetOwner}`);
      expect(ov.by).toBeDefined();
    });

    it("rejects non-matching owner for reverifySource", async () => {
      asPersona(`owner-${differentOwner}`);
      await expect(reverifySource(targetSource.id)).rejects.toThrow(/Only .* can change this record/);
    });

    it("allows matching owner for reverifySource and updates override with actor id", async () => {
      asPersona(`owner-${targetOwner}`);
      await reverifySource(targetSource.id);

      const state = readState();
      const ov = state.overrides[targetSource.id];
      expect(ov).toBeDefined();
      expect(ov.byId).toBe(`owner-${targetOwner}`);
    });

    it("rejects non-matching owner for clearOverrideAction", async () => {
      // First create override as matching owner
      asPersona(`owner-${targetOwner}`);
      await saveOverrideAction({
        sourceId: targetSource.id,
        status: "retired",
        publishWindow: targetSource.publishWindow,
        bookingWindow: null,
        stayWindow: null,
        note: "Test override",
      });

      // Try clear as mismatched owner
      asPersona(`owner-${differentOwner}`);
      await expect(clearOverrideAction(targetSource.id)).rejects.toThrow(/Only .* can change this record/);

      // Verify override is still there
      expect(readState().overrides[targetSource.id]).toBeDefined();

      // Clear as matching owner succeeds
      asPersona(`owner-${targetOwner}`);
      await clearOverrideAction(targetSource.id);
      expect(readState().overrides[targetSource.id]).toBeUndefined();
    });
  });

  describe("resolveTicketAction", () => {
    let ticketId: string;
    const targetOwner = ownerA;
    const differentOwner = ownerB;

    beforeEach(async () => {
      asPersona("rev-brand");
      const ticket = await createTicketAction({
        kind: "clarification",
        campaign: scenarios[0].campaign,
        claimText: "Sample claim",
        claimType: "rate",
        result: "CLARIFY",
        reasonCode: "NO_SOURCE",
        explanation: "Sample explanation",
        ownerId: targetOwner,
        sourceIds: [],
        note: "Sample note",
      });
      ticketId = ticket.id;
    });

    it("rejects non-matching owner, marketer, and reviewer", async () => {
      for (const p of [`owner-${differentOwner}`, `mkt-${propA}`, "rev-brand", "admin-demo"]) {
        asPersona(p);
        await expect(
          resolveTicketAction({
            ticketId,
            note: "Attempted resolution",
            approveSourceId: null,
          }),
        ).rejects.toThrow(/Only .* can answer this request/);
      }

      const ticket = readState().tickets.find((t) => t.id === ticketId);
      expect(ticket?.status).toBe("open");
    });

    it("allows matching owner and records resolution by and byId", async () => {
      asPersona(`owner-${targetOwner}`);
      const res = await resolveTicketAction({
        ticketId,
        note: "Approved and resolved",
        approveSourceId: null,
      });

      expect(res.ok).toBe(true);
      const ticket = readState().tickets.find((t) => t.id === ticketId);
      expect(ticket?.status).toBe("resolved");
      expect(ticket?.resolution?.byId).toBe(`owner-${targetOwner}`);
      expect(ticket?.resolution?.by).toBeDefined();
    });
  });

  describe("tamperDemoAction", () => {
    beforeEach(async () => {
      // Create a sealed audit record
      asPersona("rev-brand");
      const cleanScenario = scenarios.find((s) => s.id === "w-holiday-clean") ?? scenarios[0];
      const check = await checkAction({ campaign: cleanScenario.campaign, draft: cleanScenario.draft });
      const res = await approveAction({
        campaign: cleanScenario.campaign,
        draft: cleanScenario.draft,
        overrideJustification: null,
        startedAt: Date.now(),
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
      });
      expect(res.ok).toBe(true);
    });

    it("rejects marketer, reviewer, and owner", async () => {
      for (const p of [`mkt-${propA}`, "rev-brand", `owner-${ownerA}`]) {
        asPersona(p);
        await expect(tamperDemoAction()).rejects.toThrow(/Only a demo administrator can simulate audit trail tampering/);
      }
    });

    it("allows admin", async () => {
      asPersona("admin-demo");
      const res = await tamperDemoAction();
      expect(res.ok).toBe(true);
    });
  });

  describe("demoControls (simulateTimeAction and resetDemoAction)", () => {
    it("allows any persona", async () => {
      for (const p of [`mkt-${propA}`, "rev-brand", `owner-${ownerA}`, "admin-demo"]) {
        asPersona(p);
        const sim = await simulateTimeAction();
        expect(sim.ok).toBe(true);
        expect(await resetDemoAction()).toEqual({ ok: true });
      }
    });
  });

  describe("runMonitoringAction", () => {
    it("rejects marketer", async () => {
      asPersona(`mkt-${propA}`);
      await expect(runMonitoringAction()).rejects.toThrow(/Monitoring can be triggered by brand reviewers/);
    });

    it("allows reviewer, admin, and owner", async () => {
      for (const p of ["rev-brand", "admin-demo", `owner-${ownerA}`]) {
        asPersona(p);
        const res = await runMonitoringAction();
        expect(res.ok).toBe(true);
        expect(res.run).toBeDefined();
      }
    });
  });

  describe("acknowledgeAlertAction", () => {
    let alertId: string;

    beforeEach(async () => {
      alertId = "ALT-test-1";
      await updateState((state) => {
        state.alerts = [
          {
            id: alertId,
            auditId: "AUD-1",
            subject: "Test email",
            hotel: "W Hotel",
            kind: "drift",
            detail: "Test drift detail",
            owners: [{ id: ownerA, role: "Revenue Manager" }],
            createdAt: "2026-11-04T00:00:00.000Z",
            status: "open",
            acknowledgedAt: null,
            acknowledgedBy: null,
          },
        ];
      });
    });

    it("rejects marketer and non-matching owner", async () => {
      for (const p of [`mkt-${propA}`, `owner-${ownerB}`]) {
        asPersona(p);
        await expect(acknowledgeAlertAction({ alertId })).rejects.toThrow(/acknowledge/);
      }
      expect(readState().alerts[0].status).toBe("open");
    });

    it("allows matching owner", async () => {
      asPersona(`owner-${ownerA}`);
      const res = await acknowledgeAlertAction({ alertId });
      expect(res.ok).toBe(true);
      const alert = readState().alerts.find((a) => a.id === alertId);
      expect(alert?.status).toBe("acknowledged");
      expect(alert?.acknowledgedBy?.personaId).toBe(`owner-${ownerA}`);
    });

    it("allows reviewer and admin", async () => {
      for (const p of ["rev-brand", "admin-demo"]) {
        // Reset alert to open
        await updateState((state) => {
          state.alerts = state.alerts.map((a) => (a.id === alertId ? { ...a, status: "open", acknowledgedAt: null, acknowledgedBy: null } : a));
        });
        asPersona(p);
        const res = await acknowledgeAlertAction({ alertId });
        expect(res.ok).toBe(true);
        expect(readState().alerts.find((a) => a.id === alertId)?.status).toBe("acknowledged");
      }
    });
  });
});
