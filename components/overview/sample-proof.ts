import { scenarios, type Scenario } from "@/data/scenarios";
import { checkEmail } from "@/lib/pipeline";
import { findProperty, getOwner, getSource, staticRegistry } from "@/lib/domain/registry";
import type { Claim, DateWindow, Verdict, VerdictRecord } from "@/lib/domain/schemas";
import { CLAIM_TYPE_LABEL, REASON_LABEL } from "@/lib/domain/labels";
import { formatDate, formatWindow } from "@/lib/dates";

/** One margin note on the sample proof: a claim, its result, and the registry record that decided it. */
export interface ProofNote {
  n: number;
  claimText: string;
  verdict: Verdict;
  typeLabel: string;
  /** The reason, shown when the claim did not simply verify. */
  reason?: string;
  sourceTitle?: string;
  ownerRole: string;
  windows: { label: string; value: string }[];
}

/** A run of the email body: plain text, or a claim that carries a note number. */
export type ProofRun = { text: string; note?: { n: number; verdict: Verdict } };

export interface SampleProof {
  subject: string;
  propertyName: string;
  sendDate: string;
  paragraphs: ProofRun[][];
  notes: ProofNote[];
  counts: Record<Verdict, number>;
}

const MAX_NOTES = 3;

function counts(verdicts: VerdictRecord[]): Record<Verdict, number> {
  const c: Record<Verdict, number> = { PASS: 0, CLARIFY: 0, ESCALATE: 0 };
  for (const v of verdicts) c[v.result] += 1;
  return c;
}

/**
 * The scripted demo scenario that best shows both outcomes: it has passing and escalated claims and nothing left to
 * clarify, and among those the most passes (so the proof shows what is confirmed as well as what is stopped). Chosen
 * by the check's results, never by a scenario or brand id.
 */
function pickScenario(): { scenario: Scenario; result: ReturnType<typeof checkEmail> } | null {
  let best: { scenario: Scenario; result: ReturnType<typeof checkEmail>; pass: number } | null = null;
  for (const scenario of scenarios) {
    if ((scenario.group ?? "core") !== "core") continue;
    const result = checkEmail(scenario.draft, scenario.campaign, staticRegistry);
    const c = counts(result.verdicts);
    if (c.PASS === 0 || c.ESCALATE === 0 || c.CLARIFY > 0) continue;
    if (!best || c.PASS > best.pass) best = { scenario, result, pass: c.PASS };
  }
  return best;
}

/** The source that decided a verdict: the matched source held by the owner it was routed to, else the first match. */
function decidingSourceId(v: VerdictRecord): string | undefined {
  return v.matchedSourceIds.find((id) => getSource(id)?.ownerId === v.ownerId) ?? v.matchedSourceIds[0];
}

function windowsOf(sourceId: string | undefined): { label: string; value: string }[] {
  const s = sourceId ? getSource(sourceId) : undefined;
  if (!s) return [];
  const rows: [string, DateWindow | undefined][] = [
    ["Publish", s.publishWindow],
    ["Book", s.bookingWindow],
    ["Stay", s.stayWindow],
  ];
  return rows.filter((r): r is [string, DateWindow] => Boolean(r[1])).map(([label, w]) => ({ label, value: formatWindow(w) }));
}

/** A real check of a sample email against the sample registry, laid out as a marked-up proof. Computed on the server. */
export function buildSampleProof(): SampleProof | null {
  const picked = pickScenario();
  if (!picked) return null;
  const { scenario, result } = picked;
  const byId = new Map(result.verdicts.map((v) => [v.claimId, v]));
  const body = result.claims.filter((c) => c.part === "body" && byId.has(c.id));

  // Notes: every escalation first (one per reason), then passes of distinct content types and sources.
  const chosen: Claim[] = [];
  const reasons = new Set<string>();
  for (const c of body) {
    const v = byId.get(c.id)!;
    if (v.result === "PASS" || reasons.has(v.reasonCode) || chosen.length >= MAX_NOTES) continue;
    reasons.add(v.reasonCode);
    chosen.push(c);
  }
  const types = new Set(chosen.map((c) => c.claimType));
  const sources = new Set(chosen.map((c) => decidingSourceId(byId.get(c.id)!)));
  for (const c of body) {
    const v = byId.get(c.id)!;
    const src = decidingSourceId(v);
    if (v.result !== "PASS" || types.has(c.claimType) || sources.has(src) || chosen.length >= MAX_NOTES) continue;
    types.add(c.claimType);
    sources.add(src);
    chosen.push(c);
  }
  chosen.sort((a, b) => a.start - b.start);
  const noteOf = new Map(chosen.map((c, i) => [c.id, i + 1]));

  const notes: ProofNote[] = chosen.map((c, i) => {
    const v = byId.get(c.id)!;
    const sourceId = decidingSourceId(v);
    const source = sourceId ? getSource(sourceId) : undefined;
    return {
      n: i + 1,
      claimText: c.text,
      verdict: v.result,
      typeLabel: CLAIM_TYPE_LABEL[c.claimType],
      reason: v.reasonCode === "VERIFIED" ? undefined : REASON_LABEL[v.reasonCode],
      sourceTitle: source?.title,
      ownerRole: getOwner(v.ownerId).role,
      windows: windowsOf(sourceId),
    };
  });

  // The excerpt carries the following body copy and footer, so the paper reads as an email beside its margin notes.
  const text = scenario.draft.body;
  const paras: { start: number; end: number }[] = [];
  let at = 0;
  for (const chunk of text.split("\n\n")) {
    paras.push({ start: at, end: at + chunk.length });
    at += chunk.length + 2;
  }
  // With no noted claim (an empty spread would give -Infinity), the excerpt starts from the first paragraph.
  const lastNoted = chosen.length ? Math.max(0, ...chosen.map((c) => paras.findIndex((p) => c.start >= p.start && c.end <= p.end))) : 0;
  const excerptEnd = Math.min(lastNoted + 3, paras.length);
  const paragraphs = paras.slice(0, excerptEnd).map((p) => {
    const runs: ProofRun[] = [];
    let i = p.start;
    for (const c of chosen.filter((c) => c.start >= p.start && c.end <= p.end)) {
      if (c.start > i) runs.push({ text: text.slice(i, c.start) });
      runs.push({ text: c.text, note: { n: noteOf.get(c.id)!, verdict: byId.get(c.id)!.result } });
      i = c.end;
    }
    if (i < p.end) runs.push({ text: text.slice(i, p.end) });
    return runs;
  });

  return {
    subject: scenario.draft.subject,
    propertyName: findProperty(scenario.campaign.propertyId)?.name ?? scenario.campaign.propertyId,
    sendDate: formatDate(scenario.campaign.sendDate),
    paragraphs,
    notes,
    counts: counts(result.verdicts),
  };
}
