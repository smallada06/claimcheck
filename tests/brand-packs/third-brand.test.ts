import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { brandPacks } from "@/data/brand-packs";
import { Brand, Property, Source } from "@/lib/domain/schemas";
import { generateDraft } from "@/lib/generate/template";
import { checkEmail } from "@/lib/pipeline";
import { scoreVoice } from "@/lib/voice/heuristic";
import { exampleBrand, exampleCampaign, exampleProperty, exampleRegistry, exampleSources } from "../fixtures/example-brand";
import { wNov } from "../helpers";

/** F15: a third brand added as data only (test fixture) works end to end with no code changes. */
const footerText = "\n\nExample Stays Riverton · 300 River Road, Riverton\nTerms and conditions apply.\nUnsubscribe";

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? filesUnder(p) : /\.tsx?$/.test(name) ? [p] : [];
  });
}

describe("brand packs — a test-only third brand", () => {
  it("is plain data that validates against the same schemas as the real packs", () => {
    expect(() => Brand.parse(exampleBrand)).not.toThrow();
    expect(() => Property.parse(exampleProperty)).not.toThrow();
    expect(() => z.array(Source).parse(exampleSources)).not.toThrow();
    for (const p of brandPacks) expect(() => Brand.parse(p), p.id).not.toThrow();
  });

  it("needs no code change: no file under lib/, app/, components/ or mcp/ mentions it, or hard-codes a registered brand id", () => {
    const files = ["lib", "app", "components", "mcp"].flatMap((d) => filesUnder(path.join(process.cwd(), d)));
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      expect(text.includes("example-stays"), f).toBe(false);
      for (const p of brandPacks) expect(text.includes(`"${p.id}"`), `${p.id} hard-coded in ${f}`).toBe(false);
    }
  });

  it("the template drafter writes in the new brand's copy, from its approved sources and registered links, and every claim passes", () => {
    const g = generateDraft(exampleCampaign, { registry: exampleRegistry });
    expect(g.draft.subject).toBe("Midweek Reset at Example Stays Riverton");
    expect(g.draft.body).toContain("A calm base in Riverton, for as long as you need it.");
    expect(g.draft.body).toContain("Reserve: https://example-stays.example/riverton/book");
    const r = checkEmail(g.draft, exampleCampaign, exampleRegistry);
    expect(r.verdicts.filter((v) => v.result !== "PASS").map((v) => v.reasonCode)).toEqual([]);
    expect(r.claims.length).toBeGreaterThan(4);
  });

  it("verifies its facts, routes to franchisee owners, enforces its exclusive vocabulary and its link domain in both directions", () => {
    const own = checkEmail(
      { subject: "Settle in", preheader: "Studios from $179", body: `Studios are $179 per night with no resort fees. Book your Stay Studio at https://example-stays.example/riverton/book. Enjoy the rooftop pool.${footerText}` },
      exampleCampaign,
      exampleRegistry,
    );
    const by = (t: string) => own.verdicts[own.claims.findIndex((c) => c.text.includes(t))];
    expect(by("$179 per night")).toMatchObject({ result: "PASS", ownerId: "own-revenue-fr" });
    expect(by("Stay Studio").result).toBe("PASS");
    expect(by("example-stays.example").result).toBe("PASS");
    expect(by("rooftop pool")).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE", ownerId: "own-propops-fr" });

    const intoW = checkEmail({ subject: "W", preheader: "W", body: "Book your Stay Studio at https://example-stays.example/riverton/book today." }, wNov, exampleRegistry);
    const reasons = Object.fromEntries(intoW.claims.map((c, i) => [c.text, intoW.verdicts[i].reasonCode]));
    expect(reasons["Stay Studio"]).toBe("CONTRADICTS_SOURCE");
    expect(reasons["https://example-stays.example/riverton/book"]).toBe("UNAPPROVED_LINK");

    const wTerm = checkEmail({ subject: "x", preheader: "x", body: `Ask the W Insider for tips.${footerText}` }, exampleCampaign, exampleRegistry);
    expect(wTerm.verdicts.find((_, i) => wTerm.claims[i].text === "W Insider")?.reasonCode).toBe("CONTRADICTS_SOURCE");
  });

  it("is scored by the voice rubric from its own pack", () => {
    const g = generateDraft(exampleCampaign, { registry: exampleRegistry });
    const v = scoreVoice(g.draft, "example-stays", exampleRegistry);
    expect(v.brandId).toBe("example-stays");
    expect(v.dimensions.find((d) => d.id === "register")?.explanation).toMatch(/Example-register/);
  });
});
