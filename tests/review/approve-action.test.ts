import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Claim } from "@/lib/domain/schemas";
import type { LlmResult } from "@/lib/llm/client";
import type { RuntimeState } from "@/lib/runtime/types";

/**
 * Audit finding: approval re-ran LLM extraction (even when the reviewer had checked with the LLM off) and silently fell
 * back to rules when that call failed, so an LLM-found claim could vanish between check and approval. Approval now
 * re-verifies the claims stored with the reviewer's check and never calls the model; it also refuses results that
 * changed since the check, campaigns without a recipient segment, and overrides of legal requirements.
 *
 * The runtime store is replaced by an in-memory one, and the LLM client is scripted.
 */
const mem = vi.hoisted(() => ({
  state: null as RuntimeState | null,
  extract: { calls: 0, next: null as null | (() => LlmResult<Claim[]>) },
}));

vi.mock("@/lib/runtime/store", async (original) => {
  const real = await original<typeof import("@/lib/runtime/store")>();
  const { emptyState } = await import("@/lib/runtime/types");
  const { staticRegistry } = await import("@/lib/domain/registry");
  const current = () => (mem.state ??= emptyState());
  return {
    ...real,
    readState: () => structuredClone(current()),
    updateState: async <T,>(fn: (state: RuntimeState) => T) => {
      const draft = structuredClone(current());
      const result = fn(draft);
      mem.state = draft;
      return result;
    },
    effectiveRegistry: (state?: RuntimeState) => ({ ...staticRegistry, sources: real.applyOverrides(staticRegistry.sources, state ?? current()) }),
  };
});

vi.mock("@/lib/llm/config", async (original) => ({ ...(await original<typeof import("@/lib/llm/config")>()), llmConfigured: () => true }));

vi.mock("@/lib/llm/client", async (original) => ({
  ...(await original<typeof import("@/lib/llm/client")>()),
  llmExtractClaims: async () => {
    mem.extract.calls += 1;
    return mem.extract.next ? mem.extract.next() : { ok: false, error: "scripted failure" };
  },
  llmScoreVoice: async () => ({ ok: false, error: "not used" }),
}));

import { scenarios } from "@/data/scenarios";
import { approveAction, checkAction } from "@/app/actions/review";
import { staticRegistry } from "@/lib/domain/registry";
import { driftReport } from "@/lib/review/drift";
import { asPersona } from "../helpers";

const byId = (id: string) => scenarios.find((s) => s.id === id)!;
const LINE = "Do a backstroke above the skyline";
const holiday = byId("w-holiday-clean");
// Pool wording the rules don't extract: only the LLM finds this claim (see tests/review/monitor.test.ts).
const draft = { ...holiday.draft, body: holiday.draft.body.replace("Spend the day at the heated rooftop pool", LINE) };
const start = draft.body.indexOf(LINE);
const llmClaim: Claim = {
  id: "llm-1", part: "body", start, end: start + LINE.length, text: LINE, sentenceId: "body:llm", claimType: "property_fact",
  value: { kind: "feature", featureId: "rooftop_pool", name: "rooftop pool", complimentary: false }, subjectRefs: [], confidence: 0.8, extractor: "llm",
};
const approve = (campaign: unknown, d: unknown, check: { textHash: string; resultDigest: string }, overrideJustification: string | null = null) =>
  approveAction({ campaign, draft: d, reviewer: "Test reviewer", overrideJustification, startedAt: null, checkedHash: check.textHash, checkedDigest: check.resultDigest,
    submissionId: mem.state?.submissions.find((s) => s.textHash === check.textHash)?.id,
  });

beforeEach(() => {
  asPersona("rev-brand");
  mem.state = null;
  mem.extract.calls = 0;
  mem.extract.next = () => ({ ok: true, value: [llmClaim] });
});

describe("approval approves exactly the results the reviewer checked", () => {
  it("B8: binds to the reviewer's own check, not a newer check of the same text", async () => {
    const mine = await checkAction({ campaign: holiday.campaign, draft, useLlm: true });
    expect(mine.mode).toBe("llm");
    // A later check of the same text while the model is down falls back to rules, with different results.
    mem.extract.next = () => ({ ok: false, error: "model unavailable" });
    const later = await checkAction({ campaign: holiday.campaign, draft, useLlm: true });
    expect(later.mode).toBe("mock");
    expect(later.resultDigest).not.toBe(mine.resultDigest);

    const res = await approve(holiday.campaign, draft, mine);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.audit.mode).toBe("llm");
    expect(res.audit.claims.map((c) => c.text)).toContain(LINE);
  });

  it("B8: refuses with a re-check message when no stored check has the digest the reviewer saw", async () => {
    const check = await checkAction({ campaign: holiday.campaign, draft, useLlm: true });
    const res = await approve(holiday.campaign, draft, { textHash: check.textHash, resultDigest: "f".repeat(64) });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/Re-check before approving/) });
    const noDigest = await approveAction({ campaign: holiday.campaign, draft, overrideJustification: null, startedAt: null, checkedHash: check.textHash });
    expect(noDigest).toMatchObject({ ok: false, error: expect.stringMatching(/Re-check before approving/) });
  });

  it("keeps an LLM-found claim even when the model fails at approval time, without calling it again", async () => {
    const check = await checkAction({ campaign: holiday.campaign, draft, useLlm: true });
    expect(check.mode).toBe("llm");
    expect(check.llmClaims).toBe(1);
    expect(mem.extract.calls).toBe(1);

    mem.extract.next = () => ({ ok: false, error: "model unavailable" });
    const res = await approve(holiday.campaign, draft, check);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(mem.extract.calls).toBe(1);
    expect(res.audit.mode).toBe("llm");
    expect(res.audit.claims.map((c) => c.text)).toContain(LINE);
    expect(res.audit.reviewedClaims?.filter((c) => c.extractor === "llm").map((c) => c.text)).toEqual([LINE]);

    // The stored claim keeps the approval honest: retiring its source drifts the email.
    const retired = { ...staticRegistry, sources: staticRegistry.sources.map((s) => (s.id === "SRC-FACT-WRV" ? { ...s, status: "retired" as const } : s)) };
    expect(driftReport(res.audit, retired).status).toBe("drifted");
  });

  it("a reviewer who checked with the LLM off approves the rules-only results (approval doesn't switch the LLM on)", async () => {
    const check = await checkAction({ campaign: holiday.campaign, draft, useLlm: false });
    expect(check.mode).toBe("mock");
    const res = await approve(holiday.campaign, draft, check);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(mem.extract.calls).toBe(0);
    expect(res.audit.mode).toBe("mock");
    expect(res.audit.claims.map((c) => c.text)).not.toContain(LINE);
  });

  it("refuses when the registry changed between the check and the approval, then works after a re-check", async () => {
    const check = await checkAction({ campaign: holiday.campaign, draft, useLlm: true });
    mem.state!.overrides["SRC-FACT-WRV"] = { status: "retired", note: "Fact sheet withdrawn", updatedAt: "2026-11-02T00:00:00Z", by: "Owner" };
    const res = await approve(holiday.campaign, draft, check);
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/results changed since your last check/) });

    const recheck = await checkAction({ campaign: holiday.campaign, draft, useLlm: true });
    expect(recheck.verdicts.find((_, i) => recheck.claims[i].text === LINE)?.result).toBe("CLARIFY");
    expect(await approve(holiday.campaign, draft, recheck)).toMatchObject({ ok: false, error: expect.stringMatching(/need clarification/) });
    const overridden = await approve(holiday.campaign, draft, recheck, "Fact sheet re-issue confirmed by the property, ticket CLR-9");
    expect(overridden).toMatchObject({ ok: true, audit: { overrideJustification: "Fact sheet re-issue confirmed by the property, ticket CLR-9" } });
  });

  it("refuses a check recorded before results were fingerprinted", async () => {
    const check = await checkAction({ campaign: holiday.campaign, draft, useLlm: true });
    delete mem.state!.checks[0].resultDigest;
    expect(await approve(holiday.campaign, draft, check)).toMatchObject({ ok: false, error: expect.stringMatching(/Re-check before approving/) });
  });

  it("refuses a campaign without an audience segment", async () => {
    const edge = byId("edge-ambassador-only");
    expect(edge.campaign.audienceSegment).toBeUndefined();
    const check = await checkAction({ campaign: edge.campaign, draft: edge.draft, useLlm: false });
    expect(check.verdicts.every((v) => v.result === "PASS")).toBe(true);
    expect(await approve(edge.campaign, edge.draft, check)).toMatchObject({ ok: false, error: expect.stringMatching(/audience segment/) });
  });

  it("won't let a written justification override a legal rule or a legally required element", async () => {
    mem.extract.next = () => ({ ok: true, value: [] });
    const justification = "Legal confirmed by phone; ticket ESC-123 attached.";
    for (const id of ["w-green-claims", "w-destination-fee", "cy-missing-optout"]) {
      const s = byId(id);
      const check = await checkAction({ campaign: s.campaign, draft: s.draft, useLlm: false });
      if (s.campaign.propertyId === "courtyard-riverton-downtown") {
        mem.state!.submissions = [
          {
            id: `SUB-${id}`,
            campaign: s.campaign,
            draft: s.draft,
            textHash: check.textHash,
            submitterId: "mkt-courtyard-riverton-downtown",
            submitterLabel: "Property marketer · Courtyard Riverton Downtown",
            submittedAt: new Date().toISOString(),
            status: "pending",
            checkDigest: mem.state!.checks[0].resultDigest!,
            revision: 1,
            history: [],
          },
        ];
      }
      expect(await approve(s.campaign, s.draft, check, justification), id).toMatchObject({ ok: false, error: expect.stringMatching(/can't be overridden/) });
    }
    // An information gap stays overridable, and the override is logged.
    const cy = byId("cy-december-rates");
    const check = await checkAction({ campaign: cy.campaign, draft: cy.draft, useLlm: false });
    mem.state!.submissions = [
      {
        id: "SUB-cy-december-rates",
        campaign: cy.campaign,
        draft: cy.draft,
        textHash: check.textHash,
        submitterId: "mkt-courtyard-riverton-downtown",
        submitterLabel: "Property marketer · Courtyard Riverton Downtown",
        submittedAt: new Date().toISOString(),
        status: "pending",
        checkDigest: mem.state!.checks[0].resultDigest!,
        revision: 1,
        history: [],
      },
    ];
    expect(await approve(cy.campaign, cy.draft, check, "December rate confirmed by the revenue manager by phone.")).toMatchObject({ ok: true, audit: { overrideJustification: expect.any(String) } });
  });
});
