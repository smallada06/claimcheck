import { describe, expect, it } from "vitest";
import { catchRateStatus, committedTargets, type TargetInputs } from "@/lib/eval/targets";
import { corpusReports } from "@/lib/eval/load";
import { readFileSync } from "node:fs";

const base: TargetInputs = {
  blind: { name: "Blind Holdout R", rules: { caught: 43, planted: 51 }, model: { caught: 46, planted: 51 } },
  provenance: { complete: 3674, total: 3674, sets: 18 },
  voiceProxy: { floor: 4, n: 257, ownPass: 237, otherPass: 122 },
};
const row = (i: TargetInputs, id: string) => committedTargets(i).find((r) => r.id === id)!;

describe("committed targets scorecard", () => {
  it("lists the five targets of the evaluation plan in order", () => {
    expect(committedTargets(base).map((r) => r.id)).toEqual(["catch_rate", "provenance", "brand_tell", "review_time", "usefulness"]);
  });

  it("a catch rate whose interval straddles 85% is not shown to be met, in either mode", () => {
    const r = row(base, "catch_rate");
    expect(r.status).toBe("not_shown");
    expect(r.result).toBe("84.3% rules only · 90.2% with the local model");
    expect(r.note).toMatch(/43\/51 rules only \(95% CI 72\.0–91\.8%\)/);
    expect(r.note).toMatch(/intervals span the target/);
  });

  it("is met only when an interval clears the target, and below only when every interval is under it", () => {
    expect(row({ ...base, blind: { name: "X", rules: { caught: 51, planted: 51 } } }, "catch_rate").status).toBe("met");
    expect(row({ ...base, blind: { name: "X", rules: { caught: 20, planted: 51 }, model: { caught: 30, planted: 51 } } }, "catch_rate").status).toBe("below");
    expect(row({ ...base, blind: undefined }, "catch_rate").status).toBe("not_measured");
  });

  it("provenance is met only at 100%", () => {
    expect(row(base, "provenance")).toMatchObject({ status: "met", result: "100%" });
    expect(row({ ...base, provenance: { complete: 99, total: 100, sets: 1 } }, "provenance").status).toBe("below");
  });

  it("the three measures that need people are out of scope, and the voice proxy is labelled as one", () => {
    for (const id of ["brand_tell", "review_time", "usefulness"]) {
      expect(row(base, id), id).toMatchObject({ status: "out_of_scope", result: "Out of scope" });
      expect(row(base, id).note, id).toMatch(/human reviewer study was out of scope/);
    }
    expect(row(base, "brand_tell").note).toMatch(/Machine proxy only: at the 4\.0 voice floor, 237 of 257/);
    expect(row(base, "brand_tell")).toMatchObject({ href: "/brand#voice-floor", linkLabel: "Voice proxy" });
    expect(row(base, "review_time").note).toMatch(/not a measurement/);
  });

  it("judges a catch rate by its 95% interval, never by the point estimate alone", () => {
    // Blind Holdout R: 46/51 is 90.2%, above 85%, but its interval (79.0–95.7%) spans the target.
    expect(catchRateStatus(46, 51)).toBe("not_shown");
    // 43/51 is 84.3%, below 85%, but its interval (72.0–91.8%) also spans the target.
    expect(catchRateStatus(43, 51)).toBe("not_shown");
    expect(catchRateStatus(47, 47)).toBe("met");
    expect(catchRateStatus(15, 15)).toBe("not_shown");
    expect(catchRateStatus(20, 51)).toBe("below");
  });

  it("the committed results give 100% provenance over every scored set", () => {
    const file = JSON.parse(readFileSync("eval-results/latest.json", "utf8"));
    const reports = corpusReports(file);
    const complete = reports.reduce((n, r) => n + r.metrics.provenanceComplete, 0);
    const total = reports.reduce((n, r) => n + r.metrics.verdictsTotal, 0);
    expect(total).toBeGreaterThan(3000);
    expect(row({ ...base, provenance: { complete, total, sets: reports.length } }, "provenance").status).toBe("met");
  });
});
