/**
 * npm run eval:voice-separation — how well the rules-mode voice score separates a brand's own drafts from the same
 * drafts scored against another brand's profile (see lib/eval/voice-separation.ts). Writes
 * eval-results/voice-separation.json: counts and means only, no email ids. Deterministic and offline.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { brands } from "@/data/brands";
import { loadCorpus } from "@/lib/eval/corpus";
import { voiceSeparation, voiceSeparationInputs } from "@/lib/eval/voice-separation";
import { VOICE_FLOOR } from "@/lib/voice/fidelity";

const result = voiceSeparation(voiceSeparationInputs((set) => loadCorpus(set)), brands.map((b) => b.id), VOICE_FLOOR);
console.log(`\nVoice separation (scorer: ${result.scorer}, current floor ${VOICE_FLOOR.toFixed(1)})\n`);
for (const [id, g] of Object.entries(result.groups)) {
  const t = g.total;
  console.log(`${id}: n=${t.n}, own higher ${t.ownHigher}, tie ${t.tie}, other higher ${t.otherHigher}, mean own ${t.meanOwn}, mean other ${t.meanOther}`);
  for (const s of g.sweep) console.log(`  floor ${s.floor.toFixed(1)}: own ≥ floor ${s.ownPass}/${t.n}, other ≥ floor ${s.otherPass}/${t.n}`);
}
mkdirSync(path.join(process.cwd(), "eval-results"), { recursive: true });
writeFileSync(path.join(process.cwd(), "eval-results", "voice-separation.json"), JSON.stringify(result, null, 2) + "\n");
console.log("\nWrote eval-results/voice-separation.json");
