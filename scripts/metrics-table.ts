/**
 * Prints a Markdown table of the metrics in an eval results file (default eval-results/latest.json), so reports quote
 * computed numbers rather than hand-typed ones. Usage: tsx scripts/metrics-table.ts [file]
 */
import { readFileSync } from "node:fs";
import type { EvalFile } from "@/lib/eval/load";
import type { EvalReport } from "@/lib/eval/harness";
import { expectedReasonMatches } from "@/lib/eval/harness";

const file = JSON.parse(readFileSync(process.argv[2] ?? "eval-results/latest.json", "utf8")) as EvalFile;
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");
const rows: Array<[string, EvalReport | null | undefined]> = [
  ["Original corpus", file.main],
  ["Corpus v2", file.v2],
  ["Original + v2", file.combined],
  ["Holdout A", file.holdout],
  ["Holdout B", file.holdoutB],
  ["Holdout C", file.holdoutC],
  ["Holdout v2", file.holdoutV2],
  ["Holdout E", file.holdoutE],
  ["Holdout F", file.holdoutF],
  ["Holdout D", file.holdoutD],
  ["Holdout I", file.holdoutI],
  ["Holdout J", file.holdoutJ],
  ["Holdout K (red-team)", file.holdoutK],
  ["Holdout L (blind, other model)", file.holdoutL],
  ["Holdout M (red-team paraphrase)", file.holdoutM],
  ["Holdout N (blind, Claude Opus 5.5)", file.holdoutN],
  ["Holdout O (blind, Claude Opus 5.5)", file.holdoutO],
  ["Holdout P (development since Nov 14; first runs frozen)", file.holdoutP],
  ["Holdout Q (development, Claude Opus 5.5)", file.holdoutQ],
  ["Holdout R (blind, Claude Opus 5.5)", file.holdoutR],
];
console.log("| Set | Emails | Planted caught (≥ 85%) | Expected verdict | Expected reason | False positives | Provenance (source / no-source) | Sourced claims | Correct claims extracted |");
console.log("|---|---|---|---|---|---|---|---|---|");
for (const [label, r] of rows) {
  if (!r) continue;
  const m = r.metrics;
  const provSplit = `${m.provenanceComplete} / ${m.verdictsTotal} (${m.provenanceWithSource ?? m.provenanceComplete} src / ${m.provenanceNoSourceExplicit ?? 0} no-src)`;
  const sourced = `${m.sourcedClaims ?? "—"} / ${m.verdictsTotal} (${pct(m.sourcedClaims ?? 0, m.verdictsTotal)})`;
  console.log(
    `| ${label} | ${m.emails} | ${m.caught} / ${m.plantedTotal} (${pct(m.caught, m.plantedTotal)}) | ${m.caughtCorrectVerdict} / ${m.plantedTotal} | ${expectedReasonMatches(r.emails)} / ${m.plantedTotal} | ${m.falsePositives} / ${m.correctTotal} (${pct(m.falsePositives, m.correctTotal)}) | ${provSplit} | ${sourced} | ${m.correctExtracted} / ${m.correctTotal} |`,
  );
}
console.log(`\n_Generated ${file.generatedAt}, ${file.mode} mode._`);
