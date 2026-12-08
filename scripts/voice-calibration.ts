import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadCorpus } from "@/lib/eval/corpus";
import { agreement } from "@/lib/eval/calibration";
import { isAssessed, scoreVoice } from "@/lib/voice/heuristic";

const dir = path.join(process.cwd(), "eval-results");
const csv = readFileSync(path.join(dir, "voice-human-scores.csv"), "utf8").trim().split(/\r?\n/);
if (csv.shift() !== "rater,emailId,dimension,score") throw new Error("Unexpected voice score CSV header");
const emails = new Map([...loadCorpus("main"), ...loadCorpus("holdout")].map((item) => [item.email.id, item.email]));
const rows = csv.map((line) => {
  const [rater, emailId, dimension, raw] = line.split(",");
  if (!rater || !emailId || !dimension || raw === undefined) throw new Error(`Invalid row: ${line}`);
  if (!emails.has(emailId)) throw new Error(`Unknown email: ${emailId}`);
  const toolDimension = scoreVoice(emails.get(emailId)!.email, emails.get(emailId)!.brandId).dimensions.find((d) => d.id === dimension);
  if (toolDimension === undefined) throw new Error(`Unknown dimension: ${dimension}`);
  // A tone scale the rules could not assess has no tool score to compare with.
  const tool = isAssessed(toolDimension) ? toolDimension.score : null;
  if (raw && (!/^[1-5]$/.test(raw))) throw new Error(`Invalid score: ${raw}`);
  return { rater, emailId, dimension, score: raw ? Number(raw) : null, tool };
});
const scored = rows.filter((r) => r.score !== null);
const comparisons: Array<{ dimension: string; left: string; right: string; n: number; exact: number | null; within1: number | null; quadraticKappa: number | null }> = [];
for (const dimension of [...new Set(scored.map((r) => r.dimension))].sort()) {
  const raters = [...new Set(scored.filter((r) => r.dimension === dimension).map((r) => r.rater))].sort();
  for (let i = 0; i < raters.length; i++) {
    for (const right of [...raters.slice(i + 1), "tool"]) {
      const left = raters[i];
      const leftRows = scored.filter((r) => r.dimension === dimension && r.rater === left);
      const pairs = leftRows.flatMap((r) => {
        if (right === "tool") return r.tool === null ? [] : [[r.score!, r.tool]];
        const match = scored.find((x) => x.dimension === dimension && x.rater === right && x.emailId === r.emailId);
        return match ? [[r.score!, match.score!]] : [];
      });
      if (!pairs.length) continue;
      comparisons.push({ dimension, left, right, ...agreement(pairs.map((p) => p[0]), pairs.map((p) => p[1])) });
    }
  }
}
const result = scored.length ? { status: "scored", n: scored.length, comparisons } : { status: "no human scores yet", n: 0, comparisons: [] };
writeFileSync(path.join(dir, "voice-calibration.json"), JSON.stringify(result, null, 2) + "\n");
console.log(`Voice calibration: ${result.status}; ${result.n} human scores.`);
