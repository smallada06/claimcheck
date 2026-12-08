import type { Metadata } from "next";
import { plural } from "@/lib/format";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { ResetDemo } from "@/components/reset-demo";
import { EmptyState } from "@/components/empty-state";
import { BrandChip } from "@/components/badges";
import { VerdictChip } from "@/components/verdict";
import { Badge } from "@/components/ui/badge";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { ReopenButton, RunMonitoringButton, TamperButton } from "@/components/approved/controls";
import { SeverityChip } from "@/components/approved/severity-chip";
import { formatDate } from "@/lib/dates";
import { REASON_LABEL } from "@/lib/domain/labels";
import { effectiveRegistry, readState } from "@/lib/runtime/store";
import { demoNow } from "@/lib/runtime/sla";
import { sendWindowLine } from "@/lib/review/audit";
import { verifyChain } from "@/lib/review/chain";
import { driftReport, type DriftReport, type DriftStatus } from "@/lib/review/drift";
import { cn } from "@/lib/cn";
import { Figure, FigureRow } from "@/components/ui/figures";
import { RecordPanel, RecordHeader, RecordBody, RecordFacts, RecordActions } from "@/components/records/record";
import { currentPersona } from "@/lib/auth/session";
import { auditValidUntil, type MonitoringAlert } from "@/lib/runtime/types";

export const metadata: Metadata = { title: "Approved emails" };
export const dynamic = "force-dynamic";

const STATUS: Record<DriftStatus, { label: string; tone: "pass" | "escalate" | "accent"; icon: string }> = {
  current: { label: "Still valid", tone: "pass", icon: "✓" },
  drifted: { label: "Drifted · re-check before sending", tone: "escalate", icon: "!" },
  improved: { label: "Improved since approval", tone: "accent", icon: "↑" },
};

const BROKEN: Record<string, string> = {
  content_changed: "its content was changed after it was sealed (its SHA-256 no longer matches)",
  link_broken: "the link to the record before it is broken (a record was removed or reordered)",
  unsealed_in_chain: "an unsealed record sits inside the chain",
  signature_mismatch: "signature mismatch: record rewritten without the audit key",
};

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

export default async function ApprovedPage() {
  const persona = await currentPersona();
  const state = readState();
  const registry = effectiveRegistry(state);
  const today = new Date(demoNow(state)).toISOString().slice(0, 10);
  const rows = state.audits.map((audit) => ({ audit, drift: driftReport(audit, registry) }));
  const chain = verifyChain(state.audits);
  // Unkeyed or pre-sealing records can't be checked against the audit key, so an intact chain with them is amber, not green.
  const partlyVerified = chain.ok && (chain.unkeyed > 0 || chain.legacy > 0);
  const count = (s: DriftStatus) => rows.filter((r) => r.drift.status === s).length;
  const overrides = Object.keys(state.overrides).length;
  const lastRun = state.monitorRuns?.[0];
  const openAlertsCount = (state.alerts ?? []).filter((a) => a.status === "open").length;

  return (
    <>
      <PageHeader
        rule={false}
        title="Approval is a point in time. ClaimCheck keeps checking until the send date."
        description={
          <>
            Between approval and the planned send date, the registry keeps changing: a rate is revised, an offer is withdrawn, a publish window is cut short. Every
            approved email is re-verified here against the registry as it is now — the same deterministic verifier, on the exact approved text and campaign from its
            audit record — and any claim that no longer passes is flagged before anything goes out. ClaimCheck still never sends email.
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <RunMonitoringButton persona={persona} />
            <a className={buttonClass("secondary", "md")} href="/api/recall" download>
              Export recall list (CSV)
            </a>
            <ResetDemo size="md" />
          </div>
        }
      />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm leading-6 text-ink-soft">
        <div className="min-w-0">
          <span className="font-label text-[0.8125rem] text-ink-soft">Last monitoring run:</span>{" "}
          {lastRun ? (
            <span>
              {new Date(lastRun.at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} at{" "}
              {new Date(lastRun.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
              {" · "}{plural(lastRun.emailsChecked, "email")} checked · {plural(lastRun.newAlerts, "new alert")}
            </span>
          ) : (
            <span>None yet · click &ldquo;Run monitoring now&rdquo; to scan all approved emails</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="font-label text-[0.8125rem]">Open monitoring alerts:</span>
          <Badge tone={openAlertsCount > 0 ? "clarify" : "pass"}>
            {openAlertsCount} open
          </Badge>
        </div>
      </div>

      <FigureRow cols={4} className="mb-12">
        <Figure label="Approved emails" value={rows.length} note={`${plural(overrides, "registry override")} in effect`} />
        <Figure label="Still valid" value={count("current")} note="Same verdicts as at approval" tone={count("current") ? "pass" : undefined} />
        <Figure label="Drifted" value={count("drifted")} note="A claim no longer passes — re-check" tone={count("drifted") ? "escalate" : undefined} />
        <div className="min-w-0">
          <dt className="font-label text-[0.8125rem] leading-5 text-ink-soft">Audit trail (HMAC-keyed)</dt>
          {/* An empty chain has nothing to verify yet: neutral, not a green tick. */}
          <dd className={cn("mt-1.5 font-heading text-base leading-6", !chain.ok ? "text-escalate" : partlyVerified ? "text-clarify" : chain.length ? "text-pass" : "text-ink-soft")}>
            <span aria-hidden>{!chain.ok ? "✗ " : partlyVerified ? "! " : chain.length ? "✓ " : ""}</span>
            {!chain.ok ? "Chain broken" : partlyVerified ? "Chain intact, not fully verified" : chain.length ? "Chain intact (HMAC verified)" : "No sealed records yet"}
          </dd>
          <dd className="mt-2 text-[0.8125rem] leading-5 text-muted">
            {plural(chain.length, "sealed record")}{chain.legacy ? ` · ${chain.legacy} older unsealed` : ""}{chain.unkeyed ? ` · ${chain.unkeyed} unkeyed (written before keyed signing)` : ""}
            {chain.head ? <> · head <code className="font-mono">{chain.head.slice(0, 10)}…</code></> : null}
          </dd>
          <dd className="mt-1.5 text-[0.8125rem] leading-5 text-muted">Verification is keyed (HMAC). In production the key would live in a key-management service, not on the same disk as the records.</dd>
        </div>
      </FigureRow>

      {!chain.ok && chain.brokenAt && (
        <p className="mb-8 rounded-lg bg-escalate-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-escalate-line ring-inset" role="alert">
          <strong className="font-semibold text-escalate">Audit trail broken at {chain.brokenAt.id}:</strong> {BROKEN[chain.brokenAt.reason]}. Records after it can no longer be trusted to be unaltered. Reset
          demo restores a clean state.
        </p>
      )}

      {rows.length === 0 ? (
        <EmptyState title="No approved emails yet" action={<ButtonLink href="/review">Start a review</ButtonLink>}>
          Approve an email in the review workspace (try “W holiday weekend — clean”). Then open a source it relies on in the{" "}
          <Link className="text-accent underline" href="/sources">
            authority registry
          </Link>{" "}
          — say, retire the offer — and come back: the approval is re-checked and the drift is flagged here.
        </EmptyState>
      ) : (
        <ul className="space-y-4">
          {rows.map(({ audit, drift }) => (
            <ApprovedCard key={audit.id} audit={audit} drift={drift} today={today} alerts={state.alerts} />
          ))}
        </ul>
      )}

      <section className="mt-14 grid gap-x-12 gap-y-8 border-t border-line-strong pt-10 lg:grid-cols-[2fr_1fr]" aria-labelledby="how-h">
        <div className="text-sm leading-6 text-ink-soft">
          <h2 id="how-h" className="mb-4 font-heading text-xl text-ink">
            How monitoring works
          </h2>
          <ul className="max-w-[75ch] list-disc space-y-2 pl-5 marker:text-muted">
            <li>
              Each approval stores the exact text (with its SHA-256), the campaign, and every claim&apos;s verdict and sources — including the sources&apos; status and
              windows at that moment.
            </li>
            <li>
              Monitoring re-runs the rule-based pipeline on that text against the registry as it is now, and compares claim by claim: <em>worse</em> (needs a re-check
              before sending), <em>better</em> (an open question was answered), or unchanged. LLM-found claims are compared by text but not re-extracted.
            </li>
            <li>Saving a registry edit logs every approved email it affects, and the registry&apos;s source panel previews that impact before you save.</li>
            <li>
              Records are sealed into an HMAC-SHA-256 keyed hash chain: each one&apos;s SHA-256 covers its content and the previous record&apos;s hash, signed with the audit key so a later edit or whole-chain recomputation is detectable. In production the key would live in a KMS, paired with a write-once store.
            </li>
          </ul>
        </div>
        <div className="h-fit border-t border-line pt-6 text-sm lg:border-t-0 lg:border-l lg:pt-1 lg:pl-8">
          <p className="font-heading text-base text-ink">Demo: tamper with the record</p>
          <p className="mt-1.5 text-sm leading-6 text-ink-soft">
            Edits the oldest sealed audit record in place — reviewer and text — the way someone with file access might, without re-sealing it. The chain check and the
            text hash both catch it.
          </p>
          <div className="mt-4">
            {!chain.ok ? (
              <p className="text-sm font-medium text-escalate">Done — the chain check above caught it. Reset demo to start clean.</p>
            ) : state.audits.some((a) => a.recordHash) ? (
              <TamperButton persona={persona} />
            ) : (
              <p className="text-sm text-ink-soft">Approve an email first.</p>
            )}
          </div>
        </div>
      </section>
    </>
  );
}

function ApprovedCard({
  audit,
  drift,
  today,
  alerts,
}: {
  audit: ReturnType<typeof readState>["audits"][number];
  drift: DriftReport;
  today: string;
  alerts?: MonitoringAlert[];
}) {
  const s = STATUS[drift.status];
  const worse = drift.claims.filter((c) => c.change === "worse");
  const better = drift.claims.filter((c) => c.change === "better");
  // The same words in the subject and the body drift together: show them once, with a count.
  const worseGroups = [...Map.groupBy(worse, (c) => `${c.text}|${c.before.result}|${c.after?.result}|${c.after?.reasonCode}`).values()];
  const passed = audit.campaign.sendDate < today;
  const windowNow = sendWindowLine(drift.sendWindow);
  const windowThen = audit.sendWindow ? sendWindowLine(audit.sendWindow) : null;
  const validUntil = auditValidUntil(audit);

  let validityText = "";
  let validityTone: "pass" | "clarify" | "escalate" = "pass";
  if (validUntil) {
    if (validUntil < today) {
      validityText = `Expired (${formatDate(validUntil)})`;
      validityTone = "escalate";
    } else {
      const days = daysBetween(today, validUntil);
      const daysStr = days === 0 ? "expires today" : `expires in ${days} day${days === 1 ? "" : "s"}`;
      validityText = `Valid until ${formatDate(validUntil)} (${daysStr})`;
      validityTone = days <= 3 ? "clarify" : "pass";
    }
  }

  const openAlerts = (alerts ?? []).filter((a) => a.auditId === audit.id && a.status === "open");

  return (
    <RecordPanel className={drift.status === "drifted" ? "border-escalate-line" : undefined}>
      <RecordHeader
        title={audit.draft.subject}
        id={audit.id}
        marks={<>
          <Badge tone={s.tone}><span aria-hidden>{s.icon}</span> {s.label}</Badge>
          {validityText && <Badge tone={validityTone}>{validityText}</Badge>}
          <BrandChip brandId={audit.campaign.brandId} short />
        </>}
      />
      <RecordBody>
        <RecordFacts items={[
          { label: "Property", value: audit.propertyName },
          { label: "Planned send", value: <>{formatDate(audit.campaign.sendDate)}{passed && " (before today on the demo clock — still checked; ClaimCheck can't know whether it was sent)"}</> },
          ...(validUntil ? [{ label: "Valid until", value: <>{formatDate(validUntil)} {validUntil < today ? "(expired)" : `(${daysBetween(today, validUntil) === 0 ? "expires today" : `expires in ${daysBetween(today, validUntil)} day${daysBetween(today, validUntil) === 1 ? "" : "s"}`})`}</> }] : []),
          { label: "Approved", value: <>{formatDate(audit.approvedAt.slice(0, 10))} by {audit.reviewer}</> },
          { label: "At approval", value: <>{audit.summary.pass} pass / {audit.summary.clarify} clarify / {audit.summary.escalate} escalate{audit.overrideJustification ? " (with override)" : ""}</> },
        ]} />
        <RecordActions>
          <ReopenButton campaign={audit.campaign} draft={audit.draft} reviewer={audit.reviewer} label={drift.status === "drifted" ? "Re-check in review" : "Re-open in review"} />
          <a className={buttonClass("secondary", "sm")} href={`/api/audit/${audit.id}?format=print`} target="_blank" rel="noreferrer">Audit record ↗</a>
        </RecordActions>
      </RecordBody>

      <div className="space-y-5 border-t border-line px-5 py-5 text-sm leading-6">
        {openAlerts.length > 0 && (
          <div className="space-y-2 rounded-lg bg-clarify-soft px-4 py-3 ring-1 ring-clarify-line ring-inset">
            <p className="flex items-center justify-between font-semibold text-clarify">
              <span>Open monitoring alert{openAlerts.length > 1 ? "s" : ""} ({openAlerts.length})</span>
            </p>
            <ul className="space-y-1.5">
              {openAlerts.map((a) => (
                <li key={a.id}>
                  <Badge className="mr-2" tone={a.kind === "expired" || a.kind === "drift" ? "escalate" : "clarify"}>
                    {a.kind}
                  </Badge>
                  <span className="font-medium text-ink">{a.detail}</span>{" "}
                  <span className="text-ink-soft">
                    · Owner: {a.owners.map((o) => o.role).join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {!drift.textIntact && (
          <p className="rounded-lg bg-escalate-soft px-4 py-3 text-ink ring-1 ring-escalate-line ring-inset">
            <strong className="font-semibold text-escalate">The stored text no longer matches its approved SHA-256.</strong> This record was edited after approval; the approval does not cover this text.
          </p>
        )}
        {worse.length > 0 && (
          <div>
            <p className="font-medium text-ink">
              {plural(worse.length, "claim")} passed at approval and no longer {worse.length === 1 ? "does" : "do"}{drift.newlyFailingEmailChecks.length ? `, and ${plural(drift.newlyFailingEmailChecks.length, "required element")} now fail${drift.newlyFailingEmailChecks.length === 1 ? "s" : ""}` : ""}:
            </p>
            <ul className="mt-3 divide-y divide-line border-y border-line-strong">
              {worseGroups.map(([c, ...rest], i) => (
                <li key={i} className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 py-2.5">
                  <span className="font-medium text-ink">
                    “{c.text}”{rest.length > 0 && <span className="font-normal text-ink-soft tabular-nums"> ×{rest.length + 1}</span>}
                  </span>
                  <VerdictChip verdict={c.before.result} size="sm" /> →
                  {c.after ? <VerdictChip verdict={c.after.result} size="sm" /> : <span className="text-ink-soft">not extracted</span>}
                  <span className="text-ink-soft">{c.after ? REASON_LABEL[c.after.reasonCode] : ""}</span>
                  {c.severity && <SeverityChip severity={c.severity} className="sm:ml-auto" />}
                </li>
              ))}
            </ul>
          </div>
        )}
        {better.length > 0 && (
          <p className="text-ink-soft">
            <span className="font-medium text-ink">Answered since approval:</span>{" "}
            {better.map((c) => `“${c.text}” ${c.before.result} → ${c.after?.result}`).join(" · ")}
          </p>
        )}
        {drift.sources.length > 0 && (
          <div>
            <p className="font-medium text-ink">What changed in the registry</p>
            <ul className="mt-1 space-y-1 text-ink-soft">
              {drift.sources.map((x) => (
                <li key={x.id}>
                  <Link href={`/sources?source=${encodeURIComponent(x.id)}`} className="text-accent underline underline-offset-2">
                    {x.title}
                  </Link>{" "}
                  <span className="font-mono text-xs text-muted">({x.id})</span>: {x.changes.join("; ")}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-ink-soft">
          <span className="font-medium text-ink">Send window now:</span> {windowNow}
          {windowThen && windowThen !== windowNow && <span className="text-muted"> · at approval: {windowThen}</span>}
        </p>
        {drift.newClaims.length > 0 && (
          <p className="font-medium text-clarify">
            {drift.textIntact ? "Found now but not at approval (a pipeline change)" : "Claims in the edited text"}: {drift.newClaims.map((c) => `“${c.text}” ${c.result}`).join(", ")}
          </p>
        )}
        <details>
          <summary className="w-fit cursor-pointer py-1 font-medium text-accent hover:underline max-sm:py-2">Every claim: at approval → now</summary>
          <div className="mt-3 overflow-x-auto rounded-lg border border-line-strong" tabIndex={0} role="region" aria-label="Every claim at approval and now">
          <table className="w-full min-w-[580px] text-left text-sm">
            <thead className="bg-canvas font-label text-xs text-ink-soft">
              <tr>
                <th className="px-4 py-2.5 font-medium">Claim</th>
                <th className="px-4 py-2.5 font-medium">At approval</th>
                <th className="px-4 py-2.5 font-medium">Now</th>
              </tr>
            </thead>
            <tbody>
              {drift.claims.map((c, i) => (
                <tr key={i} className={cn("border-t border-line align-top", c.change === "worse" && "bg-escalate-soft/50")}>
                  <td className="px-4 py-2.5 text-ink">
                    “{c.text}” <span className="text-ink-soft">({c.part})</span>
                  </td>
                  <td className="px-4 py-2.5">
                    <VerdictChip verdict={c.before.result} size="sm" /> <span className="text-ink-soft">{REASON_LABEL[c.before.reasonCode]}</span>
                  </td>
                  <td className="px-4 py-2.5">
                    {c.after ? (
                      <>
                        <VerdictChip verdict={c.after.result} size="sm" /> <span className="text-ink-soft">{REASON_LABEL[c.after.reasonCode]}</span>
                      </>
                    ) : (
                      <span className="text-ink-soft">not extracted</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </details>
      </div>
    </RecordPanel>
  );
}
