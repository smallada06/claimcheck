import { DEFAULT_MODEL, DEFAULT_OLLAMA_MODEL } from "@/lib/llm/config";

export const hostedEvalCommand = "ANTHROPIC_API_KEY=… npm run eval -- --llm";
export const localEvalCommand = "CLAIMCHECK_LLM=ollama npm run eval -- --llm";
/** Hosted fabrication run (kept under its original name). */
export const fabricationCommand = "ANTHROPIC_API_KEY=… npm run eval:fabrication";
export const localFabricationCommand = "CLAIMCHECK_LLM=ollama npm run eval:fabrication";

/** No result file is written when a hosted run has no key. */
export function hostedKeyMessage(key: string | undefined, command: string): string | null {
  return key?.trim() ? null : `ANTHROPIC_API_KEY is required. Run: ${command}\nCLAIMCHECK_MODEL defaults to ${DEFAULT_MODEL}.`;
}

/** Shown when neither a local nor a hosted model is configured; names both ways to configure one. */
export function fabricationNoModelMessage(): string {
  return [
    "No drafting model is configured, so the fabrication stress test cannot run (no results file was written).",
    `Local model:  ${localFabricationCommand}   (Ollama at OLLAMA_URL, model CLAIMCHECK_OLLAMA_MODEL, default ${DEFAULT_OLLAMA_MODEL})`,
    `Hosted model: ${fabricationCommand}   (CLAIMCHECK_MODEL defaults to ${DEFAULT_MODEL})`,
  ].join("\n");
}
