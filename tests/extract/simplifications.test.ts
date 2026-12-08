import { describe, expect, it } from "vitest";
import { splitSentences } from "@/lib/extract/text";
import { gapFlags, scopeOk, type SourceAssessment } from "@/lib/scope/assess";

/** The previous splitSentences, which copied the rest of the text at every full stop (kept here as the reference). */
function referenceSplit(text: string) {
  const ABBREV = /(?:^|[^A-Za-z])(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|No|St|Rm|Ste)$/;
  const out: Array<{ index: number; start: number; end: number; text: string }> = [];
  let start = 0;
  const push = (end: number) => {
    const raw = text.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (trimmed) out.push({ index: out.length, start: start + lead, end: start + lead + trimmed.length, text: trimmed });
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n") {
      push(i);
      start = i + 1;
    } else if ((ch === "." || ch === "!" || ch === "?") && /\s/.test(text[i + 1] ?? "")) {
      const rest = text.slice(i + 1).trimStart();
      const abbrev = ch === "." && /^\d/.test(rest) && ABBREV.test(text.slice(Math.max(0, i - 5), i));
      if (rest === "" || (/^[A-Z0-9"“'$€(]/.test(rest) && !abbrev)) {
        push(i + 1);
        start = i + 1;
      }
    }
  }
  push(text.length);
  return out;
}

describe("splitSentences without copying the rest of the text", () => {
  it("matches the copying version on invented text with abbreviations, odd spacing and trailing stops", () => {
    const samples = [
      "Arrive Dec. 18 and leave Jan. 3. The lobby bar opens at six! Is the pool heated? Yes.",
      "Suite No. 4 faces the river.  \t  $120 buys dinner for two. (Ask at the desk.) “Lovely,” said a guest.",
      "Ends here.   ",
      "One. Two. three. Four?\n\nFive!\r\nSix. ",
      "Rm. 12 is quiet. St. 5 is not a street. e.g. this stays. 7 nights. ...",
      "",
      ". . .",
    ];
    for (const s of samples) expect(splitSentences(s), JSON.stringify(s)).toEqual(referenceSplit(s));
  });
});

describe("one definition of the gap flags", () => {
  const base: SourceAssessment = {
    sourceId: "X", brandInScope: true, propertyInScope: true, regionInScope: true, participating: true, inScope: true, approved: true,
    publish: "covers", booking: "covers", stay: "covers", valid: true, expired: false, notYetValid: false, partial: false, stayOverlaps: true,
  };

  it("a source at a hotel that did not opt in is NOT_PARTICIPATING, not out of scope", () => {
    const a = { ...base, participating: false, inScope: false, valid: false };
    expect(scopeOk(a)).toBe(true);
    expect(gapFlags(a)).toEqual({ expired: false, notYetValid: false, notParticipating: true, outOfScope: false, partialCoverage: false });
  });

  it("a source for another region is out of scope, whatever its opt-in", () => {
    const a = { ...base, regionInScope: false, participating: false, inScope: false, valid: false, expired: true };
    expect(scopeOk(a)).toBe(false);
    expect(gapFlags(a)).toEqual({ expired: true, notYetValid: false, notParticipating: false, outOfScope: true, partialCoverage: false });
  });
});
