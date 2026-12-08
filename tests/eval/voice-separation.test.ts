import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { brands } from "@/data/brands";
import { loadCorpus } from "@/lib/eval/corpus";
import { voiceSeparation, voiceSeparationInputs, type VoiceSeparationFile } from "@/lib/eval/voice-separation";
import { VOICE_FLOOR } from "@/lib/voice/fidelity";

const committed = JSON.parse(readFileSync(path.join(process.cwd(), "eval-results", "voice-separation.json"), "utf8")) as VoiceSeparationFile;

describe("voice separation (eval-results/voice-separation.json)", () => {
  it("the committed file matches a fresh run (re-run `npm run eval:voice-separation` after a voice, brand-pack or corpus change)", () => {
    const fresh = voiceSeparation(voiceSeparationInputs((set) => loadCorpus(set)), brands.map((b) => b.id), VOICE_FLOOR);
    expect(committed).toEqual(JSON.parse(JSON.stringify(fresh)));
  }, 60_000);

  it("records the current floor", () => {
    expect(committed.floor).toBe(VOICE_FLOOR);
    expect(committed.scorer).toBe("heuristic");
  });

  it("at the current floor, more development drafts reach it on their own brand's profile than on another brand's", () => {
    const row = committed.groups.development.sweep.find((s) => s.floor === VOICE_FLOOR)!;
    expect(row).toBeDefined();
    expect(row.ownPass).toBeGreaterThan(row.otherPass);
  });

  it("holds counts and means only: no email ids or per-email rows", () => {
    const text = JSON.stringify(committed);
    expect(text).not.toMatch(/"id"|emailId|"[A-Z]{2,3}-[A-Z]?\d{2}/);
    for (const g of Object.values(committed.groups)) {
      expect(Object.keys(g).sort()).toEqual(["byBrand", "sets", "sweep", "total"]);
      expect(g.total.ownHigher + g.total.tie + g.total.otherHigher).toBe(g.total.n);
    }
  });
});
