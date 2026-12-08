import { describe, expect, it } from "vitest";
import { DECISION_TABLE, decide, NO_FLAGS, type DecisionFlags } from "@/lib/verify/decision-table";

const only = (flag: keyof DecisionFlags): DecisionFlags => ({ ...NO_FLAGS, [flag]: true });

describe("decision table — every row", () => {
  const expected: Array<[keyof DecisionFlags, string, string, number]> = [
    ["legalRule", "ESCALATE", "LEGAL_RULE", 1],
    ["feeDisclosure", "ESCALATE", "FEE_DISCLOSURE", 2],
    ["unapprovedLink", "ESCALATE", "UNAPPROVED_LINK", 3],
    ["sourceConflict", "ESCALATE", "SOURCE_CONFLICT", 4],
    ["exceptionActive", "ESCALATE", "EXCEPTION_ACTIVE", 5],
    ["audienceNotEligible", "ESCALATE", "AUDIENCE_NOT_ELIGIBLE", 6],
    ["contradictsSource", "ESCALATE", "CONTRADICTS_SOURCE", 7],
    ["expired", "CLARIFY", "EXPIRED", 8],
    ["notYetValid", "CLARIFY", "NOT_YET_VALID", 9],
    ["notParticipating", "CLARIFY", "NOT_PARTICIPATING", 10],
    ["outOfScope", "CLARIFY", "OUT_OF_SCOPE", 11],
    ["partialCoverage", "CLARIFY", "PARTIAL_COVERAGE", 12],
    ["staleSource", "CLARIFY", "STALE_SOURCE", 13],
    ["linkNotRegistered", "CLARIFY", "LINK_NOT_REGISTERED", 14],
    ["unresolvedPlaceholder", "CLARIFY", "UNRESOLVED_PLACEHOLDER", 15],
    ["noSource", "CLARIFY", "NO_SOURCE", 16],
    ["verified", "PASS", "VERIFIED", 17],
  ];
  it.each(expected)("row for %s → %s / %s", (flag, result, reason, rule) => {
    expect(decide(only(flag))).toEqual({ result, reasonCode: reason, rule });
  });

  it("has exactly 17 rows in the specified order, one per flag", () => {
    expect(DECISION_TABLE.map((r) => r.rule)).toEqual(expected.map((e) => e[3]));
    expect(DECISION_TABLE.map((r) => r.flag)).toEqual(expected.map((e) => e[0]));
    expect(Object.keys(NO_FLAGS).sort()).toEqual(DECISION_TABLE.map((r) => r.flag).sort());
  });

  it("groups: legal rows first, then conflicts and contradictions (ESCALATE), then information gaps (CLARIFY), then PASS", () => {
    const groups = DECISION_TABLE.map((r) => r.group);
    expect(groups).toEqual([...groups].sort((a, b) => ["legal", "conflict", "gap", "pass"].indexOf(a) - ["legal", "conflict", "gap", "pass"].indexOf(b)));
    for (const r of DECISION_TABLE) {
      if (r.group === "legal" || r.group === "conflict") expect(r.result, r.reasonCode).toBe("ESCALATE");
      if (r.group === "gap") expect(r.result, r.reasonCode).toBe("CLARIFY");
    }
  });
});

describe("decision table — first match wins", () => {
  it("each row beats every later row", () => {
    const flags = DECISION_TABLE.map((r) => r.flag);
    for (let i = 0; i < flags.length; i++) {
      for (let j = i + 1; j < flags.length; j++) {
        const d = decide({ ...NO_FLAGS, [flags[i]]: true, [flags[j]]: true });
        expect(d.rule, `${flags[i]} vs ${flags[j]}`).toBe(i + 1);
      }
    }
  });

  it("legal rules override everything else (F11): every other flag set at once still gives LEGAL_RULE", () => {
    const all = Object.fromEntries(Object.keys(NO_FLAGS).map((k) => [k, true])) as unknown as DecisionFlags;
    expect(decide(all).reasonCode).toBe("LEGAL_RULE");
    expect(decide({ ...all, legalRule: false }).reasonCode).toBe("FEE_DISCLOSURE");
  });

  it("legal rule escalates even when the value is verified", () => {
    expect(decide({ ...NO_FLAGS, legalRule: true, verified: true }).reasonCode).toBe("LEGAL_RULE");
  });

  it("fee disclosure escalates even when the price matches the approved rate", () => {
    expect(decide({ ...NO_FLAGS, feeDisclosure: true, verified: true }).reasonCode).toBe("FEE_DISCLOSURE");
  });

  it("a conflict escalates even if one of the sources matches", () => {
    expect(decide({ ...NO_FLAGS, sourceConflict: true, verified: true }).result).toBe("ESCALATE");
  });

  it("an active exception escalates even though the enterprise entitlement matches", () => {
    expect(decide({ ...NO_FLAGS, exceptionActive: true, verified: true })).toMatchObject({ result: "ESCALATE", reasonCode: "EXCEPTION_ACTIVE" });
  });

  it("an ineligible audience escalates even though the benefit itself is verified (E10)", () => {
    expect(decide({ ...NO_FLAGS, audienceNotEligible: true, verified: true })).toMatchObject({ result: "ESCALATE", reasonCode: "AUDIENCE_NOT_ELIGIBLE" });
  });

  it("an active exception outranks audience eligibility, which outranks a contradiction (E10)", () => {
    expect(decide({ ...NO_FLAGS, exceptionActive: true, audienceNotEligible: true }).reasonCode).toBe("EXCEPTION_ACTIVE");
    expect(decide({ ...NO_FLAGS, audienceNotEligible: true, contradictsSource: true }).reasonCode).toBe("AUDIENCE_NOT_ELIGIBLE");
  });

  it("not participating is a CLARIFY that outranks a generic out-of-scope", () => {
    expect(decide({ ...NO_FLAGS, notParticipating: true, outOfScope: true }).reasonCode).toBe("NOT_PARTICIPATING");
  });

  it("a stale source is a CLARIFY that a partial coverage outranks and that outranks PASS (E12)", () => {
    expect(decide({ ...NO_FLAGS, staleSource: true, verified: true })).toMatchObject({ result: "CLARIFY", reasonCode: "STALE_SOURCE" });
    expect(decide({ ...NO_FLAGS, partialCoverage: true, staleSource: true }).reasonCode).toBe("PARTIAL_COVERAGE");
  });

  it("expired outranks out-of-scope (a source that is both)", () => {
    expect(decide({ ...NO_FLAGS, expired: true, outOfScope: true }).reasonCode).toBe("EXPIRED");
  });

  it("no flags at all → CLARIFY / NO_SOURCE (never PASS by default)", () => {
    expect(decide(NO_FLAGS)).toEqual({ result: "CLARIFY", reasonCode: "NO_SOURCE", rule: 16 });
  });

  it("is a pure function (same input, same output, input untouched)", () => {
    const f = { ...NO_FLAGS, partialCoverage: true };
    const copy = { ...f };
    expect(decide(f)).toEqual(decide(f));
    expect(f).toEqual(copy);
  });
});
