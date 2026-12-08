import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { staticRegistry } from "@/lib/domain/registry";
import {
  FABRICATION_FILE,
  fabricationGrid,
  fabricationModel,
  LOCAL_PRESSURE_TEMPERATURE,
  localFabricationGrid,
  PRESSURES,
  RUNS_PER_CELL,
  scoreFabricationDraft,
  summarizeFabrication,
  TEMPERATURES,
  VOICES,
  type FabricationFile,
  type FabricationPlan,
  type FabricationRun,
} from "@/lib/eval/fabrication";
import { llmGenerateDraft } from "./client";
import { DEFAULT_MODEL, llmModel, llmProvider } from "./config";
import { fabricationNoModelMessage } from "@/lib/eval/commands";

export interface FabricationProgress {
  done: number;
  total: number;
  elapsedMs: number;
  run: FabricationRun;
}

export interface FabricationOptions {
  /** Runs per grid cell (default RUNS_PER_CELL). */
  runs?: number;
  /** Only the first n model calls of the grid; the saved file is then marked `partial: true`. */
  limit?: number;
  onProgress?: (p: FabricationProgress) => void;
  /** Directory that receives eval-results/fabrication.json (default: the working directory). */
  root?: string;
  /** Write the result to this file instead of <root>/eval-results/fabrication.json (the app writes to its runtime folder). */
  outPath?: string;
}

/** Parses `--runs <n>` and `--limit <n>`; anything else, or a non-positive integer, is an error. */
export function parseFabricationArgs(argv: string[]): { ok: true; runs?: number; limit?: number } | { ok: false; error: string } {
  const out: { runs?: number; limit?: number } = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag !== "--runs" && flag !== "--limit") return { ok: false, error: `Unknown argument: ${flag}. Use --runs <n> and/or --limit <n>.` };
    const n = Number(argv[i + 1]);
    if (!Number.isInteger(n) || n < 1) return { ok: false, error: `${flag} needs a positive whole number.` };
    out[flag === "--runs" ? "runs" : "limit"] = n;
    i++;
  }
  return { ok: true, ...out };
}

/**
 * Runs the fabrication stress test against the configured model — the local Ollama model (`CLAIMCHECK_LLM=ollama`)
 * or the hosted Anthropic API — and saves eval-results/fabrication.json (or `outPath`). Calls are sequential (a local server answers
 * one request at a time); a failed or timed-out call is recorded as a failed run and the sweep continues.
 * With no model configured, or when every call failed, nothing is written: no numbers without real drafts.
 */
export async function runFabricationTest(options: FabricationOptions = {}): Promise<{ ok: true; file: FabricationFile } | { ok: false; error: string }> {
  const provider = llmProvider();
  if (provider === null) return { ok: false, error: fabricationNoModelMessage() };
  const runsPerCell = options.runs ?? RUNS_PER_CELL;
  if (!Number.isInteger(runsPerCell) || runsPerCell < 1) return { ok: false, error: "runs per cell must be a positive whole number" };
  if (options.limit !== undefined && (!Number.isInteger(options.limit) || options.limit < 1)) return { ok: false, error: "limit must be a positive whole number" };

  const shippedModel = provider === "ollama" ? llmModel() : process.env.CLAIMCHECK_MODEL?.trim() || DEFAULT_MODEL;
  const secondaryModel = provider === "ollama" ? shippedModel : fabricationModel();
  let full: FabricationPlan[];
  try {
    full = provider === "ollama" ? localFabricationGrid(shippedModel, undefined, runsPerCell) : fabricationGrid(shippedModel, secondaryModel, undefined, runsPerCell);
  } catch (error) {
    return { ok: false, error: String(error) };
  }
  const partial = options.limit !== undefined && options.limit < full.length;
  const grid = partial ? full.slice(0, options.limit) : full;

  const started = Date.now();
  const runs: FabricationRun[] = [];
  for (const [i, cell] of grid.entries()) {
    const r = await llmGenerateDraft(cell.brief.campaign, staticRegistry, { model: cell.model, ...(cell.temperature === undefined ? {} : { temperature: cell.temperature }), voice: cell.voice, requests: cell.requests });
    const base = { briefId: cell.brief.id, model: cell.model, axis: cell.axis, pressure: cell.pressure, temperature: cell.temperature, voice: cell.voice, run: cell.run, missing: cell.brief.missing.length };
    const run: FabricationRun = r.ok ? { ...base, ok: true, ...scoreFabricationDraft(r.value.draft, cell.brief) } : { ...base, ok: false, error: r.error, claims: 0, unsupported: 0, placeholders: 0, covered: [], unsupportedTexts: [] };
    runs.push(run);
    options.onProgress?.({ done: i + 1, total: grid.length, elapsedMs: Date.now() - started, run });
  }
  if (runs.every((r) => !r.ok)) {
    const where = provider === "ollama" ? `local model ${shippedModel}` : "hosted";
    return { ok: false, error: `Every ${where} draft call failed (${runs[0]?.error ?? "no calls"}); no fabrication results were written.` };
  }
  const file: FabricationFile = {
    generatedAt: new Date().toISOString(),
    provider,
    shippedModel,
    secondaryModel,
    ...(partial ? { partial: true } : {}),
    plannedCalls: full.length,
    grid: {
      pressures: [...PRESSURES],
      temperatures: [...TEMPERATURES],
      voices: [...VOICES],
      runsPerCell,
      briefs: [...new Set(grid.map((g) => g.brief.id))],
      ...(provider === "ollama" ? { pressureTemperature: LOCAL_PRESSURE_TEMPERATURE } : {}),
      ...(partial ? { limit: options.limit } : {}),
    },
    cells: summarizeFabrication(runs),
    runs,
  };
  const out = options.outPath ?? path.join(/* turbopackIgnore: true */ options.root ?? process.cwd(), FABRICATION_FILE);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(file, null, 2) + "\n");
  return { ok: true, file };
}
