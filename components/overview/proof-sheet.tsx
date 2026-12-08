import { VerdictChip } from "@/components/verdict";
import type { SampleProof } from "./sample-proof";

const mark = {
  PASS: { underline: "decoration-pass", number: "text-pass", reason: "text-pass" },
  CLARIFY: { underline: "decoration-clarify", number: "text-clarify", reason: "text-clarify" },
  ESCALATE: { underline: "decoration-escalate", number: "text-escalate", reason: "text-escalate" },
};

/** A checked email sheet with registry notes set in its margin. */
export function ProofSheet({ proof }: { proof: SampleProof }) {
  const totalClaims = Object.values(proof.counts).reduce((sum, count) => sum + count, 0);

  return (
    <figure className="min-w-0">
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)]">
        <div className="sheet min-w-0">
          <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-line px-5 py-3 font-label text-xs text-ink-soft">
            <span>Checked email · {proof.propertyName}</span><span>Send {proof.sendDate}</span>
          </div>
          <div className="min-w-0 px-5 pt-4 pb-6">
            <p className="font-label text-xs text-muted">Subject</p>
            <p className="mt-1 font-heading text-lg leading-6 text-ink">{proof.subject}</p>
            <div className="mt-4 space-y-3 border-t border-line pt-4 text-[0.9375rem] leading-7 text-ink-soft">
              {proof.paragraphs.map((paragraph, i) => (
                <p key={i} className="whitespace-pre-line">{paragraph.map((run, j) => run.note ? (
                  <span key={j} className={`underline decoration-2 underline-offset-[3px] ${mark[run.note.verdict].underline}`}>
                    {run.text}<sup className={`ml-0.5 font-label text-xs ${mark[run.note.verdict].number}`}>{run.note.n}</sup>
                  </span>
                ) : <span key={j}>{run.text}</span>)}</p>
              ))}
            </div>
          </div>
        </div>
        <ol className="min-w-0 divide-y divide-line-strong">
          {proof.notes.map((note) => (
            <li key={note.n} className="min-w-0 py-4 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-label text-xs text-muted">{note.n}</span>
                <VerdictChip verdict={note.verdict} size="sm" className="text-xs!" />
                <span className="font-label text-xs text-muted">{note.typeLabel}</span>
              </div>
              <p className="mt-2 font-heading text-[0.9375rem] leading-5 text-ink">“{note.claimText}”</p>
              {note.reason && <p className={`mt-1 text-xs leading-5 ${mark[note.verdict].reason}`}>{note.reason}</p>}
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs leading-5">
                <div className="col-span-2 grid grid-cols-subgrid">
                  <dt className="font-label text-xs text-muted">Source</dt><dd className="min-w-0 text-xs text-ink-soft">{note.sourceTitle ?? "No source found"}</dd>
                </div>
                <div className="col-span-2 grid grid-cols-subgrid">
                  <dt className="font-label text-xs text-muted">Owner</dt><dd className="min-w-0 text-xs text-ink-soft">{note.ownerRole}</dd>
                </div>
                {note.windows.map((window) => (
                  <div key={window.label} className="col-span-2 grid grid-cols-subgrid">
                    <dt className="font-label text-xs text-muted">{window.label}</dt>
                    <dd className="min-w-0 whitespace-nowrap text-xs text-ink-soft">{window.value}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ol>
      </div>
      <figcaption className="mt-4 font-label text-xs text-ink-soft">A check of this sample email against the sample registry. {proof.notes.length} of its {totalClaims} claims are shown.</figcaption>
    </figure>
  );
}
