"use client";

import { useEffect, useRef, useState } from "react";
import { plural } from "@/lib/format";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { RISKS, type RiskKind } from "@/lib/generate/template";
import { locate, type PreflightIssue } from "@/lib/review/preflight";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { PreflightPanel } from "./preflight";
import { keyOf, type GeneratorInfo } from "./state";
import { canonicalizeHtmlAction, claimLibraryAction } from "@/app/actions/review";
import type { ClaimBlock } from "@/lib/generate/claim-library";

const CATEGORY_LABELS: Record<string, string> = {
  all: "All categories",
  rates: "Rates",
  offers: "Offers",
  loyalty: "Loyalty perks",
  amenities: "Amenities",
  fees: "Fees & policies",
  links: "Links & contacts",
};

const field =
  "w-full rounded-md border border-control bg-paper px-3 py-2 text-sm text-ink transition-[background-color,border-color,box-shadow] focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30";

/** A field the generator is about to replace: a quiet well, still legible, so typing can't be lost. */
const locked = "bg-canvas! text-ink-soft!";

export function DraftStep({
  campaign,
  draft,
  origin,
  generator,
  generating,
  llm,
  modeNote,
  onDraft,
  onGenerate,
  onPasteMode,
  onBack,
  onNext,
}: {
  campaign: Campaign;
  draft: EmailDraft;
  origin: "scenario" | "generated" | "pasted" | null;
  generator: GeneratorInfo | null;
  generating: boolean;
  llm: boolean;
  modeNote?: string;
  onDraft: (d: EmailDraft) => void;
  /** `regenerate`: the model already drafted this campaign, so ask it for a different draft. */
  onGenerate: (risk: RiskKind | null, regenerate: boolean) => void;
  onPasteMode: () => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [tab, setTab] = useState<"generate" | "paste">(origin === "pasted" ? "paste" : "generate");
  const [risk, setRisk] = useState<RiskKind | "">("");
  // The model writes the draft only with no planted mistake; a repeat is the same request as the draft on screen (same
  // campaign, same planted mistake). A campaign changed on Step 1 since then is a new request.
  const byModel = llm && !risk;
  const repeat = origin === "generated" && generator?.campaignKey === keyOf(campaign) && (generator.injected ?? null) === (risk || null);
  const [showPasteHtml, setShowPasteHtml] = useState(false);
  const [rawHtml, setRawHtml] = useState("");
  const [converting, setConverting] = useState(false);
  const [convertNote, setConvertNote] = useState<string | null>(null);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [libraryBlocks, setLibraryBlocks] = useState<ClaimBlock[]>([]);
  const [loadedCampaignKey, setLoadedCampaignKey] = useState<string>("");
  const [librarySearch, setLibrarySearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  const campaignKey = `${campaign.brandId}:${campaign.propertyId}:${campaign.sendDate}`;
  const libraryLoading = loadedCampaignKey !== campaignKey;

  useEffect(() => {
    let active = true;
    claimLibraryAction({ campaign })
      .then((blocks) => {
        if (active) {
          setLibraryBlocks(blocks);
          setLoadedCampaignKey(campaignKey);
        }
      })
      .catch(() => {
        if (active) setLoadedCampaignKey(campaignKey);
      });
    return () => {
      active = false;
    };
  }, [campaign, campaignKey]);

  const handleConvertHtml = async () => {
    if (!rawHtml.trim()) return;
    setConverting(true);
    setConvertError(null);
    try {
      const res = await canonicalizeHtmlAction({
        campaign,
        html: rawHtml,
        subject: draft.subject,
      });
      if (!res.ok) {
        setConvertError(res.error);
        return;
      }
      onDraft({
        subject: res.draft.subject || draft.subject,
        preheader: res.draft.preheader || draft.preheader,
        body: res.draft.body,
      });
      const s = res.summary;
      const note = `Found ${s.links} link${s.links === 1 ? "" : "s"}, ${s.imageAltTexts} image alt text${s.imageAltTexts === 1 ? "" : "s"}, ${s.hiddenBlocks} hidden text block${s.hiddenBlocks === 1 ? "" : "s"}, and ${s.mergeFields} merge field${s.mergeFields === 1 ? "" : "s"}.${s.imagesWithoutAlt ? ` ${s.imagesWithoutAlt} image${s.imagesWithoutAlt === 1 ? " has" : "s have"} no alt text: check ${s.imagesWithoutAlt === 1 ? "it" : "them"} by eye, since text inside an image can't be checked.` : ""}`;
      setConvertNote(note);
    } catch (err: unknown) {
      setConvertError(err instanceof Error ? err.message : "Failed to convert HTML");
    } finally {
      setConverting(false);
    }
  };

  const empty = !draft.subject.trim() && !draft.body.trim();
  const subjectRef = useRef<HTMLInputElement>(null);
  const preheaderRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const showInDraft = (issue: PreflightIssue) => {
    const el = { subject: subjectRef, preheader: preheaderRef, body: bodyRef }[issue.part].current;
    const at = el && locate(el.value, issue);
    if (!el || !at) return;
    el.focus();
    el.setSelectionRange(at.start, at.end);
  };

  const insertBlock = (textToInsert: string) => {
    const el = bodyRef.current;
    if (!el) {
      const nextBody = draft.body ? `${draft.body}\n\n${textToInsert}` : textToInsert;
      onDraft({ ...draft, body: nextBody });
      return;
    }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const val = el.value;
    const before = val.slice(0, start);
    const after = val.slice(end);
    const prefix = before.length > 0 && !before.endsWith("\n\n") ? (before.endsWith("\n") ? "\n" : "\n\n") : "";
    const suffix = after.length > 0 && !after.startsWith("\n") ? "\n\n" : "";
    const inserted = `${prefix}${textToInsert}${suffix}`;
    const newBody = `${before}${inserted}${after}`;
    onDraft({ ...draft, body: newBody });
    setTimeout(() => {
      el.focus();
      const newPos = start + inserted.length;
      el.setSelectionRange(newPos, newPos);
    }, 0);
  };

  const filteredBlocks = libraryBlocks.filter((b) => {
    if (selectedCategory !== "all" && b.category !== selectedCategory) return false;
    if (!librarySearch.trim()) return true;
    const q = librarySearch.toLowerCase();
    return (
      b.label.toLowerCase().includes(q) ||
      b.text.toLowerCase().includes(q) ||
      b.category.toLowerCase().includes(q) ||
      b.sourceIds.some((s) => s.toLowerCase().includes(q))
    );
  });

  const categoryOrder = ["rates", "offers", "loyalty", "amenities", "fees", "links"] as const;
  const groupedBlocks = categoryOrder.reduce(
    (acc, cat) => {
      const items = filteredBlocks.filter((b) => b.category === cat);
      if (items.length > 0) acc[cat] = items;
      return acc;
    },
    {} as Record<string, ClaimBlock[]>,
  );

  return (
    // One grid, four cards. DOM (and phone) order: controls → editor → Pre-flight → library.
    // On lg+ the editor spans the right two columns and the left column reads
    // controls → Pre-flight → library, so Pre-flight sits in the first viewport.
    <div className="grid gap-6 lg:grid-cols-[minmax(0,23rem)_minmax(0,1fr)] lg:grid-rows-[auto_auto_1fr] lg:items-start xl:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] xl:gap-x-8">
        <Card className="lg:col-start-1 lg:row-start-1">
        <CardHeader>
          <CardTitle>Step 3 · Draft</CardTitle>
          <p className="mt-1 text-sm leading-6 text-ink-soft">Generate a starting draft from approved sources, or paste copy written by property staff.</p>
        </CardHeader>
        <CardBody className="space-y-4">
          <div role="tablist" aria-label="Draft source" className="grid grid-cols-2 overflow-hidden rounded-md border border-control">
            {(["generate", "paste"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                type="button"
                aria-selected={tab === t}
                disabled={generating && tab !== t}
                onClick={() => {
                  setTab(t);
                  if (t === "paste") onPasteMode();
                }}
                className={cn("min-h-10 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent first:border-r first:border-control", tab === t ? "bg-accent font-medium text-white" : "text-ink-soft not-disabled:hover:bg-canvas not-disabled:hover:text-ink disabled:cursor-not-allowed disabled:text-muted")}
              >
                {t === "generate" ? "Generate from sources" : "Paste my own"}
              </button>
            ))}
          </div>
          {tab === "generate" ? (
            <div className="space-y-3">
              <p className="text-sm leading-6 text-ink-soft">
                {llm ? "LLM drafting constrained to in-scope approved sources (falls back to templates on error)." : "Template generator (sample-data mode): fills brand templates only with values from in-scope approved sources."}
              </p>
              {/* A ruled disclosure, not a box inside the Draft panel. */}
              <details className="border-y border-line">
                <summary className="cursor-pointer py-2.5 text-sm font-medium text-ink-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">Try a review scenario: add a mistake</summary>
                <div className="pb-3">
                  <label htmlFor="risk" className="mb-1.5 block font-label text-[0.8125rem] text-ink-soft">Mistake to add</label>
                  <select id="risk" value={risk} onChange={(e) => setRisk(e.target.value as RiskKind | "")} className={cn(field, "h-10 py-0")}>
                    <option value="">None — clean draft</option>
                    {Object.entries(RISKS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </div>
              </details>
              <Button onClick={() => onGenerate(risk || null, repeat && byModel)} disabled={generating} busy={generating} className="w-full">
                {generating ? "Generating…" : !repeat ? "Generate draft" : byModel ? "Regenerate draft" : "Reset to template draft"}
              </Button>
              {repeat && !byModel && !generating && (
                <p className="text-[0.8125rem] leading-5 text-ink-soft">The template gives the same draft every time. Resetting discards your edits.</p>
              )}
              {generator && (
                <div className="rounded-lg bg-canvas px-4 py-3 text-sm leading-6 text-ink-soft">
                  <p className="font-semibold text-ink">Generator tags (not trusted)</p>
                  <p>
                    The {generator.generator === "llm" ? "LLM" : "template"} generator says it used {plural(generator.usedSourceIds.length, "source")}. The verifier ignores these tags
                    and re-extracts every claim from the final text.
                  </p>
                  {generator.notes.map((n) => (
                    <p key={n} className="mt-1 text-clarify">
                      • {n}
                    </p>
                  ))}
                </div>
              )}
              {modeNote && <p className="text-sm leading-6 text-clarify">{modeNote}</p>}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm leading-6 text-ink-soft">
                Paste the subject, preheader and body exactly as the property team wrote them. Franchise staff often write their own promos — ClaimCheck checks them the same way.
              </p>
              <p className="text-sm leading-6 text-ink-soft">
                Have the HTML version? Use <span className="font-medium text-ink">Paste HTML</span> above the draft: ClaimCheck turns it into the text it checks, including the preheader and image alt text, and counts images without alt text.
              </p>
            </div>
          )}
        </CardBody>
      </Card>


    <Card className="lg:col-start-2 lg:row-span-3 lg:row-start-1">
        <CardHeader className="flex items-center justify-between gap-3 py-3">
            <h3 className="font-heading text-lg text-ink">Draft copy</h3>
            <Button
              type="button"
              variant="secondary"
              aria-expanded={showPasteHtml}
              aria-controls="paste-html-panel"
              onClick={() => setShowPasteHtml((prev) => !prev)}
              disabled={generating}
              size="sm"
            >
              {showPasteHtml ? "Hide HTML" : "Paste HTML"}
            </Button>
        </CardHeader>
        <CardBody className="space-y-5 px-5 py-5 sm:px-6" aria-busy={generating || undefined}>

          {showPasteHtml && (
            <div id="paste-html-panel" className="space-y-3 rounded-lg bg-canvas px-4 py-4">
              <div>
                <label htmlFor="paste-html" className="mb-1.5 block font-label text-[0.8125rem] text-ink-soft">
                  Paste HTML email
                </label>
                <textarea
                  id="paste-html"
                  rows={6}
                  className={cn(field, "font-mono text-xs")}
                  placeholder="Paste raw email HTML here…"
                  value={rawHtml}
                  onChange={(e) => setRawHtml(e.target.value)}
                />
              </div>
              <Button
                type="button"
                disabled={converting || !rawHtml.trim()}
                onClick={handleConvertHtml}
                className="w-full"
              >
                {converting ? "Converting…" : "Convert to checkable text"}
              </Button>
              {convertNote && (
                <div
                  role="status"
                  aria-live="polite"
                  aria-label="HTML conversion summary"
                  className="rounded-lg bg-paper px-4 py-3 text-sm leading-6 text-ink ring-1 ring-line ring-inset"
                >
                  <p className="font-semibold text-ink">HTML converted to checkable text:</p>
                  <p className="mt-1 text-ink-soft">{convertNote}</p>
                </div>
              )}
              {convertError && (
                <p role="alert" className="text-sm font-medium text-clarify">
                  {convertError}
                </p>
              )}
            </div>
          )}

          <div>
            <label htmlFor="subject" className="font-label mb-1.5 block text-[0.8125rem] text-ink-soft">
              Subject
            </label>
            <input id="subject" ref={subjectRef} className={cn(field, generating && locked)} readOnly={generating} value={draft.subject} onChange={(e) => onDraft({ ...draft, subject: e.target.value })} />
          </div>
          <div>
            <label htmlFor="preheader" className="font-label mb-1.5 block text-[0.8125rem] text-ink-soft">
              Preheader
            </label>
            <input id="preheader" ref={preheaderRef} className={cn(field, generating && locked)} readOnly={generating} value={draft.preheader} onChange={(e) => onDraft({ ...draft, preheader: e.target.value })} />
          </div>
          <div>
            <label htmlFor="body" className="font-label mb-1.5 block text-[0.8125rem] text-ink-soft">
              Body
            </label>
            <textarea
              id="body"
              ref={bodyRef}
              rows={16}
              readOnly={generating}
              className={cn(field, "font-sans text-[0.9375rem] leading-7", generating && locked)}
              value={draft.body}
              onChange={(e) => onDraft({ ...draft, body: e.target.value })}
            />
          </div>
        </CardBody>
        <div className="flex justify-between gap-3 border-t border-line-strong bg-canvas px-5 py-3 sm:px-6">
            <Button variant="secondary" onClick={onBack} disabled={generating}>
              Back to sources
            </Button>
            <Button onClick={onNext} disabled={empty || generating} title={generating ? "Wait for the new draft, then check it" : undefined}>
              Check every claim
            </Button>
        </div>
      </Card>

      <PreflightPanel campaign={campaign} draft={draft} llm={llm} onShow={showInDraft} className="lg:col-start-1 lg:row-start-2" />

      <Card aria-label="Approved claim library" className="lg:col-start-1 lg:row-start-3">
        <CardHeader>
          <CardTitle>Approved claim library</CardTitle>
          <p className="mt-1 text-sm leading-6 text-ink-soft">
            Verified blocks built from approved, in-scope sources for this campaign.
          </p>
        </CardHeader>
        <CardBody className="space-y-3">
          <div className="space-y-2">
            <label htmlFor="library-search" className="sr-only">
              Search claim library
            </label>
            <input
              id="library-search"
              type="search"
              placeholder="Search approved claims…"
              value={librarySearch}
              onChange={(e) => setLibrarySearch(e.target.value)}
              className={cn(field, "h-10 py-0")}
            />
            <div className="flex flex-wrap gap-1.5">
              {(["all", "rates", "offers", "loyalty", "amenities", "fees", "links"] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-[0.8125rem] max-sm:min-h-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    selectedCategory === cat
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line-strong text-ink-soft hover:bg-canvas",
                  )}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </div>

          {libraryLoading ? (
            <p className="text-sm text-ink-soft">Loading approved blocks…</p>
          ) : filteredBlocks.length === 0 ? (
            <p className="text-sm text-ink-soft">No matching approved claims found.</p>
          ) : (
            <div className="max-h-[32rem] space-y-5 overflow-y-auto pr-1">
              {Object.entries(groupedBlocks).map(([category, blocks]) => {
                if (blocks.length === 0) return null;
                return (
                  <div key={category} className="space-y-2">
                    <h4 className="font-label text-[0.8125rem] text-ink-soft">
                      {CATEGORY_LABELS[category] ?? category} ({blocks.length})
                    </h4>
                    <div className="divide-y divide-line border-t border-line">
                      {blocks.map((block) => (
                        <div
                          key={block.id}
                          className="space-y-1.5 py-3.5 text-sm"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <span className="pt-1 font-medium leading-6 text-ink">{block.label}</span>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => insertBlock(block.text)}
                              disabled={generating}
                              className="shrink-0"
                            >
                              Insert
                            </Button>
                          </div>
                          <p className="leading-6 text-ink-soft">{block.text}</p>
                          <p className="font-label text-xs leading-5 text-muted">
                            Source: {block.sourceIds.join(", ")} · {block.ownerRole}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
