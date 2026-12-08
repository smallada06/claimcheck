import { describe, expect, it } from "vitest";
import { voiceExamples } from "@/data/voice-examples";
import type { Claim, EmailPart, VerdictRecord } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";
import { analyseAgainst, analyseDraft, changedRanges, claimSentence, factKeys, markChanged, sameFacts, segmentText, type TextSegment } from "@/lib/voice/compare";
import { claim, money } from "../helpers";

const PARTS: EmailPart[] = ["subject", "preheader", "body"];
const join = (segs: TextSegment[]) => segs.map((s) => s.text).join("");

const at = (c: Claim, start: number, end: number): Claim => ({ ...c, start, end });
const pass = (claimId: string): VerdictRecord =>
  ({ claimId, result: "PASS", reasonCode: "VERIFIED", explanation: "", matchedSourceIds: [], ownerId: "own-marketing", checks: [] }) as unknown as VerdictRecord;

describe("factKeys", () => {
  it("ignores context offsets at any depth, and the position of the claim in the text", () => {
    const base = { kind: "feature", featureId: "spa", detail: "inclusion" } as const;
    const a = { ...claim("spa", "property_fact", { ...base, context: { start: 0, end: 10 } } as never), start: 4, end: 7 };
    const b = { ...claim("spa", "property_fact", { ...base, context: { start: 40, end: 90 } } as never), start: 50, end: 53 };
    const c = claim("spa", "property_fact", base as never);
    expect(factKeys([a])).toEqual(factKeys([b]));
    expect(factKeys([a])).toEqual(factKeys([c]));
    expect(factKeys([a, b, c])).toHaveLength(1);
  });

  it("tells different values and different claim types apart, and sorts the keys", () => {
    const keys = factKeys([claim("$159", "rate", money(159)), claim("$134", "rate", money(134)), claim("$134", "fee", money(134))]);
    expect(keys).toHaveLength(3);
    expect(keys).toEqual([...keys].sort());
  });
});

describe("sameFacts", () => {
  it("reports identical lists, the shared count and what is only in each", () => {
    expect(sameFacts(["a", "b"], ["b", "a"])).toEqual({ identical: true, shared: 2, onlyInA: [], onlyInB: [] });
    expect(sameFacts(["a", "b"], ["b", "c"])).toEqual({ identical: false, shared: 1, onlyInA: ["a"], onlyInB: ["c"] });
  });
});

describe("segmentText", () => {
  const text = "Rooms from $159 per night, with no resort fee.";
  const rate = at(claim("$159 per night", "rate", money(159)), 11, 25);
  const fee = at(claim("no resort fee", "fee", money(0)), 32, 45);

  it("reconstructs the original text exactly", () => {
    const segs = segmentText(text, [fee, rate], new Map([[rate.id, pass(rate.id)], [fee.id, pass(fee.id)]]));
    expect(join(segs)).toBe(text);
    expect(segs.filter((s) => s.kind === "claim").map((s) => s.text)).toEqual(["$159 per night", "no resort fee"]);
  });

  it("skips a claim that starts before the previous one ended, and still reconstructs the text", () => {
    const overlap = at(claim("159 per night, with", "rate", money(159)), 12, 31);
    const segs = segmentText(text, [overlap, rate, fee], new Map());
    expect(join(segs)).toBe(text);
    expect(segs.filter((s) => s.kind === "claim").map((s) => s.text)).toEqual(["$159 per night", "no resort fee"]);
  });

  it("a claim with no verdict is not shown as passing", () => {
    const segs = segmentText(text, [rate], new Map());
    expect(segs.find((s) => s.kind === "claim")).toMatchObject({ result: "CLARIFY" });
  });
});

describe("changed wording", () => {
  it("marks only the words that differ, trimmed of whitespace, and keeps the text intact", () => {
    const before = "Planning a trip? Rooms from $159 per night.";
    const after = "In town for work? Rooms from $159 per night.";
    const ranges = changedRanges(before, after);
    expect(ranges.map(([s, e]) => after.slice(s, e))).toEqual(["In town for work?"]);
    const rate = at(claim("$159 per night", "rate", money(159)), 29, 43);
    const segs = markChanged(segmentText(after, [rate], new Map([[rate.id, pass(rate.id)]])), ranges);
    expect(join(segs)).toBe(after);
    expect(segs.filter((s) => s.kind === "text" && s.changed).map((s) => s.text)).toEqual(["In town for work?"]);
  });
});

describe("analyseDraft on a sample email", () => {
  const ex = voiceExamples[0]!;
  const a = analyseDraft(ex.ownVoice, ex.campaign);

  it("segments reconstruct every part, and the counts match the checker", () => {
    for (const p of PARTS) expect(join(a.parts[p])).toBe(ex.ownVoice[p]);
    const r = checkEmail(ex.ownVoice, ex.campaign);
    expect(a.claimCount).toBe(r.claims.length);
    expect(a.passCount).toBe(r.verdicts.filter((v) => v.result === "PASS").length);
    expect(a.factKeys).toEqual(factKeys(r.claims));
    expect(a.facts.reduce((n, f) => n + f.mentions, 0)).toBe(r.claims.length);
  });

  it("names the source and owner role of each locked fact, and scores another brand", () => {
    const claims = PARTS.flatMap((p) => a.parts[p]).filter((s) => s.kind === "claim");
    for (const c of claims) if (c.kind === "claim" && c.result === "PASS") expect(c.source?.id).toMatch(/^SRC-/);
    expect(a.facts.every((f) => f.source?.ownerRole && !f.source.ownerRole.startsWith("own-"))).toBe(true);
    expect(a.bestOther?.brandShortName).not.toBe(a.voice.brandShortName);
  });

  it("finds the rate sentence exactly as written", () => {
    const s = claimSentence(a, "rate")!;
    expect(ex.ownVoice.body).toContain(s);
    expect(s).toMatch(/^[A-Z].*\$\d+ per night.*\.$/);
  });

  it("analyseAgainst the same draft marks nothing changed", () => {
    const same = analyseAgainst(ex.ownVoice, ex.ownVoice, ex.campaign);
    expect(PARTS.flatMap((p) => same.parts[p]).some((s) => s.kind === "text" && s.changed)).toBe(false);
  });
});
