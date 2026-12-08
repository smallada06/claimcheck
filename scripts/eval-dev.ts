/**
 * npx tsx scripts/eval-dev.ts <set> [<set> ...] [--llm] [--no-link] [--out file.json] [--quiet]
 *
 * Development scoring of named corpus sets only. Unlike `npm run eval` it never scores a set that is not named, so a
 * blind set (Holdout P) is not scored by accident while the checker is being changed. Writes nothing unless --out is
 * given. With --llm it runs the same sequence as the review check (extraction pass, sentence pass, source linking);
 * set CLAIMCHECK_LLM_CACHE_DIR to replay model answers.
 */
import { loadEnvConfig } from "@next/env";
import { writeFileSync } from "node:fs";
import { ALL_CORPUS_SETS, loadCorpus, type CorpusSet } from "@/lib/eval/corpus";
import { runEvaluation, runEvaluationWithExtra, type EvalReport } from "@/lib/eval/harness";
import { staticRegistry } from "@/lib/domain/registry";
import { addLinkSummary, llmCheckAndLink, linkingEnabled, NO_LINK_TOTALS, type LinkTotals } from "@/lib/link";
import { llmConfigured } from "@/lib/llm/config";

loadEnvConfig(process.cwd());

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const outIndex = args.indexOf("--out");
const outFile = outIndex >= 0 ? args[outIndex + 1] : undefined;
const sets = args.filter((a, i) => !a.startsWith("--") && !(outIndex >= 0 && i === outIndex + 1)) as CorpusSet[];
const unknown = sets.filter((s) => !ALL_CORPUS_SETS.includes(s));
if (!sets.length || unknown.length) {
  console.error(`Name the sets to score. Unknown: ${unknown.join(", ") || "(none given)"}. Known: ${ALL_CORPUS_SETS.join(", ")}`);
  process.exit(1);
}

function print(r: EvalReport) {
  const m = r.metrics;
  console.log(`${r.set.padEnd(12)} caught ${m.caught}/${m.plantedTotal}  expected verdict ${m.caughtCorrectVerdict}/${m.plantedTotal}  false alarms ${m.falsePositives}/${m.correctTotal}  unlabeled flags ${m.unlabeledFlags}  claims ${m.verdictsTotal}${"llmFailures" in r && r.llmFailures ? `  LLM failures ${String(r.llmFailures)}` : ""}`);
  if (flag("--quiet")) return;
  for (const e of r.emails) for (const p of e.planted) if (!p.caught) console.log(`   MISS ${p.id} [${p.errorType}] ${p.spans.map((s) => JSON.stringify(s.text)).join(", ")} -> ${p.actual}`);
  for (const e of r.emails) for (const c of e.correct) if (c.falsePositive) console.log(`   FP   ${e.id} ${JSON.stringify(c.text)} -> ${c.actual} ${c.reason}`);
}

async function main() {
  const wantLlm = flag("--llm");
  if (wantLlm && !llmConfigured()) {
    console.error("No LLM configured (set CLAIMCHECK_LLM=ollama or an API key).");
    process.exit(1);
  }
  const linking = wantLlm && !flag("--no-link") && linkingEnabled();
  const reports: Record<string, EvalReport> = {};
  const linkTotals: Record<string, LinkTotals> = {};
  for (const set of sets) {
    const items = loadCorpus(set);
    if (!wantLlm) {
      reports[set] = runEvaluation(items, set);
    } else {
      reports[set] = await runEvaluationWithExtra(items, set, async (item) => {
        const r = await llmCheckAndLink(item.email.email, item.email.campaign, staticRegistry, { link: linking });
        if (!r.ok) return null;
        linkTotals[set] = addLinkSummary(linkTotals[set] ?? NO_LINK_TOTALS, r.value.summary);
        return { claims: r.value.check.claims, links: r.value.links };
      });
    }
    print(reports[set]);
    const t = linkTotals[set];
    if (t) console.log(`   linking: asked ${t.asked} in ${t.emails} email(s), ${t.failed} failed call(s) -> ${t.passed} pass, ${t.sourceStatus} source status, ${t.contradiction} contradiction, ${t.closestRecord} closest record`);
  }
  if (outFile) writeFileSync(outFile, JSON.stringify({ mode: wantLlm ? "llm" : "mock", linking, linkTotals, reports }, null, 2) + "\n");
}

void main();
