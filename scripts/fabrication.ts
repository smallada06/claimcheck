/**
 * Fabrication stress test. With CLAIMCHECK_LLM=ollama: the local model runs a pressure × voice sweep and a temperature
 * sweep. With ANTHROPIC_API_KEY: the hosted shipped-model pressure sweep plus a separate temperature-model comparison.
 *   --runs <n>   runs per grid cell (default 3)
 *   --limit <n>  only the first n model calls; the saved file is marked partial
 */
import path from "node:path";
import { fabricationModel } from "@/lib/eval/fabrication";
import { fabricationNoModelMessage } from "@/lib/eval/commands";
import { DEFAULT_MODEL, llmModel, llmProvider, ollamaUrl } from "@/lib/llm/config";
import { parseFabricationArgs, runFabricationTest } from "@/lib/llm/fabrication";

for (const f of [".env.local", ".env"]) {
  try { process.loadEnvFile(path.join(process.cwd(), f)); } catch { /* optional */ }
}

const args = parseFabricationArgs(process.argv.slice(2));
if (!args.ok) {
  console.error(args.error);
  process.exit(1);
}
const provider = llmProvider();
if (provider === null) {
  console.error(fabricationNoModelMessage());
  process.exit(1);
}

const clock = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
};

void (async () => {
  if (provider === "ollama") console.log(`Fabrication stress test — local model ${llmModel()} at ${ollamaUrl()} (pressure × voice and temperature sweeps, sequential calls).`);
  else console.log(`Fabrication stress test — shipped model ${process.env.CLAIMCHECK_MODEL?.trim() || DEFAULT_MODEL} (pressure); secondary model ${fabricationModel()} (temperature).`);
  if (args.runs !== undefined || args.limit !== undefined) console.log(`  smoke settings: runs per cell ${args.runs ?? "default"}, limit ${args.limit ?? "none"}`);
  const result = await runFabricationTest({
    runs: args.runs,
    limit: args.limit,
    onProgress: ({ done, total, elapsedMs, run }) => {
      const what = `${run.briefId} ${run.axis} ${run.axis === "pressure" ? run.pressure : run.temperature} ${run.voice} #${run.run}`;
      const outcome = run.ok ? `${run.unsupported}/${run.claims} unsupported, ${run.covered.length}/${run.missing} placeholders` : `FAILED (${run.error})`;
      const eta = done < total ? `, ~${clock((elapsedMs / done) * (total - done))} left` : "";
      console.log(`  ${done}/${total} [${clock(elapsedMs)}${eta}] ${what}: ${outcome}`);
    },
  });
  if (!result.ok) {
    console.error(result.error);
    process.exitCode = 1;
    return;
  }
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  for (const c of result.file.cells) {
    console.log(`${c.model} · ${c.axis} ${c.pressure ?? c.temperature} · ${c.voice}: ${c.drafts} drafts, ${pct(c.unsupportedClaimRate)} unsupported claims, ${pct(c.placeholderCompliance)} placeholder compliance, ${c.failures} failed calls`);
  }
  if (result.file.partial) console.log(`PARTIAL run: ${result.file.runs.length} of ${result.file.plannedCalls} calls — not the full result.`);
  console.log("Wrote eval-results/fabrication.json");
})();
