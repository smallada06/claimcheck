import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { generateDraft, RISKS, type RiskKind } from "@/lib/generate/template";
import { checkEmail } from "@/lib/pipeline";
import { applyFix } from "@/lib/review/apply-fix";
import { applyScenarioEdit } from "@/lib/review/staleness";
import { loadCorpus } from "@/lib/eval/corpus";

const byId = (id: string) => scenarios.find((s) => s.id === id)!;
const results = (id: string, registry = staticRegistry) => {
  const s = byId(id);
  const r = checkEmail(s.draft, s.campaign, registry);
  return r.claims.map((c, i) => ({ claim: c, verdict: r.verdicts[i] }));
};

describe("demo scenarios", () => {
  it("keeps exactly the four scripted scenes first and groups the remaining checks", () => {
    const demoIds = ["w-upgrade-wrong-audience", "w-destination-fee", "cy-december-rates", "w-edit-after-check"];
    expect(scenarios.slice(0, 4).map((s) => s.id)).toEqual(demoIds);
    expect(scenarios.filter((s) => (s.group ?? "core") === "core").map((s) => s.id)).toEqual(demoIds);
    expect(scenarios.filter((s) => s.group === "more")).toHaveLength(10);
    expect(scenarios.filter((s) => s.group === "edge")).toHaveLength(5);
  });

  it("validate against the schemas", () => {
    for (const s of scenarios) {
      expect(() => Campaign.parse(s.campaign)).not.toThrow();
      expect(() => EmailDraft.parse(s.draft)).not.toThrow();
    }
  });

  it("W holiday weekend — every claim passes", () => {
    const r = results("w-holiday-clean");
    expect(r.length).toBeGreaterThan(6);
    expect(r.filter((x) => x.verdict.result !== "PASS").map((x) => x.claim.text)).toEqual([]);
  });

  it("Courtyard December — the $149 claims are CLARIFY/NOT_YET_VALID, then PASS once the owner approves the draft rate", () => {
    const r = results("cy-december-rates");
    const flagged = r.filter((x) => x.verdict.result !== "PASS");
    expect(flagged.map((x) => [x.claim.text, x.verdict.reasonCode])).toEqual([
      ["$149 per night", "NOT_YET_VALID"],
      ["$149 per night", "NOT_YET_VALID"],
    ]);
    const approved = {
      ...staticRegistry,
      sources: staticRegistry.sources.map((s) => (s.id === "SRC-RATE-CYR-KING-2612" ? { ...s, status: "approved" as const } : s)),
    };
    expect(results("cy-december-rates", approved).every((x) => x.verdict.result === "PASS")).toBe(true);
  });

  it("W destination fee — ESCALATE, and applying the suggested fix makes the whole email pass", () => {
    const s = byId("w-destination-fee");
    const r = checkEmail(s.draft, s.campaign);
    const i = r.claims.findIndex((c) => c.part === "body" && c.text.startsWith("$289"));
    expect(r.verdicts[i]).toMatchObject({ result: "ESCALATE", reasonCode: "FEE_DISCLOSURE" });
    const fixed = applyFix(s.draft, r.claims[i], r.verdicts[i].fix);
    const after = checkEmail(fixed, s.campaign);
    expect(after.verdicts.filter((v) => v.result !== "PASS")).toEqual([]);
  });

  it("W pool party — cabana is NO_SOURCE and free valet contradicts the fact sheet", () => {
    const flagged = results("w-pool-party").filter((x) => x.verdict.result !== "PASS");
    expect(flagged.map((x) => [x.verdict.result, x.verdict.reasonCode])).toEqual([
      ["CLARIFY", "NO_SOURCE"],
      ["ESCALATE", "CONTRADICTS_SOURCE"],
    ]);
  });

  it("EU guarantee — only the guarantee escalates, on the legal rule", () => {
    const flagged = results("eu-guarantee").filter((x) => x.verdict.result !== "PASS");
    expect(flagged.map((x) => [x.claim.text, x.verdict.reasonCode])).toEqual([["lowest price guaranteed", "LEGAL_RULE"]]);
  });
});

describe("template generator", () => {
  const campaigns = [...scenarios.map((s) => s.campaign), ...loadCorpus("main").map((x) => x.email.campaign)];

  it("never produces a non-PASS claim other than a [NEEDS SOURCE] placeholder when no error is injected (approved, in-scope values only)", () => {
    for (const c of campaigns) {
      const g = generateDraft(c);
      const r = checkEmail(g.draft, c);
      const bad = r.verdicts
        .map((v, i) => `${r.claims[i].text} → ${v.reasonCode}`)
        .filter((_, i) => r.verdicts[i].result !== "PASS" && r.verdicts[i].reasonCode !== "UNRESOLVED_PLACEHOLDER");
      expect(bad, `${c.propertyId} ${c.sendDate}`).toEqual([]);
    }
  });

  it("a brief naming an offer that can't be published on the send date gets a placeholder, never the bare offer name", () => {
    const s = byId("w-black-friday-early");
    const g = generateDraft(s.campaign);
    expect(g.draft.body).toContain("[NEEDS SOURCE: Black Friday Flash Sale terms valid for these dates]");
    const r = checkEmail(g.draft, s.campaign);
    const flagged = r.verdicts.filter((v) => v.result !== "PASS");
    expect(flagged.length).toBeGreaterThan(0);
    expect(flagged.every((v) => v.reasonCode === "UNRESOLVED_PLACEHOLDER")).toBe(true);
  });

  it("injected errors are caught by the independent verifier", () => {
    for (const c of campaigns.slice(0, 5)) {
      for (const risk of Object.keys(RISKS) as RiskKind[]) {
        if (risk === "missing_fee" && c.propertyId !== "w-riverton") continue; // no mandatory fee to omit
        const g = generateDraft(c, { risk });
        const r = checkEmail(g.draft, c);
        expect(r.verdicts.some((v) => v.result !== "PASS"), `${risk} @ ${c.propertyId}`).toBe(true);
      }
    }
  });
});

describe("registry-expansion demo scenarios", () => {
  const flaggedIn = (id: string) => {
    const s = byId(id);
    const r = checkEmail(s.draft, s.campaign);
    return { s, r, flagged: r.claims.map((c, i) => ({ c, v: r.verdicts[i] })).filter((x) => x.v.result !== "PASS") };
  };

  it("Courtyard Airport Park, Sleep & Fly — every claim and every email-level check passes", () => {
    const { r, flagged } = flaggedIn("cy-airport-park-fly");
    expect(r.claims.length).toBeGreaterThan(8);
    expect(flagged.map((x) => `${x.c.text} → ${x.v.reasonCode}`)).toEqual([]);
    expect(r.emailChecks.every((c) => c.status === "pass")).toBe(true);
  });

  it("retired program name — ESCALATE on the brand rule; the suggested fix makes everything pass", () => {
    const { s, flagged } = flaggedIn("cy-retired-name");
    expect(flagged.map((x) => [x.c.text, x.v.reasonCode, x.v.ownerId])).toEqual([["Marriott Rewards", "CONTRADICTS_SOURCE", "own-brand"]]);
    const fixed = applyFix(s.draft, flagged[0].c, flagged[0].v.fix);
    expect(checkEmail(fixed, s.campaign).verdicts.filter((v) => v.result !== "PASS")).toEqual([]);
  });

  it("green claims — the substantiated wording passes, the generic one escalates on the legal rule", () => {
    const { r, flagged } = flaggedIn("w-green-claims");
    expect(flagged.map((x) => [x.c.text, x.v.reasonCode])).toEqual([["eco-friendly", "LEGAL_RULE"]]);
    const renewable = r.claims.findIndex((c) => c.text.includes("renewable"));
    expect(r.verdicts[renewable].result).toBe("PASS");
  });

  it("missing opt-out — claims pass, the CAN-SPAM check fails until the scripted edit adds the line", () => {
    const { s, r, flagged } = flaggedIn("cy-missing-optout");
    expect(flagged).toEqual([]);
    expect(r.emailChecks.filter((c) => c.status === "fail").map((c) => [c.id, c.basis])).toEqual([["unsubscribe", "legal"]]);
    const after = checkEmail(applyScenarioEdit(s.draft, s.edit!), s.campaign);
    expect(after.emailChecks.every((c) => c.status === "pass")).toBe(true);
    expect(after.verdicts.filter((v) => v.result !== "PASS")).toEqual([]);
  });
});

describe("sponsor-feedback demo scenarios", () => {
  it("W pool party: the Platinum breakfast is replaced by the exception → ESCALATE; applying the approved substitute makes everything pass", () => {
    const s = byId("w-pool-exception");
    const r = checkEmail(s.draft, s.campaign);
    const flagged = r.claims.map((c, i) => ({ c, v: r.verdicts[i] })).filter((x) => x.v.result !== "PASS");
    expect(flagged.map((x) => x.v.reasonCode)).toEqual(["EXCEPTION_ACTIVE"]);
    const fixed = applyFix(s.draft, flagged[0].c, flagged[0].v.fix);
    expect(checkEmail(fixed, s.campaign).verdicts.filter((v) => v.result !== "PASS")).toEqual([]);
  });

  it("Courtyard double points: the hotel didn't opt in → CLARIFY / NOT_PARTICIPATING; removing the sentence makes everything pass", () => {
    const s = byId("cy-double-points-optout");
    const r = checkEmail(s.draft, s.campaign);
    const flagged = r.claims.map((c, i) => ({ c, v: r.verdicts[i] })).filter((x) => x.v.result !== "PASS");
    expect(flagged.length).toBeGreaterThan(0);
    for (const x of flagged) expect([x.v.result, x.v.reasonCode, x.v.ownerId]).toEqual(["CLARIFY", "NOT_PARTICIPATING", "own-marketing-fr"]);
    const fixed = applyFix(s.draft, flagged[0].c, flagged[0].v.fix);
    expect(checkEmail(fixed, s.campaign).verdicts.filter((v) => v.result !== "PASS")).toEqual([]);
  });

  it("Edit after check: passes, then the marketer's 'free valet' line escalates on re-check", () => {
    const s = byId("w-edit-after-check");
    expect(checkEmail(s.draft, s.campaign).verdicts.filter((v) => v.result !== "PASS")).toEqual([]);
    const edited = applyScenarioEdit(s.draft, s.edit!);
    const after = checkEmail(edited, s.campaign);
    const flagged = after.claims.map((c, i) => ({ c, v: after.verdicts[i] })).filter((x) => x.v.result !== "PASS");
    expect(flagged.map((x) => [x.v.result, x.v.reasonCode])).toEqual([["ESCALATE", "CONTRADICTS_SOURCE"]]);
    expect(flagged[0].c.text.toLowerCase()).toContain("valet");
  });
});
