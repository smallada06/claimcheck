"use client";

import { useState } from "react";
import { owners } from "@/data/owners";
import { CLAIM_TYPE_LABEL } from "@/lib/domain/labels";
import { formatWindow } from "@/lib/dates";
import type { ClaimType, Source } from "@/lib/domain/schemas";
import type { ScopeResponse } from "@/lib/review/types";
import { EXCLUSION_LABEL, type ExclusionReason } from "@/lib/scope/assess";
import { sourceValueSummary } from "@/lib/review/source-summary";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { ProvenanceBadge, StatusBadge } from "@/components/badges";

const ORDER: ClaimType[] = ["rate", "fee", "offer", "loyalty_perk", "property_fact", "brand_rule", "legal_rule", "link", "partner_mark"];
const REASON_TONE: Record<ExclusionReason, "neutral" | "clarify" | "escalate"> = {
  restricted_mark: "neutral",
  out_of_scope: "neutral",
  not_participating: "clarify",
  retired: "neutral",
  expired: "clarify",
  draft: "clarify",
  not_yet_valid: "clarify",
  partial_coverage: "clarify",
};

const ownerRole = (id: string) => owners.find((o) => o.id === id)?.role ?? id;

function SourceRow({ s, overridden, reasons }: { s: Source; overridden: boolean; reasons?: ExclusionReason[] }) {
  return (
    <li className={reasons ? "flex flex-col gap-2 py-3.5" : "flex flex-col gap-2 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4"}>
      <div className="min-w-0">
        <p className="text-sm leading-6 font-medium text-ink">{s.title}</p>
        <p className="text-sm leading-6 text-ink-soft">{sourceValueSummary(s)}</p>
        <p className="font-label mt-1 text-xs leading-5 text-muted">
          <code>{s.id}</code> · {s.version} · Owner: {ownerRole(s.ownerId)}
          {s.stayWindow && <> · Stay {formatWindow(s.stayWindow)}</>}
          {s.bookingWindow && <> · Book {formatWindow(s.bookingWindow)}</>} · Publish {formatWindow(s.publishWindow)}
        </p>
      </div>
      <div className={reasons ? "order-first flex flex-wrap gap-1" : "flex shrink-0 flex-wrap gap-1 sm:justify-end"}>
        {reasons?.map((r) => (
          <Badge key={r} tone={REASON_TONE[r]}>
            {EXCLUSION_LABEL[r]}
          </Badge>
        ))}
        {!reasons && <StatusBadge status={s.status} />}
        {overridden && <Badge tone="accent">Changed for this demo</Badge>}
        <ProvenanceBadge provenance={s.provenance} />
      </div>
    </li>
  );
}

export function SourcesStep({ scope, loading, onBack, onNext }: { scope: ScopeResponse | null; loading: boolean; onBack: () => void; onNext: () => void }) {
  const [showAll, setShowAll] = useState(false);
  if (loading || !scope) {
    // The panel the sources will fill, with its nine content types already in place, so nothing jumps when they arrive.
    return (
      <div className="grid gap-6 lg:grid-cols-5" aria-busy="true">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Step 2 · In-scope approved sources</CardTitle>
            <p role="status" className="mt-1 flex items-center gap-2 text-sm leading-6 text-ink-soft">
              <span aria-hidden className="busy-mark text-accent" />
              Pulling approved sources for this hotel, region and dates…
            </p>
          </CardHeader>
          <CardBody className="py-2">
            <ul aria-hidden>
              {ORDER.map((t) => (
                <li key={t} className="flex items-center gap-3 border-t border-line py-3.5 first:border-t-0">
                  <span className="font-heading text-[0.9375rem] text-muted">{CLAIM_TYPE_LABEL[t]}</span>
                  <span className="h-3 w-32 rounded-sm bg-line/70" />
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
        <div className="lg:col-span-2">
          <div className="flex flex-wrap justify-between gap-3 border-b border-line-strong pb-5">
            <Button variant="secondary" onClick={onBack}>
              Back to campaign
            </Button>
            <Button disabled>Draft the email</Button>
          </div>
        </div>
      </div>
    );
  }
  const overridden = new Set(scope.overriddenIds);
  const excluded = scope.excluded.filter((x) => showAll || x.assessment.brandInScope);
  // Excluded for this hotel's brand: those in scope fail on dates or status alone, the rest on scope.
  const brandExcluded = scope.excluded.filter((x) => x.assessment.brandInScope).length;
  const temporal = scope.excluded.filter((x) => x.assessment.inScope).length;
  const scopeOnly = brandExcluded - temporal;
  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardHeader className="flex items-center justify-between gap-3">
          <div>
            <CardTitle>Step 2 · In-scope approved sources ({scope.included.length})</CardTitle>
            <p className="mt-1 text-sm leading-6 text-ink-soft">Only these can back a claim in this email. Everything else is excluded — with the reason.</p>
          </div>
        </CardHeader>
        <CardBody className="py-2">
          {ORDER.map((t) => {
            const list = scope.included.filter((x) => x.source.claimType === t);
            if (!list.length) return null;
            return (
              <details key={t} className="border-t border-line first:border-t-0">
                <summary className="font-heading cursor-pointer py-3.5 text-[0.9375rem] text-ink hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                  {CLAIM_TYPE_LABEL[t]} <span className="font-label text-[0.8125rem] font-normal text-ink-soft">· {list.length} source{list.length === 1 ? "" : "s"} · {ownerRole(list[0].source.ownerId)}</span>
                </summary>
                <ul className="mb-2 divide-y divide-line border-t border-line">
                  {list.map(({ source }) => (
                    <SourceRow key={source.id} s={source} overridden={overridden.has(source.id)} />
                  ))}
                </ul>
              </details>
            );
          })}
        </CardBody>
      </Card>

      <div className="space-y-6 lg:col-span-2">
        <div className="flex flex-wrap justify-between gap-3 border-b border-line-strong pb-5">
          <Button variant="secondary" onClick={onBack}>
            Back to campaign
          </Button>
          <Button onClick={onNext}>Draft the email</Button>
        </div>
        <section>
          <div>
            <h2 className="font-heading text-lg text-ink">Temporal authority</h2>
            <p className="mt-1.5 max-w-[70ch] text-sm leading-6 text-ink-soft">
              A source only counts if it is <strong>approved</strong>, applies to <strong>this hotel and region</strong>, and its windows cover the{" "}
              <strong>send date, booking window and stay window</strong>. For this hotel, {brandExcluded} excluded: {temporal} on dates or status, {scopeOnly} on scope.
            </p>
          </div>
        </section>
        <Card>
          <details>
            <summary className="cursor-pointer list-none bg-canvas px-5 py-3.5 hover:text-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
              <span className="font-heading text-base text-ink">Excluded sources ({excluded.length})</span>
              <span className="ml-2 text-[0.8125rem] text-accent">Show reasons</span>
            </summary>
            <div className="border-t border-line-strong px-5">
              <ul className="divide-y divide-line">
                {excluded.map(({ source, reasons }) => (
                  <SourceRow key={source.id} s={source} overridden={overridden.has(source.id)} reasons={reasons} />
                ))}
              </ul>
              <label className="flex min-h-10 items-center gap-2 border-t border-line py-3 text-sm text-ink-soft">
                <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                Also show sources for the other brand ({scope.excluded.length - scope.excluded.filter((x) => x.assessment.brandInScope).length})
              </label>
            </div>
          </details>
        </Card>
      </div>
    </div>
  );
}
