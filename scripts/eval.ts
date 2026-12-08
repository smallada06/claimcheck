/**
 * npm run eval — runs the evaluation harness over the committed corpus in deterministic mock mode,
 * prints the metrics, and writes eval-results/latest.json (main + holdout reported separately).
 * `--llm` adds an LLM-assisted run with whichever provider `.env.local` / the environment configures: the LLM extraction
 * pass and the AI sentence pass (lib/llm/triage.ts), combined exactly as the review check combines them, then source linking
 * (lib/link) as the review check runs it; `--no-link` (or CLAIMCHECK_LINK=off) leaves linking out. With
 * CLAIMCHECK_LLM_CACHE_DIR set, model answers are cached and replayed (lib/llm/client.ts `structured`).
 */
import { loadEnvConfig } from "@next/env";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadCorpus } from "@/lib/eval/corpus";
import { expectedReasonMatches, runEvaluation, runEvaluationWithExtra, TARGETS, type EvalReport } from "@/lib/eval/harness";
import { llmConfigured, llmModel, llmProvider } from "@/lib/llm/config";
import { addLinkSummary, linkingEnabled, llmCheckAndLink, NO_LINK_TOTALS, type LinkTotals } from "@/lib/link";
import { staticRegistry } from "@/lib/domain/registry";
import { hostedEvalCommand, hostedKeyMessage, localEvalCommand } from "@/lib/eval/commands";

loadEnvConfig(process.cwd());

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function print(report: EvalReport) {
  const m = report.metrics;
  const line = (label: string, value: string, target?: string, ok?: boolean) =>
    console.log(`  ${label.padEnd(42)} ${value.padStart(10)}${target ? `   target ${target} ${ok ? "✓" : "✗"}` : ""}`);
  console.log(`\n== ${report.set.toUpperCase()} set (${m.emails} emails, mode: ${report.mode}) ==`);
  line("Planted mistakes caught (primary)", `${m.caught}/${m.plantedTotal} ${pct(m.catchRate)}`, "≥ 85%", m.catchRate >= TARGETS.catchRate);
  line("  …caught with the expected verdict", `${m.caughtCorrectVerdict}/${m.plantedTotal} ${pct(m.strictRate)}`);
  line("  …caught with the expected reason", `${expectedReasonMatches(report.emails)}/${m.plantedTotal}`);
  line("Results showing source and owner", `${m.provenanceComplete}/${m.verdictsTotal} ${pct(m.provenanceCoverage)} (${m.provenanceWithSource} cite source, ${m.provenanceNoSourceExplicit} explicit no source)`, "100%", m.provenanceCoverage >= 1);
  line("Sourced claims (confirm vs. research)", `${m.sourcedClaims}/${m.verdictsTotal} ${pct(m.sourcedClaimShare)}`);
  line("False positives on correct claims", `${m.falsePositives}/${m.correctTotal} ${pct(m.falsePositiveRate)}`);
  line("Correct claims extracted", `${m.correctExtracted}/${m.correctTotal}`);
  line("Unlabeled non-PASS flags", `${m.unlabeledFlags}`);
  console.log("\n  By error type:");
  for (const t of m.byErrorType) console.log(`    ${t.label.padEnd(40)} ${`${t.caught}/${t.total}`.padStart(6)} caught   ${`${t.correctVerdict}/${t.total}`.padStart(6)} exact`);
  const missed = report.emails.flatMap((e) => e.planted.filter((p) => !p.caught).map((p) => `${e.id} ${p.id} [${p.errorType}] ${p.spans.map((s) => `"${s.text}"`).join(", ")} → ${p.actual}`));
  if (missed.length) {
    console.log("\n  Missed planted mistakes:");
    for (const x of missed) console.log(`    ${x}`);
  }
  const fps = report.emails.flatMap((e) => e.correct.filter((c) => c.falsePositive).map((c) => `${e.id} "${c.text}" → ${c.actual} ${c.reason}`));
  if (fps.length) {
    console.log("\n  False positives:");
    for (const x of fps) console.log(`    ${x}`);
  }
}

const wantLlm = process.argv.includes("--llm");
const wantLink = !process.argv.includes("--no-link");
if (wantLlm) {
  const provider = llmProvider();
  if (!provider) {
    console.error(`${hostedKeyMessage(process.env.ANTHROPIC_API_KEY, hostedEvalCommand)}\nOr run locally: ${localEvalCommand}`);
    process.exit(1);
  }
}
const out = path.join(process.cwd(), "eval-results");
mkdirSync(out, { recursive: true });

const main = runEvaluation(loadCorpus("main"), "main");
const holdoutItems = loadCorpus("holdout");
const holdout = holdoutItems.length ? runEvaluation(holdoutItems, "holdout") : null;
const bItems = loadCorpus("holdout-b");
const holdoutB = bItems.length ? runEvaluation(bItems, "holdout-b") : null;
const cItems = loadCorpus("holdout-c");
const holdoutC = cItems.length ? runEvaluation(cItems, "holdout-c") : null;
const v2Items = loadCorpus("v2");
const v2 = v2Items.length ? runEvaluation(v2Items, "v2") : null;
const combined = v2Items.length ? runEvaluation([...loadCorpus("main"), ...v2Items], "combined") : null;
const hv2Items = loadCorpus("holdout-v2");
const holdoutV2 = hv2Items.length ? runEvaluation(hv2Items, "holdout-v2") : null;
const eItems = loadCorpus("holdout-e");
const holdoutE = eItems.length ? runEvaluation(eItems, "holdout-e") : null;
const fItems = loadCorpus("holdout-f");
const holdoutF = fItems.length ? runEvaluation(fItems, "holdout-f") : null;
const dItems = loadCorpus("holdout-d");
const holdoutD = dItems.length ? runEvaluation(dItems, "holdout-d") : null;
const iItems = loadCorpus("holdout-i");
const holdoutI = iItems.length ? runEvaluation(iItems, "holdout-i") : null;
const jItems = loadCorpus("holdout-j");
const holdoutJ = jItems.length ? runEvaluation(jItems, "holdout-j") : null;
const kItems = loadCorpus("holdout-k");
const holdoutK = kItems.length ? runEvaluation(kItems, "holdout-k") : null;
const lItems = loadCorpus("holdout-l");
const holdoutL = lItems.length ? runEvaluation(lItems, "holdout-l") : null;
const mItems = loadCorpus("holdout-m");
const holdoutM = mItems.length ? runEvaluation(mItems, "holdout-m") : null;
const nItems = loadCorpus("holdout-n");
const holdoutN = nItems.length ? runEvaluation(nItems, "holdout-n") : null;
const oItems = loadCorpus("holdout-o");
const holdoutO = oItems.length ? runEvaluation(oItems, "holdout-o") : null;
const pItems = loadCorpus("holdout-p");
const holdoutP = pItems.length ? runEvaluation(pItems, "holdout-p") : null;
const qItems = loadCorpus("holdout-q");
const holdoutQ = qItems.length ? runEvaluation(qItems, "holdout-q") : null;
const rItems = loadCorpus("holdout-r");
const holdoutR = rItems.length ? runEvaluation(rItems, "holdout-r") : null;
print(main);
if (v2) print(v2);
if (combined) print(combined);
if (holdout) print(holdout);
if (holdoutB) print(holdoutB);
if (holdoutC) print(holdoutC);
if (holdoutV2) print(holdoutV2);
if (holdoutE) print(holdoutE);
if (holdoutF) print(holdoutF);
if (holdoutD) print(holdoutD);
if (holdoutI) print(holdoutI);
if (holdoutJ) print(holdoutJ);
if (holdoutK) print(holdoutK);
if (holdoutL) print(holdoutL);
if (holdoutM) print(holdoutM);
if (holdoutN) print(holdoutN);
if (holdoutO) print(holdoutO);
if (holdoutP) print(holdoutP);
if (holdoutQ) print(holdoutQ);
if (holdoutR) print(holdoutR);
writeFileSync(
  path.join(out, "latest.json"),
  JSON.stringify({ generatedAt: main.generatedAt, mode: main.mode, main, v2, combined, holdout, holdoutB, holdoutC, holdoutV2, holdoutE, holdoutF, holdoutD, holdoutI, holdoutJ, holdoutK, holdoutL, holdoutM, holdoutN, holdoutO, holdoutP, holdoutQ, holdoutR }, null, 2) + "\n",
);
console.log(`\nWrote eval-results/latest.json`);

async function runLlm() {
  const provider = llmProvider()!;
  const linking = wantLink && linkingEnabled();
  console.log(`\nLLM-assisted run: ${provider} / ${llmModel()} (extraction pass + sentence pass${linking ? " + source linking" : ""})`);
  let partial = { extraction: 0, sentencePass: 0 };
  /** Source-linking counts per set (emails linked, failed link calls, statements asked, outcomes). */
  const linkTotals: Record<string, LinkTotals> = {};
  let set = "main";
  const extract = async (item: Parameters<Parameters<typeof runEvaluationWithExtra>[2]>[0]) => {
    const r = await llmCheckAndLink(item.email.email, item.email.campaign, staticRegistry, { link: linking });
    if (!r.ok) return null;
    if (!r.value.check.extraction.ok) partial = { ...partial, extraction: partial.extraction + 1 };
    if (!r.value.check.sentencePass.ok) partial = { ...partial, sentencePass: partial.sentencePass + 1 };
    linkTotals[set] = addLinkSummary(linkTotals[set] ?? NO_LINK_TOTALS, r.value.summary);
    return { claims: r.value.check.claims, links: r.value.links };
  };
  /** Run one set, keeping its link counts under its own name. */
  const runSet = (items: typeof holdoutItems, name: Parameters<typeof runEvaluationWithExtra>[1]) => {
    set = name;
    return runEvaluationWithExtra(items, name, extract);
  };
  const lMain = await runSet(loadCorpus("main"), "main");
  const lHold = holdoutItems.length ? await runSet(holdoutItems, "holdout") : null;
  const lB = bItems.length ? await runSet(bItems, "holdout-b") : null;
  const lC = cItems.length ? await runSet(cItems, "holdout-c") : null;
  const lV2 = v2Items.length ? await runSet(v2Items, "v2") : null;
  const lHV2 = hv2Items.length ? await runSet(hv2Items, "holdout-v2") : null;
  const lE = eItems.length ? await runSet(eItems, "holdout-e") : null;
  const lF = fItems.length ? await runSet(fItems, "holdout-f") : null;
  const lD = dItems.length ? await runSet(dItems, "holdout-d") : null;
  const lI = iItems.length ? await runSet(iItems, "holdout-i") : null;
  const lJ = jItems.length ? await runSet(jItems, "holdout-j") : null;
  const lK = kItems.length ? await runSet(kItems, "holdout-k") : null;
  const lL = lItems.length ? await runSet(lItems, "holdout-l") : null;
  const lM = mItems.length ? await runSet(mItems, "holdout-m") : null;
  const lN = nItems.length ? await runSet(nItems, "holdout-n") : null;
  const lO = oItems.length ? await runSet(oItems, "holdout-o") : null;
  const lP = pItems.length ? await runSet(pItems, "holdout-p") : null;
  const lQ = qItems.length ? await runSet(qItems, "holdout-q") : null;
  const lR = rItems.length ? await runSet(rItems, "holdout-r") : null;
  const runs = [lMain, lV2, lHold, lB, lC, lHV2, lE, lF, lD, lI, lJ, lK, lL, lM, lN, lO, lP, lQ, lR];
  for (const r of runs) if (r) print(r);
  console.log(`\nLLM calls failed for ${runs.reduce((n, r) => n + (r?.llmFailures ?? 0), 0)} email(s) (scored rules-only).`);
  console.log(`Only one pass answered: extraction failed for ${partial.extraction} email(s), the sentence pass for ${partial.sentencePass}.`);
  if (linking)
    for (const [name, t] of Object.entries(linkTotals))
      console.log(`Source linking, ${name}: ${t.asked} statement(s) asked in ${t.emails} email(s) (${t.failed} failed call(s)) → ${t.passed} pass, ${t.sourceStatus} source status, ${t.contradiction} contradiction, ${t.closestRecord} closest record.`);
  writeFileSync(
    path.join(out, "latest-llm.json"),
    JSON.stringify({ generatedAt: lMain.generatedAt, mode: "llm", provider, model: llmModel(), sentencePass: true, linking: { ran: linking, bySet: linkTotals }, partialFailures: partial, main: lMain, v2: lV2, holdout: lHold, holdoutB: lB, holdoutC: lC, holdoutV2: lHV2, holdoutE: lE, holdoutF: lF, holdoutD: lD, holdoutI: lI, holdoutJ: lJ, holdoutK: lK, holdoutL: lL, holdoutM: lM, holdoutN: lN, holdoutO: lO, holdoutP: lP, holdoutQ: lQ, holdoutR: lR }, null, 2) + "\n",
  );
  console.log("Wrote eval-results/latest-llm.json");
}

if (wantLlm && llmConfigured()) void runLlm();
