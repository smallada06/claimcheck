import { readFileSync } from "node:fs";
import path from "node:path";
import { runtimeDir } from "@/lib/runtime/paths";
import type { AblationFile } from "./ablation";
import type { EvalReport } from "./harness";
import type { LinkTotals } from "@/lib/link";
import type { MutationFile } from "./mutation";
import { ALL_CORPUS_SETS, BLIND_CORPUS_SET, type CorpusSet } from "./corpus";

export interface EvalFile {
  generatedAt: string;
  mode: "mock" | "llm";
  /** Saved with newer LLM evaluations; older local snapshots predate explicit provider provenance. */
  provider?: "anthropic" | "ollama";
  model?: string;
  /** True when the LLM run included the AI sentence pass (lib/llm/triage.ts); absent on earlier LLM runs. */
  sentencePass?: boolean;
  /** LLM runs since source linking (lib/link): whether it ran, and its counts per set. Absent in older files. */
  linking?: { ran: boolean; bySet: Record<string, LinkTotals> };
  main: EvalReport;
  holdout: EvalReport | null;
  /** Fresh holdout written after the M10a extractor iteration (absent in older result files). */
  holdoutB?: EvalReport | null;
  /** Holdout C, written before the holdout-B fixes (absent in older result files). */
  holdoutC?: EvalReport | null;
  /** Corpus v2: sponsor-feedback error types (links, exceptions, opt-ins, placeholders, edits after a check). */
  v2?: EvalReport | null;
  /** The original corpus and corpus v2 scored together. */
  combined?: EvalReport | null;
  /** Holdout v2, written after the sponsor-feedback detectors (the freshest unseen set). */
  holdoutV2?: EvalReport | null;
  holdoutE?: EvalReport | null;
  holdoutF?: EvalReport | null;
  holdoutD?: EvalReport | null;
  holdoutI?: EvalReport | null;
  holdoutJ?: EvalReport | null;
  holdoutK?: EvalReport | null;
  holdoutL?: EvalReport | null;
  holdoutM?: EvalReport | null;
  holdoutN?: EvalReport | null;
  holdoutO?: EvalReport | null;
  holdoutP?: EvalReport | null;
  /** Holdout Q is a development set: its failures were read to build source linking. */
  holdoutQ?: EvalReport | null;
  /** Holdout R: blind, written after source linking and the stated-period date fix. */
  holdoutR?: EvalReport | null;
}

/** The EvalFile key that holds each corpus set's report (the combined report is not a corpus set). */
export const EVAL_SET_KEY = {
  main: "main",
  v2: "v2",
  holdout: "holdout",
  "holdout-b": "holdoutB",
  "holdout-c": "holdoutC",
  "holdout-v2": "holdoutV2",
  "holdout-e": "holdoutE",
  "holdout-f": "holdoutF",
  "holdout-d": "holdoutD",
  "holdout-i": "holdoutI",
  "holdout-j": "holdoutJ",
  "holdout-k": "holdoutK",
  "holdout-l": "holdoutL",
  "holdout-m": "holdoutM",
  "holdout-n": "holdoutN",
  "holdout-o": "holdoutO",
  "holdout-p": "holdoutP",
  "holdout-q": "holdoutQ",
  "holdout-r": "holdoutR",
} as const satisfies Record<CorpusSet, keyof EvalFile>;
export type EvalSetKey = (typeof EVAL_SET_KEY)[CorpusSet];

/** Every corpus set's report in the file, in ALL_CORPUS_SETS order (sets the file lacks are skipped). */
export function corpusReports(file: EvalFile): EvalReport[] {
  return ALL_CORPUS_SETS.map((set) => file[EVAL_SET_KEY[set]]).filter((r): r is EvalReport => Boolean(r));
}

/**
 * The file as it may leave the server: the blind set keeps its totals (metrics) but loses its per-email results, the
 * same as the /evaluate page shows it. Used by every /api/eval export, JSON and CSV. The input is not changed.
 */
export function stripBlind(file: EvalFile): EvalFile {
  const key = EVAL_SET_KEY[BLIND_CORPUS_SET];
  const blind = file[key];
  return blind ? { ...file, [key]: { ...blind, emails: [] } } : file;
}

/** Latest evaluation: a run triggered from the UI (/.runtime) if present, else the committed eval-results/latest.json. */
export function loadLatestEval(): { file: EvalFile; origin: "runtime" | "committed" } | null {
  try {
    const runtimePath = path.join(runtimeDir(), "eval-latest.json");
    return { file: JSON.parse(readFileSync(runtimePath, "utf8")) as EvalFile, origin: "runtime" };
  } catch {
    /* fallback to committed */
  }
  try {
    const committedPath = path.join(process.cwd(), "eval-results", "latest.json");
    return { file: JSON.parse(readFileSync(committedPath, "utf8")) as EvalFile, origin: "committed" };
  } catch {
    /* missing */
  }
  return null;
}

/** LLM-assisted evaluation, local or hosted, is kept separate from the mock/default view. */
export function loadHostedEval(root = process.cwd()): EvalFile | null {
  try {
    return JSON.parse(readFileSync(path.join(root, "eval-results", "latest-llm.json"), "utf8")) as EvalFile;
  } catch {
    return null;
  }
}

/** One fresh set's first evaluation run, recovered from git history by scripts/first-runs.ts. */
export interface FirstRun {
  set: string;
  label: string;
  /** "fresh": unseen phrasing of known error types. "new-types": error types whose detectors didn't exist yet. */
  kind: "fresh" | "new-types";
  note: string;
  written: { commit: string; date: string };
  firstRun: { commit: string; date: string; file: string; key: string };
  metrics: { emails: number; caught: number; plantedTotal: number; caughtCorrectVerdict: number; falsePositives: number; correctTotal: number; correctExtracted: number };
}

/** A pre-registered holdout's frozen first run (eval-results/first-run-<set>.json): scored once, after its corpus commit. */
export interface FrozenFirstRun {
  label: string;
  corpusCommit: string;
  checkerCommit: string;
  evaluatedAt: string;
  mode: "mock" | "llm";
  /** Model-assisted first runs record the provider, the model and whether the AI sentence pass ran. */
  provider?: "anthropic" | "ollama";
  model?: string;
  sentencePass?: boolean;
  /** Model-assisted runs since source linking (lib/link) record whether it ran and its counts. */
  linking?: { ran: boolean; totals: LinkTotals };
  report: EvalReport;
}

function readResult<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(path.join(process.cwd(), "eval-results", file), "utf8")) as T;
  } catch {
    return null;
  }
}

/** Committed ablation study (npm run eval:ablation), or null if it hasn't been run. */
export const loadAblation = () => readResult<AblationFile>("ablation.json");

const MUTATION_FILES = { current: "mutation.json", baseline: "mutation-baseline.json", "baseline-e8": "mutation-baseline-e8.json" } as const;

/** Committed mutation-testing results: the current run, or a pre-fix baseline (E3a; E8a for the operators added then). */
export const loadMutation = (which: keyof typeof MUTATION_FILES = "current") => readResult<MutationFile>(MUTATION_FILES[which]);

/** The frozen, AI-authored Holdout J result, scored after its corpus commit and before feedback. */
export const loadHoldoutJFirstRun = () => readResult<FrozenFirstRun>("first-run-j.json");

/** The frozen red-team Holdout K result: written by the auditor after reading the checker, before any Release 6 fix. */
export const loadHoldoutKFirstRun = () => readResult<FrozenFirstRun>("first-run-k.json");

/** The frozen blind Holdout L result: written by another model from data and policy only, scored before its fixes. */
export const loadHoldoutLFirstRun = () => readResult<FrozenFirstRun>("first-run-l.json");

/** The frozen red-team paraphrase Holdout M result (written by the reviewing model after reading parts of the extractor). */
export const loadHoldoutMFirstRun = () => readResult<FrozenFirstRun>("first-run-m.json");

/** The frozen blind Holdout N result (Claude Opus 5.5, from data and policy only). */
export const loadHoldoutNFirstRun = () => readResult<FrozenFirstRun>("first-run-n.json");

/** The frozen blind Holdout O result (Claude Opus 5.5, from data and policy only), or null until it is recorded. */
export const loadHoldoutOFirstRun = () => readResult<FrozenFirstRun>("first-run-o.json");

/** The same blind Holdout O scored once with the local model (extraction pass + sentence pass), or null if not recorded. */
export const loadHoldoutOLlmFirstRun = () => readResult<FrozenFirstRun>("first-run-o-llm.json");

/** The frozen blind Holdout P result (Claude Opus 5.5, written after the Holdout O fixes), or null until it is recorded. */
export const loadHoldoutPFirstRun = () => readResult<FrozenFirstRun>("first-run-p.json");

/** The same blind Holdout P scored once with the local model (extraction pass + sentence pass), or null if not recorded. */
export const loadHoldoutPLlmFirstRun = () => readResult<FrozenFirstRun>("first-run-p-llm.json");

/**
 * Holdout P scored once more per mode after source linking (commit 86d7b7d), totals only. Not a first run: the redesign
 * knew P's aggregate first-run counts (see DECISIONS.md "Source linking"). The frozen first runs above stay P's blind result.
 */
export const loadHoldoutPSecondRun = () => readResult<FrozenFirstRun>("second-run-p.json");

/** The same Holdout P second run with the local model and source linking, or null if not recorded. */
export const loadHoldoutPSecondRunLlm = () => readResult<FrozenFirstRun>("second-run-p-llm.json");

/**
 * The frozen blind Holdout R result (Claude Opus 5.5, written after source linking and the stated-period date fix): the
 * blind measurement of the final checker (bfad94f), scored once per mode with no checker change. Null until recorded.
 */
export const loadHoldoutRFirstRun = () => readResult<FrozenFirstRun>("first-run-r.json");

/** The same blind Holdout R scored once with the local model, the sentence pass and source linking, or null if not recorded. */
export const loadHoldoutRLlmFirstRun = () => readResult<FrozenFirstRun>("first-run-r-llm.json");

/** Committed first-run results (eval-results/first-runs.json), or null if the file is missing. */
export function loadFirstRuns(): FirstRun[] | null {
  try {
    return (JSON.parse(readFileSync(path.join(process.cwd(), "eval-results", "first-runs.json"), "utf8")) as { sets: FirstRun[] }).sets;
  } catch {
    return null;
  }
}

/** First-run results recorded before the M10a extractor iteration (the uncontaminated holdout baseline). */
export function loadBaselineBeforeM10(): EvalFile | null {
  return loadBaseline("baseline-before-m10.json");
}

/** A committed baseline snapshot from eval-results/ (e.g., corpus v2 before the new detectors). */
export function loadBaseline(file: string): EvalFile | null {
  try {
    return JSON.parse(readFileSync(path.join(process.cwd(), "eval-results", file), "utf8")) as EvalFile;
  } catch {
    return null;
  }
}
