import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { AUTHORITY_MAP } from "@/lib/authority/map";
import { brandPacks } from "@/data/brand-packs";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { buildDrafterPrompt } from "@/lib/llm/drafter-prompt";
import { exampleCampaign, exampleRegistry } from "../fixtures/example-brand";

const headings = ["Role", "Goal", "Process", "Authoritative sources by content type", "Do not", "When unsure", "Output format"];

describe("data-rendered drafter prompt", () => {
  it("includes every authority category and owner route", () => {
    const prompt = buildDrafterPrompt(scenarios[0].campaign, staticRegistry);
    for (const rule of AUTHORITY_MAP) expect(prompt).toContain(`(${rule.category}) → ${rule.authorityLabel}`);
  });

  it("has the required sections in order and gives a no-guess marker", () => {
    const prompt = buildDrafterPrompt(scenarios[0].campaign, staticRegistry);
    const positions = headings.map((heading) => prompt.indexOf(`## ${heading}\n`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(prompt).toContain("[NEEDS SOURCE:");
    expect(prompt).toContain("## Creative latitude by element");
    expect(prompt).toContain("prices: locked");
  });

  it("renders a third brand and its campaign without code changes", () => {
    const prompt = buildDrafterPrompt(exampleCampaign, exampleRegistry);
    expect(prompt).toContain("Example Stays");
    expect(prompt).toContain("calm, warm, uncluttered");
    expect(prompt).toContain("approved, in-scope source values");
  });

  it("keeps brand ids in data, never in the prompt builder code", () => {
    const builder = readFileSync(path.join(process.cwd(), "lib", "llm", "drafter-prompt.ts"), "utf8");
    for (const pack of brandPacks) expect(builder).not.toContain(pack.id);
  });
});
