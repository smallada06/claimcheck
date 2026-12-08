"use client";

import type { Claim, EmailDraft, EmailPart, VerdictRecord } from "@/lib/domain/schemas";
import { diffSegments } from "@/lib/review/staleness";
import { CLAIM_TYPE_LABEL, VERDICT_LABEL } from "@/lib/domain/labels";
import { VERDICT_STYLE } from "@/components/verdict";
import { cn } from "@/lib/cn";

export const NOT_EXAMINED_LABEL = "Not examined: no claim was found in this sentence";

type Range = { start: number; end: number };

/**
 * Text between claims, with not-examined sentences drawn quietly: muted ink over a thin dotted grey rule, never a
 * verdict colour. The title and the screen-reader prefix carry the label.
 */
function plain(text: string, from: number, to: number, unexamined: Range[], nodes: React.ReactNode[]) {
  let at = from;
  for (const r of unexamined) {
    const [s, e] = [Math.max(r.start, from), Math.min(r.end, to)];
    if (e <= s) continue;
    if (s > at) nodes.push(text.slice(at, s));
    nodes.push(
      <span
        key={`ne-${s}`}
        data-coverage="not-examined"
        title={NOT_EXAMINED_LABEL}
        className="text-muted underline decoration-control decoration-dotted decoration-1 underline-offset-[5px] [box-decoration-break:clone]"
      >
        <span className="sr-only">(Not examined) </span>
        {text.slice(s, e)}
      </span>,
    );
    at = e;
  }
  if (to > at) nodes.push(text.slice(at, to));
}

function Highlighted({
  text,
  claims,
  verdicts,
  focusedId,
  onFocus,
  unexamined = [],
}: {
  text: string;
  claims: Claim[];
  verdicts: Map<string, VerdictRecord>;
  focusedId: string | null;
  onFocus: (id: string) => void;
  /** Not-examined sentence ranges to draw quietly (none: plain text). */
  unexamined?: Range[];
}) {
  const nodes: React.ReactNode[] = [];
  let at = 0;
  let order = 0;
  for (const c of [...claims].sort((a, b) => a.start - b.start)) {
    if (c.start < at) continue;
    if (c.start > at) plain(text, at, c.start, unexamined, nodes);
    const v = verdicts.get(c.id);
    const verdict = v?.result ?? "PASS";
    nodes.push(
      <button
        key={c.id}
        id={`mark-${c.id}`}
        type="button"
        onClick={() => onFocus(c.id)}
        aria-label={`${c.text} — ${VERDICT_LABEL[verdict]} (${CLAIM_TYPE_LABEL[c.claimType]})`}
        style={{ "--stamp-i": Math.min(order++, 10) } as React.CSSProperties}
        className={cn(
          "mark-in inline cursor-pointer px-0.5 text-left underline decoration-2 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [box-decoration-break:clone]",
          VERDICT_STYLE[verdict].mark,
          focusedId === c.id && cn("ring-2 ring-offset-1", VERDICT_STYLE[verdict].ring),
        )}
      >
        {c.text}
      </button>,
    );
    at = c.end;
  }
  if (at < text.length) plain(text, at, text.length, unexamined, nodes);
  return <>{nodes}</>;
}

export function EmailPreview({
  draft,
  claims,
  verdicts,
  focusedId,
  onFocus,
  propertyName,
  unexamined,
}: {
  draft: { subject: string; preheader: string; body: string };
  claims: Claim[];
  verdicts: Map<string, VerdictRecord>;
  focusedId: string | null;
  onFocus: (id: string) => void;
  propertyName: string;
  /** Not-examined sentence ranges per part; omitted or empty draws no coverage treatment. */
  unexamined?: Partial<Record<EmailPart, Range[]>>;
}) {
  const of = (p: EmailPart) => claims.filter((c) => c.part === p);
  const ne = (p: EmailPart) => unexamined?.[p] ?? [];
  return (
    <article aria-label="Email preview with highlighted claims" className="sheet min-w-0">
      <div className="space-y-2 border-b border-line px-6 py-6 sm:px-10 sm:pt-8 sm:pb-7">
        <p className="font-label text-xs text-muted">{propertyName}</p>
        <p className="font-heading max-w-[65ch] text-xl leading-snug text-ink">
          <span className="sr-only">Subject: </span>
          <Highlighted text={draft.subject} claims={of("subject")} verdicts={verdicts} focusedId={focusedId} onFocus={onFocus} unexamined={ne("subject")} />
        </p>
        <p className="max-w-[68ch] text-sm leading-6 text-ink-soft">
          <span className="sr-only">Preheader: </span>
          <Highlighted text={draft.preheader} claims={of("preheader")} verdicts={verdicts} focusedId={focusedId} onFocus={onFocus} unexamined={ne("preheader")} />
        </p>
      </div>
      <div className="max-w-[76ch] px-6 py-7 text-[15px] leading-7 whitespace-pre-wrap text-ink sm:px-10 sm:py-9">
        <Highlighted text={draft.body} claims={of("body")} verdicts={verdicts} focusedId={focusedId} onFocus={onFocus} unexamined={ne("body")} />
      </div>
    </article>
  );
}

function Diff({ before, after }: { before: string; after: string }) {
  return (
    <>
      {diffSegments(before, after).map((seg, i) =>
        seg.op === "same" ? (
          <span key={i}>{seg.text}</span>
        ) : seg.op === "added" ? (
          <mark key={i} className="rounded-sm bg-clarify-soft px-0.5 text-ink ring-1 ring-clarify-line">
            <span className="sr-only">[added] </span>
            {seg.text}
          </mark>
        ) : (
          <del key={i} className="text-escalate decoration-escalate/60">
            <span className="sr-only">[removed] </span>
            {seg.text}
          </del>
        ),
      )}
    </>
  );
}

/** The current draft with text added or changed since the last check highlighted (edit-after-check, F14). */
export function DiffPreview({ checked, current, propertyName }: { checked: EmailDraft; current: EmailDraft; propertyName: string }) {
  return (
    <article aria-label="Email changed since the last check" className="sheet min-w-0 outline-2 outline-offset-4 outline-clarify-line outline-dashed">
      <div className="space-y-2 border-b border-line px-6 py-6 sm:px-10 sm:pt-8 sm:pb-7">
        <p className="font-label text-xs text-muted">{propertyName} · changed since the last check</p>
        <p className="font-heading max-w-[65ch] text-xl leading-snug text-ink">
          <span className="sr-only">Subject: </span>
          <Diff before={checked.subject} after={current.subject} />
        </p>
        <p className="max-w-[68ch] text-sm leading-6 text-ink-soft">
          <span className="sr-only">Preheader: </span>
          <Diff before={checked.preheader} after={current.preheader} />
        </p>
      </div>
      <div className="max-w-[76ch] px-6 py-7 text-[15px] leading-7 whitespace-pre-wrap text-ink sm:px-10 sm:py-9">
        <Diff before={checked.body} after={current.body} />
      </div>
    </article>
  );
}
