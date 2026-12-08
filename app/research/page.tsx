import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { PageToc } from "@/components/data-sources/page-toc";
import { ContributionMatrix, IntervalBars } from "@/components/research/charts";
import { EmptyState } from "@/components/empty-state";
import { Figure, FigureRow } from "@/components/ui/figures";
import { loadAblation, loadFirstRuns, loadHoldoutJFirstRun, loadHoldoutKFirstRun, loadHoldoutLFirstRun, loadHoldoutMFirstRun, loadHoldoutNFirstRun, loadHoldoutOFirstRun, loadHoldoutOLlmFirstRun, loadHoldoutPFirstRun, loadHoldoutPLlmFirstRun, loadHoldoutPSecondRun, loadHoldoutPSecondRunLlm, loadHoldoutRFirstRun, loadHoldoutRLlmFirstRun, loadLatestEval, loadMutation, type EvalFile } from "@/lib/eval/load";
import { formatInterval, pooled, wilson } from "@/lib/eval/stats";
import { mutationIntervals } from "@/lib/eval/mutation";
import { expectedReasonMatches, mostSevereVerdictMatches, TARGETS, type EvalReport } from "@/lib/eval/harness";
import { staticRegistry } from "@/lib/domain/registry";
import { fabricationModelLabel, loadFabrication } from "@/lib/eval/fabrication";
import { localFabricationCommand } from "@/lib/eval/commands";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Research notes" };
export const dynamic = "force-dynamic";

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;

const TOC = [
  { href: "#findings", label: "Key findings" },
  { href: "#definition", label: "Temporal authority, defined" },
  { href: "#protocol", label: "Evaluation protocol" },
  { href: "#results", label: "Results with uncertainty" },
  { href: "#first-contact", label: "First contact" },
  { href: "#ablation", label: "What each layer adds" },
  { href: "#robustness", label: "Robustness" },
  { href: "#validity", label: "Threats to validity" },
  { href: "#responsible-ai", label: "Responsible AI" },
  { href: "#next", label: "What comes next" },
];

function Section({ id, title, lead, children }: { id: string; title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24 border-t border-line-strong pt-8">
      <h2 id={`${id}-h`} className="max-w-[40ch] font-heading text-xl text-ink">
        {title}
      </h2>
      {lead && <div className="mt-3 max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">{lead}</div>}
      <div className="mt-7">{children}</div>
    </section>
  );
}

const SETS: Array<{ key: keyof EvalFile; code: string; label: string; note: string }> = [
  { key: "main", code: "Original corpus", label: "Initial test emails", note: "24 planted + 6 clean; written before the extractor" },
  { key: "v2", code: "Corpus v2", label: "Additional error cases", note: "sponsor-feedback error types; verified the new detectors" },
  { key: "holdout", code: "Holdout A", label: "Earlier unseen test emails", note: "drove changes made after the first test run (Holdout A)" },
  { key: "holdoutB", code: "Holdout B", label: "Second unseen test set", note: "drove the holdout-B fixes (Holdout B)" },
  { key: "holdoutC", code: "Holdout C", label: "Novel phrasing test set", note: "phrasings visible while fixing (Holdout C)" },
  { key: "holdoutV2", code: "Holdout v2", label: "Fresh-phrasing test set", note: "not used to tune detectors (Holdout v2)" },
  { key: "holdoutE", code: "Holdout E", label: "Audience-eligibility error cases", note: "first-run misses drove the current detector (Holdout E)" },
  { key: "holdoutF", code: "Holdout F", label: "From-price error cases", note: "new price phrasing tested before implementation (Holdout F)" },
  { key: "holdoutI", code: "Holdout I", label: "Partner-rights error cases", note: "first run caught 0/12 before the rights detector (Holdout I)" },
  { key: "holdoutJ", code: "Holdout J", label: "AI-authored fresh wording", note: "written after the checker, committed before scoring; first run caught 6/6 on a small synthetic set" },
  { key: "holdoutK", code: "Holdout K", label: "Red-team regression set", note: "written by the auditor from Nov 4 probes after reading the checker; 32 planted issues across 24 emails" },
  { key: "holdoutL", code: "Holdout L", label: "Blind generalization set", note: "written by Codex GPT-6 Sol from registry data and policy only, without running the checker; 20 planted issues across 10 emails" },
  { key: "holdoutM", code: "Holdout M", label: "Red-team paraphrase set", note: "written by the reviewing model after reading parts of the extractor and scored once as a probe before commit; 67 planted issues across 14 emails" },
  { key: "holdoutN", code: "Holdout N", label: "Blind set by Claude Opus 5.5", note: "written from registry data and policy only, without running the checker; 27 planted issues across 12 emails" },
  { key: "holdoutO", code: "Holdout O", label: "Blind copywriter-wording set by Claude Opus 5.5", note: "written from registry data and policy only, without running the checker; 45 planted issues across 16 emails, scored once per mode, then used for development" },
  { key: "holdoutP", code: "Holdout P", label: "Blind varied-voice set by Claude Opus 5.5", note: "written after the Holdout O fixes from registry data and policy only, without running the checker; 50 planted issues across 18 emails; first and second runs frozen; read on Nov 14 to find the date-coverage cause, so this row is a development score" },
  { key: "holdoutQ", code: "Holdout Q", label: "Development set by Claude Opus 5.5", note: "written to develop source linking while Holdout P stayed unread; 50 planted issues across 18 emails; its failures were read and fixed, so every score is a development score, never a blind result" },
  { key: "holdoutR", code: "Holdout R", label: "Blind set by Claude Opus 5.5 for the final checker", note: "written after source linking and the stated-period date fix from the registry and a standalone copy of the decision table only; 51 planted issues across 18 emails; this row is its frozen first run, the blind measurement of the final checker" },
];

export default function ResearchPage() {
  const latest = loadLatestEval()?.file;
  const firstRuns = loadFirstRuns() ?? [];
  const holdoutJFirst = loadHoldoutJFirstRun();
  const holdoutKFirst = loadHoldoutKFirstRun();
  const holdoutLFirst = loadHoldoutLFirstRun();
  const holdoutMFirst = loadHoldoutMFirstRun();
  const holdoutNFirst = loadHoldoutNFirstRun();
  const holdoutOFirst = loadHoldoutOFirstRun();
  const holdoutOLlm = loadHoldoutOLlmFirstRun();
  const holdoutPFirst = loadHoldoutPFirstRun();
  const holdoutPLlm = loadHoldoutPLlmFirstRun();
  const holdoutPSecond = loadHoldoutPSecondRun();
  const holdoutPSecondLlm = loadHoldoutPSecondRunLlm();
  const holdoutRFirst = loadHoldoutRFirstRun();
  const holdoutRLlm = loadHoldoutRLlmFirstRun();
  /** First runs shown behind one disclosure under the Holdout R card. */
  const earlierFirstRuns = [holdoutJFirst, holdoutKFirst, holdoutLFirst, holdoutOFirst, holdoutPFirst, holdoutPSecond].filter(Boolean).length;
  const ablation = loadAblation();
  const mutation = loadMutation();
  const fabrication = loadFabrication();
  const mi = mutation ? mutationIntervals(mutation) : null;
  const baseline = loadMutation("baseline");
  const baselineE8 = loadMutation("baseline-e8");
  const fresh = firstRuns.filter((f) => f.kind === "fresh");
  const firstPooled = pooled(fresh.map((f) => ({ k: f.metrics.caught, n: f.metrics.plantedTotal })));
  const run = (id: string) => ablation?.runs.find((r) => r.id === id);
  const full = run("full");
  const naive = run("naive");
  const lost = (id: string) => (full && run(id) ? full.pooled.caught - run(id)!.pooled.caught : 0);
  const op = (id: string) => mutation?.operators.find((o) => o.id === id);
  const baseOp = (id: string) => baseline?.operators.find((o) => o.id === id);
  const e8Op = (id: string) => baselineE8?.operators.find((o) => o.id === id);
  /** Each operator's pre-fix result: the E3a baseline, or E8a for the operators added then. */
  const beforeOp = (id: string) => baseOp(id) ?? e8Op(id);
  const rate = (o?: { killed: number; mutants: number; equivalent: number }) => (o && o.mutants - o.equivalent ? o.killed / (o.mutants - o.equivalent) : 0);
  const frozenNote = (r: { report: EvalReport }, now?: EvalReport | null) =>
    `${r.report.metrics.falsePositives}/${r.report.metrics.correctTotal} FP at first run${now ? ` · now ${now.metrics.caught}/${now.metrics.plantedTotal}, ${now.metrics.falsePositives}/${now.metrics.correctTotal} FP` : ""}`;
  /** False alarms whose worst reason is a date-coverage flag (a count, so no single result is shown). */
  const dateCoverageFalseAlarms = (r: EvalReport) => r.emails.reduce((n, e) => n + e.correct.filter((c) => c.falsePositive && c.reason === "PARTIAL_COVERAGE").length, 0);

  return (
    <>
      <PageHeader
        title={"How strong is the evidence\u00a0— and where does it stop?"}
        description={
          <>
            Every figure below is computed from committed files in saved test results (<code>eval-results/</code>), with its uncertainty; the methods are in <code>docs/TECHNICAL_REPORT.md</code>.
            The older sets are fully caught only because their misses became fixes, so the honest numbers are first runs on fresh sets{holdoutRFirst ? ", and blind Holdout R, scored once per mode with no checker change, is the measurement of the final checker" : ""}.
          </>
        }
      />
      <div className="grid gap-10 lg:grid-cols-[200px_minmax(0,1fr)]">
        <PageToc items={TOC} />
        <div className="min-w-0 space-y-16">
          <div className="max-w-[72ch] rounded-lg bg-canvas px-5 py-4 text-sm">
            <p className="font-heading text-base text-ink">What this means for a pilot</p>
            <p className="mt-2 leading-6 text-ink-soft">
              {holdoutRFirst ? (
                <>
                  On blind Holdout R the final checker caught <strong>{holdoutRFirst.report.metrics.caught} of {holdoutRFirst.report.metrics.plantedTotal}</strong> rules only
                  {holdoutRLlm && (
                    <>
                      {" "}and <strong>{holdoutRLlm.report.metrics.caught} of {holdoutRLlm.report.metrics.plantedTotal}</strong> with the local model and linking
                    </>
                  )}
                  , flagging {holdoutRFirst.report.metrics.falsePositives}
                  {holdoutRLlm ? ` and ${holdoutRLlm.report.metrics.falsePositives}` : ""} of {holdoutRFirst.report.metrics.correctTotal} correct claims. The 85% target is not shown to be met.{" "}
                </>
              ) : (
                <>Blind Holdout R, the measurement of the final checker, is not recorded yet.{" "}</>
              )}
              On new copy ClaimCheck is a triage aid that routes work to a person, not a gate that approves copy. A live hotel pilot would need production source connections, measured accuracy on independent copy, and human review of each email.
            </p>
          </div>

          <section id="findings" aria-label="Key findings" className="scroll-mt-24 divide-y divide-line border-t border-line-strong">
            {full && naive && (
              <Finding title="Temporal authority is measurably necessary">
                A value-only grounding check — does any source, anywhere, ever, say this value? — catches <strong>{naive.pooled.caught} of {naive.pooled.plantedTotal}</strong> planted
                mistakes ({pct(naive.pooled.catchRate)}). Checking scope, status, legal rules and the send, booking and stay windows catches{" "}
                <strong>{full.pooled.caught}</strong> (95% CI {formatInterval(wilson(full.pooled.caught, full.pooled.plantedTotal))}).
              </Finding>
            )}
          </section>

          <Section
            id="definition"
            title="Temporal authority, defined"
            lead="The property every PASS asserts, stated precisely enough to test. The verifier is a priority-ordered decision table over flags derived from it (first match wins; a claim never passes by default)."
          >
            <details className="group overflow-clip rounded-xl border border-line-strong bg-paper text-sm">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-heading text-[0.9375rem] text-ink hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent group-open:border-b group-open:border-line-strong group-open:bg-canvas [&::-webkit-details-marker]:hidden">
                <span>
                  Formal mathematical definition & decision rule
                  <span className="mt-1 block font-sans text-sm leading-6 font-normal tracking-normal text-ink-soft">
                    Predicate logic for authoritative(s, c), send windows, priority ordering, and drift.
                  </span>
                </span>
                <span aria-hidden className="text-ink-soft group-open:rotate-180">
                  ▾
                </span>
              </summary>
              <div className="max-w-[78ch] space-y-3 px-5 py-5 text-[0.9375rem] leading-7 text-ink [&_sub]:text-xs">
                <p>
                  A source <em>s</em> has a status, a scope (brands B, hotels P, regions R; empty = all), a publish window W<sub>pub</sub> and optional booking and stay
                  windows W<sub>book</sub>, W<sub>stay</sub> (absent = not date-bound). A campaign <em>c</em> names a brand b, hotel p, region r, send date d and its
                  own windows W<sub>book</sub>(c), W<sub>stay</sub>(c). All windows are inclusive.
                </p>
                <p className="rounded-lg bg-canvas px-4 py-3 font-mono text-[0.8125rem] leading-6">
                  authoritative(s, c) ⇔ status(s) = approved ∧ b ∈ B(s) ∧ p ∈ P(s) ∧ r ∈ R(s) ∧ optedIn(p, campaign(s)) ∧ d ∈ W<sub>pub</sub>(s) ∧ W<sub>book</sub>(c) ⊆
                  W<sub>book</sub>(s) ∧ W<sub>stay</sub>(c) ⊆ W<sub>stay</sub>(s)
                </p>
                <p>
                  A claim κ is <strong>PASS</strong> iff some authoritative source supports its value, no legal rule in r&apos;s rule set is triggered, authoritative
                  sources sharing a subject don&apos;t disagree, and no approved property exception replaces the entitlement. Otherwise the first matching row of the
                  decision table decides <strong>ESCALATE</strong> (legal, conflict, contradiction) or <strong>CLARIFY</strong> (an information gap).
                </p>
                <p>
                  <strong>Send window</strong>(e, c) = the run of send dates d′ around d on which every claim of e that can pass at all is PASS for c[d := d′]. Because
                  d enters only through d ∈ W<sub>pub</sub>(s), the freshness limit of a person-maintained record (lastVerified + maxAgeDays) and the end of a
                  deadline stated in the copy, verdicts can change only at start(W<sub>pub</sub>), end(W<sub>pub</sub>) + 1, the day a record goes stale or the day after a
                  stated deadline, so evaluating those breakpoints is exact (checked against a day-by-day sweep).
                </p>
                <p>
                  <strong>Drift</strong>(e, R₀ → R₁) = the claims of an approved email whose verdict under the current registry R₁ is worse than under the registry R₀ it
                  was approved against — checked continuously until the send date.
                </p>
              </div>
            </details>
          </Section>

          <Section
            id="protocol"
            title="Evaluation protocol"
            lead="The rules that make the numbers mean something. Each test set was committed before it was run, and its first result was preserved so the order can be checked in git."
          >
            <details className="group/protocol overflow-clip rounded-xl border border-line-strong bg-paper text-sm">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-heading text-[0.9375rem] text-ink hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent group-open/protocol:border-b group-open/protocol:border-line-strong group-open/protocol:bg-canvas [&::-webkit-details-marker]:hidden">
                <span>
                  Four rules: commit before run, report the first run, scoring, anti-overfitting guard
                  <span className="mt-1 block font-sans text-sm leading-6 font-normal tracking-normal text-ink-soft">
                    Each rule in one paragraph, plus the commit order and test set timeline from git.
                  </span>
                </span>
                <span aria-hidden className="text-ink-soft group-open/protocol:rotate-180">
                  ▾
                </span>
              </summary>
              <div className="space-y-6 px-5 pb-5">
                  <ul className="grid gap-x-8 text-sm leading-6 text-ink-soft md:grid-cols-2">
                    <li className="border-b border-line py-4">
                      <strong className="text-ink">Commit before run.</strong> Corpora and ground truth (exact spans, error type, expected verdict) are committed before scoring. Earlier sets preceded their detectors; AI-authored Holdout J was written after the checker. Corpus files are never edited to improve a result.
                    </li>
                    <li className="border-b border-line py-4">
                      <strong className="text-ink">Report the first run.</strong> A set&apos;s first run is its only uncontaminated estimate; once its misses drive a fix, later
                      numbers are in-sample. First runs are recovered from git (<code>npm run eval:first-runs</code>).
                    </li>
                    <li className="border-b border-line py-4">
                      <strong className="text-ink">Scoring.</strong> A planted mistake is caught if any claim overlapping its span is not PASS; exact verdict is the stricter
                      secondary metric.
                    </li>
                    <li className="border-b border-line py-4">
                      <strong className="text-ink">Anti-overfitting guard & held-out discipline.</strong> A test fails if logic files quote corpus strings; mutation vocabularies for fixes remain strictly separated from held-out lists.
                    </li>
                  </ul>
                  <details className="group overflow-clip rounded-xl border border-line-strong bg-paper text-sm">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-heading text-[0.9375rem] text-ink hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent group-open:border-b group-open:border-line-strong group-open:bg-canvas [&::-webkit-details-marker]:hidden">
                      <span>
                        Commit order & test set timeline from git
                        <span className="mt-1 block font-sans text-sm leading-6 font-normal tracking-normal text-ink-soft">
                          Chronological audit of earlier corpora committed before their extractor detectors. Holdout J is reported separately below.
                        </span>
                      </span>
                      <span aria-hidden className="text-ink-soft group-open:rotate-180">
                        ▾
                      </span>
                    </summary>
                    <div className="px-5 py-5">
                      <ol className="relative space-y-4 border-l border-line-strong pl-5 text-sm leading-6">
                        {firstRuns.map((f) => (
                          <li key={f.set} className="relative">
                            <span aria-hidden className={cn("absolute top-2 -left-[25px] size-2.5 rounded-full ring-2 ring-paper", f.kind === "fresh" ? "bg-accent" : "bg-muted")} />
                            <p className="font-medium text-ink">
                              {f.label} <span className="font-normal text-muted">· {f.kind === "fresh" ? "fresh phrasing" : "new error types"}</span>
                            </p>
                            <p className="text-ink-soft">
                              Written <code>{f.written.commit}</code> {f.written.date} · first run <code>{f.firstRun.commit}</code> {f.firstRun.date}:{" "}
                              <strong className="text-ink">
                                {f.metrics.caught}/{f.metrics.plantedTotal}
                              </strong>{" "}
                              caught
                            </p>
                          </li>
                        ))}
                        {holdoutJFirst && (
                          <li key="holdout-j" className="relative">
                            <span aria-hidden className="absolute top-2 -left-[25px] size-2.5 rounded-full bg-accent ring-2 ring-paper" />
                            <p className="font-medium text-ink">
                              Holdout J <span className="font-normal text-muted">· AI-authored fresh wording (Codex)</span>
                            </p>
                            <p className="text-ink-soft">
                              Written <code>{holdoutJFirst.corpusCommit}</code> · first run <code>{holdoutJFirst.checkerCommit}</code>:{" "}
                              <strong className="text-ink">
                                {holdoutJFirst.report.metrics.caught}/{holdoutJFirst.report.metrics.plantedTotal}
                              </strong>{" "}
                              caught
                            </p>
                          </li>
                        )}
                        {holdoutKFirst && (
                          <li key="holdout-k" className="relative">
                            <span aria-hidden className="absolute top-2 -left-[25px] size-2.5 rounded-full bg-muted ring-2 ring-paper" />
                            <p className="font-medium text-ink">
                              Holdout K <span className="font-normal text-muted">· red-team regression set (auditor)</span>
                            </p>
                            <p className="text-ink-soft">
                              Written <code>{holdoutKFirst.corpusCommit}</code> · first run <code>{holdoutKFirst.checkerCommit}</code>:{" "}
                              <strong className="text-ink">
                                {holdoutKFirst.report.metrics.caught}/{holdoutKFirst.report.metrics.plantedTotal}
                              </strong>{" "}
                              caught
                            </p>
                          </li>
                        )}
                        {holdoutLFirst && (
                          <li key="holdout-l" className="relative">
                            <span aria-hidden className="absolute top-2 -left-[25px] size-2.5 rounded-full bg-accent ring-2 ring-paper" />
                            <p className="font-medium text-ink">
                              Holdout L <span className="font-normal text-muted">· blind generalization set (Codex GPT-6 Sol)</span>
                            </p>
                            <p className="text-ink-soft">
                              Written <code>{holdoutLFirst.corpusCommit}</code> · first run <code>{holdoutLFirst.checkerCommit}</code>:{" "}
                              <strong className="text-ink">
                                {holdoutLFirst.report.metrics.caught}/{holdoutLFirst.report.metrics.plantedTotal}
                              </strong>{" "}
                              caught
                            </p>
                          </li>
                        )}
                      </ol>
                    </div>
                  </details>
              </div>
            </details>
          </Section>

          <Section
            id="results"
            title="Results with uncertainty"
            lead={
              <>
                Current sample-data results for every set, with Wilson 95% intervals. With only 5–67 planted mistakes per holdout, even &ldquo;100%&rdquo; has a wide interval. Target: catch ≥ {Math.round(TARGETS.catchRate * 100)}%.
              </>
            }
          >
            {latest ? (
              <details className="group overflow-clip rounded-xl border border-line-strong bg-paper text-sm">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-heading text-[0.9375rem] text-ink hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent group-open:border-b group-open:border-line-strong group-open:bg-canvas [&::-webkit-details-marker]:hidden">
                  <span>
                    Detailed benchmark results table (with 95% confidence intervals)
                    <span className="mt-1 block font-sans text-sm leading-6 font-normal tracking-normal text-ink-soft">
                      Full breakdown of caught mistakes, exact verdicts, false positives, and provenance across all {SETS.length} test sets.
                    </span>
                  </span>
                  <span aria-hidden className="text-ink-soft group-open:rotate-180">
                    ▾
                  </span>
                </summary>
                <div>
                  <ResultsTable file={latest} />
                </div>
              </details>
            ) : (
              <EmptyState title="No evaluation results yet" />
            )}
          </Section>

          <Section
            id="first-contact"
            title="First contact: the generalization estimate"
            lead="What each fresh set caught the first time it ran, before any of its misses could shape the extractor. Corpus v2 is shown separately: it tested error types whose detectors didn't exist yet, so a low first run there is expected rather than a generalization failure."
          >
            {fresh.length ? (
              <IntervalBars
                target={TARGETS.catchRate}
                rows={[
                  ...fresh.map((f) => {
                    const now = latest?.[SETS.find((s) => s.code === f.label || s.label === f.label)?.key ?? "main"] as EvalReport | undefined;
                    return { label: f.label, k: f.metrics.caught, n: f.metrics.plantedTotal, note: `first run ${f.firstRun.date}${now ? ` · now ${now.metrics.caught}/${now.metrics.plantedTotal}` : ""}` };
                  }),
                  { label: "All fresh sets, pooled", k: firstPooled.k, n: firstPooled.n, note: "each mistake once", emphasis: true },
                  ...firstRuns.filter((f) => f.kind === "new-types").map((f) => ({ label: `${f.label} (new error types)`, k: f.metrics.caught, n: f.metrics.plantedTotal, note: "before its detectors existed" })),
                  ...(holdoutJFirst ? [{ label: "Holdout J (AI-authored)", k: holdoutJFirst.report.metrics.caught, n: holdoutJFirst.report.metrics.plantedTotal, note: frozenNote(holdoutJFirst, latest?.holdoutJ) }] : []),
                  ...(holdoutKFirst ? [{ label: "Holdout K (red-team)", k: holdoutKFirst.report.metrics.caught, n: holdoutKFirst.report.metrics.plantedTotal, note: frozenNote(holdoutKFirst, latest?.holdoutK) }] : []),
                  ...(holdoutLFirst ? [{ label: "Holdout L (blind first run)", k: holdoutLFirst.report.metrics.caught, n: holdoutLFirst.report.metrics.plantedTotal, note: frozenNote(holdoutLFirst, latest?.holdoutL) }] : []),
                  ...(holdoutMFirst ? [{ label: "Holdout M (red-team paraphrase)", k: holdoutMFirst.report.metrics.caught, n: holdoutMFirst.report.metrics.plantedTotal, note: `${frozenNote(holdoutMFirst, latest?.holdoutM)} (development)` }] : []),
                  ...(holdoutNFirst ? [{ label: "Holdout N (blind first run)", k: holdoutNFirst.report.metrics.caught, n: holdoutNFirst.report.metrics.plantedTotal, note: `${frozenNote(holdoutNFirst, latest?.holdoutN)} (development)` }] : []),
                  ...(holdoutOFirst ? [{ label: "Holdout O (blind, rules only)", k: holdoutOFirst.report.metrics.caught, n: holdoutOFirst.report.metrics.plantedTotal, note: `${frozenNote(holdoutOFirst, latest?.holdoutO)} (development) · scored once`, emphasis: true }] : []),
                  ...(holdoutOLlm ? [{ label: "Holdout O (blind, with the local model)", k: holdoutOLlm.report.metrics.caught, n: holdoutOLlm.report.metrics.plantedTotal, note: `${holdoutOLlm.report.metrics.falsePositives}/${holdoutOLlm.report.metrics.correctTotal} FP · scored once`, emphasis: true }] : []),
                  ...(holdoutPFirst ? [{ label: "Holdout P (blind, rules only)", k: holdoutPFirst.report.metrics.caught, n: holdoutPFirst.report.metrics.plantedTotal, note: `${holdoutPFirst.report.metrics.falsePositives}/${holdoutPFirst.report.metrics.correctTotal} FP · scored once, frozen · earlier checker${latest?.holdoutP ? ` · now ${latest.holdoutP.metrics.caught}/${latest.holdoutP.metrics.plantedTotal}, ${latest.holdoutP.metrics.falsePositives}/${latest.holdoutP.metrics.correctTotal} FP (development)` : ""}`, emphasis: true }] : []),
                  ...(holdoutPLlm ? [{ label: "Holdout P (blind, with the local model)", k: holdoutPLlm.report.metrics.caught, n: holdoutPLlm.report.metrics.plantedTotal, note: `${holdoutPLlm.report.metrics.falsePositives}/${holdoutPLlm.report.metrics.correctTotal} FP · scored once, frozen · earlier checker`, emphasis: true }] : []),
                  ...(holdoutPSecond ? [{ label: "Holdout P second run, rules only", k: holdoutPSecond.report.metrics.caught, n: holdoutPSecond.report.metrics.plantedTotal, note: `${holdoutPSecond.report.metrics.falsePositives}/${holdoutPSecond.report.metrics.correctTotal} FP · after source linking; not a first run` }] : []),
                  ...(holdoutPSecondLlm ? [{ label: "Holdout P second run, with the local model", k: holdoutPSecondLlm.report.metrics.caught, n: holdoutPSecondLlm.report.metrics.plantedTotal, note: `${holdoutPSecondLlm.report.metrics.falsePositives}/${holdoutPSecondLlm.report.metrics.correctTotal} FP · after source linking; not a first run` }] : []),
                  ...(holdoutRFirst ? [{ label: "Holdout R (blind, rules only)", k: holdoutRFirst.report.metrics.caught, n: holdoutRFirst.report.metrics.plantedTotal, note: `${holdoutRFirst.report.metrics.falsePositives}/${holdoutRFirst.report.metrics.correctTotal} FP · scored once, frozen · final checker`, emphasis: true }] : []),
                  ...(holdoutRLlm ? [{ label: "Holdout R (blind, with the local model)", k: holdoutRLlm.report.metrics.caught, n: holdoutRLlm.report.metrics.plantedTotal, note: `${holdoutRLlm.report.metrics.falsePositives}/${holdoutRLlm.report.metrics.correctTotal} FP · scored once, frozen · final checker with linking`, emphasis: true }] : []),
                ]}
                caption="First runs recovered from git history (eval-results/first-runs.json)."
              />
            ) : (
              <EmptyState title="Not recorded yet">Run npm run eval:first-runs.</EmptyState>
            )}
            <p className="mt-8 max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">
              The spread is the finding: Holdout C, written to avoid the phrasings earlier fixes had learned, fell to {fresh.find((f) => f.set === "holdout-c")?.metrics.caught}/
              {fresh.find((f) => f.set === "holdout-c")?.metrics.plantedTotal} at first contact, while Holdout v2 — written after the unreviewed-sentence safety net — was caught in full.
              The development team wrote these earlier sets, so even their first runs are optimistic.
            </p>
            {holdoutRFirst && (
              <div className="mt-6 max-w-[72ch] rounded-lg bg-canvas px-5 py-4 text-sm leading-6 text-ink-soft">
                <p className="mb-1.5 font-heading text-base text-ink">Separate first run: Blind Holdout R, the final checker</p>
                <p>
                  Committed at <code>{holdoutRFirst.corpusCommit}</code> before scoring and scored once per mode at <code>{holdoutRFirst.checkerCommit}</code>, with no checker change. Rules only: <strong>{holdoutRFirst.report.metrics.caught}/{holdoutRFirst.report.metrics.plantedTotal}</strong> planted mistakes caught (95% CI {formatInterval(wilson(holdoutRFirst.report.metrics.caught, holdoutRFirst.report.metrics.plantedTotal))}), <strong>{holdoutRFirst.report.metrics.caughtCorrectVerdict}/{holdoutRFirst.report.metrics.plantedTotal}</strong> with the expected verdict, and <strong>{holdoutRFirst.report.metrics.falsePositives}/{holdoutRFirst.report.metrics.correctTotal}</strong> false alarms on true claims ({formatInterval(wilson(holdoutRFirst.report.metrics.falsePositives, holdoutRFirst.report.metrics.correctTotal))}).
                  {holdoutRLlm && (
                    <>
                      {" "}With the local model ({holdoutRLlm.model ?? "Ollama"}, extraction pass{holdoutRLlm.sentencePass ? (holdoutRLlm.linking?.ran ? ", sentence pass" : " and sentence pass") : ""}{holdoutRLlm.linking?.ran ? " and source linking" : ""}): <strong>{holdoutRLlm.report.metrics.caught}/{holdoutRLlm.report.metrics.plantedTotal}</strong> caught ({formatInterval(wilson(holdoutRLlm.report.metrics.caught, holdoutRLlm.report.metrics.plantedTotal))}), <strong>{holdoutRLlm.report.metrics.caughtCorrectVerdict}/{holdoutRLlm.report.metrics.plantedTotal}</strong> expected verdict, <strong>{holdoutRLlm.report.metrics.falsePositives}/{holdoutRLlm.report.metrics.correctTotal}</strong> false alarms ({formatInterval(wilson(holdoutRLlm.report.metrics.falsePositives, holdoutRLlm.report.metrics.correctTotal))}).
                      {holdoutRLlm.linking?.ran && (
                        <> Linking asked about {holdoutRLlm.linking.totals.asked} statements: {holdoutRLlm.linking.totals.passed} passed, {holdoutRLlm.linking.totals.sourceStatus} took the record&apos;s own status, {holdoutRLlm.linking.totals.contradiction} became a contradiction, {holdoutRLlm.linking.totals.closestRecord} stayed a question naming the closest record, {holdoutRLlm.linking.totals.failed} calls failed.</>
                      )}
                    </>
                  )}{" "}
                  Claude Opus 5.5 wrote {holdoutRFirst.report.metrics.emails} sample emails from the registry and a standalone copy of the decision table, without the README, the checker, any other set or any result. The failures were counted, not read, so the set stays untouched. Two influences are recorded in its protocol: the reviewer asked for a mix of one-month and multi-month campaigns, knowing Holdout P had failed on them, and the author&apos;s session showed a memory line with Holdout P&apos;s aggregate scores.
                </p>
                <p className="mt-2">
                  Reading: this is the blind measurement of the final checker. It scores higher than Holdout P&apos;s first run on the earlier checker, but they are different sets, so it is not a strict before and after, and every interval except the model&apos;s false-alarm rate overlaps. The 85% target is still not shown to be met: the rules-only rate is below it and the model&apos;s interval spans it. False alarms on new copy are about 1 in {Math.round(holdoutRFirst.report.metrics.correctTotal / Math.max(1, holdoutRFirst.report.metrics.falsePositives))} true claims. The date fix generalized only in part: {dateCoverageFalseAlarms(holdoutRFirst.report)} of the rules-only false alarms are still date-coverage flags. The set is small, synthetic and AI-authored, and the checker remains a triage aid, not an approval gate.
                </p>
              </div>
            )}
            {earlierFirstRuns > 0 && (
              <details className="group mt-6 max-w-[72ch] overflow-clip rounded-xl border border-line-strong bg-paper text-sm">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-heading text-[0.9375rem] text-ink hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent group-open:border-b group-open:border-line-strong group-open:bg-canvas [&::-webkit-details-marker]:hidden">
                  <span>Earlier first runs and their provenance ({earlierFirstRuns})</span>
                  <span aria-hidden className="text-ink-soft group-open:rotate-180">
                    ▾
                  </span>
                </summary>
                <div className="px-5 pb-6">
                {holdoutJFirst && (
                  <div className="mt-6 max-w-[72ch] rounded-lg bg-canvas px-5 py-4 text-sm leading-6 text-ink-soft">
                    <p className="mb-1.5 font-heading text-base text-ink">Separate first run: AI-authored Holdout J</p>
                    <p>
                      Committed at <code>{holdoutJFirst.corpusCommit}</code> before scoring: <strong>{holdoutJFirst.report.metrics.caught}/{holdoutJFirst.report.metrics.plantedTotal}</strong> planted mistakes caught, <strong>{expectedReasonMatches(holdoutJFirst.report.emails)}/{holdoutJFirst.report.metrics.plantedTotal}</strong> with the expected reason, and <strong>{holdoutJFirst.report.metrics.falsePositives}/{holdoutJFirst.report.metrics.correctTotal}</strong> correct claims flagged. Codex wrote eight sample emails after the checker was built. The breakfast promise was blocked under audience eligibility rather than the annotated property-fact contradiction. This is outcome-blind synthetic evidence, not an external or human-written estimate.
                    </p>
                  </div>
                )}
                {holdoutKFirst && (
                  <div className="mt-6 max-w-[72ch] rounded-lg bg-canvas px-5 py-4 text-sm leading-6 text-ink-soft">
                    <p className="mb-1.5 font-heading text-base text-ink">Separate first run: Red-team Holdout K</p>
                    <p>
                      Committed at <code>{holdoutKFirst.corpusCommit}</code> before scoring: <strong>{holdoutKFirst.report.metrics.caught}/{holdoutKFirst.report.metrics.plantedTotal}</strong> planted mistakes caught (<strong>{holdoutKFirst.report.metrics.caughtCorrectVerdict}/{holdoutKFirst.report.metrics.plantedTotal}</strong> expected verdict, <strong>{expectedReasonMatches(holdoutKFirst.report.emails)}/{holdoutKFirst.report.metrics.plantedTotal}</strong> expected reason), and <strong>{holdoutKFirst.report.metrics.falsePositives}/{holdoutKFirst.report.metrics.correctTotal}</strong> false positives on labeled correct claims. Written by the auditor (Claude Opus 5.5) from the Nov 4 audit probes after reading the checker. Adversarial regression evidence, not a blind estimate.
                      {latest?.holdoutK && <> Post-fix development score: {latest.holdoutK.metrics.caught}/{latest.holdoutK.metrics.plantedTotal} caught, {latest.holdoutK.metrics.falsePositives}/{latest.holdoutK.metrics.correctTotal} false positives.</>}
                    </p>
                  </div>
                )}
                {holdoutLFirst && (
                  <div className="mt-6 max-w-[72ch] rounded-lg bg-canvas px-5 py-4 text-sm leading-6 text-ink-soft">
                    <p className="mb-1.5 font-heading text-base text-ink">Separate first run: Blind Holdout L</p>
                    <p>
                      Committed at <code>{holdoutLFirst.corpusCommit}</code> before scoring: <strong>{holdoutLFirst.report.metrics.caught}/{holdoutLFirst.report.metrics.plantedTotal}</strong> planted mistakes caught, <strong>{holdoutLFirst.report.metrics.caughtCorrectVerdict}/{holdoutLFirst.report.metrics.plantedTotal}</strong> with the expected verdict, <strong>{expectedReasonMatches(holdoutLFirst.report.emails)}/{holdoutLFirst.report.metrics.plantedTotal}</strong> with the expected reason, and <strong>{holdoutLFirst.report.metrics.falsePositives}/{holdoutLFirst.report.metrics.correctTotal}</strong> false positives on labeled correct claims. Codex GPT-6 Sol wrote ten sample emails after the Release 6 detectors, from the registry data and verification policy only, without reading the checker&apos;s code or running it. This first run is the Release 6 generalization estimate; the set is small, synthetic and AI-authored, not external or human-written copy.
                      {latest?.holdoutL && <> Its misses then drove generic fixes, so the post-fix score ({latest.holdoutL.metrics.caught}/{latest.holdoutL.metrics.plantedTotal} caught, {latest.holdoutL.metrics.falsePositives}/{latest.holdoutL.metrics.correctTotal} false positives) is a development result.</>}
                    </p>
                  </div>
                )}
                {holdoutOFirst && (
                  <div className="mt-6 max-w-[72ch] rounded-lg bg-canvas px-5 py-4 text-sm leading-6 text-ink-soft">
                    <p className="mb-1.5 font-heading text-base text-ink">Separate first run: Blind Holdout O</p>
                    <p>
                      Committed at <code>{holdoutOFirst.corpusCommit}</code> before scoring and scored once, rules only: <strong>{holdoutOFirst.report.metrics.caught}/{holdoutOFirst.report.metrics.plantedTotal}</strong> planted mistakes caught, <strong>{holdoutOFirst.report.metrics.caughtCorrectVerdict}/{holdoutOFirst.report.metrics.plantedTotal}</strong> with the expected verdict, <strong>{expectedReasonMatches(holdoutOFirst.report.emails)}/{holdoutOFirst.report.metrics.plantedTotal}</strong> with the expected reason, and <strong>{holdoutOFirst.report.metrics.falsePositives}/{holdoutOFirst.report.metrics.correctTotal}</strong> false positives on labeled correct claims. Claude Opus 5.5 wrote {holdoutOFirst.report.metrics.emails} sample emails in natural copywriter wording, with deliberate hard negatives, from the registry data and the decision table only, without reading the checker&apos;s code or running it. The set is small, synthetic and AI-authored, not external or human-written copy; later fixes cannot be credited to this frozen score.{latest?.holdoutO && <> Its failures were then diagnosed and general rules added, so the current score ({latest.holdoutO.metrics.caught}/{latest.holdoutO.metrics.plantedTotal} caught, {latest.holdoutO.metrics.falsePositives}/{latest.holdoutO.metrics.correctTotal} false positives, rules only) is a development result; {holdoutPFirst ? "blind Holdout P, written after these fixes, is the clean blind number for the checker" : "a clean blind number for the checker needs a new blind set (Holdout P)"}.</>}
                      {holdoutOLlm && (
                        <>
                          {" "}Scored once more with the local model ({holdoutOLlm.model ?? "Ollama"}, extraction pass{holdoutOLlm.sentencePass ? " and sentence pass" : ""}) and no checker change: <strong>{holdoutOLlm.report.metrics.caught}/{holdoutOLlm.report.metrics.plantedTotal}</strong> caught, <strong>{holdoutOLlm.report.metrics.caughtCorrectVerdict}/{holdoutOLlm.report.metrics.plantedTotal}</strong> expected verdict, <strong>{holdoutOLlm.report.metrics.falsePositives}/{holdoutOLlm.report.metrics.correctTotal}</strong> false positives. The model adds catches and adds false alarms.
                        </>
                      )}
                    </p>
                  </div>
                )}
                {holdoutPFirst && (
                  <div className="mt-6 max-w-[72ch] rounded-lg bg-canvas px-5 py-4 text-sm leading-6 text-ink-soft">
                    <p className="mb-1.5 font-heading text-base text-ink">Separate first run: Blind Holdout P</p>
                    <p>
                      Committed at <code>{holdoutPFirst.corpusCommit}</code> before scoring and scored once, rules only, with no checker change: <strong>{holdoutPFirst.report.metrics.caught}/{holdoutPFirst.report.metrics.plantedTotal}</strong> planted mistakes caught (95% CI {formatInterval(wilson(holdoutPFirst.report.metrics.caught, holdoutPFirst.report.metrics.plantedTotal))}), <strong>{holdoutPFirst.report.metrics.caughtCorrectVerdict}/{holdoutPFirst.report.metrics.plantedTotal}</strong> with the expected verdict, <strong>{expectedReasonMatches(holdoutPFirst.report.emails)}/{holdoutPFirst.report.metrics.plantedTotal}</strong> with the expected reason, and <strong>{holdoutPFirst.report.metrics.falsePositives}/{holdoutPFirst.report.metrics.correctTotal}</strong> false positives on labeled correct claims. Claude Opus 5.5 wrote {holdoutPFirst.report.metrics.emails} sample emails in varied copywriter voices, with deliberate hard negatives, after the Holdout O fixes, from the registry data and the decision table only, without reading the checker&apos;s code or running it. This frozen first run is the clean blind measurement of the checker as it was then, before source linking and the date fix; the set is small, synthetic and AI-authored, not external or human-written copy, and later fixes cannot be credited to it. On Nov 14 the set was read to find the cause of its date false alarms, so it is a development set from then on.{latest?.holdoutP && <> Its current development score: {latest.holdoutP.metrics.caught}/{latest.holdoutP.metrics.plantedTotal} caught, {latest.holdoutP.metrics.caughtCorrectVerdict}/{latest.holdoutP.metrics.plantedTotal} expected verdict, {latest.holdoutP.metrics.falsePositives}/{latest.holdoutP.metrics.correctTotal} false positives, rules only.</>}
                      {holdoutPLlm ? (
                        <>
                          {" "}Scored once more with the local model ({holdoutPLlm.model ?? "Ollama"}, extraction pass{holdoutPLlm.sentencePass ? " and sentence pass" : ""}) and no checker change: <strong>{holdoutPLlm.report.metrics.caught}/{holdoutPLlm.report.metrics.plantedTotal}</strong> caught, <strong>{holdoutPLlm.report.metrics.caughtCorrectVerdict}/{holdoutPLlm.report.metrics.plantedTotal}</strong> expected verdict, <strong>{holdoutPLlm.report.metrics.falsePositives}/{holdoutPLlm.report.metrics.correctTotal}</strong> false positives.
                        </>
                      ) : (
                        <> Its model-assisted first run is not recorded yet.</>
                      )}
                    </p>
                  </div>
                )}
                {holdoutPSecond && (
                  <div className="mt-6 max-w-[72ch] rounded-lg bg-canvas px-5 py-4 text-sm leading-6 text-ink-soft">
                    <p className="mb-1.5 font-heading text-base text-ink">Holdout P: second run, after source linking; not a first run</p>
                    <p>
                      Scored once per mode at <code>{holdoutPSecond.checkerCommit}</code>, totals only, with no failure read: rules only <strong>{holdoutPSecond.report.metrics.caught}/{holdoutPSecond.report.metrics.plantedTotal}</strong> caught (95% CI {formatInterval(wilson(holdoutPSecond.report.metrics.caught, holdoutPSecond.report.metrics.plantedTotal))}) and <strong>{holdoutPSecond.report.metrics.falsePositives}/{holdoutPSecond.report.metrics.correctTotal}</strong> false alarms on true claims ({formatInterval(wilson(holdoutPSecond.report.metrics.falsePositives, holdoutPSecond.report.metrics.correctTotal))}).
                      {holdoutPSecondLlm && (
                        <>
                          {" "}With the local model and source linking: <strong>{holdoutPSecondLlm.report.metrics.caught}/{holdoutPSecondLlm.report.metrics.plantedTotal}</strong> caught ({formatInterval(wilson(holdoutPSecondLlm.report.metrics.caught, holdoutPSecondLlm.report.metrics.plantedTotal))}) and <strong>{holdoutPSecondLlm.report.metrics.falsePositives}/{holdoutPSecondLlm.report.metrics.correctTotal}</strong> false alarms ({formatInterval(wilson(holdoutPSecondLlm.report.metrics.falsePositives, holdoutPSecondLlm.report.metrics.correctTotal))}).
                          {holdoutPSecondLlm.linking?.ran && (
                            <> Linking asked about {holdoutPSecondLlm.linking.totals.asked} statements: {holdoutPSecondLlm.linking.totals.passed} passed, {holdoutPSecondLlm.linking.totals.sourceStatus} took the record&apos;s own status, {holdoutPSecondLlm.linking.totals.contradiction} became a contradiction, {holdoutPSecondLlm.linking.totals.closestRecord} stayed a question naming the closest record, {holdoutPSecondLlm.linking.totals.failed} calls failed.</>
                          )}
                        </>
                      )}{" "}
                      The intervals overlap with the first run&apos;s, so neither the fall in false alarms nor any lost catch is established. This is not a first run, and Holdout P is no longer untouched in the strict sense, for three reasons recorded in DECISIONS.md: the redesign took its direction from Holdout P&apos;s aggregate first-run counts by reason code, a test counted how many of its verdicts one hypothesis changed (none), and a verdict comparison printed a few of its lines. No change was made in response to any of these. The frozen first runs above stay Holdout P&apos;s blind result; a further blind set is needed for any later claim of generalization{holdoutRFirst ? ", and Holdout R, above, is that set" : ""}.
                    </p>
                  </div>
                )}
                </div>
              </details>
            )}
          </Section>

          <Section
            id="ablation"
            title="What each verification layer adds"
            lead={
              <>
                Each configuration removes one layer by changing what the verifier can see, never its code — a time-blind verifier reads a registry whose windows are always
                open; a place-blind one, a registry where every source applies everywhere. The full configuration is the shipped system (a test checks it reproduces the
                normal evaluation). Pooled over all six sets, each email once (<code>npm run eval:ablation</code>).
              </>
            }
          >
            {ablation ? (
              <div className="space-y-6">
                <IntervalBars
                  target={TARGETS.catchRate}
                  labelWidth={200}
                  rows={ablation.runs.map((r) => ({
                    label: r.label,
                    k: r.pooled.caught,
                    n: r.pooled.plantedTotal,
                    emphasis: r.id === "full" || r.id === "naive",
                    note: `${r.pooled.falsePositives}/${r.pooled.correctTotal} false positives · ${r.pooled.caughtCorrectVerdict} exact`,
                  }))}
                  caption="Planted mistakes caught (any non-PASS on an overlapping claim)."
                />
                <details className="group overflow-clip rounded-xl border border-line-strong bg-paper text-sm">
                  <summary className="cursor-pointer px-5 py-4 font-heading text-[0.9375rem] text-ink hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent group-open:border-b group-open:border-line-strong group-open:bg-canvas">Which mistakes each layer is responsible for</summary>
                  <div className="px-5 py-5">
                  <p className="mb-4 max-w-[70ch] text-sm leading-6 text-ink-soft">Error types where at least one configuration misses something. Every other type is caught by all seven.</p>
                  <ContributionMatrix
                    columns={ablation.runs.map((r) => ({ id: r.id, label: r.label.replace(" (full)", "") }))}
                    rows={ablation.runs[0].byErrorType
                      .filter((t) => ablation.runs.some((r) => (r.byErrorType.find((x) => x.errorType === t.errorType)?.caught ?? 0) < t.total))
                      .map((t) => ({
                        label: t.label,
                        total: t.total,
                        caught: Object.fromEntries(ablation.runs.map((r) => [r.id, r.byErrorType.find((x) => x.errorType === t.errorType)?.caught ?? 0])),
                      }))}
                  />
                  </div>
                </details>
                <ul className="grid gap-x-8 text-sm leading-6 text-ink-soft md:grid-cols-2">
                  {ablation.runs.slice(1).map((r) => (
                    <li key={r.id} className="border-b border-line py-4">
                      <span className="font-medium text-ink">{r.label}.</span> {r.removes}
                    </li>
                  ))}
                </ul>
                <p className="max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">
                  Two results are worth stating plainly. Without the legal rule sets the catch rate barely moves, but exact verdicts fall ({full?.pooled.caughtCorrectVerdict} →{" "}
                  {run("legal")?.pooled.caughtCorrectVerdict}): superlatives still stop at CLARIFY because no claim passes by default — the design catches them, but routes them
                  to the wrong owner. And the safety net matters mostly on text nobody planted:{" "}
                  {lost("net") > 0 ? (
                    <>
                      without it, catch drops only to {run("net")?.pooled.caught} of {full?.pooled.plantedTotal}, because almost every planted mistake also matches a pattern
                      (the exception is an unlisted shuttle that no feature pattern covers).
                    </>
                  ) : (
                    <>it adds nothing here, because every planted mistake also matches a pattern.</>
                  )}
                </p>
              </div>
            ) : (
              <EmptyState title="Not run yet">Run npm run eval:ablation.</EmptyState>
            )}
          </Section>

          <Section
            id="robustness"
            title="Robustness on generated text"
            lead={
              <>
                Mutation testing makes hundreds of systematic variants of every corpus email with operators whose right answer is known without annotation. Directional
                operators make a passing claim wrong (a price no source holds, a send date before the publish window, an amenity the fact sheet says the hotel lacks…) and
                should be flagged; invariance operators reword it (&ldquo;$159&rdquo; → &ldquo;USD 159&rdquo;) and should not be. Equivalent mutants are excluded by
                construction or detected (<code>npm run eval:mutation</code>).
              </>
            }
          >
            {mutation ? (
              <div className="space-y-6">
                <FigureRow cols={3}>
                  <MiniStat
                    label="Directional mutants flagged"
                    value={pct(mutation.totals.score)}
                    note={`${mi!.k}/${mi!.n} · 95% CI per variant ${formatInterval(mi!.perVariant)}${mi!.bySeed ? ` · by seed email ${formatInterval(mi!.bySeed)}` : ""}${mi!.byKind ? ` · by kind of change ${formatInterval(mi!.byKind)}` : ""}`}
                  />
                  <MiniStat label="Invariance kept" value={pct(mutation.totals.preservation)} note={`${mutation.totals.preserved}/${mutation.totals.invMutants} rewordings unchanged`} />
                  <MiniStat label="Seed emails" value={String(mutation.emails)} note={`${mutation.operators.length} operators · ${mutation.totals.equivalent} equivalent excluded`} />
                </FigureRow>
                <p className="-mt-1 max-w-[70ch] text-sm leading-6 text-ink-soft">
                  Variants of one seed email aren&rsquo;t independent draws, so the score is also resampled two ways (10,000 draws each).
                  {mi?.bySeed && <> Resampling the {mi.seeds} seed emails gives {formatInterval(mi.bySeed)}: each seed gets a similar mix of changes.</>}
                  {mi?.byKind && <> Resampling the {mi.kinds} kinds of change gives {formatInterval(mi.byKind)}: whether a mistake is caught depends almost entirely on the kind of change (most kinds are caught every time; the held-out wordings far less often).</>}{" "}
                  Read the score as a result for these kinds of change, not for wording in general.
                </p>
                <IntervalBars
                  labelWidth={300}
                  beforeLabel={baseline ? "Pre-fix baseline (before the fix; safety-net baseline for later operators)" : undefined}
                  rows={mutation.operators
                    .filter((o) => o.kind === "DIR" && o.mutants - o.equivalent > 0)
                    .map((o) => {
                      const b = beforeOp(o.id);
                      return {
                        label: o.label,
                        k: o.killed,
                        n: o.mutants - o.equivalent,
                        note: o.id.endsWith("heldout") ? "held out · per-variant interval · never used to develop a fix" : undefined,
                        emphasis: o.id.endsWith("heldout"),
                        ...(b && b.killed !== o.killed ? { before: { k: b.killed, n: b.mutants - b.equivalent } } : {}),
                      };
                    })}
                  caption="Directional operators: share of mutants ClaimCheck flags (per-variant interval)."
                />
                <details className="group overflow-clip rounded-xl border border-line-strong bg-paper text-sm">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-heading text-[0.9375rem] text-ink hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent group-open:border-b group-open:border-line-strong group-open:bg-canvas [&::-webkit-details-marker]:hidden">
                    <span>
                      Detailed mutation operators (invariance tests & surviving examples)
                      <span className="mt-1 block font-sans text-sm leading-6 font-normal tracking-normal text-ink-soft">
                        Table of rewordings and 12 unhandled phrasing examples.
                      </span>
                    </span>
                    <span aria-hidden className="text-ink-soft group-open:rotate-180">
                      ▾
                    </span>
                  </summary>
                  <div className="space-y-6 px-5 py-5">
                    <div className="overflow-x-auto rounded-lg border border-line-strong" tabIndex={0} role="region" aria-label="Invariance operators table">
                      <table className="w-full min-w-[560px] text-sm">
                        <caption className="sr-only">Invariance operators</caption>
                        <thead className="border-b border-line-strong bg-canvas text-left font-label text-xs text-ink-soft">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">Invariance operator</th>
                            <th className="px-4 py-2.5 text-right font-medium">Rewordings</th>
                            <th className="px-4 py-2.5 text-right font-medium">Verdicts unchanged</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line tabular-nums">
                          {mutation.operators
                            .filter((o) => o.kind === "INV")
                            .map((o) => (
                              <tr key={o.id}>
                                <td className="px-4 py-3 text-ink">{o.label}</td>
                                <td className="px-4 py-3 text-right">{o.mutants}</td>
                                <td className="px-4 py-3 text-right">
                                  {o.preserved}/{o.mutants}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="rounded-lg bg-canvas px-5 py-4 text-sm">
                      <p className="font-heading text-[0.9375rem] text-ink">Survivors, reported as-is</p>
                      <ul className="mt-2 space-y-1 leading-6 text-ink-soft">
                        {[...new Map(mutation.operators.flatMap((o) => o.examples.map((e) => [`${o.id}|${e.mutated}`, { o, e }] as const))).values()].slice(0, 12).map(({ o, e }) => (
                          <li key={`${o.id}-${e.mutated}`}>
                            <span className="font-medium text-ink">{o.label}:</span> “{e.mutated}” → {e.result === "MISSED" ? "not extracted" : e.result}
                          </li>
                        ))}
                      </ul>
                      <p className="mt-3 max-w-[78ch] border-t border-line pt-3 text-[0.8125rem] leading-5 text-ink-soft">
                        Pre-fix baselines are kept in saved test results (<code>eval-results/mutation-baseline.json</code>, before the fix, and <code>mutation-baseline-e8.json</code>, before the sentence-checking update). The fixes they measured, and why the new vocabulary held-out rows did not move while the sentence-checking ones did, are logged in the change history (DECISIONS.md, Release 4). The neutral-wording control flagged &ldquo;feel free&rdquo; on its first run; the idiom exclusion added afterwards is post-hoc, so that row is no longer an unseen-data number (idiom filter). Each held-out list is now spent for the fix it measured: a later fix needs a fresh one.
                      </p>
                    </div>
                  </div>
                </details>
              </div>
            ) : (
              <EmptyState title="Not run yet">Run npm run eval:mutation.</EmptyState>
            )}
          </Section>

          <Section id="validity" title="Threats to validity" lead="What could make these numbers wrong, and what was done about each.">
            <div className="grid gap-x-8 md:grid-cols-2">
              {[
                [
                  "Internal: same authors",
                  "One team wrote the corpora, the lexicon and the extractor, so the tests share the authors' idea of what a mistake looks like.",
                  "Commit-before-run, first-run reporting, held-out lists, an anti-overfitting test. Residual risk stays.",
                ],
                [
                  "Construct: planted ≠ real",
                  "Planted mistakes are what the team imagined marketers get wrong. Their mix is not the real error distribution, so catch rate is not real-world recall.",
                  "Error types come from the sponsor's examples and public cases; mutation operators test classes of mistakes, not their frequency. A pilot on real drafts is the fix.",
                ],
                [
                  "External: sample world",
                  `Four fictional hotels and ${staticRegistry.sources.length} sample sources are far smaller and cleaner than an enterprise registry with conflicting systems of record.`,
                  "Registry structure follows public Marriott and Bonvoy patterns; every SAMPLE record says what it is grounded in. The SME pack lists what production data must answer.",
                ],
                [
                  "Operational: 'from' price availability",
                  "For US and EU, SRC-LEG-FROM-PRICE checks that a 'from' room or package price equals the lowest approved comparable price valid for the whole stay. A lower or partly valid price goes to Legal; without a comparable whole-stay price, the price owner is asked.",
                  "The ASA also expects enough rooms at that price across the advertised dates. The registry has no room inventory, so a matching price can pass even when few or no rooms remain at that rate.",
                ],
                [
                  "Statistical: small n",
                  "Each holdout has 5 to 67 planted mistakes, so intervals are wide and sets of different difficulty are pooled.",
                  "Wilson intervals everywhere; first runs pooled only across sets of the same kind; mutation adds over a thousand generated cases with known answers.",
                ],
              ].map(([title, threat, response]) => (
                <div key={title} className="border-b border-line py-5 text-sm">
                  <p className="font-heading text-base text-ink">{title}</p>
                  <p className="mt-1.5 leading-6 text-ink-soft">{threat}</p>
                  <p className="mt-3 border-l-2 border-line-strong pl-3 leading-6 text-ink-soft">
                    <span className="font-medium text-ink">Response:</span> {response}
                  </p>
                </div>
              ))}
            </div>
          </Section>

          <Section
            id="responsible-ai"
            title="Responsible AI: where ClaimCheck sits in the NIST AI Risk Management Framework"
            lead={
              <>
                The NIST AI RMF 1.0 (NIST AI 100-1, 2023) organizes AI risk work into four functions. Its Generative AI Profile (NIST AI 600-1, 2024) names{" "}
                <em>confabulation</em> — confidently stated false content — as a generative-AI risk; ClaimCheck is a control for that risk in one channel. The mapping is the
                team&apos;s, for discussion; it is not a compliance claim.
              </>
            }
          >
            <details className="group overflow-clip rounded-xl border border-line-strong bg-paper text-sm">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-heading text-[0.9375rem] text-ink hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent group-open:border-b group-open:border-line-strong group-open:bg-canvas [&::-webkit-details-marker]:hidden">
                <span>
                  NIST AI Risk Management Framework (AI RMF 1.0) function mapping
                  <span className="mt-1 block font-sans text-sm leading-6 font-normal tracking-normal text-ink-soft">
                    Govern, Map, Measure, and Manage functions mapped to ClaimCheck controls.
                  </span>
                </span>
                <span aria-hidden className="text-ink-soft group-open:rotate-180">
                  ▾
                </span>
              </summary>
              <div>
                <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Mutation test results table">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="border-b border-line bg-canvas font-label text-xs text-ink-soft">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">Function</th>
                        <th className="px-4 py-2.5 font-medium">What it asks for</th>
                        <th className="px-4 py-2.5 font-medium">ClaimCheck controls</th>
                        <th className="px-5 py-2.5 font-medium">See it</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line align-top leading-6 text-ink-soft">
                      {(
                        [
                          ["Govern", "Accountability, roles, policies and oversight.", "One owner per content type, routed by operating model; SLAs and escalation; human approval with logged overrides; a hash-chained audit trail.", "/data-sources", "Data sources"],
                          ["Map", "Context, intended use and the risks that follow from it.", "Situation–complication–question; a data inventory that says what the model would invent without each source; region rule sets; the public cases.", "/why", "Why it matters"],
                          ["Measure", "Test and track performance and risk.", "Planted-mistake corpora and holdouts reported at first run, Wilson intervals, ablation, mutation testing, the fabrication stress test.", "/evaluate", "Evaluate"],
                          ["Manage", "Prioritize, respond to and monitor risks.", "A deterministic verifier as a gate; never sends; hash-locked approval; send-window analysis; drift monitoring until the send date; LLM fallback to the deterministic implementation.", "/approved", "Approved emails"],
                        ] as const
                      ).map(([fn, asks, controls, href, link]) => (
                        <tr key={fn}>
                          <td className="px-5 py-3 font-heading text-ink">{fn}</td>
                          <td className="px-4 py-3">{asks}</td>
                          <td className="px-4 py-3">{controls}</td>
                          <td className="px-5 py-3 whitespace-nowrap">
                            <Link className="text-accent underline underline-offset-2" href={href}>
                              {link}
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          </Section>

          <Section id="next" title="What would make the evidence stronger" lead="In order of how much each would change what we can claim.">
            <ol className="max-w-[72ch] list-decimal space-y-3 pl-5 text-[0.9375rem] leading-7 text-ink-soft marker:text-ink-soft">
              <li>
                <strong className="text-ink">A blind holdout (Holdout D)</strong> written by a teammate who hasn&apos;t read <code>lib/</code> or the lexicon — the first test not
                shaped by the extractor&apos;s authors. Report its first run as-is. Holdout R is a blind set for the final checker, but like the others it was written by a model; a set written by a person who has not seen the checker is still missing.
              </li>
              <li>
                <strong className="text-ink">A stronger LLM test</strong>: the local model has been measured on every populated set {holdoutRLlm ? "and scored once on blind Holdouts O, P and R" : holdoutPLlm ? "and scored once on blind Holdouts O and P" : "except blind Holdout P (pending), with one frozen run on blind Holdout O"}; no hosted model has been evaluated. Next, measure its extraction pass on the held-out mutation operators (where rules stall at{" "}
                {pct(rate(op("inject-superlative-heldout")))} and {pct(rate(op("inject-facility-frames-heldout")))}) and the fabrication stress test{" "}
                {fabrication ? (
                  <>
                    (last run: {fabricationModelLabel(fabrication)}, {fabrication.grid.runsPerCell} run{fabrication.grid.runsPerCell === 1 ? "" : "s"} per cell
                    {fabrication.partial ? `; partial, ${fabrication.runs.length} of ${fabrication.plannedCalls ?? "?"} calls, not the full result` : ""}; see <Link href="/evaluate">Evaluate</Link>).
                  </>
                ) : (
                  <>
                    (not run yet; it runs on the local model with <code>{localFabricationCommand}</code> or on a hosted one).
                  </>
                )}
              </li>
              <li>
                <strong className="text-ink">A human reviewer study</strong>, which was out of scope for this project: the brand blind test (≥ 80%), time per review (≤ 5 min)
                and usefulness (≥ 4/5) need people, so time saved, reviewer agreement and trust are not measured.
              </li>
              <li>
                <strong className="text-ink">A pilot on real drafts</strong> at a few franchised hotels, with owners answering real tickets — the only way to learn the real
                error mix and the review noise marketers will tolerate.
              </li>
            </ol>
          </Section>
        </div>
      </div>
    </>
  );
}

function Finding({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="py-6 last:pb-0">
      <h2 className="max-w-[60ch] font-heading text-lg text-ink">{title}</h2>
      <p className="mt-2 max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">{children}</p>
    </div>
  );
}

function MiniStat({ label, value, note }: { label: string; value: string; note: string }) {
  return <Figure label={label} value={value} note={note} />;
}

function ResultsTable({ file }: { file: EvalFile }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Evaluation results table">
      <table className="w-full min-w-[860px] text-sm">
        <thead className="border-b border-line bg-canvas text-left font-label text-xs text-ink-soft">
          <tr>
            <th className="px-5 py-2.5 align-bottom font-medium">Set</th>
            <th className="px-4 py-2.5 text-right align-bottom font-medium">Emails</th>
            <th className="px-4 py-2.5 align-bottom font-medium">Planted caught (95% CI)</th>
            <th className="px-4 py-2.5 align-bottom font-medium">Exact verdict</th>
            <th className="px-4 py-2.5 align-bottom font-medium">False positives (95% CI)</th>
            <th className="px-5 py-2.5 align-bottom font-medium">Source + owner</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line align-top tabular-nums">
          {SETS.map(({ key, label, note }) => {
            const r = file[key] as EvalReport | null | undefined;
            if (!r) return null;
            const m = r.metrics;
            return (
              <tr key={key}>
                <td className="max-w-[22rem] px-5 py-3">
                  <span className="font-medium text-ink">{label}</span>
                  <span className="mt-0.5 block text-[0.8125rem] leading-5 text-ink-soft">{note}</span>
                </td>
                <td className="px-4 py-3 text-right">{m.emails}</td>
                <td className="px-4 py-3 whitespace-nowrap text-ink">
                  {m.caught}/{m.plantedTotal} <span className="text-ink-soft">· {formatInterval(wilson(m.caught, m.plantedTotal))}</span>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {m.caughtCorrectVerdict}/{m.plantedTotal} <span className="text-ink-soft">· {mostSevereVerdictMatches(r.emails)} most severe</span>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {m.falsePositives}/{m.correctTotal} <span className="text-ink-soft">· {formatInterval(wilson(m.falsePositives, m.correctTotal))}</span>
                </td>
                <td className="px-5 py-3">
                  {m.provenanceComplete}/{m.verdictsTotal} <span className="mt-0.5 block text-[0.8125rem] leading-5 text-ink-soft">{m.provenanceWithSource} cite source · {m.provenanceNoSourceExplicit} explicit no source</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
