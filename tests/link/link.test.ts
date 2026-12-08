import { afterEach, describe, expect, it, vi } from "vitest";
import type { EmailDraft } from "@/lib/domain/schemas";
import { catalogGroups, factCatalog, findEntry, OTHER_RECORDS_HEADING, OWN_RECORDS_HEADING } from "@/lib/link/catalog";
import { linkingEnabled, linkModeNote, linkNoSourceClaims } from "@/lib/link";
import { LINK_BATCH, LINK_SYSTEM_PROMPT, llmLinkClaims, type LinkItem } from "@/lib/llm/link";
import { resultDigest } from "@/lib/review/hash";
import { checkEmail } from "@/lib/pipeline";
import { innCampaign as campaign, linkRegistry as registry, sentenceClaim } from "./fixture";

/**
 * The source-linking model call (lib/llm/link.ts) and the shared entry point (lib/link/index.ts), with the model mocked at
 * the HTTP layer (Ollama provider), as in tests/llm/triage.test.ts.
 */

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Answer = { n: number; keys: string[]; relation: "same" | "conflicts" | "not_covered" };

/** Mock the link call: `answer` gets the statement numbers of one batch; "fail" fails it with HTTP 500. */
function mockLink(answer: (numbers: number[], prompt: string) => Answer[] | "fail") {
  vi.stubEnv("CLAIMCHECK_LLM", "ollama");
  const calls: Array<{ numbers: number[]; numCtx?: number }> = [];
  const fetchMock = vi.fn(async (_url: string, init: { body: string }) => {
    const req = JSON.parse(init.body) as { system: string; prompt: string; options: { num_ctx?: number } };
    if (!req.system.startsWith(LINK_SYSTEM_PROMPT)) throw new Error("unexpected model call");
    const numbers = [...req.prompt.matchAll(/^(\d+)\. Statement: /gm)].map((m) => Number(m[1]));
    calls.push({ numbers, numCtx: req.options.num_ctx });
    const out = answer(numbers, req.prompt);
    if (out === "fail") return new Response("", { status: 500 });
    return new Response(JSON.stringify({ response: JSON.stringify({ links: out }), done_reason: "stop" }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

const catalog = factCatalog(campaign, registry);
const BIKES = findEntry(catalog, { sourceId: "SRC-FACT-LQI", path: "amenities.bike_rental" })!.key;
const KEY = findEntry(catalog, { sourceId: "SRC-FACT-LQI", path: "amenities.mobile_key" })!.key;
const items = (n: number): LinkItem[] => Array.from({ length: n }, (_, i) => ({ part: "body", text: `Statement ${i + 1}.`, sentence: `Statement ${i + 1}.` }));

describe("llmLinkClaims", () => {
  it("sends the catalog and batches the statements, sequentially", async () => {
    const { calls } = mockLink((ns) => ns.map((n) => ({ n, keys: [BIKES], relation: "same" })));
    const r = await llmLinkClaims(items(LINK_BATCH + 2), catalog, campaign, registry);
    expect(r.ok).toBe(true);
    expect(calls.map((c) => c.numbers)).toEqual([Array.from({ length: LINK_BATCH }, (_, i) => i + 1), [LINK_BATCH + 1, LINK_BATCH + 2]]);
    // A local server is told how large a context the catalog needs.
    expect(calls[0].numCtx).toBeGreaterThanOrEqual(4096);
    if (r.ok) expect(r.value.map((a) => a.keys)).toEqual(Array.from({ length: LINK_BATCH + 2 }, () => [BIKES]));
  });

  it("lists this hotel's records under the first heading and other hotels' records under the second", async () => {
    let prompt = "";
    mockLink((ns, p) => {
      prompt = p;
      return ns.map((n) => ({ n, keys: [], relation: "not_covered" }));
    });
    await llmLinkClaims(items(1), catalog, campaign, registry);
    const own = prompt.indexOf(OWN_RECORDS_HEADING);
    const other = prompt.indexOf(OTHER_RECORDS_HEADING);
    expect(own).toBeGreaterThan(-1);
    expect(other).toBeGreaterThan(own);
    const groups = catalogGroups(catalog, campaign, registry);
    const at = (key: string) => prompt.search(new RegExp(`^${key}\\. `, "m"));
    for (const e of groups.own) expect(at(e.key), e.key).toBeGreaterThan(own);
    for (const e of groups.own) expect(at(e.key), e.key).toBeLessThan(other);
    for (const e of groups.other) expect(at(e.key), e.key).toBeGreaterThan(other);
  });

  it("drops unknown keys, keeps at most three, ignores answers for other numbers and treats the unanswered as not covered", async () => {
    mockLink(() => [
      { n: 1, keys: ["F99999", BIKES.toLowerCase(), KEY, BIKES, "F1", "F2"], relation: "same" },
      { n: 2, keys: ["NOPE"], relation: "same" },
      { n: 7, keys: [BIKES], relation: "same" },
    ]);
    const r = await llmLinkClaims(items(3), catalog, campaign, registry);
    expect(r.ok && r.value).toEqual([
      { index: 0, keys: [BIKES, KEY, "F1"], relation: "same" },
      { index: 1, keys: [], relation: "not_covered" },
      { index: 2, keys: [], relation: "not_covered" },
    ]);
  });

  it("fails the whole pass when one call fails", async () => {
    let call = 0;
    mockLink((ns) => (++call === 2 ? "fail" : ns.map((n) => ({ n, keys: [], relation: "not_covered" }))));
    expect(await llmLinkClaims(items(LINK_BATCH + 1), catalog, campaign, registry)).toEqual({ ok: false, error: "Ollama error 500" });
  });
});

const PHONE = "Your phone opens your door.";
const BIKE = "Borrow a bicycle any time between 7 am and 7 pm.";
const draft: EmailDraft = { subject: "Your quay weekend", preheader: "Settle in by the water", body: `${PHONE} ${BIKE}\n\nUnsubscribe. Lantern Quay Inn, 8 Lantern Quay, Riverton` };
const extra = [sentenceClaim(draft, "body", PHONE), sentenceClaim(draft, "body", BIKE)];
const base = checkEmail(draft, campaign, registry, extra);
const at = (text: string) => base.claims.findIndex((c) => c.text === text);

describe("linkNoSourceClaims", () => {
  it("links CLARIFY / NO_SOURCE claims; the stored answers replay to the same verdicts", async () => {
    mockLink((_ns, prompt) => {
      const n = (s: string) => Number(new RegExp(`^(\\d+)\\. Statement: "${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`, "m").exec(prompt)![1]);
      return [
        { n: n(PHONE), keys: [KEY], relation: "same" },
        { n: n(BIKE), keys: [BIKES], relation: "same" },
      ];
    });
    const run = await linkNoSourceClaims(draft, campaign, registry, base);
    expect(run.summary).toEqual({ ok: true, asked: 2, passed: 2, sourceStatus: 0, contradiction: 0, closestRecord: 0 });
    expect(run.verdicts[at(PHONE)]).toMatchObject({ result: "PASS", link: { outcome: "passed" } });
    expect(run.verdicts[at(BIKE)]).toMatchObject({ result: "PASS", link: { outcome: "passed" } });
    expect(run.proposals.map((p) => p.text).sort()).toEqual([BIKE, PHONE].sort());
    const replay = checkEmail(draft, campaign, registry, extra, { links: run.proposals });
    expect(replay.verdicts).toEqual(run.verdicts);
    expect(resultDigest(replay.claims, replay.verdicts, replay.emailChecks)).toBe(resultDigest(base.claims, run.verdicts, base.emailChecks));
  });

  it("a failed call leaves every verdict unchanged and says so in a mode note", async () => {
    mockLink(() => "fail");
    const run = await linkNoSourceClaims(draft, campaign, registry, base);
    expect(run.verdicts).toBe(base.verdicts);
    expect(run.proposals).toEqual([]);
    expect(run.summary).toMatchObject({ ok: false, error: "Ollama error 500" });
    expect(linkModeNote(run.summary)).toBe("AI source linking unavailable (Ollama error 500); statements without a matched source stay with a person.");
  });

  it("CLAIMCHECK_LINK=off skips the call", async () => {
    const { fetchMock } = mockLink(() => []);
    vi.stubEnv("CLAIMCHECK_LINK", "off");
    expect(linkingEnabled()).toBe(false);
    const run = await linkNoSourceClaims(draft, campaign, registry, base);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(run.verdicts).toBe(base.verdicts);
    expect(run.summary).toMatchObject({ ok: false, skipped: "off" });
    expect(linkModeNote(run.summary)).toBeUndefined();
  });

  it("rules-only (mock) mode never calls the model", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(linkingEnabled()).toBe(false);
    const run = await linkNoSourceClaims(draft, campaign, registry, base);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(run.verdicts).toBe(base.verdicts);
    expect(run.summary).toMatchObject({ skipped: "no_llm" });
  });

  it("asks nothing when no claim is CLARIFY / NO_SOURCE", async () => {
    const { fetchMock } = mockLink(() => []);
    const plain: EmailDraft = { subject: "Your quay weekend", preheader: "", body: "Loft rooms are $167 per night." };
    const run = await linkNoSourceClaims(plain, campaign, registry, checkEmail(plain, campaign, registry));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(run.summary).toMatchObject({ ok: true, asked: 0 });
  });
});
