import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry, type Registry } from "@/lib/domain/registry";
import type { Claim, Source } from "@/lib/domain/schemas";
import { approvalStatus } from "@/lib/api/v1";
import { checkEmail } from "@/lib/pipeline";
import { buildAuditRecord } from "@/lib/review/audit";
import { canonicalJson, GENESIS, recordDigest, sealAudit, verifyChain } from "@/lib/review/chain";
import { driftReport, impactOf } from "@/lib/review/drift";
import { textHash } from "@/lib/review/hash";
import type { AuditRecord } from "@/lib/runtime/types";
import { sendIntent } from "../helpers";
import { addDays } from "@/lib/dates";
import { freshnessPolicy, isStaleOn } from "@/lib/temporal/staleness";

const byId = (id: string) => scenarios.find((s) => s.id === id)!;

function approve(id: string, registry: Registry = staticRegistry, overrideJustification: string | null = null): AuditRecord {
  const s = byId(id);
  const { claims, verdicts, emailChecks } = checkEmail(s.draft, s.campaign, registry);
  return buildAuditRecord({
    id: `AUD-${id}`,
    reviewer: "Test reviewer",
    campaign: s.campaign,
    draft: s.draft,
    claims,
    verdicts,
    emailChecks,
    overrideJustification,
    reviewDurationMs: 1000,
    mode: "mock",
    registry,
    textHash: textHash(s.draft),
  });
}

/** The static registry with one source edited (what a runtime override does). */
function withSource(id: string, edit: (s: Source) => Source): Registry {
  return { ...staticRegistry, sources: staticRegistry.sources.map((s) => (s.id === id ? edit(s) : s)) };
}

const HOLIDAY_OFFER = "SRC-OFF-WRV-HOLIDAY";

describe("audit chain (tamper evidence)", () => {
  it("canonical JSON sorts keys at every level and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { y: 1, x: 2 }], c: undefined } })).toBe('{"a":{"d":[2,{"x":2,"y":1}]},"b":1}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });

  function chainOf(ids: string[]): AuditRecord[] {
    const out: AuditRecord[] = []; // newest first, as stored
    for (const id of ids) out.unshift(sealAudit(approve(id), out[0]?.recordHash ?? GENESIS));
    return out;
  }

  it("sealed records verify, and the head is the newest record's hash", () => {
    const chain = chainOf(["w-holiday-clean", "cy-airport-park-fly", "w-edit-after-check"]);
    const check = verifyChain(chain);
    expect(check).toMatchObject({ ok: true, length: 3, legacy: 0, head: chain[0].recordHash });
    expect(chain.at(-1)!.prevHash).toBe(GENESIS);
  });

  it("editing any past record is detected at that record", () => {
    const chain = chainOf(["w-holiday-clean", "cy-airport-park-fly", "w-edit-after-check"]);
    const tampered = chain.map((a, i) => (i === 1 ? { ...a, reviewer: "Someone else" } : a));
    expect(verifyChain(tampered)).toMatchObject({ ok: false, brokenAt: { id: chain[1].id, reason: "content_changed" } });
    const textEdited = chain.map((a, i) => (i === 2 ? { ...a, draft: { ...a.draft, body: `${a.draft.body} Free valet!` } } : a));
    expect(verifyChain(textEdited).brokenAt?.id).toBe(chain[2].id);
  });

  it("deleting or reordering records breaks the link after the gap", () => {
    const chain = chainOf(["w-holiday-clean", "cy-airport-park-fly", "w-edit-after-check"]);
    expect(verifyChain([chain[0], chain[2]])).toMatchObject({ ok: false, brokenAt: { id: chain[0].id, reason: "link_broken" } });
    expect(verifyChain([chain[1], chain[0], chain[2]]).ok).toBe(false);
  });

  it("records written before sealing existed are counted as legacy, not as a break", () => {
    const legacy = approve("w-green-claims");
    const sealed = sealAudit(approve("w-holiday-clean"), GENESIS);
    expect(verifyChain([sealed, legacy])).toMatchObject({ ok: true, length: 1, legacy: 1 });
    expect(verifyChain([legacy, sealed])).toMatchObject({ ok: false, brokenAt: { reason: "unsealed_in_chain" } });
  });

  it("detects when all hashes were recomputed consistently by an attacker without the audit key", () => {
    const chain = chainOf(["w-holiday-clean", "cy-airport-park-fly", "w-edit-after-check"]);
    // Attacker modifies record 1 and recomputes recordHash down the entire chain
    const forgedOldestFirst = [...chain].reverse();
    forgedOldestFirst[1] = { ...forgedOldestFirst[1], reviewer: "Attacker without key" };
    // Recompute prevHash and recordHash for all links following the edit
    forgedOldestFirst[1].recordHash = recordDigest(forgedOldestFirst[1]);
    forgedOldestFirst[2].prevHash = forgedOldestFirst[1].recordHash;
    forgedOldestFirst[2].recordHash = recordDigest(forgedOldestFirst[2]);

    const forgedChain = [...forgedOldestFirst].reverse();
    const check = verifyChain(forgedChain);
    expect(check.ok).toBe(false);
    expect(check.brokenAt).toMatchObject({
      id: forgedOldestFirst[1].id,
      reason: "signature_mismatch",
    });
  });

  it("reports legacy records without recordMac as unkeyed (informational, not a failure)", () => {
    const chain = chainOf(["w-holiday-clean", "cy-airport-park-fly"]);
    // Strip recordMac from the older record
    const withUnkeyed = chain.map((rec, i) => {
      if (i === 1) {
        const { recordMac: _mac, ...rest } = rec;
        return rest as AuditRecord;
      }
      return rec;
    });
    const check = verifyChain(withUnkeyed);
    expect(check.ok).toBe(true);
    expect(check.length).toBe(2);
    expect(check.unkeyed).toBe(1);
    expect(check.brokenAt).toBeUndefined();
  });
});

describe("post-approval drift monitoring", () => {
  it("an approved email checked against an unchanged registry is current, with its text intact", () => {
    const audit = approve("w-holiday-clean");
    const d = driftReport(audit, staticRegistry);
    expect(d).toMatchObject({ status: "current", worse: 0, better: 0, textIntact: true, newClaims: [], sources: [] });
    expect(d.claims.every((c) => c.change === "same")).toBe(true);
    expect(d.sendWindow.window).not.toBeNull();
  });

  it("retiring a source the approval relied on drifts the email: its claims get worse, and the source change is described", () => {
    const audit = approve("w-holiday-clean");
    const d = driftReport(audit, withSource(HOLIDAY_OFFER, (s) => ({ ...s, status: "retired" })));
    expect(d.status).toBe("drifted");
    expect(d.worse).toBeGreaterThan(0);
    const worse = d.claims.filter((c) => c.change === "worse");
    expect(worse.some((c) => c.text === "Holiday Weekend Takeover")).toBe(true);
    for (const c of worse) expect(c.after?.result).not.toBe("PASS");
    expect(d.sources.find((s) => s.id === HOLIDAY_OFFER)).toMatchObject({ status: { before: "approved", after: "retired" }, changes: ["status approved → retired"] });
  });

  it("cutting a publish window short of the planned send date drifts it as expired", () => {
    const audit = approve("w-holiday-clean");
    const d = driftReport(audit, withSource(HOLIDAY_OFFER, (s) => ({ ...s, publishWindow: { start: s.publishWindow.start, end: "2026-11-05" } })));
    expect(d.status).toBe("drifted");
    expect(d.claims.filter((c) => c.change === "worse").every((c) => c.after?.reasonCode === "EXPIRED")).toBe(true);
    expect(d.sources[0].changes[0]).toMatch(/^publish window Nov 1 – Dec 31, 2026 → Nov 1 – Nov 5, 2026$/);
  });

  it("an email approved over a CLARIFY improves once the owner approves the missing source", () => {
    const audit = approve("cy-december-rates", staticRegistry, "December rate confirmed by phone with the owner's revenue manager.");
    expect(audit.summary.clarify).toBeGreaterThan(0);
    const approvedRate = withSource("SRC-RATE-CYR-KING-2612", (s) => ({ ...s, status: "approved" }));
    const d = driftReport(audit, approvedRate);
    expect(d.status).toBe("improved");
    expect(d.better).toBe(audit.summary.clarify);
  });

  it("an edit to the stored text is caught by the approval hash", () => {
    const audit = approve("w-holiday-clean");
    const d = driftReport({ ...audit, draft: { ...audit.draft, body: audit.draft.body.replace("20% off", "30% off") } }, staticRegistry);
    expect(d.textIntact).toBe(false);
    expect(d.status).toBe("drifted");
  });

  it("impact analysis lists only the approved emails a registry change would affect", () => {
    const audits = [approve("w-holiday-clean"), approve("cy-airport-park-fly")];
    const impact = impactOf(audits, staticRegistry, withSource(HOLIDAY_OFFER, (s) => ({ ...s, status: "retired" })));
    expect(impact.map((x) => x.auditId)).toEqual(["AUD-w-holiday-clean"]);
    expect(impact[0].worse).toBeGreaterThan(0);
    expect(impactOf(audits, staticRegistry, staticRegistry)).toEqual([]);
  });
});

/**
 * Audit finding: a claim only the LLM found used to drop out of monitoring (drift re-ran the rules only) and out of the
 * pre-send staleness check, so retiring the source behind it left the email sendable. The approval now stores the
 * reviewed claim set and monitoring re-verifies it.
 */
describe("LLM-found claims stay monitored after approval", () => {
  const FACT_SHEET = "SRC-FACT-WRV";
  const LINE = "Do a backstroke above the skyline";
  const s = byId("w-holiday-clean");
  // The pool is mentioned only in wording the rules don't extract, so the LLM claim is the only one on the fact sheet.
  const draft = { ...s.draft, body: s.draft.body.replace("Spend the day at the heated rooftop pool", LINE) };
  const start = draft.body.indexOf(LINE);
  const llmClaim: Claim = {
    id: "llm-1", part: "body", start, end: start + LINE.length, text: LINE, sentenceId: "body:llm", claimType: "property_fact",
    value: { kind: "feature", featureId: "rooftop_pool", name: "rooftop pool", complimentary: false }, subjectRefs: [], confidence: 0.8, extractor: "llm",
  };
  const retired = withSource(FACT_SHEET, (x) => ({ ...x, status: "retired" }));

  function approveWithLlm(): AuditRecord {
    const { claims, verdicts, emailChecks } = checkEmail(draft, s.campaign, staticRegistry, [llmClaim]);
    return sealAudit(buildAuditRecord({ id: "AUD-llm", reviewer: "Test reviewer", campaign: s.campaign, draft, claims, verdicts, emailChecks, overrideJustification: null, reviewDurationMs: 1000, mode: "llm", registry: staticRegistry, textHash: textHash(draft) }), GENESIS);
  }

  it("the setup: rules alone never see the claim, so a rules-only re-check stays all PASS after the source is retired", () => {
    expect(checkEmail(draft, s.campaign, staticRegistry).claims.some((c) => c.start < llmClaim.end && llmClaim.start < c.end && c.part === "body")).toBe(false);
    expect(checkEmail(draft, s.campaign, retired).verdicts.every((v) => v.result === "PASS")).toBe(true);
    const audit = approveWithLlm();
    expect(audit.summary).toMatchObject({ clarify: 0, escalate: 0 });
    expect(audit.reviewedClaims?.filter((c) => c.extractor === "llm")).toEqual([expect.objectContaining({ text: LINE })]);
  });

  it("re-verifies the stored LLM claim: current at first, drifted once its source is retired, and not sendable", () => {
    const audit = approveWithLlm();
    expect(driftReport(audit, staticRegistry)).toMatchObject({ status: "current", worse: 0 });
    const d = driftReport(audit, retired);
    expect(d.status).toBe("drifted");
    expect(d.claims.filter((c) => c.change === "worse")).toEqual([expect.objectContaining({ text: LINE, after: expect.objectContaining({ result: "CLARIFY" }) })]);
    const status = approvalStatus(audit.textHash!, [audit], retired, sendIntent(s.campaign))!;
    expect(status.sendable).toBe(false);
    expect(status.blockers[0]).toMatch(/1 claim no longer passes/);
    expect(approvalStatus(audit.textHash!, [audit], staticRegistry, sendIntent(s.campaign))!.sendable).toBe(true);
  });

  it("impact analysis sees the LLM claim too", () => {
    const impact = impactOf([approveWithLlm()], staticRegistry, retired);
    expect(impact).toHaveLength(1);
    expect(impact[0].changes).toEqual([expect.objectContaining({ text: LINE, from: { result: "PASS", reasonCode: "VERIFIED" }, to: expect.objectContaining({ result: "CLARIFY" }) })]);
  });

  it("the stored LLM claim backs the pre-send staleness check on the actual send date", () => {
    const audit = approveWithLlm();
    const sheet = staticRegistry.sources.find((x) => x.id === FACT_SHEET)!;
    const maxAge = freshnessPolicy(sheet)!.maxAgeDays!;
    // Fresh on the planned send date, stale five days later.
    const verified = withSource(FACT_SHEET, (x) => ({ ...x, lastVerified: addDays(s.campaign.sendDate, 5 - maxAge) }));
    const fact = verified.sources.find((x) => x.id === FACT_SHEET)!;
    expect(isStaleOn(fact, s.campaign.sendDate)).toBe(false);
    expect(approvalStatus(audit.textHash!, [audit], verified, sendIntent(s.campaign))!.sendable).toBe(true);
    const later = approvalStatus(audit.textHash!, [audit], verified, sendIntent(s.campaign, addDays(s.campaign.sendDate, 6)))!;
    expect(later.sendable).toBe(false);
    expect(later.blockers.some((b) => b.includes("must be re-verified") && b.includes(sheet.title))).toBe(true);
  });

  it("a record written before claim sets were stored fails closed: an approved claim rules can't find counts as a regression", () => {
    const { reviewedClaims: _stored, ...legacy } = approveWithLlm();
    const d = driftReport(legacy, staticRegistry);
    expect(d.claims.find((c) => c.text === LINE)?.change).toBe("gone");
    expect(d).toMatchObject({ status: "drifted", worse: 1 });
  });

  it("a claim today's rules read differently from the approved one is verified as new", () => {
    const audit = approve("w-holiday-clean");
    const edited = { ...audit, draft: { ...audit.draft, body: audit.draft.body.replace("20% off", "30% off") } };
    const d = driftReport(edited, staticRegistry);
    expect(d.newClaims).toEqual([expect.objectContaining({ text: "30% off", result: "ESCALATE" })]);
  });
});
