import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { generateDraft } from "@/lib/generate/template";
import { checkEmail } from "@/lib/pipeline";
import { formatMoney } from "@/lib/format";

/**
 * Audit item 5 (independence): the checker re-extracts claims from the final text and never trusts tags or source IDs
 * from the drafter.
 */
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? filesUnder(p) : /\.tsx?$/.test(name) ? [p] : [];
  });
}

describe("checker independence from the drafter", () => {
  it("the extractor, verifier and check pipeline never import the generator or the LLM client", () => {
    const files = [...filesUnder(path.join(process.cwd(), "lib", "extract")), ...filesUnder(path.join(process.cwd(), "lib", "verify")), ...filesUnder(path.join(process.cwd(), "lib", "voice")), ...filesUnder(path.join(process.cwd(), "mcp")), path.join(process.cwd(), "lib", "pipeline.ts"), path.join(process.cwd(), "lib", "domain", "brand-resolver.ts")];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toMatch(/from\s+["']@\/lib\/(?:generate|llm)\//);
    }
  });

  it("no checker file reaches the LLM code (including the sentence pass, lib/llm/triage.ts) by a relative import either", () => {
    const files = [...filesUnder(path.join(process.cwd(), "lib", "extract")), ...filesUnder(path.join(process.cwd(), "lib", "verify")), ...filesUnder(path.join(process.cwd(), "mcp")), path.join(process.cwd(), "lib", "pipeline.ts")];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toMatch(/from\s+["'](?:\.\.?\/)+(?:lib\/)?(?:llm|generate)(?:\/|["'])/);
      expect(text, f).not.toMatch(/\btriage\b["']/);
    }
  });

  it("the sentence pass depends on the checker, never the other way round, and never on the generator", () => {
    const triage = readFileSync(path.join(process.cwd(), "lib", "llm", "triage.ts"), "utf8");
    expect(triage).not.toMatch(/from\s+["']@\/lib\/generate\//);
    // Its claims carry a name the verifier knows from lib/extract, so lib/verify can word their card without lib/llm.
    expect(triage).toMatch(/LLM_SENTENCE_VALUE[^\n]*from\s+["']@\/lib\/extract["']/);
  });

  it("checkEmail takes only the final text: generator tags cannot change a verdict", () => {
    const s = scenarios.find((x) => x.id === "w-holiday-clean")!;
    const g = generateDraft(s.campaign);
    expect(g.usedSourceIds.length).toBeGreaterThan(0);
    expect(checkEmail.length).toBeGreaterThanOrEqual(2);
    const viaGenerator = checkEmail(g.draft, s.campaign);
    const plainCopy = checkEmail({ ...g.draft }, s.campaign);
    expect(viaGenerator).toEqual(plainCopy);
  });

  it("a generated draft edited afterwards is re-checked from its text, even though its tags still claim approved sources", () => {
    const s = scenarios.find((x) => x.id === "cy-december-rates")!;
    const nov = { ...s.campaign, sendDate: "2026-10-20", bookingWindow: { start: "2026-10-20", end: "2026-11-20" }, stayWindow: { start: "2026-11-02", end: "2026-11-20" } };
    const g = generateDraft(nov);
    expect(checkEmail(g.draft, nov).verdicts.every((v) => v.result === "PASS")).toBe(true);
    const tampered = { ...g.draft, body: g.draft.body.replace(formatMoney(159, "USD"), formatMoney(129, "USD")) };
    expect(tampered.body).not.toEqual(g.draft.body);
    const after = checkEmail(tampered, nov);
    // The draft says rooms "start at" the price, so a lower one is a "from" price below the lowest bookable rate (E11).
    expect(after.verdicts.some((v) => v.result === "ESCALATE" && v.reasonCode === "LEGAL_RULE")).toBe(true);
  });
});
