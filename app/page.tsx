import { ButtonLink } from "@/components/ui/button";
import { ProofSheet } from "@/components/overview/proof-sheet";
import { buildSampleProof } from "@/components/overview/sample-proof";

export const dynamic = "force-dynamic";

// The sample registry and scripted scenarios are static; the demo clock affects neither this check nor its windows.
const sampleProof = buildSampleProof();

/**
 * The landing page is the hand-off from the deck to the live demo, so it holds only the claim and one checked email.
 * The problem framing, review flow, verdict key, registry counts and evaluation scorecard are on the slides; the
 * evidence pages stay reachable under More.
 */
export default function OverviewPage() {
  return (
    <div>
      {/* The hero sits in the page band: the checked email lies on the tint as a sheet of paper, its notes in the margin. */}
      <section className="page-band grid items-start gap-x-10 gap-y-10 pb-10! sm:pb-14! lg:grid-cols-12">
        <div className="lg:col-span-5">
          <h1 className="font-display text-[2rem] leading-[1.1] text-ink sm:text-[2.375rem]">
            Making AI sound like the brand is easy. Proving every claim is current, approved and in scope is the hard part.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-ink-soft">
            ClaimCheck checks every price, fee, offer, loyalty perk and hotel fact in a promo email against an authority registry — for <strong>this hotel</strong>, <strong>this region</strong>, and the{" "}
            <strong>send, booking and stay dates</strong>.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <ButtonLink href="/review">Start a review</ButtonLink>
          </div>
          <p className="mt-6 max-w-[70ch] border-t border-line-strong pt-4 text-[0.8125rem] leading-5 text-ink-soft">
            Scope: promotional emails · W Hotels and Courtyard by Marriott · one test city (fictional “Riverton”: a managed W, a franchised and a managed Courtyard) plus one EU
            sample hotel for EU rules · public and sample data only.
          </p>
        </div>
        {sampleProof && <div className="min-w-0 lg:col-span-7"><ProofSheet proof={sampleProof} /></div>}
      </section>
    </div>
  );
}
