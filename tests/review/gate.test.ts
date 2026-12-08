import { describe, expect, it } from "vitest";
import { approvalGate, MIN_JUSTIFICATION, NON_OVERRIDABLE_REASONS, nonOverridable, resultsLock } from "@/lib/review/gate";
import { DECISION_TABLE } from "@/lib/verify/decision-table";

/** Audit item 9 (approval gate). */
describe("approval gate", () => {
  const pass = { result: "PASS" as const };
  const clarify = { result: "CLARIFY" as const };
  const escalate = { result: "ESCALATE" as const };

  it("approves when every claim passes, with no override recorded", () => {
    expect(approvalGate([pass, pass], null)).toEqual({ ok: true, unresolved: 0, override: null });
    expect(approvalGate([pass], "a justification that is long enough")).toEqual({ ok: true, unresolved: 0, override: null });
  });

  it("blocks while any CLARIFY or ESCALATE is unresolved", () => {
    expect(approvalGate([pass, clarify], null)).toMatchObject({ ok: false, unresolved: 1 });
    expect(approvalGate([escalate], "")).toMatchObject({ ok: false, unresolved: 1 });
  });

  it("blocks a justification shorter than the minimum (whitespace does not count)", () => {
    expect(approvalGate([clarify], "x".repeat(MIN_JUSTIFICATION - 1))).toMatchObject({ ok: false });
    expect(approvalGate([clarify], `   ${"x".repeat(MIN_JUSTIFICATION - 1)}    `)).toMatchObject({ ok: false });
  });

  it("allows an override with a written justification, which is returned for the audit log", () => {
    const text = "Legal confirmed by phone; ticket ESC-123 attached.";
    expect(approvalGate([clarify, escalate], `  ${text} `)).toEqual({ ok: true, unresolved: 2, override: text });
  });

  it("override policy: a legal-rule claim or a missing legally required element can't be overridden", () => {
    const justification = "Legal confirmed by phone; ticket ESC-123 attached.";
    expect([...NON_OVERRIDABLE_REASONS].sort()).toEqual(DECISION_TABLE.filter((r) => r.group === "legal").map((r) => r.reasonCode).sort());
    expect([...NON_OVERRIDABLE_REASONS].sort()).toEqual(["FEE_DISCLOSURE", "LEGAL_RULE"]);
    for (const reasonCode of ["LEGAL_RULE", "FEE_DISCLOSURE"] as const) {
      const gate = approvalGate([pass, { result: "ESCALATE", reasonCode }], justification);
      expect(gate).toMatchObject({ ok: false, unresolved: 1 });
      expect(!gate.ok && gate.error).toMatch(/can't be overridden/);
    }
    const optOut = approvalGate([pass], justification, [{ status: "fail", basis: "legal" }]);
    expect(!optOut.ok && optOut.error).toMatch(/legally required email element/);
    // Brand-standard elements, information gaps and conflicts stay overridable (logged).
    expect(approvalGate([pass], justification, [{ status: "fail", basis: "brand" }])).toMatchObject({ ok: true, override: justification });
    expect(approvalGate([{ result: "CLARIFY", reasonCode: "NOT_YET_VALID" }, { result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" }], justification)).toMatchObject({ ok: true, unresolved: 2 });
    // A legal item blocks even alongside overridable ones.
    expect(approvalGate([clarify, { result: "ESCALATE", reasonCode: "LEGAL_RULE" }], justification)).toMatchObject({ ok: false });
    expect(nonOverridable([{ result: "PASS", reasonCode: "VERIFIED" }, { result: "ESCALATE", reasonCode: "LEGAL_RULE" }], [{ status: "fail", basis: "legal" }, { status: "pass", basis: "legal" }])).toEqual({ claims: 1, elements: 1 });
  });

  it("the results lock approves only the results the reviewer saw", () => {
    expect(resultsLock({ checked: "abc", current: "abc" })).toEqual({ ok: true });
    expect(resultsLock({ checked: "abc", current: "abd" })).toMatchObject({ ok: false, error: expect.stringMatching(/results changed/) });
    expect(resultsLock({ checked: undefined, current: "abc" })).toMatchObject({ ok: false, error: expect.stringMatching(/Re-check/) });
  });
});
