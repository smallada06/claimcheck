/** Debug aid: planted mistakes with expected vs. actual reason codes, and unlabeled flags, for one corpus set. */
import { loadCorpus, type CorpusSet } from "@/lib/eval/corpus";
import { runEvaluation } from "@/lib/eval/harness";

const set = (process.argv[2] ?? "v2") as CorpusSet;
const report = runEvaluation(loadCorpus(set), set);
for (const e of report.emails) {
  for (const p of e.planted) {
    const ok = p.actualReasons.includes(p.expectedReason);
    console.log(`${ok ? "ok  " : "DIFF"} ${p.id} ${p.errorType}: expected ${p.expectedReason}, got ${p.actual} ${p.actualReasons.join(",") || "-"}`);
  }
  for (const f of e.unlabeledFlags) console.log(`FLAG ${e.id} "${f.text}" → ${f.result} ${f.reasonCode}`);
}
