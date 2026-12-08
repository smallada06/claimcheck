import Link from "next/link";
import { owners, OWNER_ROUTING } from "@/data/owners";
import { sources } from "@/data/sources";
import { inventoryById } from "@/data/inventory";
import { properties } from "@/data/properties";
import { inDisplayOrder, isCheckedFirst, type AuthorityRule } from "@/lib/authority/map";
import { CLAIM_TYPE_LABEL } from "@/lib/domain/labels";
import { ClaimType, Region, type SourceOf } from "@/lib/domain/schemas";
import { inventoryRecordCounts } from "@/lib/sme/pack";
import { ProvenanceBadge } from "@/components/badges";
import { cn } from "@/lib/cn";

const role = (id: string) => owners.find((o) => o.id === id)?.role ?? id;
const team = (id: string) => owners.find((o) => o.id === id)?.team ?? "";
const th = "px-3 py-2.5 font-label text-xs font-medium text-ink-soft";
const td = "px-3 py-2.5 align-top";

const RULE_KIND_LABEL: Record<SourceOf<"legal_rule">["value"]["ruleKind"], string> = {
  total_price_disclosure: "Total-price & mandatory-fee rule",
  from_price_availability: "“From” price availability",
  claim_restriction: "Restricted claims & guarantees",
  substantiation: "Substantiation on file",
  email_requirements: "Email-level requirement (opt-out & address)",
};

/** Content authority map (F8): who has the final word for each content category. Legal on top, then the peer categories. */
export function AuthorityMapTable({ linkToInventory = false }: { linkToInventory?: boolean } = {}) {
  const counts = inventoryRecordCounts();
  const renderInvChip = (id: string, tone: "backed" | "modified") => {
    const entry = inventoryById.get(id);
    const n = counts.get(id) ?? 0;
    const content = (
      <>
        <span className="text-ink">{entry?.name ?? id}</span>
        <span className="text-muted tabular-nums">{n}</span>
      </>
    );
    const cls = cn(
      "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[13px] ring-1 ring-inset transition-colors",
      tone === "modified" ? "bg-paper ring-line-strong hover:bg-accent-soft" : "bg-canvas ring-line hover:bg-accent-soft hover:ring-accent/30",
    );
    if (linkToInventory) {
      return (
        <a key={id} href={`#${id}`} className={cls}>
          {content}
        </a>
      );
    }
    return (
      <Link key={id} href={`/data-sources#${id}`} className={cls}>
        {content}
      </Link>
    );
  };

  const renderRule = (r: AuthorityRule) => (
    <div className="grid gap-x-6 gap-y-3 md:grid-cols-[15rem_1fr]">
      <div>
        <p className="font-heading text-base text-ink">{r.label}</p>
        <p className="mt-1 text-sm text-ink-soft">
          <span className="text-ink-soft">Final word: </span>
          {r.authorityLabel}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <span
            className={cn(
              "inline-flex items-center rounded-md px-2 py-0.5 text-[13px] ring-1 ring-inset",
              isCheckedFirst(r) ? "bg-paper font-medium text-accent ring-accent/30" : "bg-canvas text-ink-soft ring-line",
            )}
          >
            {r.direction}
          </span>
        </div>
      </div>

      <div className="space-y-3">
        <p className="text-sm leading-6 text-ink-soft">{r.rule}</p>
        <dl className="flex flex-wrap gap-x-6 gap-y-2.5 pt-0.5 text-[13px]">
          <div>
            <dt className="mb-1.5 font-label text-ink-soft">Backed by</dt>
            <dd className="flex flex-wrap gap-1.5">{r.backedBy.map((id) => renderInvChip(id, "backed"))}</dd>
          </div>
          {r.modifiedBy.length > 0 && (
            <div>
              <dt className="mb-1.5 font-label text-ink-soft">Can be overridden only by</dt>
              <dd className="flex flex-wrap gap-1.5">{r.modifiedBy.map((id) => renderInvChip(id, "modified"))}</dd>
            </div>
          )}
        </dl>
      </div>
    </div>
  );

  const rules = inDisplayOrder();
  const first = rules.filter(isCheckedFirst);
  const peers = rules.filter((r) => !isCheckedFirst(r));

  return (
    <div className="overflow-hidden border-y border-line-strong bg-paper">
      {first.map((r) => (
        <div key={r.category} className="border-b border-line px-5 py-5">
          <p className="mb-3 text-[13px] font-medium text-accent">Checked first, on every claim</p>
          {renderRule(r)}
        </div>
      ))}
      <p className="border-b border-line bg-canvas px-5 py-3 text-[0.8125rem] leading-5 text-ink-soft">
        Then exactly one of these {peers.length}, depending on what the claim is about. Each claim belongs to one category, so they never compete and are not
        ranked.
      </p>
      <ul className="divide-y divide-line">
        {peers.map((r) => (
          <li key={r.category} className="px-5 py-5">
            {renderRule(r)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function rulesFor(region: Region): Array<SourceOf<"legal_rule">> {
  return sources.filter((s): s is SourceOf<"legal_rule"> => s.claimType === "legal_rule" && (s.scope.regions.length === 0 || s.scope.regions.includes(region)));
}

/** Regional legal rule sets (F11): the campaign's region tag selects one, and it is evaluated first. */
export function RegionalRuleSets() {
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      {Region.options.map((region) => {
        const rules = rulesFor(region);
        const pubCount = rules.filter((s) => s.provenance.kind === "PUBLIC").length;
        return (
          <div key={region} className="flex flex-col overflow-clip rounded-lg border border-line-strong bg-paper">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line-strong bg-canvas px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <p className="font-heading text-sm text-ink">
                  {region === "US" ? "United States legal & regulatory rule set" : "European Union legal & regulatory rule set"}
                </p>
              </div>
              <span className="font-label text-[0.8125rem] text-ink-soft tabular-nums">
                {rules.length} rules, {pubCount} citing public law
              </span>
            </div>
            <ul className="divide-y divide-line px-5 py-2">
              {rules.map((s) => {
                const scopedHotels = s.scope.propertyIds.map((id) => properties.find((p) => p.id === id)?.name ?? id);
                return (
                  <li key={s.id} className="py-3.5 text-[0.8125rem] leading-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{s.title}</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-label text-xs text-ink-soft">{RULE_KIND_LABEL[s.value.ruleKind]}</span>
                        <ProvenanceBadge provenance={s.provenance} />
                      </div>
                    </div>
                    <p className="mt-1 text-ink-soft">
                      {s.value.ruleKind === "substantiation" && scopedHotels.length > 0 && (
                        <span className="font-medium text-ink">{scopedHotels.join(", ")} only. </span>
                      )}
                      {s.value.ruleKind === "email_requirements" && (
                        <span className="font-medium text-ink">Checked once per email. </span>
                      )}
                      {s.value.summary}
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** The ownership index as a routing table (F12): content type × operating model → owner role. */
export function OwnerRoutingTable() {
  const managedExamples = properties
    .filter((p) => p.operatingModel === "managed")
    .map((p) => p.name)
    .join(", ");
  const franchisedExamples = properties
    .filter((p) => p.operatingModel === "franchised")
    .map((p) => p.name)
    .join(", ");

  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Owner routing table">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="border-y border-line-strong bg-canvas text-left">
          <tr>
            <th className={th}>Content type</th>
            <th className={th}>
              Marriott-managed hotel
              <span className="mt-0.5 block font-normal">e.g., {managedExamples}</span>
            </th>
            <th className={th}>
              Franchised hotel
              <span className="mt-0.5 block font-normal">e.g., {franchisedExamples}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {ClaimType.options.map((ct) => {
            const r = OWNER_ROUTING[ct];
            const splits = r.managed !== r.franchised;
            return (
              <tr key={ct} className="border-b border-line">
                <td className={`${td} font-semibold text-ink`}>
                  <span>{CLAIM_TYPE_LABEL[ct]}</span>
                </td>
                <td className={td}>
                  <p className="font-medium text-ink">{role(r.managed)}</p>
                  <p className="mt-0.5 text-[13px] text-ink-soft">{team(r.managed)}</p>
                </td>
                <td className={td}>
                  <p className={cn(splits ? "font-semibold text-ink" : "font-medium text-ink")}>{role(r.franchised)}</p>
                  <p className="mt-0.5 text-[13px] text-ink-soft">{team(r.franchised)}</p>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
