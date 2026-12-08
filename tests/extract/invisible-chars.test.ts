import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import type { EmailDraft } from "@/lib/domain/schemas";
import { extractPart } from "@/lib/extract/rules";
import { normalizeTextWithOffsets } from "@/lib/extract/text";
import { checkEmail } from "@/lib/pipeline";
import { applyAllSafeFixes } from "@/lib/review/apply-all";

// Invisible characters other than the zero-width space family (audit C6), and the fix guard against replacing part of a number.
const INVISIBLE = {
  "soft hyphen": "­",
  "invisible times": "⁢",
  "Mongolian vowel separator": "᠎",
  "combining grapheme joiner": "͏",
  "left-to-right mark": "‎",
  "language tag (astral)": "\u{E0041}",
};

const campaign = scenarios.find((s) => s.id === "w-destination-fee")!.campaign;
const draftOf = (body: string): EmailDraft => ({ subject: "A note from the harbour", preheader: "", body });

describe("normalisation strips every format character and U+034F", () => {
  it("drops the character and keeps the offset map exact", () => {
    for (const [name, ch] of Object.entries(INVISIBLE)) {
      const original = `ab${ch}cd`;
      const { normalized, toOriginalSpan } = normalizeTextWithOffsets(original);
      expect(normalized, name).toBe("abcd");
      // "cd" in the normalized text is the two characters after the invisible one in the original.
      expect(toOriginalSpan(2, 4), name).toEqual({ start: 2 + ch.length, end: 4 + ch.length });
      expect(toOriginalSpan(0, 2), name).toEqual({ start: 0, end: 2 });
    }
  });

  it("an invisible character inside a price no longer splits it into two claims", () => {
    for (const [name, ch] of Object.entries(INVISIBLE)) {
      const text = `Garden King rooms are $2${ch}75 per night this autumn.`;
      const claims = extractPart(text, "body", { registry: staticRegistry, referenceDate: "2026-11-10" });
      const money = claims.filter((c) => c.value.kind === "money");
      expect(money, name).toHaveLength(1);
      expect(money[0].value, name).toMatchObject({ kind: "money", amount: 275 });
      for (const c of claims) expect(text.slice(c.start, c.end), name).toBe(c.text);
      expect(claims.some((c) => /^\d/.test(c.text) && c.text.startsWith("75")), name).toBe(false);
    }
  });

  it("applying every safe fix to a price with a soft hyphen leaves no fragment of the old number behind", () => {
    const body = "Book a Wonderful King room tonight for $2­89 per night.";
    const { draft } = applyAllSafeFixes(draftOf(body), campaign, staticRegistry);
    expect(draft.body).not.toBe(body);
    expect(draft.body).not.toMatch(/89 per night/);
    expect(draft.body).not.toContain("­");
  });
});

describe("fix verification refuses a replacement that lands inside a number", () => {
  const fixFor = (body: string) => {
    const r = checkEmail(draftOf(body), campaign, staticRegistry);
    const i = r.claims.findIndex((c) => c.value.kind === "money" && c.value.amount === 289);
    expect(i).toBeGreaterThanOrEqual(0);
    return r.verdicts[i].fix;
  };

  it("offers the replacement when the price stands alone", () => {
    expect(fixFor("Book a Wonderful King room tonight for $289 per night.")?.kind).toBe("replace");
  });

  it("refuses it when a digit sits right before the price in the original text", () => {
    const body = "Book a Wonderful King room tonight for 1$289 per night.";
    const fix = fixFor(body);
    expect(fix?.kind).toBe("none");
    expect(fix?.description).toMatch(/manual rewrite/);
    // So "apply all safe fixes" leaves the copy as written instead of producing "1$324 …".
    expect(applyAllSafeFixes(draftOf(body), campaign, staticRegistry).draft.body).toBe(body);
  });
});
