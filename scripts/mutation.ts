/**
 * npm run eval:mutation — mutation and metamorphic robustness testing over every corpus (see lib/eval/mutation.ts).
 * Prints a per-operator table and writes eval-results/mutation.json. Deterministic and offline.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { staticRegistry } from "@/lib/domain/registry";
import { loadCorpus, ORIGINAL_SIX_SETS } from "@/lib/eval/corpus";
import { mutationIntervals, runMutation } from "@/lib/eval/mutation";
import { formatInterval, wilson } from "@/lib/eval/stats";

const t0 = performance.now();
const result = runMutation(
  ORIGINAL_SIX_SETS.map((set) => ({ set, items: loadCorpus(set) })),
  staticRegistry,
);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
console.log(`\nMutation testing: ${result.emails} seed emails, ${Math.round((performance.now() - t0) / 100) / 10} s\n`);
console.log(`${"Operator".padEnd(36)} ${"Kind".padEnd(4)} ${"Mutants".padStart(7)} ${"Killed/kept".padStart(12)} ${"Equiv".padStart(6)} ${"Rate".padStart(7)}`);
for (const o of result.operators) {
  const good = o.kind === "DIR" ? o.killed : o.preserved;
  const denom = o.mutants - o.equivalent;
  console.log(`${o.label.padEnd(36)} ${o.kind.padEnd(4)} ${String(o.mutants).padStart(7)} ${String(good).padStart(12)} ${String(o.equivalent).padStart(6)} ${(denom ? pct(good / denom) : "—").padStart(7)}`);
}
const t = result.totals;
const mi = mutationIntervals(result);
console.log(`\nDIR mutation score: ${t.killed}/${t.dirMutants - t.equivalent} = ${pct(t.score)} (95% CI per variant ${formatInterval(mi.perVariant)}; by seed email ${mi.bySeed ? `${formatInterval(mi.bySeed)}, Deff ${mi.bySeed.designEffect.toFixed(2)}` : "n/a"}; by kind of change ${mi.byKind ? `${formatInterval(mi.byKind)}, Deff ${mi.byKind.designEffect.toFixed(2)}` : "n/a"}); ${t.equivalent} equivalent mutants excluded`);
console.log(`DIR macro score (operators weighted equally): ${pct(t.macroScore)}`);
console.log(`INV preservation:   ${t.preserved}/${t.invMutants} = ${pct(t.preservation)} (95% CI ${formatInterval(wilson(t.preserved, t.invMutants))})`);
console.log("\nSurvivors / violations (first few per operator):");
for (const o of result.operators) for (const e of o.examples) console.log(`  [${o.id}] ${e.set}/${e.emailId}: "${e.original}" → "${e.mutated}" → ${e.result ?? ""} ${e.reasonCode ?? ""}`);
mkdirSync(path.join(process.cwd(), "eval-results"), { recursive: true });
writeFileSync(path.join(process.cwd(), "eval-results", "mutation.json"), JSON.stringify(result, null, 2) + "\n");
console.log("\nWrote eval-results/mutation.json");
