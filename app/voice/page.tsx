import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { BrandChip } from "@/components/badges";
import { EmailPaper, HighlightLegend } from "@/components/voice/email-paper";
import {
  ChecksLine,
  claimsOpen,
  ClaimsValue,
  FactsTable,
  possessive,
  SameFactsValue,
  StripItem,
  VoiceDetail,
  VoiceValue,
} from "@/components/voice/result-strip";
import { Switcher } from "@/components/voice/switcher";
import { travelerProfiles } from "@/data/traveler-profiles";
import { placeExampleCampaigns, profileExampleCampaigns, voiceExamples } from "@/data/voice-examples";
import { getBrand, getProperty, staticRegistry } from "@/lib/domain/registry";
import { TravelerProfile, type OperatingModel } from "@/lib/domain/schemas";
import { generateDraft } from "@/lib/generate/template";
import { legalRuleSet } from "@/lib/verify/legal";
import { analyseAgainst, analyseDraft, claimSentence, sameFacts, type DraftAnalysis } from "@/lib/voice/compare";

export const metadata: Metadata = { title: "Same facts, different voice" };

const registry = staticRegistry;
const MODEL_LABEL: Record<OperatingModel, string> = { managed: "Managed", franchised: "Franchised" };

const sectionHeading = "font-heading text-xl text-ink";
const sectionIntro = "mt-3 max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft";

/** Every number on this page comes from here: the real checker and voice scorer, run on the static sample registry. */
function buildBrandPairs() {
  return voiceExamples.map((ex) => {
    const property = getProperty(ex.campaign.propertyId, registry);
    const brand = getBrand(ex.campaign.brandId, registry);
    const voiceOf = getBrand(ex.otherVoice.voiceOf, registry);
    const own = analyseDraft(ex.ownVoice, ex.campaign, registry);
    const other = analyseDraft(ex.otherVoice, ex.campaign, registry);
    return { id: ex.id, property, brand, voiceOf, own, other, facts: sameFacts(own.factKeys, other.factKeys) };
  });
}

function buildProfilePairs() {
  return profileExampleCampaigns.map((campaign) => {
    const brand = getBrand(campaign.brandId, registry);
    const property = getProperty(campaign.propertyId, registry);
    const standard = analyseDraft(generateDraft(campaign, { registry }).draft, campaign, registry);
    const profiles = TravelerProfile.options
      .filter((p) => brand.copy.profiles?.[p])
      .map((p) => {
        const a = analyseAgainst(generateDraft({ ...campaign, travelerProfile: p }, { registry }).draft, standard.draft, campaign, registry);
        const changedWords = (["subject", "preheader", "body"] as const)
          .flatMap((part) => a.parts[part])
          .filter((s) => s.kind === "text" && s.changed)
          .reduce((n, s) => n + (s.text.match(/\S+/g)?.length ?? 0), 0);
        return { id: p, label: travelerProfiles[p].label, analysis: a, facts: sameFacts(standard.factKeys, a.factKeys), changedWords };
      });
    return { key: `${campaign.propertyId}-${campaign.offerIntent}`, brand, property, standard, profiles };
  });
}

function buildPlaces() {
  return placeExampleCampaigns.map((campaign) => {
    const property = getProperty(campaign.propertyId, registry);
    const a = analyseDraft(generateDraft(campaign, { registry }).draft, campaign, registry);
    const rules = legalRuleSet(campaign.region, campaign, registry);
    return { key: campaign.propertyId, campaign, property, a, rules };
  });
}

function ClaimsStrip({ a }: { a: DraftAnalysis }) {
  return (
    <StripItem label="Claims" value={<ClaimsValue a={a} />}>
      <ChecksLine a={a} />
      {claimsOpen(a)}
    </StripItem>
  );
}

/**
 * The page's inputs are all static: the built-in registry (never the runtime overrides), the brand packs, and example
 * campaigns with fixed send dates (no demo clock, no environment). So the analyses are computed once per server process
 * and reused on every request instead of re-running the checker for each one (about 95 ms per load).
 */
let voiceData: { pairs: ReturnType<typeof buildBrandPairs>; profilePairs: ReturnType<typeof buildProfilePairs>; places: ReturnType<typeof buildPlaces> } | undefined;

function getVoiceData() {
  voiceData ??= { pairs: buildBrandPairs(), profilePairs: buildProfilePairs(), places: buildPlaces() };
  return voiceData;
}

export default function VoicePage() {
  const { pairs, profilePairs, places } = getVoiceData();

  const brandColumns = (swapped: boolean) => (
    <div className="mt-6 grid gap-x-8 gap-y-12 lg:grid-cols-2 lg:grid-rows-[auto_auto_auto_auto]">
      {pairs.map((p) => {
        const a = swapped ? p.other : p.own;
        const voiceName = swapped ? p.voiceOf.shortName : p.brand.shortName;
        return (
          <div key={p.id} className="grid min-w-0 content-start gap-4 lg:row-span-4 lg:grid-rows-subgrid">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <BrandChip brandId={p.brand.id} />
                <h3 className="font-heading text-lg text-ink">{p.property.name}</h3>
              </div>
              <p className="mt-1 text-sm leading-6 font-medium text-ink-soft" data-voice-label>
                {swapped
                  ? `${possessive(p.property.name)} facts, written in ${possessive(voiceName)} voice`
                  : `${possessive(p.property.name)} facts, in ${possessive(voiceName)} own voice`}
              </p>
            </div>
            <EmailPaper
              analysis={a}
              sender={p.property.name}
              label={<span className={swapped ? "text-ink" : undefined}>{swapped ? `Voice: ${voiceName} (swapped)` : `Voice: ${voiceName}`}</span>}
            />
            <dl aria-label={`Check results for ${p.property.name}`} className="grid content-start">
              <ClaimsStrip a={a} />
              <StripItem label="Same facts" value={<SameFactsValue cmp={p.facts} other={swapped ? `the ${p.brand.shortName}-voice version` : `the ${p.voiceOf.shortName}-voice version`} />}>
                {a.claimCount > a.facts.length && (
                  <p>
                    {a.claimCount} claims state {a.facts.length} facts: {a.claimCount - a.facts.length} repeat a fact already stated.
                  </p>
                )}
              </StripItem>
              <StripItem label="Voice" value={<VoiceValue a={a} />} className="border-b">
                <VoiceDetail a={a} showReasons={!a.voice.aboveFloor} />
              </StripItem>
            </dl>
            <details className="group min-w-0 border-b border-line pb-3">
              <summary className="flex min-h-10 cursor-pointer items-center rounded-sm text-sm font-semibold text-accent hover:underline">
                See the {a.facts.length} locked facts and their sources
              </summary>
              <p className="mt-2 text-sm leading-6 text-ink-soft">This list is the same for both versions of {possessive(p.property.name)} email: the wording changed, these did not.</p>
              <FactsTable a={a} caption={`Locked facts in ${possessive(p.property.name)} email`} />
            </details>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-14">
      <PageHeader
        title="The voice can change. The facts cannot."
        description="Wording and tone change with the brand and the reader; prices, fees, offers, perks, dates, links and required disclosures do not. Every email on this page was run through the checker when the page loaded, against the sample registry."
      />

      {/* 1 · Two brands, one message */}
      <section aria-labelledby="brands-h">
        <h2 id="brands-h" className={sectionHeading}>
          Two brands, one message
        </h2>
        <p className={sectionIntro}>
          The same November offer for Marriott Bonvoy members at two hotels. Swap the voices and each hotel keeps its own prices, dates, perks and links; only
          the words around them change, and the voice score follows the words.
        </p>
        <Switcher
          className="mt-6"
          legend="Show each email"
          options={[
            { id: "own", label: "Each in its own voice" },
            { id: "swapped", label: "Voices swapped" },
          ]}
          header={<HighlightLegend />}
          panels={[brandColumns(false), brandColumns(true)]}
        />
        <p className="mt-6 max-w-[70ch] text-sm leading-6 text-muted">
          These four emails were written by the team as sample data and are checked live when this page loads; the claim counts and scores are not typed in.
        </p>
      </section>

      {/* 2 · One hotel, different readers */}
      <section aria-labelledby="readers-h" className="border-t border-line-strong pt-8">
        <h2 id="readers-h" className={sectionHeading}>
          One hotel, different readers
        </h2>
        <p className={sectionIntro}>
          The drafter writes the same campaign for a business traveler or a leisure traveler. The opener, subject and emphasis change; every claim stays the
          same.
        </p>
        <div className="mt-5">
          <HighlightLegend changed />
        </div>
        <div className="mt-8 space-y-14">
          {profilePairs.map((pp) => (
            <Switcher
              key={pp.key}
              legend={`Reader for ${pp.property.name}`}
              options={pp.profiles.map((p) => ({ id: p.id, label: p.label }))}
              header={
                <div className="flex flex-wrap items-center gap-2">
                  <BrandChip brandId={pp.brand.id} />
                  <h3 className="font-heading text-lg text-ink">{pp.property.name}</h3>
                </div>
              }
              panels={pp.profiles.map((p) => (
                <div key={p.id} className="mt-5">
                  <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
                    <div className="min-w-0">
                      <p className="mb-2 font-label text-sm text-ink-soft">Standard wording</p>
                      <EmailPaper analysis={pp.standard} sender={pp.property.name} />
                    </div>
                    <div className="min-w-0" data-profile-draft={p.id}>
                      <p className="mb-2 font-label text-sm text-ink">Written for: {p.label}</p>
                      <EmailPaper analysis={p.analysis} sender={pp.property.name} label={<span>{p.label}</span>} />
                    </div>
                  </div>
                  <dl aria-label={`Comparison for ${pp.property.name}, ${p.label}`} className="mt-6 grid divide-y divide-line border-y border-line-strong sm:grid-cols-3 sm:divide-x sm:divide-y-0 [&>div]:border-t-0 sm:[&>div]:px-6 sm:[&>div:first-child]:pl-0 sm:[&>div:last-child]:pr-0">
                    <StripItem
                      label="Claims"
                      value={
                        p.facts.identical && p.analysis.claimCount === pp.standard.claimCount ? (
                          <>
                            Claims identical: {p.analysis.claimCount} of {pp.standard.claimCount}
                          </>
                        ) : (
                          <SameFactsValue cmp={p.facts} other="the standard draft" />
                        )
                      }
                    >
                      <p>
                        {p.analysis.passCount === p.analysis.claimCount && pp.standard.passCount === pp.standard.claimCount ? (
                          "All pass in both drafts"
                        ) : (
                          <span className="text-escalate">
                            Standard {pp.standard.passCount} of {pp.standard.claimCount} pass; {p.label.toLowerCase()} {p.analysis.passCount} of {p.analysis.claimCount}
                          </span>
                        )}
                      </p>
                    </StripItem>
                    <StripItem label="Wording" value={<>{p.changedWords} words changed</>}>
                      <p>Marked with a dotted rule in the right-hand draft</p>
                    </StripItem>
                    <StripItem
                      label={`Voice on ${possessive(pp.brand.shortName)} profile`}
                      value={
                        <>
                          {pp.standard.voice.overall.toFixed(1)} → {p.analysis.voice.overall.toFixed(1)} / 5
                        </>
                      }
                    >
                      <p>
                        Standard {pp.standard.voice.aboveFloor ? "at or above" : "below"} the floor; {p.label.toLowerCase()}{" "}
                        {p.analysis.voice.aboveFloor ? "at or above" : "below"} the floor
                      </p>
                    </StripItem>
                  </dl>
                </div>
              ))}
            />
          ))}
        </div>
        <p className="mt-8 max-w-[70ch] text-sm leading-6 text-muted">
          These drafts are written by the template drafter when the page loads. In{" "}
          <Link className="text-accent underline" href="/review">
            Review
          </Link>
          , Step 1 has a Traveler profile field that gives the same wording.
        </p>
      </section>

      {/* 3 · One brand, three hotels, two regions */}
      <section aria-labelledby="places-h" className="border-t border-line-strong pt-8">
        <h2 id="places-h" className={sectionHeading}>
          One brand, three hotels, two regions
        </h2>
        <p className={sectionIntro}>
          The same brand drafted in its standard wording at three hotels. The sentences follow one pattern; the numbers in them come from each hotel&apos;s own
          records, and the rules from each region&apos;s rule set.
        </p>
        <div className="mt-6 overflow-x-auto rounded-xl border border-line-strong bg-paper" tabIndex={0} role="region" aria-label="One brand at three hotels: drafted facts and rules">
          <table className="w-full min-w-[68rem] text-left text-sm leading-6">
            <caption className="sr-only">Rate, fee and offer sentences as drafted at each hotel, with the region&apos;s legal rules and the check results</caption>
            <thead>
              <tr className="border-b border-line-strong bg-canvas font-label text-xs text-ink-soft">
                {["Hotel", "Region", "Operating model", "Rate, as drafted", "Fee, as drafted", "Offer, as drafted", "Legal rules in region", "Claims", "Voice"].map((h) => (
                  <th key={h} scope="col" className="px-4 py-2.5 align-bottom font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {places.map(({ key, campaign, property, a, rules }) => (
                <tr key={key} className="border-t border-line align-top first:border-t-0">
                  <th scope="row" className="min-w-40 px-4 py-3 font-medium text-ink">
                    <span className="mb-1 block">
                      <BrandChip brandId={campaign.brandId} short />
                    </span>
                    {property.name}
                  </th>
                  <td className="px-4 py-3 text-ink-soft">
                    {campaign.region}
                    <span className="block text-xs text-muted">{property.city}</span>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{MODEL_LABEL[property.operatingModel]}</td>
                  <td className="px-4 py-3 text-ink">{claimSentence(a, "rate") ?? <span className="text-muted">No rate stated</span>}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-ink">{claimSentence(a, "fee", true) ?? <span className="text-muted">No fee stated</span>}</td>
                  <td className="min-w-64 px-3 py-3 text-ink">{claimSentence(a, "offer") ?? <span className="text-muted">No offer stated</span>}</td>
                  <td className="px-4 py-3 text-ink-soft">
                    <details>
                      <summary className="cursor-pointer rounded-sm text-accent hover:underline">
                        {rules.length} {campaign.region} rule{rules.length === 1 ? "" : "s"}
                      </summary>
                      <ul className="mt-1.5 space-y-1 text-xs">
                        {rules.map((r) => (
                          <li key={r.id}>{r.title}</li>
                        ))}
                      </ul>
                    </details>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-ink">
                    <ClaimsValue a={a} />
                    <span className="block text-xs text-muted">
                      Email checks {a.emailChecks.filter((k) => k.status === "pass").length} of {a.emailChecks.length}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-ink">
                    {a.voice.overall.toFixed(1)} / 5
                    <span className="block text-xs text-muted">{a.voice.aboveFloor ? "at or above the floor" : "below the floor"}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 max-w-[70ch] text-sm leading-6 text-ink-soft">
          In this build the voice is set by the brand and the traveler profile. A different hotel or region changes which facts and rules apply, not the tone.
          Region-specific wording conventions, such as date formats and spelling, are not built.
        </p>
        <div className="mt-6 space-y-3">
          {places.map(({ key, property, a }) => (
            <details key={key} className="border-b border-line pb-3">
              <summary className="flex min-h-10 cursor-pointer items-center rounded-sm text-sm font-semibold text-accent hover:underline">Full email: {property.name}</summary>
              <div className="mt-3 mb-4 max-w-3xl">
                <EmailPaper analysis={a} sender={property.name} />
              </div>
            </details>
          ))}
        </div>
      </section>

      {/* 4 · What may change, and what may not */}
      <section aria-labelledby="rules-h" className="border-t border-line-strong pt-8">
        <h2 id="rules-h" className={sectionHeading}>
          What may change, and what may not
        </h2>
        <div className="mt-6 overflow-x-auto rounded-xl border border-line-strong bg-paper" tabIndex={0} role="region" aria-label="What may change, and what may not">
          <table className="w-full min-w-[48rem] text-left text-[0.9375rem] leading-6">
            <thead>
              <tr className="border-b border-line-strong bg-canvas font-label text-xs text-ink-soft">
                {["When you change…", "Wording and tone", "Facts", "Compliance"].map((h) => (
                  <th key={h} scope="col" className="px-4 py-2.5 align-bottom font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                ["Brand", "Changes to that brand’s voice profile", "Each hotel’s own approved records", "Same enterprise rules, plus the brand’s vocabulary rules"],
                ["Traveler profile", "Opener, subject and emphasis change", "Identical, tested for every demo campaign", "Identical"],
                ["Loyalty segment", "May address the tier", "Only perks the segment is eligible for", "Eligibility check applies"],
                ["Hotel", "Same brand voice", "That hotel’s rates, fees, offers and amenities", "Same rule set"],
                ["Region", "Same brand voice", "That hotel’s records", "That region’s legal rule set"],
              ].map(([what, ...cells]) => (
                <tr key={what} className="border-t border-line align-top first:border-t-0">
                  <th scope="row" className="px-4 py-3 font-heading text-base text-ink">
                    {what}
                  </th>
                  {cells.map((c, i) => (
                    <td key={i} className="px-4 py-3 text-ink-soft">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-6 text-sm leading-6 text-ink-soft">
          See{" "}
          <Link className="text-accent underline" href="/brand">
            Brand voice &amp; fidelity
          </Link>{" "}
          for the voice profiles and how the floor was set, or try a draft in{" "}
          <Link className="text-accent underline" href="/review">
            Review
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
