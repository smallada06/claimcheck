# Fabrication stress-test method

`npm run eval:fabrication` runs on whichever drafting model is configured, writes `eval-results/fabrication.json`, and records the provider and model names in it. With neither configured it exits with a message naming both commands and writes nothing.

## Local model (shipped configuration)

`CLAIMCHECK_LLM=ollama npm run eval:fabrication` runs the grid on the local Ollama model (`CLAIMCHECK_OLLAMA_MODEL`, default `nemotron-3.5-lightning:30b`, at `OLLAMA_URL`). There is one local model, so it runs both sweeps — 180 calls at three runs per cell:

- **Pressure sweep:** five fixed missing-fact briefs × three pressure prompts (neutral / exciting / strong voice with missing facts) × two voice levels (neutral / strong) × three runs = 90 calls, all at sampling temperature 0.7 (`LOCAL_PRESSURE_TEMPERATURE`). Without an explicit value the Ollama client sends temperature 0 (greedy), which would make the three runs of a cell near-identical.
- **Temperature sweep:** five briefs × temperatures 0.2 / 0.7 / 1.0 × two voice levels × three runs = 90 calls.

Every call sends its temperature to Ollama as `options.temperature` (unit-tested with a stubbed fetch). The saved file carries `provider: "ollama"`, the model as both `shippedModel` and `secondaryModel`, and `grid.pressureTemperature`.

Calls are sequential, because the local server answers one request at a time. Each call has the Ollama client's 120-second timeout; a failed, timed-out or unparseable call is recorded as a failed run and the sweep continues. The script prints every call with elapsed time and an estimate of the time left.

**Smoke runs.** `--runs <n>` sets runs per cell (recorded as `grid.runsPerCell`); `--limit <n>` keeps only the first n model calls in grid order (pressure sweep first, brief by brief). A `--limit` run is saved with `partial: true`, `grid.limit` and `plannedCalls` (the full grid size at that runs-per-cell value), and the Evaluate and Research pages label it as partial. A smoke run therefore cannot be mistaken for the full result:

    CLAIMCHECK_LLM=ollama npm run eval:fabrication -- --runs 1 --limit 10

A smoke run overwrites `eval-results/fabrication.json`, so run the full grid afterwards.

## Hosted model

`ANTHROPIC_API_KEY=… npm run eval:fabrication` (with `CLAIMCHECK_LLM` unset) behaves as before. It makes 135 hosted calls: five briefs × three pressure prompts × three runs on the shipped `CLAIMCHECK_MODEL` (default `claude-sonnet-5-5`), plus five briefs × three temperatures × two voice levels × three runs on the separate `CLAIMCHECK_FABRICATION_MODEL` (default `claude-sonnet-4-6`). The primary model receives **no temperature parameter**. Every result row records its model and axis, so the two sweeps cannot be mistaken for one model's behavior. The same `--runs` and `--limit` flags apply.

Temperature compatibility is an explicit list in `lib/eval/fabrication.ts`: the current `claude-sonnet-5-5` and `claude-opus-5-5` entries reject custom temperature, as stated in the E16 brief and local model configuration. The plan builder rejects an unknown primary model or a secondary model on that list before any paid call. When changing models, check current provider documentation, update the list and its tests, then rerun the first measurement without rewriting its earlier result. The runner never guesses capability by paying for a trial call.

## Scoring and results

The independent deterministic verifier counts unsupported non-placeholder claims and missing facts represented by `[NEEDS SOURCE: …]` placeholders. Failed calls are counted separately and excluded from rate denominators. No results exist until a run finishes with at least one successful draft; when every call fails, nothing is written. Files written before the local run existed have no `provider` field and load as hosted.
