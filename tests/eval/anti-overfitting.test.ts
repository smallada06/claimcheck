import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { allCorpusItems } from "../helpers";

/**
 * Anti-overfitting guard (BUILD_BRIEF §2, SUPPLEMENT_BRIEF audit item 14): the extractor and verifier must be generic.
 * No code under /lib may reference test-corpus email IDs or quote long test-email strings verbatim, and no other
 * logic folder (app, components, scripts, data outside the corpus) may reference a corpus email ID.
 */
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return p.endsWith(path.join("data", "corpus")) ? [] : filesUnder(p);
    return /\.(ts|tsx|js|json)$/.test(name) ? [p] : [];
  });
}

const read = (dirs: string[]) => dirs.flatMap((d) => filesUnder(path.join(process.cwd(), d))).map((f) => ({ f, text: readFileSync(f, "utf8") }));
const libFiles = read(["lib", "mcp"]);
const lexiconFiles = readdirSync(path.join(process.cwd(), "data"))
  .filter((name) => /^lexicon.*\.ts$/.test(name))
  .map((name) => {
    const f = path.join(process.cwd(), "data", name);
    const text = readFileSync(f, "utf8");
    // Lexicon comments must not quote verbatim corpus text; patterns define detection vocabulary
    const comments = (text.match(/\/\*[\s\S]*?\*\/|\/\/.*/g) || []).join("\n");
    return { f, text: comments };
  });
const logicFiles = read(["lib", "app", "components", "scripts", "data", "mcp"]);
const corpus = allCorpusItems();

/**
 * Generic phrases that were in a /lib file before a later blind set happened to use them as a planted span. Each entry
 * exempts one phrase in one file only, and records the commits showing the code came first.
 */
const PREDATES_CORPUS: Array<{ needle: string; file: string; why: string }> = [
  {
    needle: "seven nights a week",
    file: path.join("lib", "extract", "offer-conditions.ts"),
    why: "pattern-example comment added in 61a4aa8 (Nov 4); Holdout O (HP-01-m2) was written blind in 2bd0bf4 (Nov 13)",
  },
  {
    needle: "saturdays and sundays",
    file: path.join("lib", "runtime", "sla.ts"),
    why: "business-hours comment present since ead504c (Oct 21); Holdout Q was written without reading /lib in 3b99699 (Nov 13)",
  },
  {
    needle: "[needs source]",
    file: path.join("lib", "domain", "labels.ts"),
    why: "the product's own placeholder token, in the labels since f44c7a9 (Oct 21); Holdout R (147bd58, Nov 14) planted an unresolved placeholder",
  },
  {
    needle: "[needs source]",
    file: path.join("lib", "eval", "corpus.ts"),
    why: "the same placeholder token in the corpus error-type notes, which the Holdout R author was allowed to read",
  },
  {
    needle: "€279 for both nights",
    file: path.join("lib", "extract", "families.ts"),
    why: "comment example added in c955d28 (Nov 13, the Holdout O fixes); Holdout Q was written later without reading /lib (3b99699) and quotes the same registry price",
  },
];

describe("anti-overfitting", () => {
  it("found the corpus and the logic sources", () => {
    expect(corpus.length).toBeGreaterThanOrEqual(30);
    expect(libFiles.length).toBeGreaterThan(5);
    expect(lexiconFiles.length).toBeGreaterThanOrEqual(1);
    expect(logicFiles.some((x) => x.f.includes(path.join("data", "corpus")))).toBe(false);
  });

  it("no logic file (lib, app, components, scripts, data outside the corpus, mcp) mentions a corpus email ID", () => {
    for (const { email } of corpus) {
      const id = new RegExp(`(?<![\\w-])${email.id}(?![\\w])`);
      for (const { f, text } of logicFiles) expect(id.test(text), `${email.id} in ${f}`).toBe(false);
    }
  });

  it("no /lib, /mcp, or data/lexicon*.ts file quotes a long test-email string (subjects, preheaders, planted spans ≥ 14 chars)", () => {
    const needles = new Set<string>();
    for (const { email, truth } of corpus) {
      needles.add(email.email.subject);
      needles.add(email.email.preheader);
      for (const m of truth.planted) for (const s of m.spans) if (s.text.length >= 14) needles.add(s.text);
    }
    for (const n of needles) {
      for (const { f, text } of [...libFiles, ...lexiconFiles]) {
        if (PREDATES_CORPUS.some((p) => p.needle === n.toLowerCase() && f.endsWith(p.file))) continue;
        expect(text.toLowerCase().includes(n.toLowerCase()), `"${n}" in ${f}`).toBe(false);
      }
    }
  });
});
