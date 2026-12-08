/**
 * npm run eval:ablation — score every corpus with one verification layer removed at a time (see lib/eval/ablation.ts),
 * print the table and write eval-results/ablation.json. Deterministic and offline; takes a few seconds.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { staticRegistry } from "@/lib/domain/registry";
import { runAblation } from "@/lib/eval/ablation";
import { loadCorpus, ORIGINAL_SIX_SETS } from "@/lib/eval/corpus";
import { wilson, formatInterval } from "@/lib/eval/stats";

const result = runAblation(
  ORIGINAL_SIX_SETS.map((set) => ({ set, items: loadCorpus(set) })),
  staticRegistry,
);

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
console.log(`\nAblation over ${result.sets.join(", ")} (each email once)\n`);
console.log(`${"Configuration".padEnd(24)} ${"Caught".padStart(9)} ${"rate (95% CI)".padStart(22)} ${"Exact".padStart(9)} ${"FP".padStart(9)}`);
for (const r of result.runs) {
  const p = r.pooled;
  console.log(
    `${r.label.padEnd(24)} ${`${p.caught}/${p.plantedTotal}`.padStart(9)} ${`${pct(p.catchRate)} (${formatInterval(wilson(p.caught, p.plantedTotal))})`.padStart(22)} ${`${p.caughtCorrectVerdict}/${p.plantedTotal}`.padStart(9)} ${`${p.falsePositives}/${p.correctTotal}`.padStart(9)}`,
  );
}
const full = result.runs[0];
console.log("\nMistakes each configuration misses that the full system catches, by error type:");
for (const r of result.runs.slice(1)) {
  const lost = r.byErrorType
    .map((t) => ({ t, full: full.byErrorType.find((f) => f.errorType === t.errorType)!.caught }))
    .filter((x) => x.t.caught < x.full)
    .map((x) => `${x.t.label} ${x.full - x.t.caught}/${x.t.total}`);
  console.log(`  ${r.label.padEnd(22)} ${lost.join(" · ") || "none"}`);
}
mkdirSync(path.join(process.cwd(), "eval-results"), { recursive: true });
writeFileSync(path.join(process.cwd(), "eval-results", "ablation.json"), JSON.stringify(result, null, 2) + "\n");
console.log("\nWrote eval-results/ablation.json");
