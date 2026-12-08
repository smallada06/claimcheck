import { describe, expect, it } from "vitest";
import { can, checkApproverNotSubmitter, type AuthAction } from "@/lib/auth/permissions";
import { PERSONAS, getPersona } from "@/data/personas";
import { properties } from "@/data/properties";
import { owners } from "@/data/owners";

describe("Permissions Matrix (can)", () => {
  const propA = properties[0].id;
  const propB = properties[1].id;
  const ownerA = owners[0].id;
  const ownerB = owners[1].id;

  const marketerA = getPersona(`mkt-${propA}`)!;
  const _marketerB = getPersona(`mkt-${propB}`)!;
  const reviewer = getPersona("rev-brand")!;
  const ownerPersonaA = getPersona(`owner-${ownerA}`)!;
  const _ownerPersonaB = getPersona(`owner-${ownerB}`)!;
  const admin = getPersona("admin-demo")!;

  describe("read-only actions: check, draft, scope, preview", () => {
    const readActions: AuthAction[] = ["check", "draft", "scope", "preview"];

    it("allows reviewer, admin, and owner for any property", () => {
      for (const action of readActions) {
        expect(can(reviewer, action, { propertyId: propA })).toEqual({ ok: true });
        expect(can(admin, action, { propertyId: propA })).toEqual({ ok: true });
        expect(can(ownerPersonaA, action, { propertyId: propA })).toEqual({ ok: true });
      }
    });

    it("allows marketer for in-scope property", () => {
      for (const action of readActions) {
        expect(can(marketerA, action, { propertyId: propA })).toEqual({ ok: true });
        expect(can(marketerA, action, { campaign: { propertyId: propA } })).toEqual({ ok: true });
      }
    });

    it("rejects marketer for out-of-scope property and suggests the in-scope marketer", () => {
      for (const action of readActions) {
        const res = can(marketerA, action, { propertyId: propB });
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.suggestPersonaId).toBe(`mkt-${propB}`);
        }
      }
    });

    it("allows marketer when no property context is specified", () => {
      for (const action of readActions) {
        expect(can(marketerA, action)).toEqual({ ok: true });
      }
    });
  });

  describe("requestOwner action", () => {
    it("allows reviewer", () => {
      expect(can(reviewer, "requestOwner", { propertyId: propA })).toEqual({ ok: true });
    });

    it("allows marketer for in-scope property", () => {
      expect(can(marketerA, "requestOwner", { propertyId: propA })).toEqual({ ok: true });
    });

    it("rejects marketer for out-of-scope property", () => {
      const res = can(marketerA, "requestOwner", { propertyId: propB });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.suggestPersonaId).toBe(`mkt-${propB}`);
      }
    });

    it("rejects owner and admin personas", () => {
      expect(can(ownerPersonaA, "requestOwner", { propertyId: propA }).ok).toBe(false);
      expect(can(admin, "requestOwner", { propertyId: propA }).ok).toBe(false);
    });
  });

  describe("approve action", () => {
    it("allows reviewer", () => {
      expect(can(reviewer, "approve")).toEqual({ ok: true });
      const reviewerLead = getPersona("rev-lead")!;
      expect(can(reviewerLead, "approve")).toEqual({ ok: true });
    });

    it("rejects marketer, owner, and admin", () => {
      const personas = [marketerA, ownerPersonaA, admin];
      for (const p of personas) {
        const res = can(p, "approve");
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.requiredRole).toBe("Brand marketing reviewer");
          expect(res.suggestPersonaId).toBe("rev-brand");
        }
      }
    });

    it("supports separation of duties hook (approver !== submitter)", () => {
      expect(checkApproverNotSubmitter("rev-brand", "mkt-test")).toBe(true);
      expect(checkApproverNotSubmitter("rev-brand", "rev-brand")).toBe(false);

      const res = can(reviewer, "approve", { submitterId: "rev-brand" });
      expect(res.ok).toBe(false);
    });
  });

  describe("cosignOverride and rejectOverride actions", () => {
    it("allows brand reviewers and lead", () => {
      const reviewerLead = getPersona("rev-lead")!;
      expect(can(reviewer, "cosignOverride")).toEqual({ ok: true });
      expect(can(reviewerLead, "cosignOverride")).toEqual({ ok: true });
      expect(can(reviewer, "rejectOverride")).toEqual({ ok: true });
      expect(can(reviewerLead, "rejectOverride")).toEqual({ ok: true });
    });

    it("rejects marketer, owner, and admin", () => {
      for (const p of [marketerA, ownerPersonaA, admin]) {
        const cosignRes = can(p, "cosignOverride");
        expect(cosignRes.ok).toBe(false);
        const rejectRes = can(p, "rejectOverride");
        expect(rejectRes.ok).toBe(false);
      }
    });
  });

  describe("resolveTicket action", () => {
    it("allows owner whose ownerIds include ticket ownerId", () => {
      expect(can(ownerPersonaA, "resolveTicket", { ownerId: ownerA })).toEqual({ ok: true });
      expect(can(ownerPersonaA, "resolveTicket", { ticket: { ownerId: ownerA } })).toEqual({ ok: true });
    });

    it("rejects owner whose ownerIds do not match", () => {
      const res = can(ownerPersonaA, "resolveTicket", { ownerId: ownerB });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.suggestPersonaId).toBe(`owner-${ownerB}`);
      }
    });

    it("rejects marketer, reviewer, and admin", () => {
      for (const p of [marketerA, reviewer, admin]) {
        const res = can(p, "resolveTicket", { ownerId: ownerA });
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.suggestPersonaId).toBe(`owner-${ownerA}`);
        }
      }
    });
  });

  describe("editSource and reverify actions", () => {
    const sourceActions: AuthAction[] = ["editSource", "reverify"];

    it("allows owner whose ownerIds include source ownerId", () => {
      for (const action of sourceActions) {
        expect(can(ownerPersonaA, action, { ownerId: ownerA })).toEqual({ ok: true });
        expect(can(ownerPersonaA, action, { source: { ownerId: ownerA } })).toEqual({ ok: true });
      }
    });

    it("rejects owner whose ownerIds do not match", () => {
      for (const action of sourceActions) {
        const res = can(ownerPersonaA, action, { ownerId: ownerB });
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.suggestPersonaId).toBe(`owner-${ownerB}`);
        }
      }
    });

    it("rejects marketer, reviewer, and admin", () => {
      for (const action of sourceActions) {
        for (const p of [marketerA, reviewer, admin]) {
          const res = can(p, action, { ownerId: ownerA });
          expect(res.ok).toBe(false);
          if (!res.ok) {
            expect(res.suggestPersonaId).toBe(`owner-${ownerA}`);
          }
        }
      }
    });
  });

  describe("tamperDemo action", () => {
    it("allows admin only", () => {
      expect(can(admin, "tamperDemo")).toEqual({ ok: true });
    });

    it("rejects marketer, reviewer, and owner", () => {
      for (const p of [marketerA, reviewer, ownerPersonaA]) {
        const res = can(p, "tamperDemo");
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.suggestPersonaId).toBe("admin-demo");
        }
      }
    });
  });

  describe("demoControls and rate actions", () => {
    it("allows any persona", () => {
      for (const p of PERSONAS) {
        expect(can(p, "demoControls")).toEqual({ ok: true });
        expect(can(p, "rate")).toEqual({ ok: true });
      }
    });
  });

  describe("runEvaluation action (B13)", () => {
    it("allows only the demo administrator", () => {
      for (const p of PERSONAS) {
        expect(can(p, "runEvaluation").ok, p.id).toBe(p.kind === "admin");
      }
    });
  });

  describe("runMonitoring action", () => {
    it("allows reviewer, admin, and owner", () => {
      expect(can(reviewer, "runMonitoring")).toEqual({ ok: true });
      expect(can(admin, "runMonitoring")).toEqual({ ok: true });
      expect(can(ownerPersonaA, "runMonitoring")).toEqual({ ok: true });
    });

    it("rejects marketer", () => {
      const res = can(marketerA, "runMonitoring");
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.suggestPersonaId).toBe("rev-brand");
      }
    });
  });

  describe("acknowledgeAlert action", () => {
    it("allows reviewer and admin unconditionally", () => {
      expect(can(reviewer, "acknowledgeAlert", { ownerId: ownerA })).toEqual({ ok: true });
      expect(can(admin, "acknowledgeAlert", { ownerId: ownerA })).toEqual({ ok: true });
      expect(can(reviewer, "acknowledgeAlert")).toEqual({ ok: true });
      expect(can(admin, "acknowledgeAlert")).toEqual({ ok: true });
    });

    it("allows owner matching the alert ownerId", () => {
      expect(can(ownerPersonaA, "acknowledgeAlert", { ownerId: ownerA })).toEqual({ ok: true });
    });

    it("rejects owner not matching the alert ownerId", () => {
      const res = can(ownerPersonaA, "acknowledgeAlert", { ownerId: ownerB });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.suggestPersonaId).toBe(`owner-${ownerB}`);
      }
    });

    it("rejects marketer", () => {
      const res = can(marketerA, "acknowledgeAlert", { ownerId: ownerA });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.suggestPersonaId).toBe(`owner-${ownerA}`);
      }
    });
  });
});
