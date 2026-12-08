import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { BrandChip } from "@/components/badges";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { brands } from "@/data/brands";
import { enterprise } from "@/data/brand-packs/enterprise";
import { pastEmails } from "@/data/past-emails";
import { VOICE_FLOOR } from "@/lib/voice/fidelity";
import separation from "@/eval-results/voice-separation.json";
import { TONE_CITATION, TONE_DIMENSIONS } from "@/lib/voice/tone";
import { VoiceProfileForm } from "@/components/brand/voice-profile-form";
import type { BrandZones } from "@/lib/domain/schemas";

export const metadata: Metadata = { title: "Brand voice & fidelity" };

/** Development drafts for the floor sweep: the demo group and the development corpus sets, pooled. */
const DEV_GROUPS = [separation.groups.demo, separation.groups.development];
const DEV_N = DEV_GROUPS.reduce((n, g) => n + g.total.n, 0);
const DEV_SWEEP = separation.groups.development.sweep.map(({ floor }) => ({
  floor,
  ownPass: DEV_GROUPS.reduce((n, g) => n + (g.sweep.find((r) => r.floor === floor)?.ownPass ?? 0), 0),
  otherPass: DEV_GROUPS.reduce((n, g) => n + (g.sweep.find((r) => r.floor === floor)?.otherPass ?? 0), 0),
}));
const BLIND_AT_FLOOR = separation.groups.blind.sweep.find((r) => r.floor === VOICE_FLOOR);
const ofN = (k: number, n: number) => `${k} of ${n} (${n ? Math.round((k / n) * 100) : 0}%)`;

const DEFINITIONS = [
  {
    term: "Claim",
    body: "Any price, fee, offer, loyalty perk, hotel fact or link in the email. Every claim needs an approved source that applies to this hotel and region and is valid on the send, booking and stay dates.",
  },
  {
    term: "Brand voice",
    body: "The brand's consistent personality in writing — tone, vocabulary, rhythm, topics, and what it never says — captured as a voice profile per brand.",
  },
  {
    term: "Brand fidelity",
    body: "Factual fidelity (a gate) + voice fidelity (a score) + compliance (a gate). An email with an unverified claim or a compliance issue can't be “on brand”, however it sounds.",
  },
];

/** Display labels for each creative-latitude zone; a new zone key fails typecheck until it gets a label here. */
const ZONE_LABEL: Record<keyof BrandZones, string> = {
  prices: "Prices",
  fees: "Fees",
  offerTerms: "Offer terms",
  footer: "Footer",
  offerFraming: "Offer framing",
  cta: "Call to action (CTA)",
  subjectLine: "Subject line",
  imagery: "Imagery",
};

/** Joins rule strings with "; " after stripping each one's trailing period, so punctuation is never doubled. */
const joinRules = (items: readonly string[]) => items.map((item) => item.trim().replace(/[.;,\s]+$/, "")).join("; ");

export default function BrandPage() {
  return (
    <>
      <PageHeader
        rule={false}
        title="Sounding like the brand is not the same as being on brand"
        description="Three definitions the whole tool is built on and the two voice profiles. The profiles, tone targets and brand rules on this page are the team's interpretation of public positioning, not a Marriott standard."
      />

      <section aria-labelledby="defs-h">
        <h2 id="defs-h" className="sr-only">
          Definitions
        </h2>
        <div className="grid gap-6 border-y border-line-strong py-6 md:grid-cols-3 md:gap-0 md:divide-x md:divide-line md:[&>*]:px-6 md:[&>*:first-child]:pl-0 md:[&>*:last-child]:pr-0">
          {DEFINITIONS.map((d) => (
            <div key={d.term} className="min-w-0">
              <h3 className="font-heading text-lg text-ink">{d.term}</h3>
              <p className="mt-2 text-[0.9375rem] leading-7 text-ink-soft">{d.body}</p>
            </div>
          ))}
        </div>
        <div className="grid items-stretch gap-2 pt-6 text-sm md:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] md:gap-x-4">
          {[
            ["Factual fidelity", "Gate", "Every claim PASSes against an approved, current, in-scope source."],
            ["+", "", ""],
            ["Voice fidelity", "Score 1–5", "Six rule-based mechanics checks plus up to four tone scales, against the brand's profile. In sample-data mode a tone scale is scored only when the rules find cue words for it; with a model configured, all four are assessed. Required elements are checked by the compliance gate."],
            ["+", "", ""],
            ["Compliance", "Gate", "No legal-rule, fee-disclosure, other-brand naming or unapproved-link issue."],
            ["=", "", ""],
            ["On brand", "", `Both gates pass and the voice score is at least ${VOICE_FLOOR.toFixed(1)}/5 (team policy, advisory).`],
          ].map(([t, k, b], i) =>
            k || b ? (
              <div key={i} className="min-w-0 py-1">
                <p className="font-heading text-base text-ink">
                  {t} {k && <Badge className="ml-1 align-[0.125rem]">{k}</Badge>}
                </p>
                <p className="mt-1 text-sm leading-6 text-ink-soft">{b}</p>
              </div>
            ) : (
              <div key={i} aria-hidden className="flex items-center justify-center font-heading text-xl text-ink-soft">
                {t}
              </div>
            ),
          )}
        </div>
      </section>

      <section aria-labelledby="enterprise-h" className="mt-14 border-t border-line-strong pt-8">
        <h2 id="enterprise-h" className="font-heading text-xl text-ink">Enterprise layer and brand additions</h2>
        <p className="mt-3 max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">Brand packs add rules; they cannot remove the enterprise layer. Property exceptions remain in the source registry.</p>
        <div className="mt-6 max-w-3xl">
          <Card>
            <CardHeader><h3 className="font-heading text-base text-ink">Shared enterprise guidance</h3></CardHeader>
            <CardBody>
            <dl className="space-y-3 text-sm leading-6 text-ink [&_dt]:font-label [&_dt]:text-[0.8125rem] [&_dt]:font-medium [&_dt]:text-ink-soft">
              <div><dt>Do</dt><dd>{joinRules(enterprise.voiceDo)}</dd></div>
              <div><dt>Do not</dt><dd>{joinRules(enterprise.voiceDont)}</dd></div>
              <div><dt>Banned phrases</dt><dd>{joinRules(enterprise.bannedPhrases)}</dd></div>
              <div><dt>IP rules</dt><dd>{joinRules(enterprise.ipRules)}</dd></div>
              <div><dt>Required elements</dt><dd>{joinRules(enterprise.requiredElements.map((item) => item.label))}</dd></div>
              <div><dt>Retired names</dt><dd>{enterprise.retiredNames.map((item) => `${item.term} → ${item.replacement}`).join("; ")} (verified against {enterprise.retiredNamesSourceId})</dd></div>
            </dl>
            </CardBody>
          </Card>
        </div>
        <h3 className="mt-10 font-heading text-base text-ink">Creative latitude by email element</h3>
        <div className="mt-3 overflow-x-auto rounded-xl border border-line-strong bg-paper" tabIndex={0} role="region" aria-label="Creative latitude by email element table">
          <table className="w-full text-left text-sm"><thead><tr className="border-b border-line-strong bg-canvas font-label text-xs text-ink-soft"><th className="px-4 py-2.5 font-medium">Element</th><th className="px-4 py-2.5 font-medium">Enterprise zone</th>{brands.map((brand) => <th key={brand.id} className="px-4 py-2.5 font-medium">{brand.name}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">{(Object.entries(enterprise.zones) as Array<[keyof BrandZones, string]>).map(([element, zone]) => <tr key={element}><th className="px-4 py-3 font-medium text-ink">{ZONE_LABEL[element]}</th><td className="px-4 py-3 capitalize text-ink-soft">{zone}</td>{brands.map((brand) => <td key={brand.id} className="px-4 py-3 capitalize text-ink-soft">{brand.zones[element]}</td>)}</tr>)}</tbody>
          </table>
        </div>
        <p className="mt-3 text-[0.8125rem] leading-6 text-muted">Locked: source values or approved copy. Guided: brand copy templates. Free: subject wording and imagery, with factual claims still sourced. Brands may tighten a zone.</p>
      </section>

      <section aria-labelledby="rubric-layers-h" className="mt-14 border-t border-line-strong pt-8">
        <h2 id="rubric-layers-h" className="font-heading text-xl text-ink">Two layers of the voice rubric</h2>
        <p className="mt-3 max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">Mechanics checks brand vocabulary, banned phrases, sentence rhythm, exclamation density, second-person address and register with deterministic rules. Tone locates the copy on four five-point scales. In sample-data mode, a tone position is a lexical estimate from cue words; a scale with no cue words is shown as not assessed and left out of the score, so the score is the mean of the six mechanics checks and the tone scales that were assessed. With a configured LLM, all four scales are model assessments. Every row shows evidence and coaching. The voice score never changes a claim verdict.</p>
        <p className="mt-3 max-w-[70ch] text-sm leading-6 text-ink-soft">Tone framework: <a className="text-accent underline" href={TONE_CITATION.url}>{TONE_CITATION.title}</a>, {TONE_CITATION.author}, Nielsen Norman Group ({TONE_CITATION.date}). Both brands&apos; dimensions on one page: <Link className="text-accent underline" href="/evaluate/rubric">printable voice rubric</Link>.</p>
      </section>

      <section id="voice-floor" aria-labelledby="voice-floor-h" className="mt-14 border-t border-line-strong pt-8">
        <h2 id="voice-floor-h" className="font-heading text-xl text-ink">How the voice floor was set</h2>
        <p className="mt-3 max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">The floor is {VOICE_FLOOR.toFixed(1)}/5. It decides only whether a draft gets the &ldquo;on brand&rdquo; label. It is advisory and never blocks approval; the factual and compliance gates do. To choose it, every development draft was scored twice: on its own brand&apos;s profile, and on the other brand&apos;s profile (the highest score on any other registered brand). A useful floor is one most drafts reach on their own profile and few reach on the other.</p>
        <div className="mt-6 overflow-x-auto rounded-xl border border-line-strong bg-paper" tabIndex={0} role="region" aria-label="Voice floor sweep table">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b border-line-strong bg-canvas font-label text-xs text-ink-soft"><th className="px-4 py-2.5 align-bottom font-medium">Floor</th><th className="px-4 py-2.5 text-right align-bottom font-medium">Drafts that reach it on their own brand&apos;s profile</th><th className="px-4 py-2.5 text-right align-bottom font-medium">Drafts that reach it on the other brand&apos;s profile</th></tr></thead>
            <tbody className="divide-y divide-line">{DEV_SWEEP.map((row) => (
              <tr key={row.floor}>
                <th className="px-4 py-3 font-medium whitespace-nowrap text-ink tabular-nums">{row.floor.toFixed(1)}{row.floor === VOICE_FLOOR && <span className="ml-2 font-label text-xs font-normal text-ink-soft">current floor</span>}</th>
                <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums text-ink-soft">{ofN(row.ownPass, DEV_N)}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums text-ink-soft">{ofN(row.otherPass, DEV_N)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <p className="mt-3 text-[0.8125rem] leading-6 text-muted">{DEV_N} development drafts: the demo scenarios, their template drafts, the approved past emails, the own-voice voice examples and every test corpus set except the blind one. Source: eval-results/voice-separation.json (npm run eval:voice-separation).</p>
        {BLIND_AT_FLOOR && <p className="mt-6 max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">Blind set (Holdout R), scored once and reported as it came out: at {VOICE_FLOOR.toFixed(1)}, {ofN(BLIND_AT_FLOOR.ownPass, separation.groups.blind.total.n)} drafts reach the floor on their own brand&apos;s profile and {ofN(BLIND_AT_FLOOR.otherPass, separation.groups.blind.total.n)} on the other brand&apos;s profile.</p>}
        <p className="mt-3 max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">Limits: these scores come from the rule-based scorer. The corpus emails were written to test claim checking, not voice. No human voice ratings were collected, because a human study was out of scope for this project (eval-results/voice-calibration.json records no human scores), so the scorer has not been checked against people. The floor is a working value for this proof of concept, to be confirmed with the sponsor.</p>
        <p className="mt-3 max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">Earlier builds used 3.0. Every draft reached it, including drafts scored against the wrong brand.</p>
      </section>

      <section aria-labelledby="profiles-h" className="mt-14 border-t border-line-strong pt-8">
        <h2 id="profiles-h" className="font-heading text-xl text-ink">
          Voice profiles, side by side
        </h2>
        <p className="mt-3 mb-6 max-w-[70ch] text-[0.9375rem] leading-7 text-ink-soft">W is bold, playful, nightlife/design-led and punchy; Courtyard is practical, upbeat, efficient and plain-spoken. To see the two voices on the same message, with the facts held fixed, open <Link className="text-accent underline" href="/voice">Same facts, different voice</Link>.</p>
        <div className="grid gap-6 lg:grid-cols-2 lg:gap-y-0">
          {brands.map((b) => {
            const example = pastEmails.find((e) => e.brandId === b.id);
            return (
              <Card key={b.id} className="lg:row-span-6 lg:mb-6 lg:grid lg:grid-rows-subgrid">
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <BrandChip brandId={b.id} />
                    <CardTitle>{b.name}</CardTitle>
                  </div>
                  <p className="mt-1.5 text-sm leading-6 text-ink-soft">{b.positioning}</p>
                </CardHeader>
                <CardBody className="contents text-sm">
                  <div className="flex flex-wrap content-start gap-1.5 px-5 pt-4 pb-3">
                    {b.voiceDescriptors.map((d) => (
                      <Badge key={d}>{d}</Badge>
                    ))}
                  </div>
                  <div className="grid content-start gap-4 px-5 py-3 text-sm leading-6 sm:grid-cols-2">
                    <div>
                      <p className="font-label text-[0.8125rem] font-medium text-pass">Do</p>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-ink-soft">
                        {b.voiceDo.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="font-label text-[0.8125rem] font-medium text-escalate">Never</p>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-ink-soft">
                        {b.voiceDont.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <dl className="mx-5 grid content-start gap-x-4 gap-y-2 border-t border-line py-4 text-sm leading-6 sm:grid-cols-[8.5rem_1fr]">
                    <dt className="font-label text-[0.8125rem] text-ink-soft">Banned phrases</dt>
                    <dd className="text-ink">{b.bannedPhrases.join(", ")}</dd>
                    <dt className="font-label text-[0.8125rem] text-ink-soft">Signature terms</dt>
                    <dd className="text-ink">{b.exclusiveTerms.join(", ")} — flagged if they appear in another brand&apos;s email</dd>
                    <dt className="font-label text-[0.8125rem] text-ink-soft">Rhythm</dt>
                    <dd className="text-ink">
                      ≤ {b.style.maxAvgSentenceWords} words per sentence on average · ≤ {b.style.maxExclamationsPer100Words} exclamations per 100 words
                      {b.style.secondPersonExpected ? " · talks to “you”" : ""}
                    </dd>
                  </dl>
                  <div className="mx-5 border-t border-line py-4">
                    <h3 className="font-heading text-base text-ink">Tone targets</h3>
                    <ul className="mt-2 space-y-3 text-sm leading-6 text-ink-soft">
                      {TONE_DIMENSIONS.map((dim) => {
                        const setting = b.toneTargets[dim.id];
                        return <li key={dim.id}><strong className="font-semibold text-ink">{dim.label}: {setting.target}/5</strong> <span>({dim.first} → {dim.second})</span><br />{setting.rationale}</li>;
                      })}
                    </ul>
                  </div>
                  {example ? (
                    <figure className="border-t border-line bg-canvas px-5 py-5">
                      <figcaption className="font-label text-[0.8125rem] text-ink-soft">From the approved past emails library (voice example)</figcaption>
                      <div className="sheet mt-3 px-6 py-5">
                      <p className="font-heading text-lg text-ink">{example.subject}</p>
                      <p className="mt-2 text-[0.9375rem] leading-7 whitespace-pre-line text-ink">{example.body}</p>
                      </div>
                    </figure>
                  ) : <div aria-hidden />}
                </CardBody>
              </Card>
            );
          })}
        </div>
      </section>

      <VoiceProfileForm brands={brands.map((brand) => ({ id: brand.id, name: brand.name }))} />

    </>
  );
}
