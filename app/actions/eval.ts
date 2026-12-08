"use server";

import { mkdirSync, writeFileSync } from "node:fs";
import { plural } from "@/lib/format";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ALL_CORPUS_SETS, loadCorpus, type CorpusItem, type CorpusSet } from "@/lib/eval/corpus";
import { runEvaluation, runEvaluationWithExtra, type EvalReport } from "@/lib/eval/harness";
import { llmConfigured, llmModel, llmProvider } from "@/lib/llm/config";
import { addLinkSummary, linkingEnabled, llmCheckAndLink, NO_LINK_TOTALS, type LinkTotals } from "@/lib/link";
import { runFabricationTest } from "@/lib/llm/fabrication";
import { EVAL_SET_KEY, type EvalFile, type EvalSetKey } from "@/lib/eval/load";
import { effectiveRegistry, logActivity, updateState } from "@/lib/runtime/store";
import { staticRegistry } from "@/lib/domain/registry";
import { runtimeDir } from "@/lib/runtime/paths";
import { fabricationRuntimePath } from "@/lib/eval/fabrication";
import { currentPersona } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";

/**
 * One evaluation run of each kind at a time, per server process (a second tab or visitor is refused, not queued). Kept on
 * globalThis so every module copy in the process shares it; cleared in `finally`, so a failed run never leaves it set.
 */
const inFlight = globalThis as typeof globalThis & { __claimcheckEvalRun?: boolean; __claimcheckFabricationRun?: boolean };

/**
 * Re-run the evaluation over the committed corpus. Uses the committed registry (not demo overrides), so the
 * numbers are comparable run to run; a note is added if overrides exist.
 */
export async function runEvalAction(input: unknown = {}): Promise<{ ok: true; generatedAt: string; overridesIgnored: boolean; note?: string } | { ok: false; error: string }> {
  const { llm } = z.object({ llm: z.boolean().default(false) }).parse(input ?? {});
  // Rules mode is open to every persona (it is run live in demos); the model run makes a model call per email.
  if (llm) {
    const perm = can(await currentPersona(), "runEvaluation");
    if (!perm.ok) return { ok: false, error: perm.reason };
  }
  if (inFlight.__claimcheckEvalRun) return { ok: false, error: "An evaluation is already running. Wait for it to finish, then refresh." };
  inFlight.__claimcheckEvalRun = true;
  try {
    return await runEvaluationNow(llm);
  } finally {
    inFlight.__claimcheckEvalRun = false;
  }
}

async function runEvaluationNow(llm: boolean): Promise<{ ok: true; generatedAt: string; overridesIgnored: boolean; note?: string }> {
  const items = Object.fromEntries(ALL_CORPUS_SETS.map((set) => [set, loadCorpus(set)])) as Record<CorpusSet, CorpusItem[]>;
  // The sets other than main and v2, in ALL_CORPUS_SETS order (main and v2 come first in the file, then combined).
  const holdoutSets = ALL_CORPUS_SETS.filter((set) => set !== "main" && set !== "v2");
  /** The file's report keys, in the committed order: main, v2, combined, then the holdouts. */
  const setReports = (reports: Record<CorpusSet, EvalReport | null>, combined: EvalReport | null) =>
    ({
      main: reports.main!,
      v2: reports.v2,
      combined,
      ...Object.fromEntries(holdoutSets.map((set) => [EVAL_SET_KEY[set], reports[set]])),
    }) as Pick<EvalFile, "main" | "v2" | "combined" | EvalSetKey>;
  let file: EvalFile;
  let note: string | undefined;
  if (llm && llmConfigured()) {
    // Both LLM passes (extraction + sentence pass), combined exactly as the review check combines them, then source
    // linking as the review check runs it (off with CLAIMCHECK_LINK=off).
    let partial = 0;
    let linkTotals: LinkTotals = NO_LINK_TOTALS;
    const extract = async (item: CorpusItem) => {
      const r = await llmCheckAndLink(item.email.email, item.email.campaign, staticRegistry);
      if (!r.ok) return null;
      if (!r.value.check.extraction.ok || !r.value.check.sentencePass.ok) partial += 1;
      linkTotals = addLinkSummary(linkTotals, r.value.summary);
      return { claims: r.value.check.claims, links: r.value.links };
    };
    const reports = {} as Record<CorpusSet, Awaited<ReturnType<typeof runEvaluationWithExtra>> | null>;
    for (const set of ALL_CORPUS_SETS) {
      reports[set] = set === "main" || items[set].length ? await runEvaluationWithExtra(items[set], set, extract) : null;
    }
    const combined = reports.v2 ? await runEvaluationWithExtra([...items.main, ...items.v2], "combined", extract) : null;
    const failures = ALL_CORPUS_SETS.reduce((n, set) => n + (reports[set]?.llmFailures ?? 0), 0);
    const notes = [
      ...(failures ? [`Both LLM passes failed for ${plural(failures, "email")}; those were scored rules-only.`] : []),
      ...(partial ? [`One of the two LLM passes failed for ${plural(partial, "email run")}; those were scored with the other pass and rules.`] : []),
      ...(linkTotals.failed ? [`AI source linking failed for ${plural(linkTotals.failed, "email run")}; those kept their unlinked results.`] : []),
    ];
    if (notes.length) note = notes.join(" ");
    file = {
      generatedAt: reports.main!.generatedAt,
      mode: "llm",
      provider: llmProvider() ?? undefined,
      model: llmModel(),
      sentencePass: true,
      linking: { ran: linkingEnabled(), bySet: { all: linkTotals } },
      ...setReports(reports, combined),
    };
  } else {
    const reports = {} as Record<CorpusSet, EvalReport | null>;
    for (const set of ALL_CORPUS_SETS) {
      reports[set] = set === "main" || items[set].length ? runEvaluation(items[set], set, staticRegistry) : null;
    }
    const combined = items.v2.length ? runEvaluation([...items.main, ...items.v2], "combined", staticRegistry) : null;
    file = { generatedAt: reports.main!.generatedAt, mode: "mock", ...setReports(reports, combined) };
  }
  const main = file.main;
  const dir = runtimeDir();
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "eval-latest.json"), JSON.stringify(file));
  const overridesIgnored = effectiveRegistry().sources.some((s, i) => s !== staticRegistry.sources[i]);
  await updateState((state) => logActivity(state, "evaluation", `Evaluation run: ${main.metrics.caught}/${main.metrics.plantedTotal} caught (main)`));
  revalidatePath("/evaluate");
  revalidatePath("/");
  return { ok: true, generatedAt: file.generatedAt, overridesIgnored, note };
}

/**
 * Fabrication stress test (F6c): local or hosted model, demo administrator only. Saves the result in the runtime folder
 * (which /evaluate prefers), so results display without a model later; the committed eval-results/fabrication.json is
 * written only by the CLI script (npm run eval:fabrication).
 */
export async function runFabricationAction(): Promise<{ ok: true } | { ok: false; error: string }> {
  const perm = can(await currentPersona(), "runEvaluation");
  if (!perm.ok) return { ok: false, error: perm.reason };
  if (inFlight.__claimcheckFabricationRun) return { ok: false, error: "A fabrication stress test is already running. Wait for it to finish, then refresh." };
  inFlight.__claimcheckFabricationRun = true;
  let r: Awaited<ReturnType<typeof runFabricationTest>>;
  try {
    r = await runFabricationTest({ outPath: fabricationRuntimePath() });
  } finally {
    inFlight.__claimcheckFabricationRun = false;
  }
  if (!r.ok) return r;
  await updateState((state) => logActivity(state, "evaluation", `Fabrication stress test: ${r.file.runs.length} drafts with ${r.file.shippedModel === r.file.secondaryModel ? r.file.shippedModel : `${r.file.shippedModel} and ${r.file.secondaryModel}`} (${r.file.provider === "ollama" ? "local" : "hosted"})`));
  revalidatePath("/evaluate");
  return { ok: true };
}
