import { describe, expect, it } from "vitest";
import { inventory } from "@/data/inventory";
import { owners } from "@/data/owners";
import { SCQ, SME_AGENDA, SME_QUESTIONS } from "@/data/scq";
import { AUTHORITY_MAP } from "@/lib/authority/map";
import { addBusinessHours, autoEscalate, slaStatus } from "@/lib/runtime/sla";
import type { Ticket } from "@/lib/runtime/types";
import { inventoryBreakdowns, inventoryRecordCounts, portfolioMatrix, simulateGovernanceTrace, smePackCsv, smePackMarkdown } from "@/lib/sme/pack";
import { brandFidelity, VOICE_FLOOR } from "@/lib/voice/fidelity";
import { cyNov } from "../helpers";

describe("SME briefing pack (F3)", () => {
  const md = smePackMarkdown("2026-10-21");

  it("contains the SCQ, every inventory entry with its reason, the authority map, the ownership index and 8–10 open questions", () => {
    expect(md).toContain(SCQ.situation);
    expect(md).toContain(SCQ.question);
    for (const e of inventory) {
      expect(md, e.id).toContain(e.name);
      expect(md, e.id).toContain(e.whyNeeded);
    }
    for (const r of AUTHORITY_MAP) expect(md, r.category).toContain(r.label);
    expect(md).toContain("The other categories are not ranked");
    expect(md).not.toContain("| Order |");
    for (const o of owners) expect(md, o.id).toContain(o.role);
    expect(SME_QUESTIONS.length).toBeGreaterThanOrEqual(8);
    expect(SME_QUESTIONS.length).toBeLessThanOrEqual(10);
    for (const [i, q] of SME_QUESTIONS.entries()) expect(md).toContain(`${i + 1}. ${q}`);
  });

  it("exports the inventory as CSV with one row per entry and quoted commas", () => {
    const lines = smePackCsv().trim().split("\n");
    expect(lines[0]).toBe("id,level,name,owner_role,scope,refresh_cadence,backs,why_needed,connection_proposal,production_analog_proposal,public_basis,records,authority_categories");
    expect(lines).toHaveLength(inventory.length + 1);
    expect(lines.slice(1).every((l) => /^INV-[A-Z-]+,(enterprise|property|governance),/.test(l))).toBe(true);
  });

  it("provides full record breakdowns and inspectable records for every inventory entry", () => {
    const counts = inventoryRecordCounts();
    const breakdowns = inventoryBreakdowns();
    expect(breakdowns.size).toBe(inventory.length);
    for (const e of inventory) {
      const b = breakdowns.get(e.id)!;
      expect(b.totalRecords, e.id).toBe(counts.get(e.id));
      expect(b.records, e.id).toHaveLength(b.totalRecords);
      expect(b.publicCount + b.sampleCount, e.id).toBe(b.totalRecords);
      for (const r of b.records) {
        expect(r.provenanceDetail.length, `${e.id}:${r.id}`).toBeGreaterThan(10);
      }
    }
    expect(breakdowns.get("INV-OPTINS")?.optedInCount).toBeGreaterThan(0);
    expect(breakdowns.get("INV-OPTINS")?.declinedCount).toBeGreaterThan(0);
    expect(breakdowns.get("INV-LEGAL")?.publicCount).toBeGreaterThan(0);
  });

  it("computes the hotel portfolio matrix and interactive governance traces across operating models", () => {
    const rows = portfolioMatrix();
    expect(rows.length).toBeGreaterThanOrEqual(4);
    const managed = rows.find((r) => r.operatingModel === "managed")!;
    const franchised = rows.find((r) => r.operatingModel === "franchised")!;
    expect(managed.routedOwners.ratesFees).not.toBe(franchised.routedOwners.ratesFees);

    const traceManaged = simulateGovernanceTrace("rates_fees", managed.id, "gap");
    const traceFranchised = simulateGovernanceTrace("rates_fees", franchised.id, "gap");
    expect(traceManaged.verdict).toBe("CLARIFY");
    expect(traceFranchised.verdict).toBe("CLARIFY");
    expect(traceManaged.ownerRole).toBe(managed.routedOwners.ratesFees);
    expect(traceFranchised.ownerRole).toBe(franchised.routedOwners.ratesFees);
    expect(traceFranchised.ownerSplitsByModel).toBe(true);

    const traceLegal = simulateGovernanceTrace("legal", managed.id, "contradiction");
    expect(traceLegal.checkedFirst).toBe(true);
    expect(traceManaged.checkedFirst).toBe(false);
    expect(traceLegal.verdict).toBe("ESCALATE");

    for (const q of SME_AGENDA) {
      expect(q.inventoryIds.length).toBeGreaterThan(0);
      expect(q.whyItMatters.length).toBeGreaterThan(20);
    }
  });
});

describe("owner SLA and auto-escalation (F10)", () => {
  const at = (iso: string) => Date.parse(iso);

  it("counts business hours Monday–Friday only", () => {
    expect(new Date(addBusinessHours(at("2026-10-21T10:00:00Z"), 24)).toISOString()).toBe("2026-10-22T10:00:00.000Z"); // Wed → Thu
    expect(new Date(addBusinessHours(at("2026-10-23T10:00:00Z"), 24)).toISOString()).toBe("2026-10-26T10:00:00.000Z"); // Fri → Mon
    expect(new Date(addBusinessHours(at("2026-10-24T15:00:00Z"), 24)).toISOString()).toBe("2026-10-27T00:00:00.000Z"); // Sat → Tue 00:00
  });

  const ticket = (over: Partial<Ticket>): Ticket => ({
    id: "CLR-1",
    kind: "clarification",
    status: "open",
    createdAt: "2026-10-21T10:00:00Z",
    dueAt: "2026-10-22T10:00:00Z",
    ownerId: "own-revenue-fr",
    claimText: "$149 per night",
    claimType: "rate",
    result: "CLARIFY",
    reasonCode: "NOT_YET_VALID",
    explanation: "",
    sourceIds: [],
    campaign: cyNov,
    requestNote: "",
    requestedBy: "Reviewer",
    ...over,
  });

  it("reports time left and breaches", () => {
    expect(slaStatus(ticket({}), at("2026-10-21T22:00:00Z"))).toMatchObject({ breached: false, remainingMs: 12 * 3_600_000 });
    expect(slaStatus(ticket({}), at("2026-10-22T11:00:00Z"))?.breached).toBe(true);
    expect(slaStatus(ticket({ dueAt: undefined }), at("2026-10-22T11:00:00Z"))).toBeNull();
  });

  it("auto-escalates only open tickets past their SLA, once, to the owner's escalation role", () => {
    const state = { tickets: [ticket({}), ticket({ id: "CLR-2", status: "resolved" }), ticket({ id: "CLR-3", dueAt: "2026-10-30T10:00:00Z" })] };
    const first = autoEscalate(state, at("2026-10-22T11:00:00Z"), owners);
    expect(first.map((t) => t.id)).toEqual(["CLR-1"]);
    expect(state.tickets[0].escalation?.to).toBe(owners.find((o) => o.id === "own-revenue-fr")!.escalatesTo);
    expect(autoEscalate(state, at("2026-10-23T11:00:00Z"), owners)).toEqual([]);
  });
});

describe("brand fidelity (F2) — two gates and a score", () => {
  const pass = { result: "PASS" as const, reasonCode: "VERIFIED" as const, authority: { category: "rates_fees", label: "", authorityLabel: "" } };

  it("is on brand only when both gates pass and voice clears the floor", () => {
    expect(brandFidelity([pass, pass], 4.2).onBrand).toBe(true);
    expect(brandFidelity([pass], 2.4)).toMatchObject({ onBrand: false, factual: { ok: true }, compliance: { ok: true }, voice: { ok: false } });
  });

  it("names the floor with one decimal when only the voice score falls short", () => {
    expect(brandFidelity([pass], VOICE_FLOOR - 0.5).summary).toBe(`Facts and compliance pass, but the voice score (${VOICE_FLOOR - 0.5}/5) is below the ${VOICE_FLOOR.toFixed(1)}/5 floor.`);
    expect(brandFidelity([pass], VOICE_FLOOR).onBrand).toBe(true);
  });

  it("an unverified claim or a compliance issue fails the gate however good the voice score", () => {
    const unverified = { ...pass, result: "CLARIFY" as const, reasonCode: "NO_SOURCE" as const };
    const legal = { ...pass, result: "ESCALATE" as const, reasonCode: "LEGAL_RULE" as const, authority: { category: "legal", label: "", authorityLabel: "" } };
    const brandTerm = { ...pass, result: "ESCALATE" as const, reasonCode: "CONTRADICTS_SOURCE" as const, authority: { category: "brand", label: "", authorityLabel: "" } };
    expect(brandFidelity([pass, unverified], 5)).toMatchObject({ onBrand: false, factual: { ok: false, unverified: 1 }, compliance: { ok: true } });
    expect(brandFidelity([legal, brandTerm], 5)).toMatchObject({ onBrand: false, factual: { ok: true }, compliance: { ok: false, issues: 2 } });
  });
});
