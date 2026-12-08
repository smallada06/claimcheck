/** LLM configuration read from the environment. With no provider configured the app runs in deterministic mock mode. */
export const DEFAULT_MODEL = "claude-sonnet-5-5";
/** Local default, chosen in a four-model bake-off (see DECISIONS.md): ~24 GB loaded, runs comfortably on a DGX Spark. */
export const DEFAULT_OLLAMA_MODEL = "nemotron-3.5-lightning:30b";
export const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";

export type LlmProvider = "anthropic" | "ollama";

/** `CLAIMCHECK_LLM=ollama` selects a local Ollama server; otherwise Anthropic is used when a key is set. */
export function llmProvider(): LlmProvider | null {
  if (process.env.CLAIMCHECK_LLM?.trim().toLowerCase() === "ollama") return "ollama";
  return process.env.ANTHROPIC_API_KEY?.trim() ? "anthropic" : null;
}

export function llmConfigured(): boolean {
  return llmProvider() !== null;
}

export function llmModel(): string {
  if (llmProvider() === "ollama") return process.env.CLAIMCHECK_OLLAMA_MODEL?.trim() || DEFAULT_OLLAMA_MODEL;
  return process.env.CLAIMCHECK_MODEL?.trim() || DEFAULT_MODEL;
}

/**
 * How long Ollama keeps the model loaded after a request (`CLAIMCHECK_OLLAMA_KEEP_ALIVE`, default 60m). Ollama's own
 * default is 5 minutes, after which the next call reloads ~25 GB first; a longer hold avoids that stall in a live demo.
 * It changes load timing only, never the model's output.
 */
export function ollamaKeepAlive(): string {
  return process.env.CLAIMCHECK_OLLAMA_KEEP_ALIVE?.trim() || "60m";
}

export function ollamaUrl(): string {
  return (process.env.OLLAMA_URL?.trim() || DEFAULT_OLLAMA_URL).replace(/\/+$/, "");
}
