import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { checkEmail } from "@/lib/pipeline";
import { decide, NO_FLAGS, type DecisionFlags } from "@/lib/verify/decision-table";
import { allCorpusItems } from "../helpers";

describe("decision trace on every verdict", () => {
  it("is consistent with the pure decision table for every claim in every corpus and scenario", () => {
    const emails = [...allCorpusItems().map((i) => ({ draft: i.email.email, campaign: i.email.campaign })), ...scenarios.map((s) => ({ draft: s.draft, campaign: s.campaign }))];
    let n = 0;
    for (const { draft, campaign } of emails) {
      for (const v of checkEmail(draft, campaign).verdicts) {
        expect(v.decision).toBeDefined();
        const flags: DecisionFlags = { ...NO_FLAGS };
        for (const f of v.decision!.flags) flags[f as keyof DecisionFlags] = true;
        const d = decide(flags);
        expect([d.rule, d.result, d.reasonCode]).toEqual([v.decision!.rule, v.result, v.reasonCode]);
        n += 1;
      }
    }
    expect(n).toBeGreaterThan(600);
  });

  it("shows when a lower row was outranked: a price that matches its source but lacks the all-in total", () => {
    const s = scenarios.find((x) => x.id === "w-destination-fee")!;
    const r = checkEmail(s.draft, s.campaign);
    const v = r.verdicts[r.claims.findIndex((c) => c.part === "body" && c.text.startsWith("$289"))];
    expect(v.decision).toEqual({ rule: 2, flags: ["feeDisclosure", "verified"] });
  });
});
