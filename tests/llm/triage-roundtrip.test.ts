import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RuntimeState } from "@/lib/runtime/types";

/**
 * The sentence pass inside the review check: its claims are stored with the check record like every other LLM claim,
 * re-verified at approval from the record, and approval never calls the model. The model is mocked at the HTTP layer
 * (Ollama provider) and the runtime store is in memory.
 */
const mem = vi.hoisted(() => ({ state: null as RuntimeState | null }));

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

import { scenarios } from "@/data/scenarios";
import { approveAction, checkAction } from "@/app/actions/review";
import { LLM_SENTENCE_VALUE } from "@/lib/extract";
import { TRIAGE_SYSTEM_PROMPT } from "@/lib/llm/triage";
import { LINK_SYSTEM_PROMPT } from "@/lib/llm/link";
import { factCatalog, findEntry } from "@/lib/link/catalog";
import { staticRegistry } from "@/lib/domain/registry";
import { LINKED_PASS_NOTE } from "@/lib/link/apply";
import { Claim } from "@/lib/domain/schemas";
import { asPersona } from "../helpers";

const holiday = scenarios.find((s) => s.id === "w-holiday-clean")!;
const LINE = "Late dining comes to your door any night of the week.";
const draft = { ...holiday.draft, body: `${holiday.draft.body}\n\n${LINE}` };

let fetchCalls: string[] = [];
let triageMode: "all" | "none" | "fail" = "all";
/** Source linking (lib/link): the keys proposed for the added line, or none ("not_covered"). */
let linkKeys: string[] = [];
function mockModel() {
  vi.stubEnv("CLAIMCHECK_LLM", "ollama");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) => {
      const req = JSON.parse(init.body) as { system: string; prompt: string };
      if (req.system.startsWith(TRIAGE_SYSTEM_PROMPT)) {
        fetchCalls.push("triage");
        if (triageMode === "fail") return new Response("", { status: 503 });
        const sentences = [...req.prompt.matchAll(/^(\d+)\. /gm)].map((m) => ({ n: Number(m[1]), checkable: triageMode === "all" }));
        return new Response(JSON.stringify({ response: JSON.stringify({ sentences }), done_reason: "stop" }), { status: 200 });
      }
      if (req.system.startsWith(LINK_SYSTEM_PROMPT)) {
        fetchCalls.push("link");
        // Only the added line is linked; every other statement is "not covered".
        const links = [...req.prompt.matchAll(/^(\d+)\. Statement: "(.*)"$/gm)].map((m) => {
          const keys = m[2] === LINE ? linkKeys : [];
          return { n: Number(m[1]), keys, relation: keys.length ? "same" : "not_covered" };
        });
        return new Response(JSON.stringify({ response: JSON.stringify({ links }), done_reason: "stop" }), { status: 200 });
      }
      // Extraction pass finds nothing; the voice rubric gets output that fails validation (falls back to heuristics).
      fetchCalls.push(req.system.startsWith("Score only") ? "voice" : "extract");
      return new Response(JSON.stringify({ response: JSON.stringify({ claims: [] }), done_reason: "stop" }), { status: 200 });
    }),
  );
}

beforeEach(() => {
  asPersona("rev-brand");
  mem.state = null;
  fetchCalls = [];
  triageMode = "all";
  linkKeys = [];
  mockModel();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const approve = (check: { textHash: string; resultDigest: string }, overrideJustification: string | null) =>
  approveAction({ campaign: holiday.campaign, draft, reviewer: "Test reviewer", overrideJustification, startedAt: null, checkedHash: check.textHash, checkedDigest: check.resultDigest,
    submissionId: mem.state?.submissions.find((s) => s.textHash === check.textHash)?.id });

describe("sentence-pass claims in the review check", () => {
  it("are returned, stored with the check record, and re-verified at approval without calling the model", async () => {
    const check = await checkAction({ campaign: holiday.campaign, draft, useLlm: true });
    expect(check.mode).toBe("llm");
    expect(check.modeNote).toBeUndefined();
    expect(check.sentencePass?.ok).toBe(true);
    const i = check.claims.findIndex((c) => c.text === LINE);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(check.claims[i]).toMatchObject({ extractor: "llm", value: { name: LLM_SENTENCE_VALUE, unreviewed: true } });
    expect(check.verdicts[i]).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE" });

    const record = mem.state!.checks[0];
    expect(record.mode).toBe("llm");
    expect(record.llmClaims.map((c) => c.text)).toContain(LINE);
    // The stored claims survive the record's schema (they are ordinary Claim objects).
    for (const c of record.llmClaims) expect(Claim.safeParse(c).success).toBe(true);

    const callsAtCheck = fetchCalls.length;
    expect(fetchCalls).toContain("triage");
    // The model would now say nothing is checkable, or fail: approval must not ask it.
    triageMode = "fail";
    expect(await approve(check, null)).toMatchObject({ ok: false, error: expect.stringMatching(/need clarification/) });
    const res = await approve(check, "Room dining hours confirmed with the property, ticket CLR-12");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(fetchCalls.length).toBe(callsAtCheck);
    expect(res.audit.mode).toBe("llm");
    expect(res.audit.claims.map((c) => c.text)).toContain(LINE);
  });

  it("a claim source linking passes is stored with the check and replayed at approval without calling the model", async () => {
    const roomService = findEntry(factCatalog(holiday.campaign, staticRegistry), { sourceId: "SRC-FACT-WRV", path: "amenities.room_service" })!;
    linkKeys = [roomService.key];
    const check = await checkAction({ campaign: holiday.campaign, draft, useLlm: true });
    expect(fetchCalls).toContain("link");
    const i = check.claims.findIndex((c) => c.text === LINE);
    expect(check.verdicts[i]).toMatchObject({ result: "PASS", reasonCode: "VERIFIED", matchedSourceIds: ["SRC-FACT-WRV"], link: { by: "model", outcome: "passed" } });
    expect(check.verdicts[i].explanation).toContain(LINKED_PASS_NOTE);
    expect(check.sources["SRC-FACT-WRV"]).toBeDefined();
    expect(mem.state!.checks[0].links).toHaveLength(1);

    const callsAtCheck = fetchCalls.length;
    linkKeys = [];
    // Other sentence-pass claims still need a person, so approval takes an override; the linked claim is replayed.
    const res = await approve(check, "Remaining sentences confirmed with the property, ticket CLR-14");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(fetchCalls.length).toBe(callsAtCheck);
    const k = res.audit.claims.findIndex((c) => c.text === LINE);
    expect(res.audit.claims[k]).toMatchObject({ result: "PASS", link: { outcome: "passed" } });
    expect(res.audit.links).toHaveLength(1);
    expect(res.markdown).toContain("Source proposed by AI reading");
  });

  it("with CLAIMCHECK_LINK=off the check makes no link call", async () => {
    vi.stubEnv("CLAIMCHECK_LINK", "off");
    linkKeys = ["F1"];
    const check = await checkAction({ campaign: holiday.campaign, draft, useLlm: true });
    expect(fetchCalls).not.toContain("link");
    expect(check.verdicts[check.claims.findIndex((c) => c.text === LINE)]).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE" });
    expect(mem.state!.checks[0].links).toEqual([]);
  });

  it("when the sentence pass fails, the check keeps the extraction pass and says so", async () => {
    triageMode = "fail";
    const check = await checkAction({ campaign: holiday.campaign, draft, useLlm: true });
    expect(check.mode).toBe("llm");
    expect(check.sentencePass).toEqual({ ok: false });
    expect(check.modeNote).toBe("AI sentence pass unavailable (Ollama error 503); LLM extraction and rules only.");
    expect(check.claims.some((c) => c.text === LINE)).toBe(false);
  });

  it("with the LLM switched off for the check, there is no sentence pass and no model call", async () => {
    const check = await checkAction({ campaign: holiday.campaign, draft, useLlm: false });
    expect(check.mode).toBe("mock");
    expect(check.sentencePass).toBeUndefined();
    expect(fetchCalls).toEqual([]);
  });
});
