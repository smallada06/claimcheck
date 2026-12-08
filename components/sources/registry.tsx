"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { plural } from "@/lib/format";
import { useRouter } from "next/navigation";
import { owners } from "@/data/owners";
import { properties } from "@/data/properties";
import { brands } from "@/data/brands";
import { inventory, inventoryById } from "@/data/inventory";
import { CLAIM_TYPE_LABEL } from "@/lib/domain/labels";
import { formatDate, formatWindow } from "@/lib/dates";
import { Campaign as CampaignSchema, ClaimType, type Campaign, type DateWindow, type Source, type SourceStatus } from "@/lib/domain/schemas";
import type { SourceOverride } from "@/lib/runtime/types";
import { sourceValueSummary } from "@/lib/review/source-summary";
import { assessSource } from "@/lib/scope/assess";
import { clearOverrideAction, impactPreviewAction, saveOverrideAction, type ImpactPreview } from "@/app/actions/registry";
import { REASON_LABEL } from "@/lib/domain/labels";
import { ProvenanceBadge, StatusBadge } from "@/components/badges";
import { Badge } from "@/components/ui/badge";
import { SeverityChip } from "@/components/approved/severity-chip";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { cn } from "@/lib/cn";
import { Timeline } from "./timeline";
import { STORAGE_KEY } from "@/components/review/state";
import { can } from "@/lib/auth/permissions";
import type { Persona } from "@/data/personas";
import { RolePrompt } from "@/components/auth/role-prompt";

const ownerRole = (id: string) => owners.find((o) => o.id === id)?.role ?? id;
const field = "h-10 max-w-full rounded-md border border-control bg-paper px-2.5 text-sm font-normal text-ink [font-stretch:100%] disabled:bg-canvas disabled:text-muted sm:h-9";
const filterLabel = "font-label flex min-w-0 flex-col gap-1.5 text-[0.8125rem] leading-5 text-ink-soft";
const filterField = cn(field, "w-full min-w-0");


function scopeText(s: Source) {
  const p = s.scope.propertyIds.map((id) => properties.find((x) => x.id === id)?.name ?? id);
  const b = s.scope.brandIds.map((id) => brands.find((x) => x.id === id)?.shortName ?? id);
  const where = p.length ? p.join(", ") : b.length ? `All ${b.join(", ")}` : "All brands";
  return `${where} · ${s.scope.regions.length ? s.scope.regions.join("/") : "All regions"}`;
}

function readActiveCampaign(): Campaign | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = CampaignSchema.safeParse(JSON.parse(raw).campaign);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

type CitedBy = Record<string, Array<{ auditId: string; subject: string; sendDate: string }>>;

export function Registry({
  sources,
  overrides,
  initialInventory = "",
  initialSelected,
  citedBy = {},
  persona,
}: {
  sources: Source[];
  overrides: Record<string, SourceOverride>;
  initialInventory?: string;
  /** Open this source's panel on arrival (e.g., from the approved-emails monitor). */
  initialSelected?: string;
  /** Approved emails whose audit record cites each source. */
  citedBy?: CitedBy;
  persona?: Persona;
}) {
  const [view, setView] = useState<"table" | "timeline">("table");
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("");
  const [property, setProperty] = useState("");
  const [inv, setInv] = useState(initialInventory);
  const [selected, setSelected] = useState<string | null>(initialSelected ?? null);
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [useOverlay, setUseOverlay] = useState(true);

  // The active campaign lives in the browser (review workspace); read it after mount.
  useEffect(() => {
    const c = readActiveCampaign();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading browser-only storage once after mount
    if (c) setCampaign(c);
  }, []);

  const filtered = useMemo(
    () =>
      sources.filter((s) => {
        if (type && s.claimType !== type) return false;
        if (owner && s.ownerId !== owner) return false;
        if (status && s.status !== status) return false;
        if (property && !(s.scope.propertyIds.length === 0 || s.scope.propertyIds.includes(property))) return false;
        if (inv && s.inventoryId !== inv) return false;
        if (q && !`${s.id} ${s.title} ${sourceValueSummary(s)}`.toLowerCase().includes(q.toLowerCase())) return false;
        return true;
      }),
    [sources, type, owner, status, property, inv, q],
  );
  const sel = sources.find((s) => s.id === selected) ?? null;
  const overlay = useOverlay ? campaign : null;
  // Table rows grouped by content type; groups start collapsed (the registry is large) unless a filter narrows it.
  const groups = ClaimType.options.map((t) => ({ type: t, rows: filtered.filter((s) => s.claimType === t) })).filter((g) => g.rows.length);
  const narrowed = Boolean(q || type || owner || status || property || inv);
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set(initialInventory ? ClaimType.options : []));
  const isOpen = (t: string) => narrowed || openGroups.has(t);
  const toggle = (t: string) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });

  const byType = ClaimType.options.map((t) => ({ t, n: sources.filter((s) => s.claimType === t).length }));
  return (
    <div className="space-y-4">
      <div className="overflow-clip rounded-xl border border-line-strong bg-paper">
      <div
        role="group"
        aria-label="Sources by content type"
        className="flex flex-wrap gap-2 border-b border-line-strong bg-canvas px-5 py-3.5"
      >
        {byType.map(({ t, n }) => {
          const active = type === t;
          return (
            <button
              key={t}
              type="button"
              aria-pressed={active}
              title={active ? `Showing ${CLAIM_TYPE_LABEL[t]} only — click to show all types` : `Show only ${CLAIM_TYPE_LABEL[t]} sources`}
              onClick={() => setType(active ? "" : t)}
              className={cn(
                "inline-flex h-8 min-w-0 items-center gap-2 rounded-full border px-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent max-sm:h-10",
                active ? "border-accent bg-accent text-white" : "border-control bg-paper text-ink hover:border-ink-soft",
              )}
            >
              <span className="font-label text-[0.8125rem] leading-4">{CLAIM_TYPE_LABEL[t]}</span>
              <span className={cn("font-heading text-[0.8125rem] leading-4 tabular-nums", active ? "text-white" : "text-ink-soft")}>{n}</span>
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 items-end gap-x-4 gap-y-4 px-5 py-4 lg:grid-cols-[repeat(6,minmax(0,1fr))_auto]">
        <label className={cn(filterLabel, "col-span-2 sm:col-span-1")}>
          Search
          <input className={filterField} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, ID or value" />
        </label>
        <label className={filterLabel}>
          Type
          <select className={filterField} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All types</option>
            {ClaimType.options.map((t) => (
              <option key={t} value={t}>
                {CLAIM_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <label className={filterLabel}>
          Owner
          <select className={filterField} value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">All owners</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.role}
              </option>
            ))}
          </select>
        </label>
        <label className={filterLabel}>
          Status
          <select className={filterField} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any status</option>
            <option value="approved">Approved</option>
            <option value="draft">Draft</option>
            <option value="retired">Retired</option>
          </select>
        </label>
        <label className={filterLabel}>
          Applies to
          <select className={filterField} value={property} onChange={(e) => setProperty(e.target.value)}>
            <option value="">Any hotel</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className={filterLabel}>
          Inventory
          <select className={filterField} value={inv} onChange={(e) => setInv(e.target.value)}>
            <option value="">Any data source</option>
            {inventory.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        <div role="tablist" aria-label="View" className="inline-flex h-10 justify-self-start rounded-md border border-control text-sm sm:col-span-2 sm:h-9 lg:col-span-1 lg:justify-self-end">
          {(["table", "timeline"] as const).map((v) => (
            <button key={v} role="tab" type="button" aria-selected={view === v} onClick={() => setView(v)} className={cn("border-l border-control px-3.5 font-medium capitalize first:rounded-l-[3px] first:border-l-0 last:rounded-r-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent", view === v ? "bg-accent text-white" : "bg-paper text-ink-soft hover:bg-canvas hover:text-ink")}>
              {v}
            </button>
          ))}
        </div>
      </div>
      </div>
      <p className="flex flex-wrap items-center gap-x-1 gap-y-1 pt-1 text-sm leading-6 text-ink-soft tabular-nums">
        Showing {filtered.length} of {sources.length} sources · {plural(Object.keys(overrides).length, "runtime override")}
        {view === "table" && !narrowed && (
          <span className="inline-flex gap-1 max-sm:-ml-2 sm:ml-3">
            <button type="button" className="rounded-md px-2 py-0.5 font-medium text-accent hover:bg-accent-soft max-sm:min-h-10" onClick={() => setOpenGroups(new Set(ClaimType.options))}>
              Expand all
            </button>
            <button type="button" className="rounded-md px-2 py-0.5 font-medium text-accent hover:bg-accent-soft max-sm:min-h-10" onClick={() => setOpenGroups(new Set())}>
              Collapse all
            </button>
          </span>
        )}
        {view === "timeline" && campaign && (
          <label className="ml-3 inline-flex items-center gap-2 text-ink max-sm:min-h-10">
            <input type="checkbox" className="size-4 accent-accent" checked={useOverlay} onChange={(e) => setUseOverlay(e.target.checked)} /> Overlay active review campaign
          </label>
        )}
        {view === "timeline" && !campaign && <span className="ml-3 text-muted">Start a review to overlay its campaign dates.</span>}
      </p>

      {filtered.length === 0 ? (
        <EmptyState title="No sources match these filters" />
      ) : view === "timeline" ? (
        <Timeline sources={filtered} campaign={overlay} onSelect={setSelected} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line-strong bg-paper" tabIndex={0} role="region" aria-label="Source registry table">
          <table className="w-full min-w-[1000px] text-left text-sm">
            <thead className="border-b border-line-strong bg-canvas text-xs text-ink-soft">
              <tr>
                <th className="font-label w-[30%] px-5 py-2.5 font-medium">Source</th>
                <th className="font-label w-[16%] px-4 py-2.5 font-medium">Type · owner</th>
                <th className="font-label w-[15%] px-4 py-2.5 font-medium">Scope</th>
                <th className="font-label px-4 py-2.5 font-medium">Windows</th>
                <th className="font-label px-4 py-2.5 font-medium">Status</th>
                <th className="font-label px-4 py-2.5 font-medium">Provenance</th>
              </tr>
            </thead>
            {groups.map((g) => {
              const open = isOpen(g.type);
              const by = (st: SourceStatus) => g.rows.filter((s) => s.status === st).length;
              const groupOwners = [...new Set(g.rows.map((s) => ownerRole(s.ownerId)))];
              return (
                <tbody key={g.type} className="divide-y divide-line border-b border-line-strong last:border-b-0">
                  <tr className="bg-canvas">
                    <td colSpan={6} className="px-5 py-0">
                      <button
                        type="button"
                        onClick={() => toggle(g.type)}
                        disabled={narrowed}
                        aria-expanded={open}
                        className="flex min-h-12 w-full flex-wrap items-baseline gap-x-3 gap-y-1 py-3 text-left disabled:cursor-default"
                      >
                        <span aria-hidden className="w-3 text-ink-soft">
                          {open ? "▾" : "▸"}
                        </span>
                        <span className="mr-1 font-heading text-base text-ink">{CLAIM_TYPE_LABEL[g.type]}</span>
                        <span className="font-label text-[0.8125rem] text-ink-soft tabular-nums">{g.rows.length} sources</span>
                        <span className="font-label text-[0.8125rem] text-ink-soft tabular-nums">{by("approved")} approved</span>
                        {by("draft") > 0 && <span className="font-label text-[0.8125rem] font-semibold text-clarify tabular-nums">{by("draft")} draft</span>}
                        {by("retired") > 0 && <span className="font-label text-[0.8125rem] text-ink-soft tabular-nums">{by("retired")} retired</span>}
                        <span className="min-w-0 flex-1 truncate text-right text-[0.8125rem] text-ink-soft">{groupOwners.join(" · ")}</span>
                      </button>
                    </td>
                  </tr>
                  {open &&
                    g.rows.map((s) => {
                const a = campaign ? assessSource(s, campaign) : null;
                return (
                  <tr key={s.id} className="cursor-pointer align-top hover:bg-canvas/70" onClick={() => setSelected(s.id)}>
                    <td className="px-5 py-3.5">
                      <button type="button" className="text-left font-medium leading-6 text-ink hover:underline" onClick={() => setSelected(s.id)}>
                        {s.title}
                      </button>
                      <p className="text-[0.8125rem] leading-5 text-ink-soft">{sourceValueSummary(s)}</p>
                      <p className="mt-1 font-mono text-xs text-muted">
                        {s.id} · {s.version}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 leading-6">
                      <p className="font-medium text-ink">{CLAIM_TYPE_LABEL[s.claimType]}</p>
                      <p className="text-[0.8125rem] leading-5 text-ink-soft">{ownerRole(s.ownerId)}</p>
                    </td>
                    <td className="px-4 py-3.5 text-[0.8125rem] leading-6 text-ink-soft">{scopeText(s)}</td>
                    <td className="px-4 py-3.5 text-[0.8125rem] leading-6 text-ink">
                      <p className="flex gap-2"><span className="w-[3.25rem] shrink-0 font-label text-ink-soft">Publish</span> <span className="whitespace-nowrap tabular-nums">{formatWindow(s.publishWindow)}</span></p>
                      {s.bookingWindow && <p className="flex gap-2"><span className="w-[3.25rem] shrink-0 font-label text-ink-soft">Book</span> <span className="whitespace-nowrap tabular-nums">{formatWindow(s.bookingWindow)}</span></p>}
                      {s.stayWindow && <p className="flex gap-2"><span className="w-[3.25rem] shrink-0 font-label text-ink-soft">Stay</span> <span className="whitespace-nowrap tabular-nums">{formatWindow(s.stayWindow)}</span></p>}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col items-start gap-1.5 pt-0.5">
                      <StatusBadge status={s.status} />
                      {overrides[s.id] && <Badge tone="accent">Override</Badge>}
                      {a && <p className={cn("text-xs font-medium", a.valid ? "text-pass" : "text-muted")}>{a.valid ? "Valid for active review" : ""}</p>}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 pt-4">
                      <ProvenanceBadge provenance={s.provenance} />
                    </td>
                  </tr>
                );
                    })}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
      {sel && <Drawer key={sel.id} source={sel} override={overrides[sel.id]} citedBy={citedBy[sel.id] ?? []} onClose={() => setSelected(null)} persona={persona} />}
    </div>
  );
}

function WindowEdit({
  label,
  value,
  onChange,
  disabled,
  title,
}: {
  label: string;
  value: DateWindow;
  onChange: (w: DateWindow) => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <fieldset className="text-[0.8125rem] text-ink-soft">
      <legend className="mb-1.5 font-label">{label}</legend>
      <div className="flex flex-wrap gap-2">
        <input
          type="date"
          aria-label={`${label} start`}
          className={cn(field, disabled && "cursor-not-allowed")}
          value={value.start}
          disabled={disabled}
          title={title}
          onChange={(e) => onChange({ ...value, start: e.target.value })}
        />
        <input
          type="date"
          aria-label={`${label} end`}
          className={cn(field, disabled && "cursor-not-allowed")}
          value={value.end}
          disabled={disabled}
          title={title}
          onChange={(e) => onChange({ ...value, end: e.target.value })}
        />
      </div>
    </fieldset>
  );
}

function Drawer({
  source: s,
  override,
  citedBy,
  onClose,
  persona,
}: {
  source: Source;
  override?: SourceOverride;
  citedBy: CitedBy[string];
  onClose: () => void;
  persona?: Persona;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [status, setStatus] = useState<SourceStatus>(s.status);
  const [publish, setPublish] = useState(s.publishWindow);
  const [booking, setBooking] = useState(s.bookingWindow);
  const [stay, setStay] = useState(s.stayWindow);
  const [note, setNote] = useState("");
  const invalid = [publish, booking, stay].some((w) => w && w.start > w.end);
  const formKey = JSON.stringify([status, publish, booking, stay]);
  const unchanged = formKey === JSON.stringify([s.status, s.publishWindow, s.bookingWindow, s.stayWindow]);
  const [impact, setImpact] = useState<{ key: string; rows: ImpactPreview } | null>(null);
  const edit = { sourceId: s.id, status, publishWindow: publish, bookingWindow: booking ?? null, stayWindow: stay ?? null, note, by: "Demo editor" };
  const roleName = ownerRole(s.ownerId);
  const canEdit = persona ? can(persona, "editSource", { ownerId: s.ownerId, source: s }) : { ok: true as const };
  const disabledReason = !canEdit.ok ? `Only ${roleName} can change this record.` : undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-ink/30" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-labelledby="drawer-title" className="h-full w-full max-w-lg overflow-y-auto bg-paper shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line-strong bg-canvas px-5 py-4">
          <div className="min-w-0">
            <p className="break-all font-label text-[0.8125rem] leading-5 text-ink-soft">
              {CLAIM_TYPE_LABEL[s.claimType]} · {s.id} · {s.version}
            </p>
            <h2 id="drawer-title" className="mt-1 font-heading text-lg leading-7 text-ink">
              {s.title}
            </h2>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close">
            ✕
          </Button>
        </div>
        <div className="space-y-6 px-5 py-5 text-sm">
          <div className="flex flex-wrap gap-1.5">
            <StatusBadge status={s.status} />
            <ProvenanceBadge provenance={s.provenance} />
            {override && <Badge tone="accent">Changed for this demo</Badge>}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm leading-6 [&_dd]:min-w-0 [&_dd]:break-words [&_dd]:text-ink-soft [&_dt]:pt-0.5 [&_dt]:font-label [&_dt]:text-[0.8125rem] [&_dt]:leading-5 [&_dt]:text-ink-soft">
            <dt className="text-muted">Says</dt>
            <dd className="text-ink">{sourceValueSummary(s)}</dd>
            <dt className="text-muted">Owner</dt>
            <dd className="text-ink">{ownerRole(s.ownerId)}</dd>
            <dt className="text-muted">Scope</dt>
            <dd className="text-ink">{scopeText(s)}</dd>
            <dt className="text-muted">Publish</dt>
            <dd>{formatWindow(s.publishWindow)}</dd>
            <dt className="text-muted">Booking</dt>
            <dd>{s.bookingWindow ? formatWindow(s.bookingWindow) : "Not date-bound"}</dd>
            <dt className="text-muted">Stay</dt>
            <dd>{s.stayWindow ? formatWindow(s.stayWindow) : "Not date-bound"}</dd>
            <dt className="text-muted">Last verified</dt>
            <dd>{formatDate(s.lastVerified)}</dd>
            <dt className="text-muted">Provenance</dt>
            <dd className="text-ink-soft">
              {s.provenance.kind === "PUBLIC" ? (
                <>
                  {s.provenance.citation}{" "}
                  <a className="text-accent underline" href={s.provenance.url} target="_blank" rel="noreferrer">
                    {s.provenance.url}
                  </a>
                </>
              ) : (
                `SAMPLE — ${s.provenance.note}`
              )}
            </dd>
            {s.provenance.kind === "SAMPLE" && (
              <>
                <dt className="text-muted">Grounded in</dt>
                <dd className="text-ink-soft">{s.provenance.groundedIn}</dd>
              </>
            )}
            <dt className="text-muted">Inventory</dt>
            <dd className="text-ink-soft">
              {inventoryById.get(s.inventoryId)?.name ?? s.inventoryId}{" "}
              <span className="text-muted">({inventoryById.get(s.inventoryId)?.level ?? "—"} level)</span>
            </dd>
            <dt className="text-muted">Match terms</dt>
            <dd>{s.matchTerms.length ? s.matchTerms.join(", ") : "—"}</dd>
          </dl>
          {s.claimType === "property_fact" && (
            <ul className="divide-y divide-line rounded-lg ring-1 ring-line-strong ring-inset">
              {s.value.amenities.map((a) => (
                <li key={a.featureId} className="flex items-start gap-2 px-4 py-2 text-sm leading-6">
                  <span className={a.available ? "text-pass" : "text-escalate"}>{a.available ? "✓" : "✗"}</span>
                  <span>
                    <span className="font-medium text-ink">{a.featureId.replace(/_/g, " ")}</span>
                    {a.complimentary && <Badge tone="pass" className="ml-1">complimentary</Badge>} <span className="text-ink-soft">{a.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {override && (
            <p className="rounded-lg bg-accent-soft px-4 py-3 text-sm leading-6 text-ink ring-1 ring-accent/30 ring-inset">
              Override by {override.by} on {formatDate(override.updatedAt.slice(0, 10))}: {override.note}
            </p>
          )}

          <div className="rounded-lg bg-canvas px-4 py-3">
            <p className="font-label text-[0.8125rem] leading-5 text-ink-soft">Relied on by approved emails</p>
            {citedBy.length ? (
              <ul className="mt-1.5 space-y-1 text-sm leading-6">
                {citedBy.map((c) => (
                  <li key={c.auditId} className="text-ink">
                    “{c.subject}” <span className="text-ink-soft">· send {formatDate(c.sendDate)} · {c.auditId}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 text-sm leading-6 text-ink-soft">No approved email cites this source yet.</p>
            )}
            <p className="mt-2 text-xs leading-5 text-muted">
              Changing this source re-checks them on the{" "}
              <a className="text-accent underline" href="/approved">
                Approved emails
              </a>{" "}
              page.
            </p>
          </div>

          <form
            className="space-y-4 border-t border-line-strong pt-6"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                await saveOverrideAction(edit);
                setImpact(null);
                router.refresh();
              });
            }}
          >
            <div>
            <p className="font-heading text-base text-ink">Edit for the demo</p>
            <p className="mt-1 text-sm leading-6 text-ink-soft">Saved as a runtime override in /.runtime — the committed registry in /data is never changed.</p>
            </div>
            {!canEdit.ok && (
              <RolePrompt
                message={`Only ${roleName} can change this record.`}
                suggestPersonaId={canEdit.suggestPersonaId}
                className="mb-2"
              />
            )}
            <label className="flex flex-col font-label text-[0.8125rem] text-ink-soft">
              Status
              <select
                className={cn(field, "mt-1.5 w-40", !canEdit.ok && "cursor-not-allowed")}
                value={status}
                disabled={!canEdit.ok || pending}
                title={disabledReason}
                onChange={(e) => setStatus(e.target.value as SourceStatus)}
              >
                <option value="approved">Approved</option>
                <option value="draft">Draft</option>
                <option value="retired">Retired</option>
              </select>
            </label>
            <WindowEdit label="Publish window" value={publish} onChange={setPublish} disabled={!canEdit.ok || pending} title={disabledReason} />
            {booking && <WindowEdit label="Booking window" value={booking} onChange={setBooking} disabled={!canEdit.ok || pending} title={disabledReason} />}
            {stay && <WindowEdit label="Stay window" value={stay} onChange={setStay} disabled={!canEdit.ok || pending} title={disabledReason} />}
            <label className="flex flex-col font-label text-[0.8125rem] text-ink-soft">
              Note
              <input
                className={cn(field, "mt-1.5", !canEdit.ok && "cursor-not-allowed")}
                value={note}
                disabled={!canEdit.ok || pending}
                title={disabledReason}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Why the change?"
              />
            </label>
            {invalid && <p className="text-sm font-medium text-escalate">A window starts after it ends.</p>}
            {impact && impact.key === formKey && (
              <div className={cn("rounded-lg px-4 py-3 text-sm leading-6 ring-1 ring-inset", impact.rows.some((r) => r.worse) ? "bg-escalate-soft ring-escalate-line" : "bg-pass-soft ring-pass-line")} role="status">
                {impact.rows.length === 0 ? (
                  <p className="text-ink">No approved email would change. Saving is safe for everything already approved.</p>
                ) : (
                  <>
                    <p className="font-medium text-ink">
                      Saving would change {plural(impact.rows.length, "approved email")}{impact.rows.some((r) => r.worse) ? " — they would need a re-check before sending" : ""}:
                    </p>
                    <ul className="mt-1.5 space-y-1.5">
                      {impact.rows.map((r) => (
                        <li key={r.auditId}>
                          <span className="font-medium text-ink">“{r.subject}”</span> <span className="text-ink-soft">({r.propertyName}, send {formatDate(r.sendDate)})</span>
                          <span className="block text-ink-soft">
                            {r.worse ? `${plural(r.worse, "claim")} would stop passing` : ""}
                            {r.worse && r.better ? " · " : ""}
                            {r.better ? `${r.better} would start passing` : ""}
                          </span>
                          <ul className="mt-1 space-y-1">
                            {r.changes.map((c, i) => (
                              <li key={`${c.part}-${i}`} className="flex flex-wrap items-center gap-1.5 text-ink-soft">
                                <span>“{c.text}” → {REASON_LABEL[c.to.reasonCode].toLowerCase()}</span>
                                {c.severity && <SeverityChip severity={c.severity} />}
                              </li>
                            ))}
                          </ul>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={!canEdit.ok || pending || invalid || unchanged}
                title={!canEdit.ok ? disabledReason : unchanged ? "Change the status or a window first" : undefined}
                onClick={() =>
                  start(async () => {
                    setImpact({ key: formKey, rows: await impactPreviewAction(edit) });
                  })
                }
              >
                Preview impact
              </Button>
              <Button type="submit" size="sm" disabled={!canEdit.ok || pending || invalid} title={disabledReason}>
                {pending ? "Saving…" : "Save override"}
              </Button>
              {override && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!canEdit.ok || pending}
                  title={disabledReason}
                  onClick={() =>
                    start(async () => {
                      await clearOverrideAction(s.id);
                      router.refresh();
                      onClose();
                    })
                  }
                >
                  Revert to registry
                </Button>
              )}
            </div>
          </form>
        </div>
      </aside>
    </div>
  );
}
