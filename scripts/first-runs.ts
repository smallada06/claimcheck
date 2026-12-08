/**
 * npx tsx scripts/first-runs.ts — recover each fresh test set's FIRST evaluation run from git history and write
 * eval-results/first-runs.json. A first run is the only uncontaminated generalization estimate for a set: once its
 * misses drive a fix, its later numbers are in-sample. Each entry names the commit that added the set and the commit +
 * file that first recorded its results, so every number can be re-derived with `git show <commit>:<file>`.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import type { EvalFile } from "@/lib/eval/load";

interface Spec {
  set: string;
  label: string;
  /** "fresh": unseen phrasing of known error types. "new-types": error types whose detectors didn't exist yet. */
  kind: "fresh" | "new-types";
  /** Where the first run was recorded. */
  commit: string;
  file: string;
  key: keyof EvalFile;
  note: string;
}

const SPECS: Spec[] = [
  { set: "holdout", label: "Holdout A", kind: "fresh", commit: "f8d4300", file: "eval-results/latest.json", key: "holdout", note: "Written after the first extractor; phrased differently from the main corpus." },
  { set: "holdout-b", label: "Holdout B", kind: "fresh", commit: "18b1d5c", file: "eval-results/latest.json", key: "holdoutB", note: "Written after the M10a extractor iteration, committed before any run." },
  { set: "holdout-c", label: "Holdout C", kind: "fresh", commit: "2914393", file: "eval-results/baseline-before-hc-fixes.json", key: "holdoutC", note: "Deliberately phrased away from Holdout B's misses (whirlpool, sauna, OTA comparisons)." },
  { set: "holdout-v2", label: "Holdout v2", kind: "fresh", commit: "2ce66f9", file: "eval-results/latest.json", key: "holdoutV2", note: "Written after the sponsor-feedback detectors and the unreviewed-sentence safety net." },
  { set: "holdout-e", label: "Holdout E", kind: "new-types", commit: "4391ebb", file: "eval-results/latest.json", key: "holdoutE", note: "Audience eligibility (S10), written blind by a different model (GPT-6 Sol) before the check existed." },
  { set: "holdout-f", label: "Holdout F", kind: "new-types", commit: "b53c509", file: "eval-results/latest.json", key: "holdoutF", note: "\"From\" prices below the lowest valid rate (G1), written blind by GPT-6 Sol before the rule was enforced. Caught as wrong prices; the reason codes were wrong (0/5 LEGAL_RULE)." },
  { set: "holdout-i", label: "Holdout I", kind: "new-types", commit: "0c31049", file: "eval-results/latest.json", key: "holdoutI", note: "Partner names and third-party marks (Release 5), written blind by Gemini 3.8 Flash from the IP policy and /data before the detector existed." },
  { set: "v2", label: "Corpus v2", kind: "new-types", commit: "7939af6", file: "eval-results/baseline-v2-before-detectors.json", key: "v2", note: "Six new error types (links, exceptions, opt-ins, placeholders, edits after a check) run before their detectors existed." },
];

/** Run git with an argument list (no shell, so format strings need no quoting). */
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();

const sets = SPECS.map((s) => {
  const file = JSON.parse(git("show", `${s.commit}:${s.file}`)) as EvalFile;
  const report = file[s.key] as EvalFile["main"] | null | undefined;
  if (!report) throw new Error(`${s.key} missing in ${s.commit}:${s.file}`);
  const m = report.metrics;
  // The commit that first added the set's emails (the set was "written" then).
  const [writtenCommit, writtenDate] = git("log", "--diff-filter=A", "--format=%h|%ad", "--date=short", "--", `data/corpus/${s.set}/emails`).split("\n").at(-1)!.split("|");
  const [, recordedDate] = git("log", "-1", "--format=%h|%ad", "--date=short", s.commit).split("|");
  return {
    set: s.set,
    label: s.label,
    kind: s.kind,
    note: s.note,
    written: { commit: writtenCommit, date: writtenDate },
    firstRun: { commit: s.commit, date: recordedDate, file: s.file, key: s.key },
    metrics: {
      emails: m.emails,
      caught: m.caught,
      plantedTotal: m.plantedTotal,
      caughtCorrectVerdict: m.caughtCorrectVerdict,
      falsePositives: m.falsePositives,
      correctTotal: m.correctTotal,
      correctExtracted: m.correctExtracted,
    },
  };
});

const out = path.join(process.cwd(), "eval-results", "first-runs.json");
writeFileSync(out, JSON.stringify({ generatedBy: "scripts/first-runs.ts", sets }, null, 2) + "\n");
for (const s of sets) console.log(`${s.label.padEnd(11)} ${s.kind.padEnd(9)} written ${s.written.commit} ${s.written.date} · first run ${s.firstRun.commit} ${s.firstRun.date}: caught ${s.metrics.caught}/${s.metrics.plantedTotal}, FP ${s.metrics.falsePositives}/${s.metrics.correctTotal}`);
console.log(`Wrote ${path.relative(process.cwd(), out)}`);
