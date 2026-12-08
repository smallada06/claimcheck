import { TARGETS } from "./harness";
import { formatInterval, wilson } from "./stats";

/**
 * The five targets the team committed to in its evaluation plan (BUILD_BRIEF.md §1), each with the evidence the
 * repository actually holds and an honest status. Pure: the caller loads the result files, so any page and the
 * tests read the same rows. (The overview showed these rows until Dec 7, 2026; the deck now carries them.) A target is "met" only when its evidence clears it; a catch rate whose 95% interval
 * straddles the target is "not shown to be met". The three targets that need people (telling the brands apart, time
 * per review, usefulness) are "out of scope": the team left the human reviewer study out of this project.
 */
export type TargetStatus = "met" | "not_shown" | "below" | "not_measured" | "out_of_scope";

export interface TargetRow {
  id: "catch_rate" | "provenance" | "brand_tell" | "review_time" | "usefulness";
  label: string;
  /** The committed target, as worded in the plan. */
  target: string;
  /** The measured result, or what stands in for it. */
  result: string;
  status: TargetStatus;
  /** Where the number comes from and what it does not show. */
  note: string;
  href: string;
  /** Text of the link to `href` (default "Evidence"). */
  linkLabel?: string;
}

export interface TargetInputs {
  /** The blind set's frozen first runs: rules only, and with the model where recorded. */
  blind?: { name: string; rules: { caught: number; planted: number }; model?: { caught: number; planted: number } };
  /** Verdicts showing a source (or an explicit "no source found") and an owner, over every scored set. */
  provenance: { complete: number; total: number; sets: number };
  /** Voice-score separation at the floor (eval-results/voice-separation.json, development drafts): a machine proxy. */
  voiceProxy?: { floor: number; n: number; ownPass: number; otherPass: number };
}

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;

/**
 * A catch rate against the 85% target, judged by its 95% Wilson interval: met when the interval clears the target,
 * below when the whole interval is under it, otherwise not shown to be met. The headline figure on /evaluate uses it, so a point estimate above 85% with a wide interval is never shown as met.
 */
export function catchRateStatus(caught: number, planted: number): "met" | "below" | "not_shown" {
  const ci = wilson(caught, planted);
  return ci.low >= TARGETS.catchRate ? "met" : ci.high < TARGETS.catchRate ? "below" : "not_shown";
}

export function committedTargets(i: TargetInputs): TargetRow[] {
  return [catchRow(i), provenanceRow(i), brandTellRow(i), reviewTimeRow(), usefulnessRow()];
}

function catchRow(i: TargetInputs): TargetRow {
  const base = { id: "catch_rate" as const, label: "Planted mistakes caught (primary measure)", target: `≥ ${pct(TARGETS.catchRate)}`, href: "/research#first-contact" };
  if (!i.blind) return { ...base, result: "No blind first run recorded", status: "not_measured", note: "Score a set written blind, once, before any change." };
  const modes = [{ label: "rules only", ...i.blind.rules }, ...(i.blind.model ? [{ label: "with the local model", ...i.blind.model }] : [])].map((m) => ({
    ...m,
    ci: wilson(m.caught, m.planted),
    status: catchRateStatus(m.caught, m.planted),
  }));
  const status: TargetStatus = modes.some((m) => m.status === "met") ? "met" : modes.every((m) => m.status === "below") ? "below" : "not_shown";
  const result = modes.map((m) => `${pct(m.ci.p)} ${m.label}`).join(" · ");
  const detail = modes.map((m) => `${m.caught}/${m.planted} ${m.label} (95% CI ${formatInterval(m.ci)})`).join("; ");
  const reading =
    status === "met"
      ? "The interval clears the target."
      : status === "below"
        ? "Every interval is below the target."
        : `The ${modes.length > 1 ? "intervals span" : "interval spans"} the target, so it is not shown to be met.`;
  return { ...base, result, status, note: `${i.blind.name}, frozen first runs: ${detail}. ${reading}` };
}

function provenanceRow(i: TargetInputs): TargetRow {
  const { complete, total, sets } = i.provenance;
  return {
    id: "provenance",
    label: "Results showing source and owner",
    target: "100%",
    result: total ? pct(complete / total) : "—",
    status: total && complete === total ? "met" : total ? "below" : "not_measured",
    note: `${complete.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} verdicts across ${sets} test sets name a source (or state that none exists) and an owner.`,
    href: "/evaluate",
  };
}

const outOfScope = { result: "Out of scope", status: "out_of_scope" as const };

function brandTellRow(i: TargetInputs): TargetRow {
  const v = i.voiceProxy;
  const proxy = v
    ? ` Machine proxy only: at the ${v.floor.toFixed(1)} voice floor, ${v.ownPass} of ${v.n} development drafts score on-brand against their own brand's profile and ${v.otherPass} of ${v.n} against the other brand's.`
    : "";
  return {
    id: "brand_tell",
    label: "Reviewers tell W from Courtyard",
    target: `≥ ${pct(TARGETS.blindTestAccuracy)}`,
    ...outOfScope,
    note: `Needs people to name masked emails, and the human reviewer study was out of scope for this project.${proxy}`,
    href: "/brand#voice-floor",
    linkLabel: "Voice proxy",
  };
}

function reviewTimeRow(): TargetRow {
  return {
    id: "review_time",
    label: "Time to review one email",
    target: `≤ ${TARGETS.reviewMinutes} min`,
    ...outOfScope,
    note: "Needs timed reviewers, and the human reviewer study was out of scope for this project. The impact page estimates review time under labelled assumptions; that is not a measurement.",
    href: "/impact",
    linkLabel: "Time estimate",
  };
}

function usefulnessRow(): TargetRow {
  return {
    id: "usefulness",
    label: "Reviewer usefulness rating",
    target: `≥ ${TARGETS.usefulness} / 5`,
    ...outOfScope,
    note: "Needs ratings from reviewers after real reviews, and the human reviewer study was out of scope for this project.",
    href: "/research#next",
    linkLabel: "Future work",
  };
}
