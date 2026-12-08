import { beforeEach, describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { approveAction, checkAction, cosignOverrideAction, rejectOverrideAction } from "@/app/actions/review";
import { readState, resetState, updateState } from "@/lib/runtime/store";
import { setTestPersona } from "@/lib/auth/session";
import { auditToMarkdown } from "@/lib/review/audit";
import { renderPrintableAudit } from "@/app/api/audit/[id]/print-report";

const byId = (id: string) => scenarios.find((s) => s.id === id)!;

describe("escalation override co-signing (R6.12)", () => {
  beforeEach(() => {
    resetState();
    setTestPersona("rev-brand");
  });

  it("ESCALATE override creates a pending request and does not seal an audit", async () => {
    const s = byId("w-upgrade-wrong-audience");
    const check = await checkAction({ campaign: s.campaign, draft: s.draft, useLlm: false });
    expect(check.verdicts.some((v) => v.result === "ESCALATE")).toBe(true);

    const res = await approveAction({
      campaign: s.campaign,
      draft: s.draft,
      checkedHash: check.textHash, checkedDigest: check.resultDigest,
      overrideJustification: "Approved per marketing VP exception for promotional audience test.",
      startedAt: Date.now() - 5000,
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.pending).toBe(true);
    if (!res.pending) return;
    expect(res.requestId).toMatch(/^OVR-/);
    expect(res.error).toMatch(/Sent for co-sign: a second reviewer must confirm/);

    const state = readState();
    expect(state.audits).toHaveLength(0);
    expect(state.overrideRequests).toHaveLength(1);

    const req = state.overrideRequests[0];
    expect(req.id).toBe(res.requestId);
    expect(req.status).toBe("awaiting_cosign");
    expect(req.requestedBy.personaId).toBe("rev-brand");
    expect(req.requestedBy.label).toBe("Brand marketing reviewer");
    expect(req.justification).toBe("Approved per marketing VP exception for promotional audience test.");
    expect(req.escalatedItems.length).toBeGreaterThan(0);
  });

  it("refuses when the requester attempts to co-sign their own override request", async () => {
    const s = byId("w-upgrade-wrong-audience");
    const check = await checkAction({ campaign: s.campaign, draft: s.draft, useLlm: false });

    const res = await approveAction({
      campaign: s.campaign,
      draft: s.draft,
      checkedHash: check.textHash, checkedDigest: check.resultDigest,
      overrideJustification: "Approved per marketing VP exception for promotional audience test.",
      startedAt: null,
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.pending).toBe(true);
    if (!res.pending) return;

    // Same reviewer (rev-brand) attempts to co-sign
    setTestPersona("rev-brand");
    const cosignRes = await cosignOverrideAction({
      requestId: res.requestId,
      note: "Attempting self co-sign",
    });

    expect(cosignRes.ok).toBe(false);
    if (cosignRes.ok) return;
    expect(cosignRes.error).toMatch(/requester cannot co-sign|second reviewer must co-sign/i);

    const state = readState();
    expect(state.audits).toHaveLength(0);
    expect(state.overrideRequests[0].status).toBe("awaiting_cosign");
  });

  it("a different reviewer co-signing seals one audit record naming both reviewers", async () => {
    const s = byId("w-upgrade-wrong-audience");
    const check = await checkAction({ campaign: s.campaign, draft: s.draft, useLlm: false });

    const res = await approveAction({
      campaign: s.campaign,
      draft: s.draft,
      checkedHash: check.textHash, checkedDigest: check.resultDigest,
      overrideJustification: "Approved per marketing VP exception for promotional audience test.",
      startedAt: Date.now() - 3000,
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.pending).toBe(true);
    if (!res.pending) return;

    // Switch to brand marketing lead (rev-lead)
    setTestPersona("rev-lead");
    const cosignRes = await cosignOverrideAction({
      requestId: res.requestId,
      note: "Reviewed terms and confirmed waiver with VP.",
    });

    expect(cosignRes.ok).toBe(true);
    if (!cosignRes.ok) return;

    expect(cosignRes.audit.reviewer).toBe("Brand marketing reviewer");
    expect(cosignRes.audit.overrideCosignedBy).toEqual({
      personaId: "rev-lead",
      label: "Brand marketing lead",
    });
    expect(cosignRes.audit.overrideCosignNote).toBe("Reviewed terms and confirmed waiver with VP.");

    const state = readState();
    expect(state.audits).toHaveLength(1);
    expect(state.overrideRequests[0].status).toBe("cosigned");
    expect(state.overrideRequests[0].cosignedBy?.personaId).toBe("rev-lead");

    // Markdown export includes co-signer
    const md = auditToMarkdown(cosignRes.audit);
    expect(md).toContain("Override co-signed by");
    expect(md).toContain("Brand marketing lead");

    // Printable report includes co-signer
    const print = renderPrintableAudit(cosignRes.audit);
    expect(print).toContain("Brand marketing lead");
    expect(print).toContain("Reviewed terms and confirmed waiver with VP.");
  });

  it("refuses co-signing when authority results changed since the check", async () => {
    const s = byId("w-upgrade-wrong-audience");
    const check = await checkAction({ campaign: s.campaign, draft: s.draft, useLlm: false });

    const res = await approveAction({
      campaign: s.campaign,
      draft: s.draft,
      checkedHash: check.textHash, checkedDigest: check.resultDigest,
      overrideJustification: "Approved per marketing VP exception for promotional audience test.",
      startedAt: null,
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.pending).toBe(true);
    if (!res.pending) return;

    // Simulate registry drift by overriding a matched rate source status
    await updateState((st) => {
      st.overrides["SRC-RATE-WRV-STD-2611"] = {
        status: "retired",
        note: "Emergency rate withdrawal",
        updatedAt: new Date().toISOString(),
        by: "Owner",
      };
    });

    // Attempt co-sign by rev-lead
    setTestPersona("rev-lead");
    const cosignRes = await cosignOverrideAction({
      requestId: res.requestId,
    });

    expect(cosignRes.ok).toBe(false);
    if (cosignRes.ok) return;
    expect(cosignRes.error).toMatch(/results changed/i);

    const state = readState();
    expect(state.audits).toHaveLength(0);
  });

  it("rejection marks the override request rejected and seals no audit", async () => {
    const s = byId("w-upgrade-wrong-audience");
    const check = await checkAction({ campaign: s.campaign, draft: s.draft, useLlm: false });

    const res = await approveAction({
      campaign: s.campaign,
      draft: s.draft,
      checkedHash: check.textHash, checkedDigest: check.resultDigest,
      overrideJustification: "Approved per marketing VP exception for promotional audience test.",
      startedAt: null,
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.pending).toBe(true);
    if (!res.pending) return;

    // Requester cannot reject
    setTestPersona("rev-brand");
    const selfReject = await rejectOverrideAction({
      requestId: res.requestId,
      note: "Cannot self reject",
    });
    expect(selfReject.ok).toBe(false);

    // Second reviewer rejects
    setTestPersona("rev-lead");
    const rejectRes = await rejectOverrideAction({
      requestId: res.requestId,
      note: "We cannot waive elite perk requirements for non-elite segments.",
    });

    expect(rejectRes.ok).toBe(true);

    const state = readState();
    expect(state.audits).toHaveLength(0);
    expect(state.overrideRequests[0].status).toBe("rejected");
    expect(state.overrideRequests[0].rejectNote).toBe("We cannot waive elite perk requirements for non-elite segments.");
  });

  it("CLARIFY-only override is sealed immediately by one reviewer", async () => {
    const cy = byId("cy-december-rates");
    const check = await checkAction({ campaign: cy.campaign, draft: cy.draft, useLlm: false });
    expect(check.verdicts.some((v) => v.result === "CLARIFY")).toBe(true);
    expect(check.verdicts.some((v) => v.result === "ESCALATE")).toBe(false);

    // Pre-create pending franchise submission for Courtyard Riverton Downtown
    await updateState((st) => {
      st.submissions = [
        {
          id: "SUB-cy-december-rates",
          campaign: cy.campaign,
          draft: cy.draft,
          textHash: check.textHash,
          submitterId: "mkt-courtyard-riverton-downtown",
          submitterLabel: "Property marketer · Courtyard Riverton Downtown",
          submittedAt: new Date().toISOString(),
          status: "pending",
          checkDigest: st.checks[0].resultDigest!,
          revision: 1,
          history: [],
        },
      ];
    });

    setTestPersona("rev-brand");
    const res = await approveAction({
      campaign: cy.campaign,
      draft: cy.draft,
      checkedHash: check.textHash, checkedDigest: check.resultDigest,
      overrideJustification: "December rate confirmed by revenue manager by phone.",
      startedAt: Date.now() - 2000,
      submissionId: "SUB-cy-december-rates",
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.audit.reviewer).toBe("Brand marketing reviewer");
    expect(res.audit.overrideJustification).toBe("December rate confirmed by revenue manager by phone.");
    expect(res.audit.overrideCosignedBy).toBeUndefined();

    const state = readState();
    expect(state.audits).toHaveLength(1);
    expect(state.overrideRequests).toHaveLength(0);
  });

  it("legal items are strictly non-overridable even with a justification", async () => {
    const s = byId("w-green-claims");
    const check = await checkAction({ campaign: s.campaign, draft: s.draft, useLlm: false });

    setTestPersona("rev-brand");
    const res = await approveAction({
      campaign: s.campaign,
      draft: s.draft,
      checkedHash: check.textHash, checkedDigest: check.resultDigest,
      overrideJustification: "VP signed off on green claims legal exception.",
      startedAt: null,
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/Legal requirements can't be overridden/);

    const state = readState();
    expect(state.audits).toHaveLength(0);
    expect(state.overrideRequests).toHaveLength(0);
  });
});

describe("escalation override requests — review additions", () => {
  beforeEach(() => {
    resetState();
    setTestPersona("rev-brand");
  });

  it("a second approve click returns the open request instead of creating another one", async () => {
    const s = scenarios.find((x) => x.id === "w-upgrade-wrong-audience")!;
    const check = await checkAction({ campaign: s.campaign, draft: s.draft, useLlm: false });
    const input = { campaign: s.campaign, draft: s.draft, checkedHash: check.textHash, checkedDigest: check.resultDigest, overrideJustification: "Approved per marketing VP exception for this audience test.", startedAt: Date.now() - 5000 };
    const first = await approveAction(input);
    const second = await approveAction(input);
    expect(first.ok === false && "pending" in first && first.pending).toBe(true);
    expect(second.ok === false && "pending" in second && second.pending).toBe(true);
    if (first.ok || second.ok || !("requestId" in first) || !("requestId" in second)) return;
    expect(second.requestId).toBe(first.requestId);
    expect(readState().overrideRequests.filter((r) => r.status === "awaiting_cosign")).toHaveLength(1);
  });
});
