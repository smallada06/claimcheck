import { describe, expect, it } from "vitest";
import { MEMBER_TIERS } from "@/data/lexicon";
import { remediationFor, remediationPolicy } from "@/data/remediation";
import { scenarios } from "@/data/scenarios";
import { staticRegistry, type Registry } from "@/lib/domain/registry";
import type { Source } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";
import { buildAuditRecord } from "@/lib/review/audit";
import { driftReport, impactOf } from "@/lib/review/drift";
import { recallCsv, recallRows, RECALL_HEADER } from "@/lib/review/recall";
import { MAGNITUDE_BUMP_ONE, MAGNITUDE_BUMP_TWO, numericPromise, RECALL_SEVERITIES, recallSeverity } from "@/lib/review/severity";
import { STAY_TIMINGS, stayTiming } from "@/lib/review/timing";

const base = { result: "ESCALATE" as const, reasonCode: "CONTRADICTS_SOURCE" as const };

describe("recall severity", () => {
  it("orders reason code and verdict risk without changing verdicts", () => {
    expect(recallSeverity({ result: "CLARIFY", reasonCode: "NO_SOURCE" })).toBe("low");
    expect(recallSeverity({ result: "CLARIFY", reasonCode: "STALE_SOURCE" })).toBe("low");
    expect(recallSeverity({ result: "ESCALATE", reasonCode: "EXPIRED" })).toBe("medium");
    for (const reasonCode of ["LEGAL_RULE", "CONTRADICTS_SOURCE", "AUDIENCE_NOT_ELIGIBLE"] as const) {
      expect(recallSeverity({ result: "ESCALATE", reasonCode })).toBe("high");
    }
  });

  it("raises at the named magnitude thresholds on both sides and caps at critical", () => {
    const approvedValue = 100;
    expect(recallSeverity({ ...base, approvedValue, newValue: approvedValue * (1 + MAGNITUDE_BUMP_ONE) - 0.001 })).toBe("high");
    expect(recallSeverity({ ...base, approvedValue, newValue: approvedValue * (1 + MAGNITUDE_BUMP_ONE) })).toBe("critical");
    expect(recallSeverity({ ...base, approvedValue, newValue: approvedValue * (1 - MAGNITUDE_BUMP_ONE) })).toBe("critical");
    expect(recallSeverity({ result: "ESCALATE", reasonCode: "EXPIRED", approvedValue, newValue: approvedValue * (1 + MAGNITUDE_BUMP_TWO) })).toBe("critical");
    expect(recallSeverity({ result: "ESCALATE", reasonCode: "EXPIRED", approvedValue, newValue: approvedValue * (1 - MAGNITUDE_BUMP_TWO) })).toBe("critical");
    expect(recallSeverity({ ...base, approvedValue: 0, newValue: 100 })).toBe("high");
  });

  it("bumps top-tier audiences once, with a critical cap", () => {
    expect(recallSeverity({ ...base, audienceSegment: { kind: "min_tier", minTier: "Gold" } })).toBe("high");
    expect(recallSeverity({ ...base, audienceSegment: { kind: "min_tier", minTier: "Platinum" } })).toBe("critical");
    expect(recallSeverity({ ...base, audienceSegment: { kind: "min_tier", minTier: "Ambassador" }, approvedValue: 100, newValue: 200 })).toBe("critical");
  });
});

describe("sample remediation matrix and stay timing", () => {
  it("covers every severity, member tier and stay timing exactly once", () => {
    expect(remediationPolicy.policyKind).toBe("SAMPLE");
    expect(remediationPolicy.disclaimer).toContain("not Marriott policy");
    const keys = remediationPolicy.matrix.map((x) => `${x.severity}/${x.tier}/${x.timing}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length).toBe(RECALL_SEVERITIES.length * MEMBER_TIERS.length * STAY_TIMINGS.length);
    for (const severity of RECALL_SEVERITIES) for (const tier of MEMBER_TIERS) for (const timing of STAY_TIMINGS) {
      expect(keys.filter((key) => key === `${severity}/${tier}/${timing}`)).toHaveLength(1);
      expect(remediationFor(severity, tier, timing).recommendedResponse).toContain("apology");
    }
  });

  it("uses inclusive stay endpoints", () => {
    const stay = { start: "2026-11-10", end: "2026-11-12" };
    expect(stayTiming(stay, "2026-11-09")).toBe("before_stay");
    expect(stayTiming(stay, stay.start)).toBe("during_stay");
    expect(stayTiming(stay, stay.end)).toBe("during_stay");
    expect(stayTiming(stay, "2026-11-13")).toBe("after_stay");
  });
});

describe("recall export and impact preview", () => {
  const scenario = scenarios.find((s) => s.id === "w-holiday-clean")!;
  const checked = checkEmail(scenario.draft, scenario.campaign, staticRegistry);
  const audit = buildAuditRecord({
    id: "AUD-quoted", reviewer: "Reviewer", campaign: scenario.campaign, draft: scenario.draft,
    claims: checked.claims, verdicts: checked.verdicts, emailChecks: checked.emailChecks,
    overrideJustification: null, reviewDurationMs: 1000, mode: "mock", registry: staticRegistry,
  });
  const changed: Registry = { ...staticRegistry, sources: staticRegistry.sources.map((s) => s.id === "SRC-OFF-WRV-HOLIDAY" ? { ...s, status: "retired" as const } : s) };

  it("adds severity to each worsened impact claim", () => {
    const impact = impactOf([audit], staticRegistry, changed);
    expect(impact[0].changes.filter((c) => c.severity).length).toBe(impact[0].worse);
  });

  it("pairs numeric promises with same-kind registry values", () => {
    const claim = { value: { kind: "points", value: 1000 } } as Parameters<typeof numericPromise>[0];
    const source = { claimType: "loyalty_perk", value: { points: 1200 } } as Source;
    expect(numericPromise(claim, source)).toEqual({ approvedValue: 1000, newValue: 1200 });
  });

  it("exports one row per affected claim with a quoted CSV header and cells", () => {
    const quoted = { ...audit, id: 'AUD-"one",two', draft: { ...audit.draft, subject: `${audit.draft.subject}, "Special"` } };
    const rows = recallRows([quoted], changed, "2026-11-01");
    const csv = recallCsv([quoted], changed, "2026-11-01");
    expect(csv.split("\n")[0]).toBe(RECALL_HEADER.join(","));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows).toHaveLength(driftReport(quoted, changed).claims.filter((c) => c.change === "worse").length);
    expect(csv.split("\n").length - 2).toBe(rows.length);
    expect(csv).toContain('"AUD-""one"",two"');
    expect(csv).toContain('"Special"""');
    expect(rows.every((r) => r.severity && r.recommendedResponse && r.whoActs)).toBe(true);
  });
});
