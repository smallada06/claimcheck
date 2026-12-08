import { PageHeader } from "@/components/page-header";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AuthorityMapTable, OwnerRoutingTable, RegionalRuleSets } from "@/components/authority-tables";
import { BrandChip } from "@/components/badges";
import { FreshnessPanel } from "@/components/data-sources/freshness-panel";
import { GovernanceSimulator, SmePackDrawerButton } from "@/components/data-sources/governance-simulator";
import { InventoryExplorer } from "@/components/data-sources/inventory-explorer";
import { PageToc } from "@/components/data-sources/page-toc";
import { inventory } from "@/data/inventory";
import { AUTHORITY_MAP } from "@/lib/authority/map";
import { CLAIM_TYPE_LABEL } from "@/lib/domain/labels";
import { effectiveRegistry, readState } from "@/lib/runtime/store";
import { freshnessReport } from "@/lib/sme/freshness";
import { inventoryBreakdowns, portfolioMatrix, smePackMarkdown, type PropertyPortfolioRow } from "@/lib/sme/pack";
import { buttonClass } from "@/components/ui/button";
import { Figure, FigureRow } from "@/components/ui/figures";
import { cn } from "@/lib/cn";
import { currentPersona } from "@/lib/auth/session";
import { demoToday } from "@/lib/runtime/clock";

export const metadata: Metadata = { title: "Data sources" };
export const dynamic = "force-dynamic";

const card = "overflow-clip rounded-xl border border-line-strong bg-paper";
const summaryCls =
  "flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 hover:bg-canvas [&::-webkit-details-marker]:hidden";
const summaryTitle = "font-heading text-base text-ink";
const summaryNote = "mt-1 block max-w-[75ch] text-sm leading-6 font-normal tracking-normal text-ink-soft [font-stretch:100%]";
const chevron = "shrink-0 text-ink-soft transition-transform group-open:rotate-180";

function Section({ id, title, meta, intro, children }: { id: string; title: string; meta?: ReactNode; intro?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="border-t border-line-strong pt-12 first:border-t-0 first:pt-0">
      <div className="mb-8 max-w-3xl">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 id={id} className="font-heading text-xl leading-7 text-ink">
            {title}
          </h2>
          {meta && <span className="font-label text-[0.8125rem] text-ink-soft tabular-nums">{meta}</span>}
        </div>
        {intro && <p className="mt-3 max-w-[70ch] text-base leading-7 text-ink-soft">{intro}</p>}
      </div>
      {children}
    </section>
  );
}

function StatusDot({ tone, children }: { tone: "pass" | "escalate"; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-medium", tone === "pass" ? "text-pass" : "text-escalate")}>
      <span aria-hidden className={cn("size-2 rounded-full", tone === "pass" ? "bg-pass" : "bg-escalate")} />
      {children}
    </span>
  );
}

const cleanCampaignTitle = (t: string) => t.replace(/\s*\(enterprise campaign, opt-in\)$/, "");

/** Hotels side by side: the same claim can pass at one and be flagged at another. */
function HotelComparison({ rows }: { rows: PropertyPortfolioRow[] }) {
  const campaigns = new Map<string, string>();
  for (const r of rows) for (const c of r.campaigns) if (!campaigns.has(c.campaignId)) campaigns.set(c.campaignId, cleanCampaignTitle(c.campaignTitle));

  const rowHead = "px-5 py-3.5 text-left align-top font-label text-[0.8125rem] font-medium text-ink-soft";
  const cell = "px-4 py-3.5 align-top";
  const group = (label: string) => (
    <tr className="border-t border-line-strong bg-canvas">
      <th colSpan={rows.length + 1} scope="colgroup" className="px-5 py-2.5 text-left font-heading text-sm text-ink">
        {label}
      </th>
    </tr>
  );

  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Hotel comparison table">
      <table className="w-full min-w-[960px] table-fixed text-sm">
        <thead className="border-b border-line-strong">
          <tr>
            <th className="w-48 px-5 py-4 text-left align-bottom font-label text-xs font-medium text-ink-soft">Hotel</th>
            {rows.map((r) => (
              <th key={r.id} scope="col" className="px-4 py-4 text-left align-top font-normal">
                <BrandChip brandId={r.brandId} short />
                <p className="mt-1.5 text-[15px] leading-5 font-semibold text-ink">{r.name}</p>
                <p className="mt-1 text-[13px] text-ink-soft">
                  {r.operatingModel === "managed" ? "Marriott-managed" : "Franchised"} · {r.region} · {r.currency}
                </p>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {group("What the hotel's own data says")}
          <tr>
            <th scope="row" className={rowHead}>
              Mandatory fee
            </th>
            {rows.map((r) => (
              <td key={r.id} className={cn(cell, r.hasMandatoryFee ? "font-medium text-ink" : "text-ink-soft")}>
                {r.hasMandatoryFee ? r.mandatoryFeeLabel : "None"}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row" className={rowHead}>
              Approved rates
            </th>
            {rows.map((r) => (
              <td key={r.id} className={cn(cell, "text-ink tabular-nums")}>
                {r.ratesApproved}
                {r.ratesDraft > 0 && <span className="ml-1.5 text-clarify">+{r.ratesDraft} draft</span>}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row" className={rowHead}>
              Approved packages
            </th>
            {rows.map((r) => (
              <td key={r.id} className={cn(cell, "text-ink tabular-nums")}>
                {r.offersApproved}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row" className={rowHead}>
              Amenities
            </th>
            {rows.map((r) => (
              <td key={r.id} className={cn(cell, "text-ink-soft")}>
                {r.amenitiesAvailable} offered, {r.amenitiesComplimentary} free
              </td>
            ))}
          </tr>

          {campaigns.size > 0 && group("Enterprise campaigns: did the hotel opt in?")}
          {[...campaigns.entries()].map(([campaignId, title]) => (
            <tr key={campaignId}>
              <th scope="row" className={cn(rowHead, "font-normal text-ink")}>
                {title}
              </th>
              {rows.map((r) => {
                const c = r.campaigns.find((x) => x.campaignId === campaignId);
                return (
                  <td key={r.id} className={cell}>
                    {c ? (
                      <>
                        <StatusDot tone={c.status === "opted_in" ? "pass" : "escalate"}>{c.status === "opted_in" ? "Opted in" : "Declined"}</StatusDot>
                        <p className="mt-0.5 text-[13px] leading-5 text-muted">{c.note.replace(/^(Opted in|Declined):\s*/, "")}</p>
                      </>
                    ) : (
                      <span className="text-[13px] text-muted">Not offered in {r.region}</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}

          {group("Exceptions and evidence on file")}
          <tr>
            <th scope="row" className={rowHead}>
              Active exceptions and certificates
            </th>
            {rows.map((r) => {
              const items = [...r.exceptions.map((x) => ({ ...x, kind: "Exception" })), ...r.substantiations.map((x) => ({ ...x, kind: "Evidence" }))];
              return (
                <td key={r.id} className={cell}>
                  {items.length === 0 ? (
                    <span className="text-[13px] text-muted">None</span>
                  ) : (
                    <ul className="space-y-2.5">
                      {items.map((x) => (
                        <li key={x.id} className="border-l-2 border-line-strong pl-2.5">
                          <p className="leading-5 text-ink">{x.title}</p>
                          <p className="mt-0.5 text-[13px] leading-5 text-muted">
                            {x.kind} · {x.windowLabel}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
              );
            })}
          </tr>

          {group("Who gets the question")}
          {(
            [
              ["Rates and fees", "ratesFees"],
              ["Offers and opt-ins", "offersOptIns"],
              ["Hotel facts", "propertyFacts"],
            ] as const
          ).map(([label, key]) => (
            <tr key={key}>
              <th scope="row" className={rowHead}>
                {label}
              </th>
              {rows.map((r) => (
                <td key={r.id} className={cn(cell, r.operatingModel === "franchised" ? "font-medium text-ink" : "text-ink-soft")}>
                  {r.routedOwners[key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function DataSourcesPage() {
  const persona = await currentPersona();
  const state = readState();
  const registry = effectiveRegistry(state);
  const breakdownMap = inventoryBreakdowns(registry, state.overrides);
  const breakdownsObj = Object.fromEntries(breakdownMap.entries());
  const portfolio = portfolioMatrix(registry);
  const today = demoToday(state);
  const freshness = freshnessReport(registry, today);

  const totalRecords = [...breakdownMap.values()].reduce((acc, b) => acc + b.totalRecords, 0);
  const approvedSources = registry.sources.filter((s) => s.status === "approved").length;
  const draftSources = registry.sources.filter((s) => s.status === "draft").length;
  const retiredSources = registry.sources.filter((s) => s.status === "retired").length;
  const legalRuleCount = registry.sources.filter((s) => s.claimType === "legal_rule").length;
  const attentionCount = freshness.attention.length;

  const slas = new Set(registry.owners.map((o) => o.slaHours));
  const sharedSla = slas.size === 1 ? registry.owners[0]?.slaHours : undefined;
  const levelCount = (level: string) => inventory.filter((e) => e.level === level).length;
  const inventoryNames = Object.fromEntries(inventory.map((e) => [e.id, e.name]));

  const toc = [
    { href: "#inventory-h", label: "Data sources", count: inventory.length },
    { href: "#freshness-h", label: "Freshness", count: attentionCount },
    { href: "#authority-h", label: "Authority map", count: AUTHORITY_MAP.length },
    { href: "#simulator-h", label: "Routing explorer" },
    { href: "#portfolio-h", label: "Hotels", count: registry.properties.length },
    { href: "#ownership-h", label: "Owners", count: registry.owners.length },
  ];

  const stats = [
    { value: inventory.length, label: "data sources", note: `${levelCount("enterprise")} enterprise · ${levelCount("property")} property · ${levelCount("governance")} governance` },
    { value: totalRecords, label: "records", note: "each traced to one source" },
    { value: approvedSources, label: "approved for use", note: `of ${registry.sources.length}; ${draftSources} draft, ${retiredSources} retired` },
    { value: attentionCount, label: "need attention", note: "lapsed, expiring in 30 days or draft", href: "#freshness-h" },
    { value: registry.owners.length, label: "owner roles", note: "every question has a named owner" },
  ];

  return (
    <>
      <PageHeader
        title="What ClaimCheck needs to know, and why each source matters"
        description={
          <>
            <p>
              When a source is missing or out of date, a language model fills the gap by inventing a price, a perk or a link. Every record ClaimCheck checks against traces
              back to one of these sources, each with a named owner, a refresh cadence and the production system it would come from.
            </p>
            <p className="mt-3 text-[0.8125rem] leading-6 text-muted">All values are sample data modeled on public information. Legal rules cite the real regulations. Role names only.</p>
          </>
        }
        actions={
          <div className="no-print flex flex-wrap gap-2">
            <SmePackDrawerButton markdown={smePackMarkdown(today, registry)} />
            <a className={buttonClass("secondary", "sm")} href="/api/sme-pack?format=md" download>
              Download pack (Markdown)
            </a>
            <a className={buttonClass("secondary", "sm")} href="/api/sme-pack?format=csv" download>
              Inventory (CSV)
            </a>
          </div>
        }
      />

      <div className="mb-14">
      <div className="max-w-[70ch]">
        <p className="font-heading text-lg leading-7 text-ink">What this means for a pilot</p>
        <p className="mt-2 text-base leading-7 text-ink-soft">
          A production pilot would connect ClaimCheck to existing systems of record for rates, fee disclosures, hotel facts, and legal guidance. The proposed control matrix maps questions to responsible teams and refresh targets. A sensible first scope is high-frequency claims such as rates, fees, and standard perks, with a small group of data owners.
        </p>
      </div>

      <FigureRow cols={5} className="mt-8">
        {stats.map((s) => (
          <Figure key={s.label} label={s.label} value={s.value} note={s.note}>
            {s.href && (
              <dd className="no-print mt-1.5 text-[0.8125rem]">
                <a href={s.href} className="font-medium text-accent hover:underline">
                  See the list
                </a>
              </dd>
            )}
          </Figure>
        ))}
      </FigureRow>
      </div>

      <div className="grid gap-12 lg:grid-cols-[11rem_1fr]">
        <PageToc items={toc} />

        <div className="min-w-0 space-y-16">
          <Section
            id="inventory-h"
            title="Data sources"
            meta={`${inventory.length} sources · ${totalRecords} records`}
            intro="Each row says what goes wrong without the source and who owns it. Open a row for the production system, refresh cadence and every record ClaimCheck checks against. Search reaches inside the records too, so you can type a hotel, an offer or a regulation."
          >
            <InventoryExplorer entries={inventory} breakdowns={breakdownsObj} />
          </Section>

          <Section
            id="freshness-h"
            title="Freshness and coverage"
            intro="A source only counts if it is valid on the dates in the email. Move the date forward to see which records lapse, which drafts start to block emails, and which hotel-months have no approved rate yet. Approving a draft in the owner inbox updates this view."
          >
            <FreshnessPanel today={today} sources={registry.sources} properties={registry.properties} owners={registry.owners} inventoryNames={inventoryNames} persona={persona} />
          </Section>

          <Section
            id="authority-h"
            title="Content authority map"
            meta={`Legal first, then ${AUTHORITY_MAP.length - 1} independent categories`}
            intro="Which source has the final word for each kind of content. The region's legal rules are checked first on every claim, and a legal result overrides everything else. Beyond that there is no ranking: each claim belongs to exactly one category, and only that category's sources decide it."
          >
            <details className={cn(card, "group")}>
              <summary className={summaryCls}>
                <span className={summaryTitle}>
                  Content authority table
                  <span className={summaryNote}>
                    Priority order, category mapping, production analog, and fallback behavior for all {AUTHORITY_MAP.length} content categories.
                  </span>
                </span>
                <span aria-hidden className={chevron}>
                  ▾
                </span>
              </summary>
              <div className="border-t border-line-strong p-5">
                <AuthorityMapTable linkToInventory />
              </div>
            </details>

            <details id="legal-rules" className={cn(card, "group mt-5 scroll-mt-24")}>
              <summary className={summaryCls}>
                <span className={summaryTitle}>
                  US and EU legal rule sets
                  <span className={summaryNote}>
                    {legalRuleCount} rules. The same &ldquo;Best Rate Guarantee&rdquo; passes in the US and goes to Legal in the EU.
                  </span>
                </span>
                <span aria-hidden className={chevron}>
                  ▾
                </span>
              </summary>
              <div className="border-t border-line-strong p-5">
                <RegionalRuleSets />
              </div>
            </details>
          </Section>

          <Section
            id="simulator-h"
            title="Routing explorer"
            intro="Follow one claim from the rule that decides it, to the data it is checked against, to the result and the person who gets the question."
          >
            <GovernanceSimulator properties={registry.properties} />
          </Section>

          <Section
            id="portfolio-h"
            title="Hotels in the sample"
            meta={`${registry.properties.length} hotels`}
            intro="The same claim can pass at one hotel and be flagged at another. Each hotel has its own operating model, fees, approved rates, campaign decisions and exceptions. At franchised hotels, questions go to the owner's staff (shown in bold)."
          >
            <details className={cn(card, "group")}>
              <summary className={summaryCls}>
                <span className={summaryTitle}>
                  Explore hotel-by-hotel comparison table
                  <span className={summaryNote}>
                    Detailed matrix comparing fees, rates, packages, amenities, opt-ins, exceptions, and routing across all {registry.properties.length} hotels.
                  </span>
                </span>
                <span aria-hidden className={chevron}>
                  ▾
                </span>
              </summary>
              <div className="border-t border-line-strong">
                <HotelComparison rows={portfolio} />
              </div>
            </details>
          </Section>

          <Section
            id="ownership-h"
            title="Who answers each question"
            intro="Every CLARIFY and ESCALATE goes to exactly one owner, chosen by the content type and by whether the hotel is Marriott-managed or franchised. Bold marks where a franchised hotel routes to someone different."
          >
            <details className={cn(card, "group")}>
              <summary className={summaryCls}>
                <span className={summaryTitle}>
                  Owner routing by operating model
                  <span className={summaryNote}>
                    Routing matrix showing default vs. franchised property owners for each claim type.
                  </span>
                </span>
                <span aria-hidden className={chevron}>
                  ▾
                </span>
              </summary>
              <div className="border-t border-line-strong p-5">
                <OwnerRoutingTable />
              </div>
            </details>

            <details className={cn(card, "group mt-5")}>
              <summary className={summaryCls}>
                <span className={summaryTitle}>
                  Owner contacts
                  <span className={summaryNote}>
                    {registry.owners.length} roles
                    {sharedSla !== undefined && <>. Each responds within {sharedSla} business hours, then it escalates</>}. Sample helplines and FAQ links.
                  </span>
                </span>
                <span aria-hidden className={chevron}>
                  ▾
                </span>
              </summary>
              <ul className="grid gap-4 border-t border-line-strong p-5 md:grid-cols-2">
                {registry.owners.map((o) => {
                  const faq = registry.sources.find((s) => s.id === o.faqLinkId);
                  const scope = o.operatingModels.length === 0 ? "All hotels" : o.operatingModels.includes("franchised") ? "Franchised hotels" : "Managed hotels";
                  return (
                    <li key={o.id} className="rounded-lg bg-canvas px-4 py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-heading text-[0.9375rem] leading-6 text-ink">{o.role}</p>
                          <p className="text-[0.8125rem] leading-5 text-ink-soft">{o.team}</p>
                        </div>
                        <span className="shrink-0 font-label text-[0.8125rem] text-ink-soft">{scope}</span>
                      </div>
                      <dl className="mt-3 grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1.5 border-t border-line pt-3 text-[0.8125rem] leading-5 [&_dt]:font-label [&_dt]:text-ink-soft">
                        <dt>Owns</dt>
                        <dd className="text-ink">{o.owns.map((ct) => CLAIM_TYPE_LABEL[ct]).join(", ")}</dd>
                        {sharedSla === undefined && (
                          <>
                            <dt>Responds in</dt>
                            <dd className="text-ink">{o.slaHours} business hours</dd>
                          </>
                        )}
                        <dt>Escalates to</dt>
                        <dd className="text-ink">{o.escalatesTo}</dd>
                        <dt>Helpline</dt>
                        <dd className="text-ink tabular-nums">{o.helpline.replace(/\s*\(sample\)$/, "")}</dd>
                        <dt>FAQ</dt>
                        <dd className="break-all text-ink-soft">{faq?.claimType === "link" ? faq.value.url.replace(/^https?:\/\//, "") : "—"}</dd>
                      </dl>
                    </li>
                  );
                })}
              </ul>
            </details>
          </Section>
        </div>
      </div>
    </>
  );
}
