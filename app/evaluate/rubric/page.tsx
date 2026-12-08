import type { Metadata } from "next";
import { brands } from "@/data/brands";
import { PrintButton } from "@/components/print-button";
import { PageHeader } from "@/components/page-header";
import { TONE_CITATION, TONE_DIMENSIONS } from "@/lib/voice/tone";
import { VOICE_FLOOR } from "@/lib/voice/fidelity";

export const metadata: Metadata = { title: "Voice rubric" };

const DIMENSIONS = [
  ["Brand vocabulary", "Uses its own brand's vocabulary; never the other brand's exclusive terms."],
  ["Avoids off-brand phrases", "No banned phrases for this brand."],
  ["Sentence rhythm", "Average sentence length fits the brand (W short and punchy; Courtyard clear and complete)."],
  ["Exclamation density", "Energy through words, not punctuation; within the brand's limit."],
  ["Talks to the reader", "Second person (“you / your”) used naturally."],
  ["Register fits the brand", "W: nightlife, design, music, the scene. Courtyard: work, ease, practical comfort."],
];

export default function RubricPage() {
  return (
    <article className="mx-auto max-w-4xl space-y-12 print:max-w-none">
      <PageHeader
        rule={false}
        className="mb-0"
        title="Brand voice rubric — W Hotels vs. Courtyard"
        description={
          <>
            <p>
              The team&apos;s interpretation of public brand positioning (sample, not a Marriott brand standard). Score six mechanics and four tone dimensions 1–5. Required email elements remain a separate compliance gate.
            </p>
            <p className="mt-3 text-sm leading-6 text-ink-soft">In the tool, a draft gets the &ldquo;on brand&rdquo; label at a voice score of {VOICE_FLOOR.toFixed(1)}/5 or more, once facts and compliance pass. The floor is advisory and never blocks approval.</p>
            <p className="mt-2 text-sm leading-6 text-ink-soft">Tone scales: <a href={TONE_CITATION.url} className="text-accent underline underline-offset-2">{TONE_CITATION.title}</a>, {TONE_CITATION.author}, Nielsen Norman Group ({TONE_CITATION.date}).</p>
          </>
        }
        actions={<PrintButton />}
      />
      <div className="grid gap-8 divide-line border-y border-line-strong py-7 md:grid-cols-2 md:gap-0 md:divide-x print:grid-cols-2">
        {brands.map((b) => (
          <section key={b.id} className="break-inside-avoid text-sm leading-6 md:px-8 md:first:pl-0 md:last:pr-0">
            <h2 className="font-heading text-xl text-ink">{b.name}</h2>
            <p className="mt-1.5 text-ink-soft">{b.positioning}</p>
            <p className="font-label mt-4 text-[0.8125rem] text-ink">Voice</p>
            <p className="mt-0.5 text-ink-soft">{b.voiceDescriptors.join(" · ")}</p>
            <p className="font-label mt-4 text-[0.8125rem] text-ink">Do</p>
            <ul className="mt-0.5 list-disc pl-5 text-ink-soft marker:text-ink-soft">{b.voiceDo.map((d) => <li key={d}>{d}</li>)}</ul>
            <p className="font-label mt-4 text-[0.8125rem] text-ink">Don&apos;t</p>
            <ul className="mt-0.5 list-disc pl-5 text-ink-soft marker:text-ink-soft">{b.voiceDont.map((d) => <li key={d}>{d}</li>)}</ul>
            <p className="font-label mt-4 text-[0.8125rem] text-ink">Banned phrases</p>
            <p className="mt-0.5 text-ink-soft">{b.bannedPhrases.map((p) => `“${p}”`).join(", ")}</p>
            <p className="font-label mt-4 text-[0.8125rem] text-ink">Exclusive terms (never in the other brand&apos;s emails)</p>
            <p className="mt-0.5 text-ink-soft">{b.exclusiveTerms.join(", ")}</p>
            <p className="font-label mt-4 text-[0.8125rem] text-ink">Tone targets</p>
            <ul className="mt-0.5 text-ink-soft tabular-nums">{TONE_DIMENSIONS.map((d) => <li key={d.id}>{d.label}: {b.toneTargets[d.id].target}/5</li>)}</ul>
          </section>
        ))}
      </div>
      <section className="break-inside-avoid">
        <h2 className="mb-4 font-heading text-xl text-ink">Scoring sheet</h2>
        <div className="overflow-x-auto rounded-xl border border-line-strong" tabIndex={0} role="region" aria-label="Scoring sheet table"><table className="w-full min-w-[680px] border-collapse text-sm">
          <thead>
            <tr className="font-label border-b border-line-strong bg-canvas text-left text-xs text-ink-soft">
              <th className="py-2.5 pr-3 pl-4 font-medium">Dimension</th>
              <th className="py-2.5 pr-3 font-medium">Scoring guidance</th>
              {[1, 2, 3, 4, 5].map((n) => (
                <th key={n} className="w-10 py-2.5 text-center font-medium last:pr-2">
                  {n}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...DIMENSIONS, ...TONE_DIMENSIONS.map((d) => [d.label, `Position 1 = ${d.first}; position 5 = ${d.second}. Score by distance from the brand target.`])].map(([d, desc]) => (
              <tr key={d} className="border-t border-line first:border-t-0">
                <td className="py-3 pr-3 pl-4 align-top font-medium text-ink">{d}</td>
                <td className="py-3 pr-3 align-top leading-6 text-ink-soft">{desc}</td>
                {[1, 2, 3, 4, 5].map((n) => (
                  <td key={n} className="text-center last:pr-2">
                    <span className="inline-block size-4 rounded-sm border border-ink-soft" aria-hidden />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table></div>
        <p className="mt-5 text-sm leading-7 text-ink-soft">Email ID: ____________ Brand guessed: W / Courtyard Reviewer: ____________ Usefulness (1–5): ____</p>
      </section>
    </article>
  );
}
