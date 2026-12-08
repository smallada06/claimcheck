import type { ReactNode } from "react";
import { VERDICT_LABEL } from "@/lib/domain/labels";
import type { DraftAnalysis, FactComparison } from "@/lib/voice/compare";
import { VOICE_FLOOR } from "@/lib/voice/fidelity";
import { cn } from "@/lib/cn";

const FLOOR = VOICE_FLOOR.toFixed(1);
const score = (n: number) => n.toFixed(1);
export const possessive = (name: string) => `${name}’s`;

/** One scannable fact: a small muted label over a larger value, with optional detail lines. */
export function StripItem({ label, value, children, className }: { label: string; value: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0 border-t border-line py-3", className)}>
      <dt className="font-label text-[0.8125rem] leading-5 text-ink-soft">{label}</dt>
      <dd className="mt-1">
        <p className="font-heading text-lg leading-snug text-ink">{value}</p>
        {children && <div className="mt-1.5 space-y-1 text-sm leading-6 text-ink-soft">{children}</div>}
      </dd>
    </div>
  );
}

/** "16 claims, 16 pass" plus the email-level checks; a claim or check that does not pass is said in words. */
export function ClaimsValue({ a }: { a: DraftAnalysis }) {
  const open = a.claimCount - a.passCount;
  return (
    <>
      {a.claimCount} claims, {a.passCount} pass
      {open > 0 && <span className="text-escalate"> · {open} do{open === 1 ? "es" : ""} not pass</span>}
    </>
  );
}

/** "Sender footer (property name / address)" → "sender footer". */
const checkName = (k: { label: string }) => k.label.replace(/\s*\([^)]*\)/g, "").toLowerCase();

export function ChecksLine({ a }: { a: DraftAnalysis }) {
  const passing = a.emailChecks.filter((k) => k.status === "pass").length;
  const failing = a.emailChecks.filter((k) => k.status === "fail");
  return (
    <p>
      Email checks: {passing} of {a.emailChecks.length} pass ({a.emailChecks.map(checkName).join(", ")})
      {failing.length > 0 && <span className="text-escalate"> · missing: {failing.map(checkName).join(", ")}</span>}
    </p>
  );
}

export function claimsOpen(a: DraftAnalysis) {
  const rows = a.facts.filter((f) => f.result !== "PASS");
  return rows.length ? (
    <p className="text-escalate">
      Not passing: {rows.map((f) => `“${f.text}” (${VERDICT_LABEL[f.result]})`).join(", ")}
    </p>
  ) : null;
}

export function SameFactsValue({ cmp, other = "the other version" }: { cmp: FactComparison; other?: string }) {
  if (cmp.identical) return <>Same {cmp.shared} facts as {other}</>;
  return (
    <span className="text-escalate">
      Facts differ from {other}: {cmp.onlyInA.length} only here, {cmp.onlyInB.length} only there
    </span>
  );
}

/** "4.8 / 5 on W’s profile · on brand" or "· below the 4.0 floor", in words, never colour alone. */
export function VoiceValue({ a }: { a: DraftAnalysis }) {
  const v = a.voice;
  return (
    <>
      {score(v.overall)} / 5 on {possessive(v.brandShortName)} profile ·{" "}
      {v.onBrand ? "on brand" : v.aboveFloor ? `at or above the ${FLOOR} floor` : `below the ${FLOOR} floor`}
    </>
  );
}

export function VoiceDetail({ a, showReasons }: { a: DraftAnalysis; showReasons: boolean }) {
  return (
    <>
      {a.bestOther && (
        <p className="text-muted">
          {score(a.bestOther.overall)} / 5 on {possessive(a.bestOther.brandShortName)} profile
        </p>
      )}
      {showReasons && a.voice.lowest.length > 0 && (
        <div className="pt-1">
          <p className="font-label text-[0.8125rem] text-ink-soft">Why it scores lower on {possessive(a.voice.brandShortName)} profile</p>
          <ul className="mt-1 space-y-1">
            {a.voice.lowest.map((d) => (
              <li key={d.label} className="border-l-2 border-line-strong pl-2.5">
                <span className="font-medium text-ink">
                  {d.label} {d.score}/5
                </span>{" "}
                — {d.explanation}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** The distinct facts of an email with their sources and owners. */
export function FactsTable({ a, caption }: { a: DraftAnalysis; caption: string }) {
  const facts = [...a.facts].sort((x, y) => x.key.localeCompare(y.key));
  return (
    <div className="mt-3 overflow-x-auto rounded-lg border border-line-strong bg-paper" tabIndex={0} role="region" aria-label={caption}>
      <table className="w-full min-w-[34rem] text-left text-sm leading-6">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line-strong bg-canvas font-label text-xs text-ink-soft">
            <th scope="col" className="px-3 py-2.5 font-medium">Claim</th>
            <th scope="col" className="px-3 py-2.5 font-medium">Type</th>
            <th scope="col" className="px-3 py-2.5 font-medium">Source</th>
            <th scope="col" className="px-3 py-2.5 font-medium">Owner</th>
          </tr>
        </thead>
        <tbody>
          {facts.map((f) => (
            <tr key={f.key} className="border-t border-line align-top first:border-t-0">
              <th scope="row" className="px-3 py-3 font-medium break-words text-ink">
                {f.text}
                {f.mentions > 1 && <span className="ml-1 font-label text-xs font-normal text-muted">(mentioned {f.mentions}×)</span>}
                {f.result !== "PASS" && <span className="ml-1 font-label text-xs text-escalate">[{VERDICT_LABEL[f.result]}: does not pass]</span>}
              </th>
              <td className="px-3 py-3 text-ink-soft">{f.typeLabel}</td>
              <td className="px-3 py-3 text-ink-soft">
                {f.source ? (
                  <>
                    <span className="font-mono text-xs text-ink">{f.source.id}</span>
                    <br />
                    {f.source.title}
                  </>
                ) : (
                  "No matching source"
                )}
              </td>
              <td className="px-3 py-3 text-ink-soft">{f.source?.ownerRole ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
