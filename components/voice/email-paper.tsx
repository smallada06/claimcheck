import type { ReactNode } from "react";
import { VERDICT_LABEL } from "@/lib/domain/labels";
import type { DraftAnalysis, TextSegment } from "@/lib/voice/compare";
import { cn } from "@/lib/cn";

/** The locked-fact highlight: a soft tint and a thin solid rule. Not a verdict colour. */
export const LOCKED_CLASS = "rounded-xs bg-accent-soft px-0.5 text-ink underline decoration-accent/60 decoration-1 underline-offset-4 [box-decoration-break:clone]";
/** Changed wording: a dotted rule under the words, no tint, so it never reads as a fact. */
export const CHANGED_CLASS = "text-ink no-underline underline decoration-ink-soft decoration-dotted decoration-2 underline-offset-[5px] [box-decoration-break:clone]";

function Segments({ segments }: { segments: TextSegment[] }) {
  return (
    <>
      {segments.map((s, i) => {
        if (s.kind === "text") {
          return s.changed ? (
            <ins key={i} data-changed className={CHANGED_CLASS}>
              {s.text}
            </ins>
          ) : (
            <span key={i}>{s.text}</span>
          );
        }
        const pass = s.result === "PASS";
        const where = s.source ? ` · ${s.source.id} · ${s.source.title}` : " · no matching source";
        return (
          <mark
            key={i}
            data-claim={s.result}
            title={pass ? `Locked fact · ${s.typeLabel.toLowerCase()}${where}` : `Does not pass (${VERDICT_LABEL[s.result]}) · ${s.typeLabel.toLowerCase()}${where}`}
            className={
              pass
                ? LOCKED_CLASS
                : "rounded-xs bg-escalate-soft px-0.5 text-ink underline decoration-escalate decoration-wavy decoration-1 underline-offset-4 [box-decoration-break:clone]"
            }
          >
            {s.text}
            {!pass && <span className="ml-1 font-label text-xs text-escalate">[{VERDICT_LABEL[s.result]}: does not pass]</span>}
          </mark>
        );
      })}
    </>
  );
}

/** One email presented as a quiet sheet of paper: sender line, subject, preheader, body with its line breaks. */
export function EmailPaper({ analysis, sender, label, className }: { analysis: DraftAnalysis; sender: string; label?: ReactNode; className?: string }) {
  return (
    <article aria-label={`Email from ${sender}`} className={cn("sheet min-w-0 overflow-hidden", className)}>
      <header className="space-y-1.5 border-b border-line px-5 py-4 sm:px-8 sm:py-5">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-label text-[0.8125rem] text-ink-soft">
          <span>From: {sender}</span>
          {label}
        </p>
        <p className="font-heading text-xl leading-snug text-ink sm:text-[1.375rem]">
          <span className="sr-only">Subject: </span>
          <Segments segments={analysis.parts.subject} />
        </p>
        <p className="text-[0.9375rem] leading-6 text-ink-soft">
          <span className="sr-only">Preheader: </span>
          <Segments segments={analysis.parts.preheader} />
        </p>
      </header>
      <div className="px-5 py-5 text-[0.9375rem] leading-7 break-words whitespace-pre-wrap text-ink sm:px-8 sm:py-6 sm:text-base sm:leading-[1.8]">
        <Segments segments={analysis.parts.body} />
      </div>
    </article>
  );
}

export function HighlightLegend({ changed = false }: { changed?: boolean }) {
  return (
    <p className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-ink-soft">
      <span className="inline-flex items-baseline gap-2">
        <mark className={`${LOCKED_CLASS} shrink-0 whitespace-nowrap`}>Locked fact</mark>
        <span>a price, fee, offer, perk, date or link the checker matched to an approved source (hover for the source)</span>
      </span>
      {changed && (
        <span className="inline-flex items-baseline gap-2">
          <ins className={`${CHANGED_CLASS} shrink-0 whitespace-nowrap`}>Changed wording</ins>
          <span>words that differ from the standard draft</span>
        </span>
      )}
      <span className="text-muted">Everything else is voice.</span>
    </p>
  );
}
