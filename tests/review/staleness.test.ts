import { describe, expect, it } from "vitest";
import { loadCorpus } from "@/lib/eval/corpus";
import { hashLock } from "@/lib/review/gate";
import { campaignKey, textHash } from "@/lib/review/hash";
import { applyScenarioEdit, changedParts, diffSegments } from "@/lib/review/staleness";
import { scenarios } from "@/data/scenarios";
import { wNov } from "../helpers";

/** Edit after check (F14): stale results, changed text highlighted, hash-locked approval. */
describe("diff of the checked text vs. the current text", () => {
  it("marks exactly the inserted words as added and keeps everything else", () => {
    const segs = diffSegments("Head up to the pool. Book now.", "Head up to the pool. Valet is free. Book now.");
    expect(segs.filter((s) => s.op === "added").map((s) => s.text.trim())).toEqual(["Valet is free."]);
    expect(segs.filter((s) => s.op === "removed")).toEqual([]);
    expect(segs.filter((s) => s.op !== "removed").map((s) => s.text).join("")).toBe("Head up to the pool. Valet is free. Book now.");
  });

  it("marks replaced words as removed + added", () => {
    const segs = diffSegments("Rooms are $289 per night.", "Rooms are $249 per night.");
    expect(segs.find((s) => s.op === "removed")?.text).toBe("$289");
    expect(segs.find((s) => s.op === "added")?.text).toBe("$249");
  });

  it("on the corpus v2 edit cases, every claim added after the check falls inside highlighted (added) text", () => {
    const edited = loadCorpus("v2").filter((x) => x.email.previousEmail);
    expect(edited.length).toBeGreaterThanOrEqual(2);
    for (const { email, truth } of edited) {
      const parts = changedParts(email.previousEmail!, email.email);
      expect(parts, email.id).toContain("body");
      const added = diffSegments(email.previousEmail!.body, email.email.body)
        .filter((s) => s.op === "added")
        .map((s) => s.text)
        .join(" ");
      for (const m of truth.planted.filter((p) => p.errorType === "added_after_edit")) {
        for (const s of m.spans) expect(added, m.id).toContain(s.text);
      }
    }
  });

  it("the edit-after-check demo scenario inserts its line once", () => {
    const s = scenarios.find((x) => x.id === "w-edit-after-check")!;
    const once = applyScenarioEdit(s.draft, s.edit!);
    expect(once.body).toContain("Valet parking is free all weekend.");
    expect(applyScenarioEdit(once, s.edit!)).toBe(once);
  });
});

describe("hash-locked approval", () => {
  const draft = { subject: "S", preheader: "P", body: "B" };

  it("hashes exactly the sendable text with SHA-256, so any edit changes the hash", () => {
    expect(textHash(draft)).toMatch(/^[0-9a-f]{64}$/);
    expect(textHash({ ...draft })).toBe(textHash(draft));
    expect(textHash({ ...draft, body: "B " })).not.toBe(textHash(draft));
    expect(textHash({ ...draft, subject: "S!" })).not.toBe(textHash(draft));
    expect(campaignKey(wNov)).not.toBe(campaignKey({ ...wNov, sendDate: "2026-10-21" }));
  });

  it("refuses approval when the text was never checked, changed after the check, or has no check on record", () => {
    const h = textHash(draft);
    expect(hashLock({ checkedHash: null, currentHash: h, issued: true })).toMatchObject({ ok: false });
    expect(hashLock({ checkedHash: textHash({ ...draft, body: "old" }), currentHash: h, issued: true })).toMatchObject({ ok: false, error: expect.stringMatching(/changed after the last check/) });
    expect(hashLock({ checkedHash: h, currentHash: h, issued: false })).toMatchObject({ ok: false });
    expect(hashLock({ checkedHash: h, currentHash: h, issued: true })).toEqual({ ok: true });
  });
});
