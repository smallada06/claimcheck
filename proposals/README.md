# Voice profile proposals

Run `ANTHROPIC_API_KEY='your-anthropic-api-key' npm run voice:extract -- <brandId> <sample.txt> [more.md]` from the repository root. The command reads past emails or public brand copy in `.txt` and `.md` files and writes a dated JSON proposal and Markdown comparison here. A local Ollama model can also be used with `CLAIMCHECK_LLM=ollama`.

These files are **drafts for Brand Standards review**, not approved brand standards. Each retained value has an exact quote from a sample; candidates with missing quotes are listed under `dropped`. The sample statistics are measured directly and sit beside the model's proposed style limits. Samples provide voice evidence only, never authority for factual claims.

Review the samples, quotes, current values, proposed values, and inherited enterprise guardrails. A reviewer must decide whether to apply any value to `data/brand-packs/`, preserve its rationale and provenance, and commit any proposal files deliberately. The extractor never writes to `data/`. The `/brand` form previews the same proposal without writing a file.
