/**
 * npx tsx scripts/link-debug.ts <set> [...] — for each CLARIFY / NO_SOURCE statement the model was asked about, print
 * what it proposed and what the rules decided (developer aid; needs a model or CLAIMCHECK_LLM_CACHE_DIR; changes nothing).
 * Never run it on a blind set.
 */
import { loadEnvConfig } from "@next/env";
import { loadCorpus, type CorpusSet } from "@/lib/eval/corpus";
import { staticRegistry } from "@/lib/domain/registry";
import { linkNoSourceClaims } from "@/lib/link";
import { factCatalog } from "@/lib/link/catalog";
import { llmCheckClaims } from "@/lib/llm/triage";
import { checkEmail } from "@/lib/pipeline";

loadEnvConfig(process.cwd());

async function main() {
  for (const set of process.argv.slice(2) as CorpusSet[]) {
    for (const item of loadCorpus(set)) {
      const { email, campaign } = item.email;
      const llm = await llmCheckClaims(email, campaign, staticRegistry);
      if (!llm.ok) continue;
      const check = checkEmail(email, campaign, staticRegistry, llm.value.claims);
      const run = await linkNoSourceClaims(email, campaign, staticRegistry, check);
      const catalog = new Map(factCatalog(campaign, staticRegistry).map((e) => [e.key, e]));
      console.log(`\n== ${item.email.id}  asked ${run.summary.asked}${run.summary.error ? `  ERROR ${run.summary.error}` : ""}`);
      check.claims.forEach((c, i) => {
        const before = check.verdicts[i];
        if (!(before.result === "CLARIFY" && before.reasonCode === "NO_SOURCE")) return;
        const after = run.verdicts[i];
        const p = run.proposals.find((x) => x.part === c.part && x.text === c.text);
        console.log(`  ${JSON.stringify(c.text)} [${c.extractor}] -> ${after.result} ${after.reasonCode} ${after.link ? `(${after.link.relation}, guards ${after.link.guards}, ${after.link.outcome})` : "(not covered)"}`);
        for (const r of p?.refs ?? []) console.log(`       ${r.key} ${catalog.get(r.key)?.statement ?? "?"}`);
        if (after.link && after.link.outcome !== "passed") console.log(`       why: ${after.explanation.slice(0, 260)}`);
      });
    }
  }
}

void main();
