"use client";

import { useState, type FormEvent } from "react";
import { draftVoiceProfileAction } from "@/app/actions/voice-profile";
import type { VoiceProfileDraft } from "@/lib/llm/voice-profile";

export function VoiceProfileForm({ brands }: { brands: Array<{ id: string; name: string }> }) {
  const [open, setOpen] = useState(false);
  const [brandId, setBrandId] = useState(brands[0]?.id ?? "");
  const [sample, setSample] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<VoiceProfileDraft | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setDraft(null);
    try {
      const result = await draftVoiceProfileAction({ brandId, sample });
      if (result.ok) setDraft(result.value);
      else setError(result.error);
    } catch {
      setError("The profile could not be drafted. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="voice-proposal-h" className="mt-14 overflow-clip rounded-xl border border-line-strong bg-paper">
      <div className="border-b border-line-strong bg-canvas px-5 py-3.5"><h2 id="voice-proposal-h" className="font-heading text-lg text-ink">Voice profile proposal tool</h2>
      <p className="mt-1 max-w-[70ch] text-sm leading-6 text-ink-soft">Paste a past email or public brand copy to draft a sample-grounded profile for Brand Standards review. Nothing is saved or applied from this page. The sample is sent to the configured LLM.</p></div><div className="px-5 py-4">
      <button type="button" aria-expanded={open} aria-controls="voice-proposal-form" onClick={() => setOpen((value) => !value)} className="min-h-10 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        Draft a profile from samples
      </button>
      {open && (
        <div id="voice-proposal-form" className="mt-4">
          <form onSubmit={submit} className="grid gap-4">
            <div>
              <label htmlFor="voice-profile-brand" className="block font-label text-[0.8125rem] text-ink-soft">Brand</label>
              <select id="voice-profile-brand" value={brandId} onChange={(event) => setBrandId(event.target.value)} className="mt-1 w-full rounded-md border border-control bg-paper p-2 text-ink sm:max-w-sm focus-visible:outline-2 focus-visible:outline-accent">
                {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="voice-profile-sample" className="block font-label text-[0.8125rem] text-ink-soft">Writing sample</label>
              <textarea id="voice-profile-sample" value={sample} onChange={(event) => setSample(event.target.value)} required maxLength={30_000} rows={8} className="mt-1 w-full rounded-md border border-control bg-paper p-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent" placeholder="Paste a past email or public brand copy" />
            </div>
            <button type="submit" disabled={busy} className="min-h-10 w-fit rounded-lg border border-accent px-4 py-2 text-sm font-semibold text-accent disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{busy ? "Drafting…" : "Generate proposal"}</button>
          </form>
          <div aria-live="polite" className="mt-4 text-sm text-ink-soft">{error || (busy ? "Drafting the proposal…" : "")}</div>
          {draft && (
            <div className="mt-5 grid gap-5">
              <div>
                <h3 className="font-heading text-base text-ink">Proposal (pending Brand Standards review)</h3>
                <pre className="mt-2 max-h-96 overflow-auto rounded-lg bg-canvas p-4 text-xs whitespace-pre-wrap text-ink-soft">{JSON.stringify(draft.proposal, null, 2)}</pre>
              </div>
              <div>
                <h3 className="font-heading text-base text-ink">Current pack comparison and evidence</h3>
                <pre className="mt-2 max-h-96 overflow-auto rounded-lg bg-canvas p-4 text-xs whitespace-pre-wrap text-ink-soft">{draft.markdown}</pre>
              </div>
            </div>
          )}
        </div>
      )}
      </div>
    </section>
  );
}
