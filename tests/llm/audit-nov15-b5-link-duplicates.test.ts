import { afterEach, describe, expect, it, vi } from "vitest";
import { factCatalog, findEntry } from "@/lib/link/catalog";
import { LINK_SYSTEM_PROMPT, llmLinkClaims, type LinkItem } from "@/lib/llm/link";
import { innCampaign as campaign, linkRegistry as registry } from "../link/fixture";

/**
 * Audit Nov 15, B5: when the model answers one statement twice in source linking, the answers merge fail-closed —
 * "conflicts" beats "same" beats "not_covered" — whatever order the model wrote them in (lib/llm/link.ts). The model is
 * stubbed at the HTTP layer; the fixture hotel is invented.
 */
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Answer = { n: number; keys: string[]; relation: "same" | "conflicts" | "not_covered" };
function stub(links: Answer[]) {
  vi.stubEnv("CLAIMCHECK_LLM", "ollama");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) => {
      if (!(JSON.parse(init.body) as { system: string }).system.startsWith(LINK_SYSTEM_PROMPT)) throw new Error("unexpected model call");
      return new Response(JSON.stringify({ response: JSON.stringify({ links }), done_reason: "stop" }), { status: 200 });
    }),
  );
}

const catalog = factCatalog(campaign, registry);
const BIKES = findEntry(catalog, { sourceId: "SRC-FACT-LQI", path: "amenities.bike_rental" })!.key;
const KEY = findEntry(catalog, { sourceId: "SRC-FACT-LQI", path: "amenities.mobile_key" })!.key;
const one: LinkItem[] = [{ part: "body", text: "Statement 1.", sentence: "Statement 1." }];

async function linked(links: Answer[]) {
  stub(links);
  const r = await llmLinkClaims(one, catalog, campaign, registry);
  if (!r.ok) throw new Error(r.error);
  return r.value[0];
}

describe("one statement answered twice", () => {
  it('"conflicts" wins over "same", in either order', async () => {
    expect((await linked([{ n: 1, keys: [BIKES], relation: "same" }, { n: 1, keys: [BIKES], relation: "conflicts" }])).relation).toBe("conflicts");
    expect((await linked([{ n: 1, keys: [BIKES], relation: "conflicts" }, { n: 1, keys: [BIKES], relation: "same" }])).relation).toBe("conflicts");
  });

  it('"same" wins over "not covered", and the keys are merged', async () => {
    const a = await linked([{ n: 1, keys: [], relation: "not_covered" }, { n: 1, keys: [BIKES], relation: "same" }]);
    expect(a).toEqual({ index: 0, keys: [BIKES], relation: "same" });
    const b = await linked([{ n: 1, keys: [BIKES], relation: "same" }, { n: 1, keys: [KEY], relation: "same" }]);
    expect(b).toEqual({ index: 0, keys: [BIKES, KEY], relation: "same" });
  });

  it("unchanged: a single answer is kept as given", async () => {
    expect(await linked([{ n: 1, keys: [BIKES], relation: "same" }])).toEqual({ index: 0, keys: [BIKES], relation: "same" });
  });
});
