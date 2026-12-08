import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { VerdictChip } from "@/components/verdict";
import { DECISION_TABLE } from "@/lib/verify/decision-table";
import { sources } from "@/data/sources";
import { cn } from "@/lib/cn";
import { ArchitectureDiagram } from "@/components/architecture-diagram";
import { buildControlMatrix, CONNECTION_PROPOSAL_NOTE, type ControlMatrixRow } from "@/lib/sme/control-matrix";
import { committedRoadmapMetrics, evaluateRoadmapGate, REVIEW_GATE_POLICY } from "@/lib/sme/review-roadmap";

export const metadata: Metadata = { title: "How it works" };

function Box({ title, body, tone = "neutral" }: { title: string; body: string; tone?: "neutral" | "trusted" | "untrusted" | "data" }) {
  return (
    <div
      className={cn(
        "min-w-0 px-4 py-3",
        tone === "neutral" && "border-l border-line-strong",
        tone === "trusted" && "border-l-4 border-pass",
        tone === "untrusted" && "rounded-sm border-[1.5px] border-dashed border-clarify",
        tone === "data" && "rounded-sm border-[1.5px] border-line-strong",
      )}
    >
      <p className="font-heading text-[0.9375rem] text-ink">{title}</p>
      <p className="mt-1 text-sm leading-6 text-ink-soft">{body}</p>
    </div>
  );
}

const Arrow = ({ label }: { label?: string }) => (
  <div aria-hidden className="flex items-center justify-center py-0.5 font-label text-[0.8125rem] text-ink-soft md:px-2 md:py-0">
    <span className="md:hidden">▼ {label}</span>
    <span className="hidden w-full flex-col items-center gap-1 md:flex">
      <span className="min-h-5">{label}</span>
      <span className="flex w-full items-center">
        <span className="h-[1.5px] flex-1 bg-ink-soft" />
        <span className="-ml-1 text-xs leading-none">▶</span>
      </span>
    </span>
  </div>
);

/** Connection codes are protocol acronyms; show them in capitals without uppercasing them in CSS. */
const CONNECTION_LABEL: Record<string, string> = { mcp: "MCP", api: "API" };

const W = (start: number, end: number) => ({ left: `${start}%`, width: `${end - start}%` });

const ROUTING_PREFIX = "Owner routing: ";

/**
 * The ownership index adds one "Owner routing: <type>" row per claim type, identical except for the routed owner (the
 * owner-routing table on /data-sources). On this page they show as one row; the SME pack and tests keep all of them.
 */
function mergeOwnerRoutingRows(rows: ControlMatrixRow[]): ControlMatrixRow[] {
  const routing = rows.filter((row) => row.contentType.startsWith(ROUTING_PREFIX));
  const [first] = routing;
  if (routing.length < 2) return rows;
  const alike = routing.every(
    (row) =>
      row.inventoryId === first.inventoryId && row.systemOfRecord === first.systemOfRecord && row.connectionLabel === first.connectionLabel && row.refresh === first.refresh
      && row.owner === first.owner && row.control === first.control && row.reasonCode === first.reasonCode && row.failureBehavior.split(":")[0] === first.failureBehavior.split(":")[0],
  );
  if (!alike) return rows;
  const merged: ControlMatrixRow = {
    ...first,
    contentType: `${ROUTING_PREFIX}${routing.map((row) => row.contentType.slice(ROUTING_PREFIX.length)).join(", ")}`,
    failureBehavior: `${first.failureBehavior.split(":")[0]}: hold approval and ask the owner routed for that content type (${first.reasonCode}).`,
  };
  return rows.flatMap((row) => (row === first ? [merged] : routing.includes(row) ? [] : [row]));
}

export default function HowItWorksPage() {
  const matrixRows = mergeOwnerRoutingRows(buildControlMatrix());

  return (
    <div className="space-y-14">
      <PageHeader
        title="An independent, deterministic verifier for every claim"
        description="The generator may help write the email, but it is never trusted. The verifier re-extracts claims from the final text and checks each one from scratch against the authority registry."
        actions={
          <a href="#control-matrix" className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline">
            Control matrix ↓
          </a>
        }
      />

      <section aria-labelledby="arch-h">
        <h2 id="arch-h" className="mb-5 font-heading text-xl text-ink">
          Architecture
        </h2>
        <div className="space-y-6">
          <ArchitectureDiagram />
          <div className="grid items-stretch gap-2 md:grid-cols-[minmax(0,1fr)_6rem_minmax(0,1fr)_6rem_minmax(0,1fr)] md:gap-0">
            <Box title="1 · Campaign" body="Brand, hotel, region, send date, booking and stay windows, audience." />
            <Arrow />
            <Box tone="untrusted" title="Generator (optional)" body="Template or LLM, limited to approved sources; writes [NEEDS SOURCE: …] instead of guessing. Its source tags are ignored." />
            <Arrow label="final text" />
            <Box title="Email draft" body="Generated, edited or pasted (plain text or HTML). This text is what gets checked." />
          </div>
          <div className="grid items-stretch gap-2 md:grid-cols-[minmax(0,1fr)_6rem_minmax(0,1fr)_6rem_minmax(0,1fr)] md:gap-0">
            <Box tone="trusted" title="Extractor" body="Rule-based pattern families plus a quote-checked LLM pass, merged." />
            <Arrow label="claims" />
            <Box tone="trusted" title="Verifier (always deterministic)" body="Source selection by scope and dates, value comparison, conflict detection, then the 17-row decision table." />
            <Arrow label="verdicts" />
            <Box title="Review & approval" body="Highlights, claim cards, owner tickets, fixes and human approval; exports the email and an audit record. Never sends email." />
          </div>
          <div className="grid items-stretch gap-2 md:grid-cols-[minmax(0,1fr)_6rem_minmax(0,1fr)_6rem_minmax(0,1fr)] md:gap-0">
            <Box tone="trusted" title="Send window & validity" body="The same verifier re-run across send dates: when the email can go out, and until when." />
            <Arrow label="approved" />
            <Box tone="trusted" title="Scheduled monitoring" body="Approved emails re-checked as the registry changes and on a schedule; drift and stale sources go to their owners." />
            <Arrow label="pre-send" />
            <Box title="Audit trail + integration API" body="Approvals sealed in a SHA-256 hash chain; the email platform asks for a send decision right before sending. ClaimCheck never sends." />
          </div>
          <div className="grid items-stretch gap-2 md:grid-cols-[minmax(0,1fr)_6rem_minmax(0,1fr)_6rem_minmax(0,1fr)] md:gap-0">
            <Box tone="data" title="Authority records" body={`${sources.length} versioned sample sources: rates, fees, offers, perks, fact sheets, brand and legal rules.`} />
            <div aria-hidden className="hidden md:block" />
            <Box tone="data" title="Demo changes" body="Demo overrides, tickets, approvals and alerts, stored apart from the sample source records." />
            <div aria-hidden className="hidden md:block" />
            <Box tone="data" title="Evaluation harness" body="Planted-mistake corpora scored by the same pipeline, holdouts reported at first run, ablation and mutation tests." />
          </div>
          <p className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-4 font-label text-[0.8125rem] text-ink-soft">
            <span className="inline-flex items-center gap-2"><span aria-hidden className="inline-block h-4 w-3 border-l-4 border-pass" /> trusted, deterministic</span>
            <span className="inline-flex items-center gap-2"><span aria-hidden className="inline-block size-4 rounded-sm border-[1.5px] border-dashed border-clarify" /> helpful but untrusted</span>
            <span className="inline-flex items-center gap-2"><span aria-hidden className="inline-block size-4 rounded-sm border-[1.5px] border-line-strong" /> data</span>
          </p>
        </div>
      </section>

      <section id="control-matrix" aria-labelledby="control-matrix-h" className="scroll-mt-24 space-y-6 border-t border-line-strong pt-8">
        <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="control-matrix-h" className="font-heading text-xl text-ink">Control matrix</h2>
          <span className="font-label text-[0.8125rem] text-ink-soft">Source → refresh owner → what happens when it fails</span>
        </div>
        <p className="max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">{CONNECTION_PROPOSAL_NOTE} Owners and failure routes shown for a managed hotel; franchised property content routes to the corresponding franchisee role.</p>
        </div>

        {/* Plain-language 3-part summary */}
        <div className="grid gap-6 border-y border-line-strong py-6 md:grid-cols-3 md:gap-0 md:divide-x md:divide-line md:[&>*]:px-6 md:[&>*:first-child]:pl-0 md:[&>*:last-child]:pr-0">
          <div className="space-y-1.5">
            <p className="font-label text-[0.8125rem] text-ink-soft">1 · Source</p>
            <p className="font-heading text-base text-ink">Systems of record</p>
            <p className="text-sm leading-6 text-ink-soft">Every content category maps to an authoritative production system with clear freshness limits and connection methods.</p>
          </div>
          <div className="space-y-1.5">
            <p className="font-label text-[0.8125rem] text-ink-soft">2 · Refresh owner</p>
            <p className="font-heading text-base text-ink">Accountable owners</p>
            <p className="text-sm leading-6 text-ink-soft">Designated data owners (Revenue, Operations, Brand, Legal) maintain and re-attest records on schedule.</p>
          </div>
          <div className="space-y-1.5">
            <p className="font-label text-[0.8125rem] text-ink-soft">3 · When it fails</p>
            <p className="font-heading text-base text-ink">Deterministic hold & routing</p>
            <p className="text-sm leading-6 text-ink-soft">If data is missing, expired, or conflicting, ClaimCheck pauses approval and routes actionable tickets directly to the owner.</p>
          </div>
        </div>

        {/* Main visible table with user-facing wording */}
        <div className="overflow-x-auto rounded-xl border border-line-strong bg-paper" tabIndex={0} role="region" aria-label="Control matrix table">
          <table className="min-w-[1000px] w-full text-left text-sm leading-6">
            <caption className="sr-only">Proposed source connections, controls, and routed failure behavior</caption>
            <thead className="border-b border-line-strong bg-canvas text-ink">
              <tr>
                <th scope="col" className="px-4 py-2.5 align-bottom font-label text-xs font-medium text-ink-soft">Content type</th>
                <th scope="col" className="px-4 py-2.5 align-bottom font-label text-xs font-medium text-ink-soft">System of record (proposed)</th>
                <th scope="col" className="px-4 py-2.5 align-bottom font-label text-xs font-medium text-ink-soft">Connection method</th>
                <th scope="col" className="px-4 py-2.5 align-bottom font-label text-xs font-medium text-ink-soft">Refresh frequency / maximum age</th>
                <th scope="col" className="px-4 py-2.5 align-bottom font-label text-xs font-medium text-ink-soft">Owner</th>
                <th scope="col" className="px-4 py-2.5 align-bottom font-label text-xs font-medium text-ink-soft">Failure behavior</th>
              </tr>
            </thead>
            <tbody>
              {matrixRows.map((row) => (
                <tr key={`${row.inventoryId}-${row.contentType}`} className="border-t border-line align-top first:border-t-0">
                  <th scope="row" className="px-4 py-3 font-medium text-ink">
                    {row.contentType}
                  </th>
                  <td className="px-4 py-3 text-ink-soft">{row.systemOfRecord}</td>
                  <td className="px-4 py-3 font-medium text-ink">{row.connectionLabel}</td>
                  <td className="px-4 py-3 text-ink-soft">{row.refresh}</td>
                  <td className="px-4 py-3 font-medium text-ink">{row.owner}</td>
                  <td className="px-4 py-3 text-ink-soft">{row.failureBehavior}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Expandable technical details disclosure */}
        <details className="group overflow-clip rounded-xl border border-line-strong bg-paper text-sm">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 font-medium text-ink hover:text-accent">
            <span className="flex flex-wrap items-center gap-2">
              <span>Technical details (Inventory IDs, connection codes, controls, reason codes)</span>
              <span className="rounded-sm bg-canvas px-1.5 py-0.5 font-label text-xs font-normal text-ink-soft ring-1 ring-line ring-inset">Expand</span>
            </span>
            <span aria-hidden className="text-ink-soft transition-transform group-open:rotate-180">▾</span>
          </summary>
          <div className="overflow-x-auto border-t border-line-strong" tabIndex={0} role="region" aria-label="Control matrix technical details table">
            <table className="min-w-[900px] w-full text-left text-xs leading-5 font-mono">
              <thead className="border-b border-line-strong bg-canvas text-ink font-sans">
                <tr>
                  <th scope="col" className="px-4 py-2.5 align-bottom font-label text-xs font-medium text-ink-soft">ID</th>
                  <th scope="col" className="px-4 py-2.5 align-bottom font-label text-xs font-medium text-ink-soft">Category</th>
                  <th scope="col" className="px-4 py-2.5 align-bottom font-label text-xs font-medium text-ink-soft">Code</th>
                  <th scope="col" className="px-4 py-2.5 align-bottom font-label text-xs font-medium text-ink-soft">Controls</th>
                  <th scope="col" className="px-4 py-2.5 align-bottom font-label text-xs font-medium text-ink-soft">Reason code</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs">
                {matrixRows.map((row) => (
                  <tr key={`tech-${row.inventoryId}-${row.contentType}`} className="align-top hover:bg-canvas/50">
                    <td className="px-4 py-2.5 font-bold text-ink">{row.inventoryId}</td>
                    <td className="px-4 py-2.5 font-sans font-medium text-ink">{row.contentType}</td>
                    <td className="px-4 py-2.5 font-sans font-label">{CONNECTION_LABEL[row.connection] ?? row.connection}</td>
                    <td className="px-4 py-2.5 font-sans text-ink-soft">{row.control}</td>
                    <td className="px-4 py-2.5 text-ink-soft">{row.reasonCode}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
        <p className="text-[0.8125rem] leading-6 text-muted">Failure behavior is a representative missing, stale, or conflicting source route. The verifier decides each actual verdict from the full decision table.</p>
      </section>

      <section aria-labelledby="roadmap-h" className="space-y-5 border-t border-line-strong pt-8">
        <h2 id="roadmap-h" className="font-heading text-xl text-ink">Proposed review roadmap</h2>
        <p className="max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">Policy proposal for a production rollout, beyond this prototype. Progression requires fresh held-out first-run results and measured agreement with human reviewers. Legal escalation remains mandatory in every phase. ClaimCheck itself never sends email.</p>
        <div className="grid divide-y divide-line border-y border-line-strong lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          <div className="space-y-2 py-5 lg:px-6 lg:first:pl-0 lg:last:pr-0"><div><h3 className="font-heading text-lg text-ink">Phase 1 · Today</h3></div><div className="text-sm leading-6 text-ink-soft">A person approves every email after deterministic checks. CLARIFY and ESCALATE are resolved with the routed owner.</div></div>
          <div className="space-y-2 py-5 lg:px-6 lg:first:pl-0 lg:last:pr-0"><div><h3 className="font-heading text-lg text-ink">Phase 2 · Risk-tiered review</h3></div><div className="space-y-2 text-sm leading-6 text-ink-soft"><p>Sample all-PASS emails from approved templates. ESCALATE always goes to its owner.</p><p>Gate: catch ≥ {(REVIEW_GATE_POLICY.phase2.catchRate * 100).toFixed(0)}%; false positives ≤ {(REVIEW_GATE_POLICY.phase2.maxFalsePositiveRate * 100).toFixed(0)}%; human agreement ≥ {(REVIEW_GATE_POLICY.phase2.humanAgreement * 100).toFixed(0)}% across ≥ {REVIEW_GATE_POLICY.phase2.minHumanJudgments} judgments.</p><p className="font-semibold text-ink">{evaluateRoadmapGate(committedRoadmapMetrics, "phase2") ? "Metrics gate met; requires policy approval" : "Metrics gate not met"}</p></div></div>
          <div className="space-y-2 py-5 lg:px-6 lg:first:pl-0 lg:last:pr-0"><div><h3 className="font-heading text-lg text-ink">Phase 3 · Limited auto-clear</h3></div><div className="space-y-2 text-sm leading-6 text-ink-soft"><p>Low-risk categories auto-clear with drift monitoring. Legal and all escalations remain with people.</p><p>Gate: catch ≥ {(REVIEW_GATE_POLICY.phase3.catchRate * 100).toFixed(0)}%; false positives ≤ {(REVIEW_GATE_POLICY.phase3.maxFalsePositiveRate * 100).toFixed(0)}%; human agreement ≥ {(REVIEW_GATE_POLICY.phase3.humanAgreement * 100).toFixed(0)}% across ≥ {REVIEW_GATE_POLICY.phase3.minHumanJudgments} judgments.</p><p className="font-semibold text-ink">{evaluateRoadmapGate(committedRoadmapMetrics, "phase3") ? "Metrics gate met; requires policy approval" : "Metrics gate not met"}</p></div></div>
        </div>
        <p className="text-sm leading-6 text-ink-soft">Earlier held-out first runs, pooled over {committedRoadmapMetrics.heldOutSets} sets ({committedRoadmapMetrics.heldOutNames.join(", ")}): catch {committedRoadmapMetrics.caught}/{committedRoadmapMetrics.plantedTotal} ({committedRoadmapMetrics.catchRate === null ? "not yet measured" : `${(committedRoadmapMetrics.catchRate * 100).toFixed(1)}%`}); false positives {committedRoadmapMetrics.falsePositives}/{committedRoadmapMetrics.correctTotal} ({committedRoadmapMetrics.falsePositiveRate === null ? "not yet measured" : `${(committedRoadmapMetrics.falsePositiveRate * 100).toFixed(1)}%`}); agreement with human reviewers: {committedRoadmapMetrics.humanAgreement === null ? "not measured" : `${(committedRoadmapMetrics.humanAgreement * 100).toFixed(1)}%`}.</p>
      </section>

      <section className="grid gap-x-12 gap-y-14 lg:grid-cols-2" aria-labelledby="ta-h">
        <div className="border-t border-line-strong pt-8">
          <div>
            <h2 id="ta-h" className="mb-4 font-heading text-xl text-ink">Temporal authority</h2>
          </div>
          <div className="max-w-[70ch] space-y-3 text-[0.9375rem] leading-7 text-ink-soft">
            <p>A source can back a claim only if <strong className="text-ink">all</strong> of these hold:</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Its status is <strong className="text-ink">approved</strong> (not draft or retired).</li>
              <li>Its scope includes <strong className="text-ink">this brand, hotel and region</strong>.</li>
              <li>Its <strong className="text-ink">publish window</strong> contains the send date.</li>
              <li>Its <strong className="text-ink">booking window</strong> contains the whole campaign booking window.</li>
              <li>Its <strong className="text-ink">stay window</strong> contains the whole campaign stay window.</li>
            </ol>
            <p>All windows are inclusive. When the claim&apos;s own sentence states a narrower period (a named month, &ldquo;this month&rdquo;, a booking deadline or a stay end), that period replaces the campaign window for that claim, and the stated period is still checked against the source. Then the value must match: same price (or price + mandatory fee when stated as a total), same %, same multiplier, an amenity the hotel actually has.</p>
            <p>The public website is not the authority: it shows what is live today, while an email is often scheduled weeks ahead, so approved, dated source records govern future dates and the website is only a cross-check for live property facts.</p>
          </div>
        </div>
        <div className="border-t border-line-strong pt-8">
          <div className="mb-4">
            <h2 className="font-heading text-xl text-ink">Worked example — “King rooms are $149 per night”</h2>
            <p className="mt-1.5 font-label text-[0.8125rem] leading-5 text-ink-soft">Courtyard Riverton Downtown · send Nov 5 · booking Nov 5 – Dec 10 · stay Dec 1 – Dec 17, 2026</p>
          </div>
          <div className="space-y-3">
            <div className="relative space-y-2 rounded-lg bg-canvas p-3">
              <div aria-hidden className="absolute inset-y-0 bg-pass/10" style={{ left: "calc(12px + (100% - 24px) * 0.30)", width: "calc((100% - 24px) * 0.17)" }} />
              {[
                { label: "Nov rate $159 · approved", bar: W(0, 30), cls: "bg-ink/80" },
                { label: "Dec rate $149 · draft", bar: W(30, 61), cls: "bg-[repeating-linear-gradient(45deg,var(--color-mark-clarify),var(--color-mark-clarify)_4px,var(--color-clarify-line)_4px,var(--color-clarify-line)_8px)]" },
                { label: "Jan rate $139 · approved", bar: W(61, 92), cls: "bg-ink/80" },
              ].map((r) => (
                <div key={r.label} className="relative">
                  <p className="font-label text-xs text-ink-soft">{r.label}</p>
                  <div className="relative h-3">
                    <div className={cn("absolute h-3 rounded-sm", r.cls)} style={r.bar} />
                  </div>
                </div>
              ))}
              <p className="font-label text-xs text-pass">Shaded: campaign stay window (Dec 1 – 17)</p>
            </div>
            <ul className="space-y-2 text-sm leading-6 text-ink-soft">
              <li>
                <strong className="text-ink">November rate</strong> is approved, but its stay window ended before December → excluded.
              </li>
              <li>
                <strong className="text-ink">December rate</strong> matches $149 and covers the dates, but is still a <em>draft</em> → <VerdictChip verdict="CLARIFY" size="sm" /> Source awaiting approval (NOT_YET_VALID), routed to Revenue Management.
              </li>
              <li>
                Revenue Management approves it in the Owner inbox → re-check → <VerdictChip verdict="PASS" size="sm" /> with source, version and owner on the card.
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section aria-labelledby="dt-h" className="border-t border-line-strong pt-8">
        <h2 id="dt-h" className="font-heading text-xl text-ink">
          Decision table
        </h2>
        <p className="mt-3 mb-6 max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">A pure function, evaluated in order — the first matching row wins. Every row is unit-tested.</p>
        <div className="overflow-x-auto rounded-xl border border-line-strong bg-paper" tabIndex={0} role="region" aria-label="Decision table">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-line-strong bg-canvas text-left font-label text-xs text-ink-soft">
              <tr>
                <th className="w-12 px-4 py-2.5 text-right font-label text-xs font-medium text-ink-soft">#</th>
                <th className="px-4 py-2.5 font-label text-xs font-medium text-ink-soft">Condition</th>
                <th className="px-4 py-2.5 font-label text-xs font-medium text-ink-soft">Result</th>
                <th className="px-4 py-2.5 font-label text-xs font-medium text-ink-soft">Reason code</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {DECISION_TABLE.map((r) => (
                <tr key={r.rule} className="align-top">
                  <td className="px-4 py-3 text-right text-ink-soft tabular-nums">{r.rule}</td>
                  <td className="px-4 py-3 leading-6 text-ink">{r.condition}</td>
                  <td className="px-4 py-3">
                    <VerdictChip verdict={r.result} size="sm" />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs leading-6 text-ink">{r.reasonCode}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 max-w-[110ch] text-[0.8125rem] leading-6 text-muted">
          Rows 1–2 are the region&apos;s legal rules and always come first; then conflicts and contradictions (escalate); then information gaps (clarify). Every verdict carries an
          owner, routed as described below, and a decision trace: each claim card can show every row whose condition was true and which one decided — for example, a price
          that matches its approved rate (row 17) but lacks the all-in total (row 2, which outranks it).
        </p>
      </section>

      <section aria-labelledby="authority-h" className="border-t border-line-strong pt-8">
        <h2 id="authority-h" className="font-heading text-xl text-ink">
          Authority, legal rules and owner routing
        </h2>
        <div className="mt-3 max-w-[70ch] space-y-3 text-[0.9375rem] leading-7 text-ink-soft">
          <p>
            <strong className="text-ink">Who has authority over what.</strong> There is no single ranking of sources: each content category has its own authority, and every claim card shows
            which one applied.{" "}
            <Link className="text-accent underline" href="/data-sources#authority-h">
              Content authority map
            </Link>
          </p>
          <p>
            <strong className="text-ink">Regional rules come first.</strong> The campaign&apos;s region tag selects a legal rule set. Those rules are checked before anything else, and a legal
            result overrides every other check.{" "}
            <Link className="text-accent underline" href="/data-sources#legal-rules">
              US and EU legal rule sets
            </Link>
          </p>
          <p>
            <strong className="text-ink">Owner routing.</strong> At a Marriott-managed hotel, Marriott teams own rates, facts and local offers; at a franchised hotel, the owner&apos;s staff do.
            Legal results always go to Legal.{" "}
            <Link className="text-accent underline" href="/data-sources#ownership-h">
              Owner routing by operating model
            </Link>
          </p>
        </div>
      </section>

      <section className="grid gap-x-12 gap-y-14 lg:grid-cols-2">
        <div className="border-t border-line-strong pt-8">
          <div>
            <h2 className="mb-4 font-heading text-xl text-ink">Generator ≠ verifier (defense in depth)</h2>
          </div>
          <div className="max-w-[70ch] space-y-3 text-[0.9375rem] leading-7 text-ink-soft">
            <p>The generator (template or LLM) may say which sources it used. The verifier ignores that entirely: it re-extracts claims from the final rendered text and verifies each one from scratch. Edits, pasted copy, HTML drafts and LLM mistakes are all caught the same way.</p>
            <p>Drafting and checking are separate: the drafter never decides a result. LLM drafts that contain any claim the verifier can&apos;t back (other than a [NEEDS SOURCE: …] placeholder the drafter wrote instead of guessing) are discarded. For AI-extracted claims, numbers must appear in the quoted text; legal rules use rule-extracted claims only so an AI misread never clears fee disclosure. Suggested fixes only ever substitute values from approved, in-scope, date-valid sources and must preserve the claim&apos;s meaning.</p>
            <p>In LLM mode the model mostly adds scrutiny. One stated exception: for a claim with no source (CLARIFY), it may propose which registry record the sentence relies on, and deterministic guards decide. A pass needs every figure, time, day and date in the sentence to be in that record, and the record to be approved, in scope and valid on the send, booking and stay dates. Such a verdict is labelled &ldquo;Source proposed by AI reading&rdquo;. Rules-only mode and the v1 API do not use it; <code>CLAIMCHECK_LINK=off</code> turns it off.</p>
            <p>An HTML email is reduced deterministically to the text that is checked, approved and hashed: links keep their targets, image alt text and hidden text are shown inline, scripts and tracking pixels are ignored, and merge fields outside the safe list are checked as claims. Overriding an escalation needs a second reviewer, who co-signs in the review queue.</p>
            <p>While the marketer writes, a pre-flight runs the same rules through the dry-run API whenever typing pauses. It records nothing and can&apos;t approve anything: approval locks to the recorded check of the exact text.</p>
          </div>
        </div>
        <div className="border-t border-line-strong pt-8">
          <div>
            <h2 className="mb-4 font-heading text-xl text-ink">Limitations</h2>
          </div>
          <div>
            <ul className="max-w-[70ch] list-disc space-y-2 pl-5 text-[0.9375rem] leading-7 text-ink-soft marker:text-muted">
              <li>
                Rule-based extraction misses phrasings outside its patterns (e.g., a fabricated facility described in a new sentence shape). Mutation tests with held-out wording
                quantify it on the{" "}
                <Link className="text-accent underline" href="/research#robustness">
                  Research notes
                </Link>{" "}
                page; the optional LLM extraction pass is the remedy, verified by the same checker.
              </li>
              <li>The same team wrote most corpora and the extractor; numbers are optimistic. First runs of fresh sets and blind holdouts (Holdouts L, O, P and R) are the better estimate; Holdout R measures the final checker.</li>
              <li>Link and contact checks match registered records offline; they do not fetch pages or call numbers. Web links must use https on the default port, with only allow-listed UTM parameters. SLAs, helplines and FAQ pages are sample values.</li>
              <li>Text inside images cannot be checked; an image without alt text is flagged for a person to look at.</li>
              <li>The demo access code is a shared secret, not enterprise SSO.</li>
              <li>Fee disclosure is checked by matching stated totals, not by layout prominence.</li>
              <li>Email-level checks look for an opt-out and a postal address in the text; consent records and sender headers live in the CRM and email platform, outside this prototype.</li>
              <li>Campaign dates are authoritative; dates written in the copy are checked as separate claims.</li>
              <li>Legal rules are simplified team policies, not legal advice.</li>
            </ul>
          </div>
        </div>
        <div className="border-t border-line-strong pt-8">
          <div>
            <h2 className="mb-4 font-heading text-xl text-ink">What a production version would need</h2>
          </div>
          <div>
            <ul className="max-w-[70ch] list-disc space-y-2 pl-5 text-[0.9375rem] leading-7 text-ink-soft marker:text-muted">
              <li>Connectors to the systems of record: rate and fee management, loyalty promotions, offer calendars, property fact sheets.</li>
              <li>SSO with roles (property marketer, reviewer, each content owner) and owner-only approvals.</li>
              <li>
                Integration with the existing local-marketing approval workflow and email platform — the dry-run{" "}
                <Link className="text-accent underline" href="/api-docs">
                  v1 API
                </Link>{" "}
                is the prototype — plus authentication and rate limits. Export and pre-send checks, never sending.
              </li>
              <li>Drift checks with owner alerts on a production scheduler (here the monitor runs on page view, from <code>npm run monitor</code>, from <code>POST /api/v1/monitor/run</code> or on an optional in-process timer), write-once audit storage, and catch-rate tracking on a growing labeled set.</li>
              <li>Legal-reviewed rule library per market, and brand-standards ownership of voice rubrics.</li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
