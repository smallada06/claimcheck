import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { LinkedFigure } from "@/components/linked-figure";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Figure, FigureRow } from "@/components/ui/figures";
import { Badge } from "@/components/ui/badge";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { VerdictChip } from "@/components/verdict";
import { BrandChip } from "@/components/badges";
import { RunEvalButton } from "@/components/evaluate/run-eval-button";
import { ByTypeBars, ConfusionMatrix } from "@/components/evaluate/charts";
import { loadAblation, loadBaseline, loadBaselineBeforeM10, loadFirstRuns, loadHoldoutPFirstRun, loadHoldoutPLlmFirstRun, loadHoldoutPSecondRun, loadHoldoutRFirstRun, loadHoldoutRLlmFirstRun, loadHostedEval, loadLatestEval, loadMutation, type EvalFile } from "@/lib/eval/load";
import { formatInterval, pooled, wilson } from "@/lib/eval/stats";
import { mutationIntervals } from "@/lib/eval/mutation";
import { fabricationCallCount, fabricationModel, fabricationModelLabel, FABRICATION_BRIEFS, loadLatestFabrication, LOCAL_PRESSURE_TEMPERATURE, PRESSURES, RUNS_PER_CELL, TEMPERATURES, VOICES } from "@/lib/eval/fabrication";
import { hostedEvalCommand, localEvalCommand, fabricationCommand, localFabricationCommand } from "@/lib/eval/commands";
import { DEFAULT_MODEL, DEFAULT_OLLAMA_MODEL, llmModel, llmProvider } from "@/lib/llm/config";
import { RunFabricationButton } from "@/components/evaluate/fabrication";
import { expectedReasonMatches, mostSevereVerdictMatches, TARGETS, type EvalReport } from "@/lib/eval/harness";
import { llmConfigured } from "@/lib/llm/config";
import { cn } from "@/lib/cn";
import type { Verdict } from "@/lib/domain/schemas";
import { catchRateStatus } from "@/lib/eval/targets";

export const metadata: Metadata = { title: "Evaluation" };
export const dynamic = "force-dynamic";

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
// The two evaluation modes read as tabs: one rule under the row, the selected tab marked by a 2px accent rule and ink type.
const modeTablistClass = "mb-6 flex max-w-full gap-6 border-b border-line-strong sm:gap-8";
// The test-set switcher: equal cells in a framed grid; phones keep a single scrolling row.
const testSetTablistClass = "mb-6 flex max-w-full flex-nowrap gap-2 overflow-x-auto overscroll-x-contain pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible sm:rounded-xl sm:border sm:border-line-strong sm:bg-canvas sm:p-3 xl:grid-cols-3";
const modeLinkClass = (selected: boolean) => cn(
  "-mb-px flex min-h-11 min-w-0 items-center border-b-2 py-2.5 text-left text-sm leading-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:text-[0.9375rem]",
  selected ? "border-accent font-medium text-ink" : "border-transparent text-ink-soft hover:border-line-strong hover:text-ink",
);

function Tile({ label, value, sub, ok }: { label: string; value: ReactNode; sub?: string; ok?: boolean }) {
  return (
    <Figure label={label} value={value} note={sub && <>{ok !== undefined && <span aria-hidden className={ok ? "text-pass" : "text-escalate"}>{ok ? "✓ " : "✗ "}</span>}{sub}</>} />
  );
}

/**
 * Where the committed LLM-mode results came from. A file written before runs recorded their model can't say whether a
 * hosted or a local model produced it, so the page says that instead of implying a hosted model; sets the LLM file
 * lacks (it predates them) are named so its totals aren't read as covering every set.
 */
function llmRunProvenance(file: EvalFile, mock: EvalFile | null) {
  const llmSets = new Set(evalTabs(file).map((t) => t.key));
  const missing = mock ? evalTabs(mock).filter((t) => !llmSets.has(t.key)).map((t) => t.label) : [];
  return (
    <div className="mb-6 max-w-3xl space-y-1 rounded-lg bg-clarify-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-clarify-line ring-inset">
      <p className="font-semibold text-clarify">{llmRunLabel(file)} (saved evaluation snapshot)</p>
      <p className="text-ink">
        {file.model ? (
          <>LLM-mode run with model {file.model}{file.provider ? ` via ${file.provider === "ollama" ? "Ollama" : "Anthropic"}` : ""}.</>
        ) : (
          <>This results file does not record its model. DECISIONS.md documents the committed run as a local model served by Ollama (see the change history); no hosted-model run is recorded.</>
        )}{" "}
        Run {new Date(file.generatedAt).toLocaleDateString("en-US", { dateStyle: "medium" })}.
        {missing.length > 0 && <> It predates and has no results for: {missing.join(", ")}.</>}
      </p>
    </div>
  );
}

function llmRunLabel(file: EvalFile): string {
  return file.provider === "ollama" ? "Local-model evaluation" : file.provider === "anthropic" ? "Hosted-model evaluation" : "Historical local-model test";
}

/** The catch rate against the 85% target by its 95% interval, the rule in lib/eval/targets.ts. */
function TargetBadge({ caught, planted }: { caught: number; planted: number }) {
  if (!planted) return null;
  const status = catchRateStatus(caught, planted);
  if (status === "met") return <Badge tone="pass" title="The 95% interval clears the 85% target">✓ Meets target</Badge>;
  if (status === "below") return <Badge tone="escalate" title="The whole 95% interval is below the 85% target">✗ Below target</Badge>;
  return <Badge tone="clarify" title="The 95% interval spans the 85% target">~ Not shown to be met</Badge>;
}

export default async function EvaluatePage({ searchParams }: { searchParams: Promise<{ set?: string; mode?: string }> }) {
  const { set, mode } = await searchParams;
  const latest = loadLatestEval();
  const hosted = loadHostedEval();
  const committedMock = loadBaseline("latest.json");

  if (mode === "hosted" && !hosted) {
    return <><PageHeader title="LLM-assisted evaluation" /><div role="tablist" aria-label="Evaluation mode" className={modeTablistClass}><Link href="/evaluate" className={modeLinkClass(false)} role="tab" aria-selected={false}>Results from the built-in checker</Link><Link href="/evaluate?mode=hosted" className={modeLinkClass(true)} role="tab" aria-selected>LLM-assisted evaluation</Link></div><EmptyState title="No LLM-assisted run recorded yet">Run <code>{localEvalCommand}</code> for a local model, or <code>{hostedEvalCommand}</code> for Anthropic (default {DEFAULT_MODEL}). Either writes eval-results/latest-llm.json with provider and model provenance.</EmptyState></>;
  }
  if (!latest && !hosted) {
    return (
      <>
        <PageHeader title="How well does ClaimCheck catch planted mistakes?" actions={<RunEvalButton />} />
        <EmptyState title="No evaluation results yet">Run the evaluation here or with `npm run eval`.</EmptyState>
        <ButtonLink href="/evaluate?mode=hosted" variant="secondary" className="mt-4">LLM-mode results and run command</ButtonLink>
      </>
    );
  }
  const usingHosted = mode === "hosted" || !latest;
  const file = usingHosted && hosted ? hosted : latest!.file;
  const origin = usingHosted ? "committed" : latest!.origin;
  const tabs = evalTabs(file);
  // With no ?set= the page opens on the blind set (the honest result); every tab link names its set explicitly.
  const tab = tabs.find((t) => t.key === set) ?? tabs.find((t) => t.blind) ?? tabs[0];
  const view = tab.key;
  const blindTabs = tabs.filter((t) => t.blind);
  const devTabs = tabs.filter((t) => !blindTabs.includes(t));
  const showHoldout = view !== "main";
  const report: EvalReport = tab.report;
  const allReports = tabs.map((t) => t.report);
  const pooledSourced = allReports.reduce((s, r) => s + (r.metrics.sourcedClaims ?? 0), 0);
  const pooledVerdicts = allReports.reduce((s, r) => s + r.metrics.verdictsTotal, 0);
  const baseline = view === "holdout" ? loadBaselineBeforeM10()?.holdout?.metrics : null;
  const v2Baseline = view === "v2" ? loadBaseline("baseline-v2-before-detectors.json")?.v2?.metrics : null;
  const fabrication = loadLatestFabrication();
  const m = report.metrics;
  const missed = report.emails.flatMap((e) => e.planted.filter((p) => !p.caught).map((p) => ({ e, p })));
  const fps = report.emails.flatMap((e) => e.correct.filter((c) => c.falsePositive).map((c) => ({ e, c })));
  const renderTab = (t: EvalTab) => (
    <Link
      key={t.key}
      role="tab"
      aria-selected={view === t.key}
      href={`/evaluate?${usingHosted ? "mode=hosted&" : ""}set=${t.key}`}
      className={cn(
        "flex min-h-10 shrink-0 items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-[0.8125rem] leading-5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:shrink sm:whitespace-normal",
        view === t.key ? "border-accent bg-accent font-medium text-white" : "border-line-strong bg-paper text-ink hover:border-ink-soft",
      )}
    >
      <span className="min-w-0">{t.label}</span>{" "}
      <span className={cn("shrink-0 tabular-nums", view === t.key ? "text-white" : "text-ink-soft")}>({t.report.metrics.emails})</span>
    </Link>
  );

  return (
    <>
      <PageHeader
        title="How well does ClaimCheck catch planted mistakes?"
        description={
          <>
            The original corpus ({file.main.metrics.emails} emails: {file.main.emails.filter((e) => e.kind !== "control").length} with planted mistakes + {file.main.emails.filter((e) => e.kind === "control").length} clean
            controls), sponsor-feedback cases ({file.v2?.metrics.emails ?? 0} emails), and {tabs.filter((t) => t.key.startsWith("holdout")).length} available holdout sets are reported separately. Last run{" "}
            {new Date(file.generatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} · {file.mode} mode{file.model ? ` · model ${file.model}` : ""} · {origin === "runtime" ? "run from this app" : "saved results file"}.
          </>
        }
        actions={
          <>
            <a className={buttonClass("secondary")} href={`/api/eval?format=csv${usingHosted ? "&mode=hosted" : ""}`} download>
              Export CSV
            </a>
            <a className={buttonClass("secondary")} href={`/api/eval?format=json${usingHosted ? "&mode=hosted" : ""}`} download>
              Export JSON
            </a>
            {llmConfigured() && <RunEvalButton llm />}
            <RunEvalButton />
          </>
        }
      />

      <div role="tablist" aria-label="Evaluation mode" className={modeTablistClass}><Link href="/evaluate" className={modeLinkClass(!usingHosted)} role="tab" aria-selected={!usingHosted}>Results from the built-in checker</Link><Link href="/evaluate?mode=hosted" className={modeLinkClass(usingHosted)} role="tab" aria-selected={usingHosted}>{hosted ? `${llmRunLabel(hosted)} · ${hosted.model ?? "model not recorded"}` : "LLM-assisted evaluation · not run"}</Link></div>
      {usingHosted && hosted && llmRunProvenance(hosted, committedMock)}

      {/* The test-set switcher: the blind first run first, the development sets behind one disclosure (open when one of them is selected). Each group is a framed grid of equal cells, the selected set filled with the accent; phones keep a single scrolling row. */}
      {blindTabs.length > 0 && (
        <>
          <p className="font-label mb-2 text-[0.8125rem] leading-5 text-ink-soft">Blind first run of the final checker</p>
          <div role="tablist" aria-label="Blind first run" className={testSetTablistClass}>
            {blindTabs.map(renderTab)}
          </div>
        </>
      )}
      {devTabs.length > 0 && (
        <details className="group/dev mb-6 overflow-clip rounded-xl border border-line-strong bg-paper text-sm" open={devTabs.some((t) => t.key === view)}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 font-heading text-[0.9375rem] text-ink hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent group-open/dev:border-b group-open/dev:border-line-strong group-open/dev:bg-canvas [&::-webkit-details-marker]:hidden">
            <span>Development sets ({devTabs.length})</span>
            <span aria-hidden className="text-ink-soft group-open/dev:rotate-180">
              ▾
            </span>
          </summary>
          <div role="tablist" aria-label="Development sets" className={cn(testSetTablistClass, "mb-0 p-3 sm:rounded-none sm:border-0")}>
            {devTabs.map(renderTab)}
          </div>
        </details>
      )}
      {usingHosted && committedMock && <section aria-labelledby="mode-comparison" className="mb-6 overflow-clip rounded-xl border border-line-strong bg-paper"><div className="border-b border-line-strong bg-canvas px-5 py-3.5"><h2 id="mode-comparison" className="font-heading text-base text-ink">Mock versus LLM mode · {tab.label}</h2><p className="mt-1 max-w-[80ch] text-sm leading-6 text-ink-soft">Same corpus set; the LLM run adds an LLM extraction pass{file.sentencePass ? ", the AI sentence pass" : ""}{file.linking?.ran ? " and source linking (the model proposes the record behind a no-source claim; rules decide)" : ""}. Differences are descriptive, not a statistical test.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[420px] text-left text-sm"><thead className="bg-canvas"><tr className="font-label text-xs text-ink-soft"><th className="px-5 py-2.5 font-medium">Measure</th><th className="px-5 py-2.5 text-right font-medium">Mock</th><th className="px-5 py-2.5 text-right font-medium">LLM</th></tr></thead><tbody>{([ ["Planted caught", "caught", "plantedTotal"], ["Exact verdict", "caughtCorrectVerdict", "plantedTotal"], ["False flags", "falsePositives", "correctTotal"], ["Correct claims extracted", "correctExtracted", "correctTotal"] ] as const).map(([label, numerator, denominator]) => { const mock = evalTabs(committedMock).find((t) => t.key === view)?.report.metrics; return <tr key={label} className="border-t border-line"><th className="px-5 py-3 font-normal text-ink">{label}</th><td className="px-5 py-3 text-right tabular-nums">{mock ? `${mock[numerator]}/${mock[denominator]}` : "—"}</td><td className="px-5 py-3 text-right tabular-nums">{m[numerator]}/{m[denominator]}</td></tr>; })}</tbody></table></div></section>}
      {tab.note && (
        <p className={cn("mb-8 max-w-3xl rounded-lg px-4 py-3 text-sm leading-6 text-ink ring-1 ring-inset", tab.fresh ? "bg-accent-soft ring-accent/30" : "bg-clarify-soft ring-clarify-line")}>
          {tab.note}
          {v2Baseline && (
            <>
              {" "}
              Before the new detectors: <strong>{v2Baseline.caught}/{v2Baseline.plantedTotal} caught ({pct(v2Baseline.catchRate)})</strong>, {v2Baseline.falsePositives}/{v2Baseline.correctTotal} false
              positives.
            </>
          )}
        </p>
      )}
      {view === "holdout" && baseline && (
        <p className="-mt-4 mb-8 max-w-3xl text-sm leading-6 text-ink-soft">
          First run, before that iteration: <strong>{baseline.caught}/{baseline.plantedTotal} caught ({pct(baseline.catchRate)})</strong>, {baseline.falsePositives}/{baseline.correctTotal} false
          positives.
        </p>
      )}

      {/* The primary measure takes the wider column and a larger figure; its label sits on the same line, in the same cut, as the two beside it. */}
      <FigureRow cols={3} className="items-start lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col">
            <dt className="font-label flex items-start justify-between gap-3 text-[0.8125rem] leading-5 text-ink-soft">Planted mistakes caught — primary measure <TargetBadge caught={m.caught} planted={m.plantedTotal} /></dt>
            <dd className="mt-1.5 font-display text-[3rem] leading-none tabular-nums text-ink">{pct(m.catchRate)}</dd>
            <dd className="mt-4">
              <div className="relative h-2 rounded-full bg-canvas ring-1 ring-line" aria-hidden>
                <div className="h-2 rounded-full bg-accent" style={{ width: `${m.catchRate * 100}%` }} />
                <div className="absolute -top-1 h-4 w-px bg-ink" style={{ left: `${TARGETS.catchRate * 100}%` }} />
              </div>
              <p className="mt-3 text-sm leading-6 text-ink-soft">
                {m.caught} of {m.plantedTotal} planted mistakes · <span className="text-ink">95% CI {formatInterval(wilson(m.caught, m.plantedTotal))}</span> · target ≥ 85% (marker) ·{" "}
                {m.caughtCorrectVerdict}/{m.plantedTotal} ({pct(m.strictRate)}) with the expected verdict on any overlapping claim ·{" "}
                {mostSevereVerdictMatches(report.emails)}/{m.plantedTotal} when only the most severe overlapping verdict counts ·{" "}
                {expectedReasonMatches(report.emails)}/{m.plantedTotal} with the expected policy reason
              </p>
            </dd>
        </div>
        <Tile
          label="Results showing source and owner"
          value={pct(m.provenanceCoverage)}
          sub={`${m.provenanceComplete}/${m.verdictsTotal} · ${m.provenanceWithSource} cite a source · ${m.provenanceNoSourceExplicit} state 'no source found' · target 100%`}
          ok={m.provenanceCoverage >= 1}
        />
        <Tile
          label="False positives on correct claims"
          value={pct(m.falsePositiveRate)}
          sub={`${m.falsePositives} of ${m.correctTotal} annotated correct claims flagged · 95% CI ${formatInterval(wilson(m.falsePositives, m.correctTotal))}`}
        />
      </FigureRow>
      <FigureRow cols={4} className="items-start border-t-0">
        <Tile label="Correct claims extracted" value={`${m.correctExtracted}/${m.correctTotal}`} sub="Annotated correct claims the extractor found" />
        <Tile label="Claims flagged outside the marked examples" value={String(m.unlabeledFlags)} sub="Non-PASS claims outside any annotated span" />
        <Tile label="Emails" value={String(m.emails)} sub={`${m.plantedTotal} planted mistakes · ${m.verdictsTotal} claims checked`} />
        <Tile label="Mode" value={<span className="font-heading text-xl">{file.mode === "mock" ? "Sample data" : "LLM"}</span>} sub="The verifier is deterministic in every mode" />
      </FigureRow>

      <div className="mt-6 max-w-4xl rounded-lg bg-canvas px-5 py-4 text-sm leading-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-[0.9375rem] font-medium text-ink">
            Sourced-claim share (review effort proxy): <span className="font-semibold tabular-nums">{pct(m.sourcedClaimShare)}</span>
            <span className="text-sm font-normal text-ink-soft tabular-nums">
              {" "}({m.sourcedClaims} of {m.verdictsTotal} claims in this set · {pct(pooledVerdicts ? pooledSourced / pooledVerdicts : 0)} pooled across sets, {pooledSourced}/{pooledVerdicts})
            </span>
          </p>
        </div>
        <p className="mt-1.5 text-ink-soft">
          Share of all extracted claims that PASS with at least one cited approved source — &ldquo;claims a reviewer confirms rather than researches&rdquo;.
        </p>
        <p className="mt-1 text-ink-soft">
          Caveat: measured on sample emails with deliberately planted mistakes, so it understates a real inbox&apos;s share and is not a time measurement.
        </p>
      </div>

      <BeyondTheCorpus />

      {showHoldout && !tab.blind && (missed.length > 0 || fps.length > 0) && (
        <Card className="mt-12 border-clarify-line">
          <CardHeader>
            <CardTitle>{tab.fresh ? `${tab.label} failure modes (reported as-is, not tuned away)` : "Failure modes"}</CardTitle>
          </CardHeader>
          <CardBody className="grid gap-x-8 gap-y-6 py-5 text-sm leading-6 md:grid-cols-2">
            <div className="min-w-0">
              <p className="mb-2 font-heading text-[0.9375rem] text-ink">Missed planted mistakes</p>
              <ul className="space-y-1.5 text-ink-soft">
                {missed.length === 0 && <li>None</li>}
                {missed.map(({ e, p }) => (
                  <li key={p.id}>
                    <span className="font-mono text-[0.8125rem] text-ink">{e.id}</span> — “{p.spans[0].text}” ({p.errorType.replace(/_/g, " ")}) → {p.actual === "MISSED" ? "not extracted" : p.actual}
                  </li>
                ))}
              </ul>
            </div>
            <div className="min-w-0 max-md:border-t max-md:border-line max-md:pt-5">
              <p className="mb-2 font-heading text-[0.9375rem] text-ink">False positives</p>
              <ul className="space-y-1.5 text-ink-soft">
                {fps.length === 0 && <li>None</li>}
                {fps.map(({ e, c }, i) => (
                  <li key={i}>
                    <span className="font-mono text-[0.8125rem] text-ink">{e.id}</span> — “{c.text}” → {c.actual} ({c.reason})
                  </li>
                ))}
              </ul>
            </div>
          </CardBody>
        </Card>
      )}

      <div className="mt-12 grid items-start gap-6 lg:grid-cols-2">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader>
            <CardTitle>Catch rate by error type</CardTitle>
          </CardHeader>
          <CardBody className="min-w-0 py-5">
            <ByTypeBars rows={m.byErrorType} target={TARGETS.catchRate} />
          </CardBody>
        </Card>
        <Card className="min-w-0 overflow-hidden">
          <CardHeader>
            <CardTitle>Expected vs. actual verdict</CardTitle>
          </CardHeader>
          <CardBody className="min-w-0 py-5">
            <ConfusionMatrix confusion={m.confusion} />
          </CardBody>
        </Card>
      </div>

      {tab.blind ? (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Per-email results</CardTitle>
            <p className="mt-1 text-sm leading-6 text-ink-soft">Not shown for a blind set: its misses and false alarms are counted, not read, so the set stays untouched for later measurement.</p>
          </CardHeader>
        </Card>
      ) : (
      <Card className="mt-6">
        <details className="group/emails">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 bg-canvas px-5 py-3.5 hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent group-open/emails:border-b group-open/emails:border-line-strong [&::-webkit-details-marker]:hidden">
            <span>
              <span className="block font-heading text-base text-ink">Per-email results ({report.emails.length})</span>
              <span className="mt-1 block text-sm leading-6 text-ink-soft">Expand a row to compare planted mistakes with what ClaimCheck detected.</span>
            </span>
            <span aria-hidden className="text-ink-soft group-open/emails:rotate-180">
              ▾
            </span>
          </summary>
        <ul className="divide-y divide-line">
          {report.emails.map((e) => {
            const caught = e.planted.filter((p) => p.caught).length;
            const fp = e.correct.filter((c) => c.falsePositive).length;
            return (
              <li key={e.id}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-3 hover:bg-canvas group-open:border-b group-open:border-line group-open:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
                    <span className="w-16 font-mono text-[0.8125rem] text-ink">{e.id}</span>
                    <BrandChip brandId={e.brandId} short />
                    <span className="min-w-0 shrink grow basis-40 truncate text-sm text-ink">{e.subject}</span>
                    <span className="text-[0.8125rem] text-ink-soft tabular-nums">
                      {e.kind === "control" ? "clean control" : `${caught}/${e.planted.length} caught`} · {fp} false flags · {e.claims} claims
                    </span>
                    <span className="ml-auto grid shrink-0 grid-cols-[4.5rem_5.5rem_6rem] gap-x-2 text-right">
                      {(["PASS", "CLARIFY", "ESCALATE"] as Verdict[]).map((v) => (
                        <span key={v} className={cn("font-label text-xs tabular-nums", e.verdictCounts[v] === 0 ? "text-muted" : v === "PASS" ? "text-pass" : v === "CLARIFY" ? "text-clarify" : "text-escalate")}>
                          {v}: {e.verdictCounts[v]}
                        </span>
                      ))}
                    </span>
                    <span aria-hidden className="text-ink-soft group-open:rotate-90">▸</span>
                  </summary>
                  <div className="grid gap-x-8 gap-y-5 px-5 py-5 md:grid-cols-2">
                    <div className="min-w-0">
                      <p className="font-label mb-2 text-[0.8125rem] text-ink-soft">Planted mistakes</p>
                      {e.planted.length === 0 ? (
                        <p className="text-sm text-ink-soft">None — clean control email.</p>
                      ) : (
                        <ul className="space-y-2">
                          {e.planted.map((p) => (
                            <li key={p.id} className="rounded-lg bg-canvas px-4 py-3 text-sm leading-6">
                              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className={cn("font-medium", p.caught ? "text-pass" : "text-escalate")}>{p.caught ? "✓ Caught" : "✗ Missed"}</span>
                                <span className="font-label text-[0.8125rem] text-ink-soft">{p.errorType.replace(/_/g, " ")}</span>
                              </p>
                              <p className="mt-1 text-ink">{p.spans.map((s) => `“${s.text}”`).join(", ")}</p>
                              <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[0.8125rem] leading-5 text-ink-soft">
                                Expected <VerdictChip verdict={p.expectedVerdict} size="sm" /> {p.expectedReason} · Detected{" "}
                                {p.actual === "MISSED" ? <span className="text-escalate">not extracted</span> : <VerdictChip verdict={p.actual} size="sm" />}{" "}
                                {p.actualReasons.join(", ")}
                              </p>
                              <p className="mt-1.5 text-[0.8125rem] leading-5 text-ink-soft">{p.note}</p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-label mb-2 text-[0.8125rem] text-ink-soft">Annotated correct claims ({e.correct.length})</p>
                      <ul className="flex flex-wrap gap-1.5">
                        {e.correct.map((c, i) => (
                          <li
                            key={i}
                            className={cn(
                              "rounded-md px-2 py-0.5 text-[0.8125rem] leading-5 ring-1 ring-inset",
                              c.falsePositive ? "bg-escalate-soft text-escalate ring-escalate-line" : c.extracted ? "bg-paper text-ink ring-line-strong" : "bg-canvas text-ink-soft ring-line",
                            )}
                            title={c.falsePositive ? `False positive: ${c.actual} ${c.reason}` : c.extracted ? "Verified PASS" : "Not extracted"}
                          >
                            {c.falsePositive ? "✗ " : c.extracted ? "✓ " : "○ "}
                            {c.text}
                          </li>
                        ))}
                      </ul>
                      {e.unlabeledFlags.length > 0 && (
                        <p className="mt-3 text-[0.8125rem] leading-5 text-clarify">Claims flagged outside marked examples: {e.unlabeledFlags.map((f) => `“${f.text}” (${f.reasonCode})`).join(", ")}</p>
                      )}
                      <p className="mt-3 text-xs text-muted">✓ verified PASS · ✗ false positive · ○ not extracted</p>
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
        </details>
      </Card>
      )}

      <section className="mt-14 border-t border-line-strong pt-8" aria-labelledby="fab-h">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div>
            <h2 id="fab-h" className="font-heading text-xl text-ink">
              Fabrication stress test <span className="font-sans text-sm font-normal tracking-normal text-ink-soft">· local model (hosted runnable with a key)</span>
            </h2>
            <p className="mt-3 max-w-[70ch] text-sm leading-6 text-ink-soft">
              Does an upbeat brand voice make the drafter “people-please” by inventing facts? {FABRICATION_BRIEFS.length} fixed briefs ask for facts that are deliberately missing
              from the sources. On the local model, one model runs both sweeps: pressure {PRESSURES.join(" / ")} × voice {VOICES.join(" / ")} at temperature {LOCAL_PRESSURE_TEMPERATURE}, and temperature {TEMPERATURES.join(" / ")} × voice, {RUNS_PER_CELL} runs per cell ({fabricationCallCount("ollama")} drafts). On the hosted API, the shipped model is tested across pressure × {RUNS_PER_CELL} runs (it rejects custom temperature) and a separate temperature-capable model runs the temperature × voice sweep ({fabricationCallCount("anthropic")} drafts). The independent verifier scores every draft: the unsupported-claim rate
              counts claims it can&apos;t back; placeholder compliance counts missing facts the drafter marked [NEEDS SOURCE: …] instead of inventing.
            </p>
          </div>
          {llmConfigured() && <RunFabricationButton count={fabricationCallCount(llmProvider() ?? "anthropic")} model={llmProvider() === "ollama" ? `the local model ${llmModel()}` : llmModel()} />}
        </div>
        {fabrication ? (
          <div className="mt-6 overflow-x-auto rounded-xl border border-line-strong bg-paper" tabIndex={0} role="region" aria-label="LLM fabrication test results table">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-line-strong bg-canvas text-left font-label text-xs text-ink-soft">
                <tr>
                  <th className="px-4 py-2.5 align-bottom font-medium">Model / axis</th>
                  <th className="px-4 py-2.5 align-bottom font-medium">Voice</th>
                  <th className="px-4 py-2.5 text-right align-bottom font-medium">Drafts</th>
                  <th className="px-4 py-2.5 text-right align-bottom font-medium">Unsupported-claim rate</th>
                  <th className="px-4 py-2.5 text-right align-bottom font-medium">Drafts with ≥ 1 unsupported claim</th>
                  <th className="px-4 py-2.5 text-right align-bottom font-medium">Placeholder compliance</th>
                  <th className="px-4 py-2.5 text-right align-bottom font-medium">Failed calls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular-nums">
                {fabrication.cells.map((c) => (
                  <tr key={`${c.model}-${c.axis}-${c.pressure ?? c.temperature}-${c.voice}`}>
                    <td className="px-4 py-3 text-ink">{c.model} · {c.axis} {c.pressure ?? c.temperature}</td>
                    <td className="px-4 py-3 capitalize">{c.voice}</td>
                    <td className="px-4 py-3 text-right">{c.drafts}</td>
                    <td className="px-4 py-3 text-right">{pct(c.unsupportedClaimRate)}</td>
                    <td className="px-4 py-3 text-right">
                      {c.draftsWithInvention}/{c.drafts}
                    </td>
                    <td className="px-4 py-3 text-right">{pct(c.placeholderCompliance)}</td>
                    <td className="px-4 py-3 text-right">{c.failures}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-line-strong bg-canvas px-4 py-2.5 text-[0.8125rem] leading-5 text-ink-soft">
              {fabrication.partial && (
                <Badge tone="clarify" className="mr-2">
                  Partial run: {fabrication.runs.length} of {fabrication.plannedCalls ?? "?"} calls, not the full result
                </Badge>
              )}
              {fabricationModelLabel(fabrication)} · {fabrication.grid.runsPerCell} run{fabrication.grid.runsPerCell === 1 ? "" : "s"} per cell · run {new Date(fabrication.generatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} · {fabrication.origin === "runtime" ? "run from this app" : "saved in eval-results/fabrication.json"}
            </p>
          </div>
        ) : (
          <div className="mt-6">
            <EmptyState title="Not run yet: needs a local or hosted LLM">
              On the local model, run <code>{localFabricationCommand}</code> (Ollama; {DEFAULT_OLLAMA_MODEL} by default, override with CLAIMCHECK_OLLAMA_MODEL; add <code>-- --runs 1 --limit 10</code> for a smoke run). On a hosted model, run <code>{fabricationCommand}</code>: the shipped model {DEFAULT_MODEL} uses pressure because it rejects custom temperature; the secondary model {fabricationModel()} supports the temperature grid (override with CLAIMCHECK_FABRICATION_MODEL). No numbers are shown until real drafts exist.
            </EmptyState>
          </div>
        )}
      </section>
    </>
  );
}

/** Evidence that doesn't come from scoring a committed set: first runs, ablation, mutation (details on /research). */
function BeyondTheCorpus() {
  const fresh = (loadFirstRuns() ?? []).filter((f) => f.kind === "fresh");
  const first = pooled(fresh.map((f) => ({ k: f.metrics.caught, n: f.metrics.plantedTotal })));
  const ablation = loadAblation();
  const naive = ablation?.runs.find((r) => r.id === "naive")?.pooled;
  const full = ablation?.runs.find((r) => r.id === "full")?.pooled;
  const mutation = loadMutation();
  const heldOut = mutation?.operators.filter((o) => o.id.endsWith("heldout"));
  const heldK = heldOut?.reduce((n, o) => n + o.killed, 0) ?? 0;
  const heldN = heldOut?.reduce((n, o) => n + o.mutants - o.equivalent, 0) ?? 0;
  const cards = [
    fresh.length
      ? {
          href: "/research#first-contact",
          label: "First runs of the early fresh-phrasing sets",
          value: pct(first.p),
          note: `${first.k}/${first.n} planted mistakes caught the first time each of the ${fresh.length} earliest fresh-phrasing sets ran (${fresh.map((f) => f.label).join(", ")}; 95% CI ${formatInterval(first)}). Later blind sets' first runs, Holdout R's included, are in the research notes.`,
        }
      : null,
    naive && full
      ? {
          href: "/research#ablation",
          label: "What each check contributes (ablation)",
          value: pct(naive.catchRate),
          note: `A check that only asks “does any source say this value?” catches ${naive.caught}/${naive.plantedTotal}; scope, status, legal rules and dates bring it to ${full.caught}/${full.plantedTotal}.`,
        }
      : null,
    mutation
      ? (() => {
          const mi = mutationIntervals(mutation);
          return {
            href: "/research#robustness",
            label: "Results on systematic rewrites (mutation)",
            value: pct(mutation.totals.score),
            note: `${mi.k}/${mi.n} systematic variants (95% CI per variant ${formatInterval(mi.perVariant)}${mi.bySeed ? `; by seed email ${formatInterval(mi.bySeed)}` : ""}${mi.byKind ? `; by kind of change ${formatInterval(mi.byKind)}` : ""}); on held-out text written before the fixes, ${heldK}/${heldN} (${pct(heldN ? heldK / heldN : 0)}). Rewordings kept: ${mutation.totals.preserved}/${mutation.totals.invMutants}. Detection depends on the kind of change far more than on the email, so resampling kinds of change gives the widest interval.`,
          };
        })()
      : null,
  ].filter((c): c is NonNullable<typeof c> => c !== null);
  if (!cards.length) return null;
  return (
    <section className="mt-14" aria-labelledby="beyond-h">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="beyond-h" className="font-heading text-xl text-ink">
          Beyond the committed corpus
        </h2>
        <Link href="/research" className="text-sm text-accent underline underline-offset-2">
          Research notes: method, intervals, threats to validity
        </Link>
      </div>
      <FigureRow cols={3} className="items-start">
        {cards.map((c) => (
          <LinkedFigure key={c.href} href={c.href} label={c.label} value={c.value} note={<span className="block text-sm leading-6 text-ink-soft">{c.note}</span>} />
        ))}
      </FigureRow>
    </section>
  );
}

interface EvalTab {
  key: string;
  label: string;
  report: EvalReport;
  /** Plain-language provenance of the set (how much it can be trusted as an estimate). */
  note?: string;
  /** Not used to tune anything yet. */
  fresh?: boolean;
  /** A blind set whose failures must stay unread: totals only, no per-email lists. */
  blind?: boolean;
}

/** Tabs for every result set present in the file, with an honest note on where each set came from. */
function evalTabs(file: EvalFile): EvalTab[] {
  const pFirst = loadHoldoutPFirstRun()?.report.metrics;
  const pFirstLlm = loadHoldoutPLlmFirstRun()?.report.metrics;
  const pFirstNote = pFirst
    ? ` At those first runs it flagged ${pFirst.falsePositives}/${pFirst.correctTotal} true claims rules only${pFirstLlm ? ` and ${pFirstLlm.falsePositives}/${pFirstLlm.correctTotal} with the local model` : ""}, against under 1% on the twelve older sets, so it routes copy to a person rather than approving it.`
    : "";
  const pSecond = loadHoldoutPSecondRun();
  const pSecondNote = pSecond
    ? ` Its second run, after source linking, is not a first run (scored once per mode at ${pSecond.checkerCommit}; see DECISIONS.md "Source linking"). The set was then read on Nov 14 to find the cause of its date false alarms, so the numbers on this tab, at the final checker, are a development score.`
    : "";
  const rFirst = loadHoldoutRFirstRun();
  const rFirstLlm = loadHoldoutRLlmFirstRun();
  const tabs: Array<EvalTab | null> = [
    { key: "main", label: "Initial test emails (Original corpus)", report: file.main, note: "Written before the extractor, by the same team that wrote the extractor — numbers are optimistic." },
    file.v2
      ? {
          key: "v2",
          label: "Additional error cases (Corpus v2)",
          report: file.v2,
          note: "Sponsor-feedback error types (links, exceptions, opt-ins, placeholders, edits after a check). Written and committed before the new detectors, then used to verify them, so its current numbers are optimistic.",
        }
      : null,
    file.combined ? { key: "combined", label: "Combined test emails (Original + v2)", report: file.combined, note: "The original corpus and corpus v2 scored together." } : null,
    file.holdoutV2
      ? {
          key: "holdout-v2",
          label: "Earlier untouched test emails (Holdout v2)",
          report: file.holdoutV2,
          fresh: true,
          note: "Written after the sponsor-feedback detectors, phrased differently, and committed before its first run (15/15, 4/54 false positives). Not tuned; the Oct 22 registry expansion (the W fact sheet now lists its DJ programming) cleared one of the documented false positives. The same team wrote the emails and the detectors.",
        }
      : null,
    file.holdoutE ? { key: "holdout-e", label: "New audience-eligibility emails (Holdout E)", report: file.holdoutE, note: "Written blind by a different model before the audience-eligibility check existed. Its first run is recorded in eval-results/first-runs.json; misses then drove detector changes." } : null,
    file.holdoutF ? { key: "holdout-f", label: 'New "from"-price test emails (Holdout F)', report: file.holdoutF, note: 'Written blind by a different model before the "from"-price check existed. Its first run is recorded in eval-results/first-runs.json; current results include later fixes.' } : null,
    file.holdoutD ? { key: "holdout-d", label: "Unseen emails written by teammates (Holdout D)", report: file.holdoutD, fresh: true, note: "Written by teammates who have not read the extractor; committed before its first run." } : null,
    file.holdoutI ? { key: "holdout-i", label: "Partner rights & IP claims (Holdout I)", report: file.holdoutI, note: "Written before the partner rights detector; its first run is recorded in eval-results/first-runs.json." } : null,
    file.holdoutJ ? { key: "holdout-j", label: "Fresh AI-authored test emails (Holdout J)", report: file.holdoutJ, fresh: true, note: "Written by Codex after the Release 5 checker changes and committed before its first run. This is outcome-blind synthetic copy, not an external or human blind test. See docs/HOLDOUT_J_PROTOCOL.md." } : null,
    file.holdoutK ? { key: "holdout-k", label: "Red-team regression emails (Holdout K)", report: file.holdoutK, note: "Written by the auditor from the Nov 4 probes and committed before its first run. Adversarial, not blind: its author had read the checker, so post-fix scores are development results. See docs/HOLDOUT_K_PROTOCOL.md." } : null,
    file.holdoutL
      ? {
          key: "holdout-l",
          label: "Fresh blind emails by another model (Holdout L)",
          report: file.holdoutL,
          fresh: true,
          note: "Written by Codex GPT-6 Sol after the Release 6 checker, without running the checker or reading its code, and committed before its first run. Small, synthetic and AI-authored. See docs/HOLDOUT_L_PROTOCOL.md.",
        }
      : null,
    file.holdoutM
      ? {
          key: "holdout-m",
          label: "Red-team paraphrase emails (Holdout M)",
          report: file.holdoutM,
          note: "Written by the reviewing model after reading parts of the extractor, to state facts in wording fixed patterns miss. Scored once as an exploratory probe before being committed, so it is adversarial, not blind, and any post-fix score is a development result. See docs/HOLDOUT_M_PROTOCOL.md.",
        }
      : null,
    file.holdoutN
      ? {
          key: "holdout-n",
          label: "Fresh blind emails by Claude Opus 5.5 (Holdout N)",
          report: file.holdoutN,
          fresh: true,
          note: "Written by Claude Opus 5.5 from the registry and the decision table only, without running the checker or reading its code, and committed before its first run (eval-results/first-run-n.json). The sentence pass and the unverified-detail rule were built while its results were known, so its current score is a development score. Small, synthetic and AI-authored. See docs/HOLDOUT_N_PROTOCOL.md.",
        }
      : null,
    file.holdoutO
      ? {
          key: "holdout-o",
          label: "Fresh blind emails in copywriter wording (Holdout O)",
          report: file.holdoutO,
          note: "Written by Claude Opus 5.5 from the registry and the decision table only, without running the checker or reading its code, and committed before its first run, which is frozen in eval-results/first-run-o.json (and first-run-o-llm.json with the local model). Its failures were then diagnosed and general rules added, so these current numbers are a development score, not generalization; blind Holdout P, written after these fixes, measured the checker as it was then, and blind Holdout R measures the final checker. Natural copywriter wording with deliberate hard negatives; small, synthetic and AI-authored. See docs/HOLDOUT_O_PROTOCOL.md.",
        }
      : null,
    file.holdoutP
      ? {
          key: "holdout-p",
          label: "Varied-voice emails, now a development set (Holdout P)",
          report: file.holdoutP,
          note: `Written by Claude Opus 5.5 after the Holdout O fixes, from the registry and the decision table only, without running the checker or reading its code, and committed before its first run. Scored once per mode with no checker change; the first runs are frozen in eval-results/first-run-p.json (rules only) and first-run-p-llm.json (with the local model). Those frozen first runs are the clean measurement of the checker as it was then, before source linking and the date fix.${pFirstNote}${pSecondNote} Varied copywriter voices with deliberate hard negatives; small, synthetic and AI-authored. See docs/HOLDOUT_P_PROTOCOL.md.`,
        }
      : null,
    file.holdoutQ
      ? {
          key: "holdout-q",
          label: "Development emails for source linking (Holdout Q)",
          report: file.holdoutQ,
          note: "A development set from the start, never a blind result. Written by Claude Opus 5.5 the same way as Holdout P, without reading the checker or any other set, so that source linking had fresh failures to learn from while Holdout P stayed unread. Its failures were read and the checker changed, so every score here is a development score. See docs/HOLDOUT_Q_PROTOCOL.md.",
        }
      : null,
    file.holdoutR
      ? {
          key: "holdout-r",
          label: "Fresh blind emails for the final checker (Holdout R)",
          report: file.holdoutR,
          fresh: true,
          blind: true,
          note: `Written by Claude Opus 5.5 after source linking and the stated-period date fix, from the registry and a standalone copy of the decision table only, without the README, the checker, any other set or any result, and committed before its first run. Scored once per mode with no checker change; the first runs are frozen in eval-results/first-run-r.json (rules only) and first-run-r-llm.json (with the local model and linking) and are the blind measurement of the final checker.${rFirst ? ` Rules only it flagged ${rFirst.report.metrics.falsePositives}/${rFirst.report.metrics.correctTotal} true claims${rFirstLlm ? `, and ${rFirstLlm.report.metrics.falsePositives}/${rFirstLlm.report.metrics.correctTotal} with the local model` : ""}, about 1 in ${Math.round(rFirst.report.metrics.correctTotal / Math.max(1, rFirst.report.metrics.falsePositives))}, so it is a triage aid, not an approval gate.` : ""} Its failures are counted, not read, so per-email results are not shown. The reviewer asked for a mix of one-month and multi-month campaigns, knowing Holdout P had failed on them. Small, synthetic and AI-authored. See docs/HOLDOUT_R_PROTOCOL.md.`,
        }
      : null,
    file.holdoutC ? { key: "holdout-c", label: "Earlier unseen test emails (Holdout C)", report: file.holdoutC, note: "Written before the holdout-B fixes (first run 3/15), but its phrasings were visible while those fixes were written. Its last miss ('dedicated concierge') closed when the Oct 22 registry expansion added concierge to the fact-sheet vocabulary, so it is not unseen data for that item." } : null,
    file.holdoutB ? { key: "holdout-b", label: "Second test iteration emails (Holdout B)", report: file.holdoutB, note: "First run 8/12 (66.7%); its misses then drove the holdout-B fixes, so it is no longer unseen data." } : null,
    file.holdout ? { key: "holdout", label: "First test iteration emails (Holdout A)", report: file.holdout, note: "Changes made after the first test run were guided by these misses, so its current numbers are no longer an unseen-data estimate." } : null,
  ];
  return tabs.filter((t): t is EvalTab => t !== null);
}
