"use client";

import { EmptyState } from "@/components/empty-state";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reverifySource } from "@/app/actions/registry";
import type { Owner, Property, Source } from "@/lib/domain/schemas";
import { addDays, formatDate, formatWindow } from "@/lib/dates";
import { FRESHNESS_META, freshnessReport, monthWindow, type CoverageState, type FreshnessState } from "@/lib/sme/freshness";
import { cn } from "@/lib/cn";
import { can } from "@/lib/auth/permissions";
import type { Persona } from "@/data/personas";
import { RolePrompt } from "@/components/auth/role-prompt";
import { buttonClass } from "@/components/ui/button";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

const STATE_TONE: Record<FreshnessState, { text: string; dot: string }> = {
  lapsed: { text: "text-escalate", dot: "bg-escalate" },
  stale: { text: "text-escalate", dot: "bg-escalate" },
  expiring: { text: "text-clarify", dot: "bg-clarify" },
  draft: { text: "text-clarify", dot: "bg-clarify-line" },
  scheduled: { text: "text-ink-soft", dot: "bg-line-strong" },
  live: { text: "text-pass", dot: "bg-pass" },
};

const CELL: Record<CoverageState, { cls: string; label: (approved: number, draft: number) => string }> = {
  covered: { cls: "bg-pass-soft text-pass", label: (a) => `${a} approved` },
  draft_only: { cls: "bg-clarify-soft text-clarify", label: (_, d) => `Draft only (${d})` },
  none: { cls: "bg-escalate-soft text-escalate", label: () => "No rate" },
};

const VISIBLE_ROWS = 8;

export function FreshnessPanel({
  today,
  sources,
  properties,
  owners,
  inventoryNames,
  persona,
}: {
  today: string;
  sources: Source[];
  properties: Property[];
  owners: Owner[];
  inventoryNames: Record<string, string>;
  persona?: Persona;
}) {
  const [asOf, setAsOf] = useState(today);
  const [showAll, setShowAll] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const report = useMemo(() => freshnessReport({ sources, properties, owners }, asOf), [sources, properties, owners, asOf]);
  const { counts } = report;

  const presets = [
    { label: "Today", value: today },
    { label: "+30 days", value: addDays(today, 30) },
    { label: "+60 days", value: addDays(today, 60) },
    { label: "+90 days", value: addDays(today, 90) },
  ];

  const gaps = report.coverage.flatMap((row) => row.cells.filter((c) => c.state !== "covered").map((c) => ({ row, cell: c })));
  const rows = showAll ? report.attention : report.attention.slice(0, VISIBLE_ROWS);
  const reverifyCheck = (id: string) => {
    const src = sources.find((s) => s.id === id);
    return persona ? can(persona, "reverify", { ownerId: src?.ownerId }) : { ok: true as const };
  };
  const staleItems = report.attention.filter((item) => item.state === "stale");
  const canReverifyAll =
    staleItems.length > 0 &&
    staleItems.every((item) => reverifyCheck(item.id).ok);
  // One role prompt above the table: the owners of the shown stale records the current role can't re-verify.
  const promptPersonaIds = [
    ...new Set(rows.filter((item) => item.state === "stale").flatMap((item) => {
      const check = reverifyCheck(item.id);
      return !check.ok && check.suggestPersonaId ? [check.suggestPersonaId] : [];
    })),
  ];
  const reverify = (ids: string[]) => startTransition(async () => {
    for (const id of ids) await reverifySource(id);
    router.refresh();
  });

  const tally: Array<{ state: FreshnessState; n: number }> = (["live", "expiring", "stale", "lapsed", "draft", "scheduled"] as const).map((state) => ({ state, n: counts[state] }));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 rounded-xl border border-line-strong bg-paper px-5 py-4">
        <div>
          <p className="font-label text-[0.8125rem] font-medium text-ink-soft">Check the registry as of</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setAsOf(p.value)}
                aria-pressed={asOf === p.value}
                className={cn(
                  "inline-flex h-10 items-center rounded-md px-3 text-sm tabular-nums transition-colors sm:h-9",
                  asOf === p.value ? "bg-accent font-medium text-white" : "bg-paper text-ink ring-1 ring-control ring-inset hover:bg-canvas",
                )}
              >
                {p.label}
              </button>
            ))}
            <label className="sr-only" htmlFor="freshness-date">
              Pick a date
            </label>
            <input
              id="freshness-date"
              type="date"
              value={asOf}
              onChange={(e) => e.target.value && setAsOf(e.target.value)}
              className="h-10 rounded-md border border-control bg-paper px-2.5 text-sm text-ink tabular-nums sm:h-9"
            />
          </div>
        </div>
        <dl className="flex flex-wrap gap-x-6 gap-y-2 pb-1.5 text-sm">
          {tally.map(({ state, n }) => (
            <div key={state} className="flex items-baseline gap-2" title={FRESHNESS_META[state].hint}>
              <dt className="inline-flex items-center gap-1.5 text-ink-soft">
                <span aria-hidden className={cn("size-2 rounded-full", STATE_TONE[state].dot)} />
                {FRESHNESS_META[state].label}
              </dt>
              <dd className="font-semibold text-ink tabular-nums">{n}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-heading text-lg text-ink">Rate coverage for the next four stay months</h3>
          <p className="max-w-[70ch] text-sm leading-6 text-ink-soft">
            {gaps.length === 0 ? (
              "Every hotel has an approved rate for every month shown."
            ) : (
              <>
                <span className="font-medium text-ink">{gaps.length}</span> hotel-month{gaps.length === 1 ? "" : "s"} without an approved rate. Any price quoted for those
                stays gets CLARIFY.
              </>
            )}
          </p>
        </div>
        <div className="overflow-x-auto rounded-xl border border-line-strong bg-paper" tabIndex={0} role="region" aria-label="Source freshness table">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-line-strong bg-canvas text-left font-label text-xs text-ink-soft">
              <tr>
                <th className="px-4 py-2.5 font-medium">Hotel</th>
                {report.coverageMonths.map((m) => (
                  <th key={m} className="px-3 py-2.5 font-medium tabular-nums">
                    {monthLabel(m)}
                  </th>
                ))}
                <th className="px-4 py-2.5 font-medium">Asked when a month is missing</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {report.coverage.map((row) => (
                <tr key={row.propertyId}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-ink">{row.propertyName}</p>
                    <p className="text-[0.8125rem] text-ink-soft">
                      {row.operatingModel === "managed" ? "Marriott-managed" : "Franchised"} · {row.region}
                    </p>
                  </td>
                  {row.cells.map((c) => (
                    <td key={c.month} className="px-3 py-3">
                      <span
                        className={cn("inline-flex rounded-md px-2 py-1 text-[13px] font-medium whitespace-nowrap", CELL[c.state].cls)}
                        title={`Stays ${formatWindow(monthWindow(c.month))}`}
                      >
                        {CELL[c.state].label(c.approved, c.draft)}
                      </span>
                    </td>
                  ))}
                  <td className="px-4 py-3 text-[0.8125rem] text-ink-soft">{row.ownerRole}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <h3 className="font-heading text-lg text-ink">Needs an owner&apos;s attention</h3>
          <p className="min-w-0 flex-1 text-sm leading-6 text-ink-soft">Lapsed, stale, expiring within {report.horizonDays} day{report.horizonDays === 1 ? "" : "s"} of {formatDate(asOf)}, or still in draft.</p>
          {staleItems.length > 1 && (
            <button
              type="button"
              disabled={pending || !canReverifyAll}
              title={!canReverifyAll ? "Re-verifying all records requires permission for every stale record." : undefined}
              onClick={() => reverify(staleItems.map((item) => item.id))}
              className={buttonClass("secondary", "sm", "no-print")}
            >
              Re-verify all stale records
            </button>
          )}
        </div>
        {promptPersonaIds.length > 0 && (
          <RolePrompt
            message="Only a record's owner can re-verify it. Switch role to re-verify the stale records below."
            suggestPersonaIds={promptPersonaIds}
            className="no-print mb-3 rounded-lg bg-canvas px-4 py-3 text-sm ring-1 ring-line ring-inset"
          />
        )}
        {report.attention.length === 0 ? (
          <EmptyState title="Nothing lapsed, stale, expiring or waiting for approval on this date." />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line-strong bg-paper" tabIndex={0} role="region" aria-label="Sources needing attention table">
            <table className="w-full min-w-[820px] table-fixed text-left text-sm">
              <colgroup>
                <col className="w-[28%]" />
                <col className="w-[14%]" />
                <col className="w-[14%]" />
                <col className="w-[26%]" />
                <col className="w-[18%]" />
              </colgroup>
              <thead className="border-b border-line-strong bg-canvas font-label text-xs text-ink-soft">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Record</th>
                  <th className="px-3 py-2.5 font-medium">State</th>
                  <th className="px-3 py-2.5 font-medium">Publish window</th>
                  <th className="px-3 py-2.5 font-medium">Verification</th>
                  <th className="px-4 py-2.5 font-medium">Owner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((item) => (
                  <tr key={item.id} className="align-top">
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{item.title}</p>
                      <p className="mt-0.5 text-[0.8125rem] text-ink-soft">
                        {item.claimTypeLabel} ·{" "}
                        <a href={`#${item.inventoryId}`} className="text-accent hover:underline">
                          {inventoryNames[item.inventoryId] ?? item.inventoryId}
                        </a>
                      </p>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span className={cn("inline-flex items-center gap-1.5 font-medium", STATE_TONE[item.state].text)}>
                        <span aria-hidden className={cn("size-2 rounded-full", STATE_TONE[item.state].dot)} />
                        {FRESHNESS_META[item.state].label}
                      </span>
                      <p className="mt-0.5 text-[13px] text-muted">
                        {item.state === "lapsed"
                          ? `ended ${-item.daysToEnd} day${item.daysToEnd === -1 ? "" : "s"} ago`
                          : item.state === "expiring"
                            ? item.daysToEnd === 0
                              ? "ends today"
                              : `${item.daysToEnd} day${item.daysToEnd === 1 ? "" : "s"} left`
                            : item.daysToStart > 0
                              ? `would go live in ${item.daysToStart} day${item.daysToStart === 1 ? "" : "s"}`
                              : "window already open"}
                      </p>
                    </td>
                    <td className="px-3 py-3 text-ink-soft tabular-nums">{formatWindow(item.publishWindow)}</td>
                    <td className="px-3 py-3 text-ink-soft">
                      <p>Last verified {formatDate(item.lastVerified)}</p>
                      <p className="mt-0.5 text-[13px] text-muted">{item.maxAgeDays === null ? "No age limit" : item.maxAgeDays === 1 ? "Re-verify every day" : `Re-verify every ${item.maxAgeDays} days`} · {item.maintainedBy === "system" ? "kept current by a system" : "re-attested by a person"}</p>
                      {item.state === "stale" && (() => {
                        const canReverify = reverifyCheck(item.id);
                        return (
                          <button
                            type="button"
                            disabled={pending || !canReverify.ok}
                            aria-label={`Re-verify ${item.title}`}
                            title={!canReverify.ok ? `Only ${item.ownerRole} can re-verify this record.` : undefined}
                            onClick={() => reverify([item.id])}
                            className={buttonClass("secondary", "sm", "no-print mt-2")}
                          >
                            Re-verify
                          </button>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-ink">{item.ownerRole}</p>
                      <p className="mt-0.5 text-[13px] text-muted">{item.ownerTeam}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {report.attention.length > VISIBLE_ROWS && (
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                className="no-print w-full border-t border-line px-4 py-3 text-left text-sm font-medium text-ink-soft transition-colors hover:bg-canvas hover:text-ink"
              >
                {showAll ? "Show fewer" : `Show all ${report.attention.length}`}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
