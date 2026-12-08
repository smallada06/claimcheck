import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { routeOwner } from "@/data/owners";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { extractClaims } from "@/lib/extract";
import { checkEmail } from "@/lib/pipeline";

/**
 * Audit Nov 18 (final audit): edits a reviewer might type into the demo emails that used to pass or go unexamined.
 * Every sentence here is invented for this file; the hotels and campaigns are the demo scenarios.
 */
const scenario = (id: string) => scenarios.find((s) => s.id === id)!;
const W = scenario("w-edit-after-check");
const FEE = scenario("w-destination-fee");
const CY: Campaign = {
  brandId: "courtyard",
  propertyId: "courtyard-riverton-downtown",
  region: "US",
  audience: "Business travelers",
  audienceSegment: { kind: "all_guests" },
  offerIntent: "November business stays",
  sendDate: "2026-10-20",
  bookingWindow: { start: "2026-10-20", end: "2026-11-20" },
  stayWindow: { start: "2026-11-02", end: "2026-11-25" },
};
const CY_DRAFT: EmailDraft = {
  subject: "Work trips, sorted",
  preheader: "King rooms at $159 per night.",
  body: "In town for meetings this month?\n\nKing rooms are $159 per night. Every room comes with free Wi-Fi.\n\nCourtyard Riverton Downtown · 250 Market Avenue, Riverton\nOffers subject to availability; terms and conditions apply.\nUnsubscribe | Manage preferences",
};

/** Insert a sentence after `anchor` in a draft's body and check it; returns the claims overlapping the new sentence. */
function withSentence(draft: EmailDraft, campaign: Campaign, anchor: string, sentence: string) {
  const at = draft.body.indexOf(anchor);
  if (at < 0) throw new Error(`anchor not found: ${anchor}`);
  const i = at + anchor.length;
  const body = `${draft.body.slice(0, i)} ${sentence}${draft.body.slice(i)}`;
  const result = checkEmail({ ...draft, body }, campaign);
  const start = i + 1;
  const end = start + sentence.length;
  return result.claims
    .map((claim, k) => ({ claim, verdict: result.verdicts[k] }))
    .filter(({ claim }) => claim.part === "body" && claim.start < end && start < claim.end);
}
const inW = (sentence: string) => withSentence(W.draft, W.campaign, "head up to the heated rooftop pool.", sentence);
const inCY = (sentence: string) => withSentence(CY_DRAFT, CY, "Every room comes with free Wi-Fi.", sentence);

describe("another hotel's or brand's full name is a claim", () => {
  it("another hotel in a W email asks a person (out of scope), routed to Brand Standards, with a remove-sentence fix", () => {
    const hits = inW("Next time, try Courtyard Riverton Airport by the runway.");
    const named = hits.find((h) => h.claim.text === "Courtyard Riverton Airport")!;
    expect(named.verdict).toMatchObject({ result: "CLARIFY", reasonCode: "OUT_OF_SCOPE", ownerId: routeOwner("brand_rule", "managed") });
    expect(named.verdict.explanation).toMatch(/another hotel/);
    expect(named.verdict.fix.kind).toBe("remove_sentence");
    expect(named.verdict.nextSteps?.action).toMatch(/Remove the other hotel/);
  });

  it("another brand's full name in a W email escalates as off-brand copy", () => {
    const named = inW("Courtyard by Marriott fans will feel at home.").find((h) => h.claim.text === "Courtyard by Marriott")!;
    expect(named.verdict).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    expect(named.verdict.explanation).toMatch(/another brand/);
  });

  it("works the other way round, and for a sister hotel of the same brand", () => {
    expect(inCY("Craving more energy? W Hotels has it.").find((h) => h.claim.text === "W Hotels")?.verdict).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE" });
    expect(inCY("Flying out early? Stay at W Riverton instead.").find((h) => h.claim.text === "W Riverton")?.verdict).toMatchObject({ result: "CLARIFY", reasonCode: "OUT_OF_SCOPE" });
    expect(inCY("Our sister, Courtyard Riverton Airport, runs a shuttle.").find((h) => h.claim.text === "Courtyard Riverton Airport")?.verdict).toMatchObject({ result: "CLARIFY", reasonCode: "OUT_OF_SCOPE" });
  });

  it("the campaign's own hotel and brand names add no claim, and short or partial names are not matched", () => {
    const own = inW("W Riverton is a W Hotels original.");
    expect(own.filter((h) => h.claim.value.kind === "brand_term" && h.claim.value.entity)).toEqual([]);
    const partial = inW("Courtyard fans, the Riverton downtown scene awaits.");
    expect(partial.filter((h) => h.claim.value.kind === "brand_term" && h.claim.value.entity)).toEqual([]);
  });

  it("no demo scenario on the scripted path names another hotel or brand", () => {
    for (const s of scenarios.filter((x) => (x.group ?? "core") === "core")) {
      const { claims } = checkEmail(s.draft, s.campaign);
      expect(claims.filter((c) => c.value.kind === "brand_term" && c.value.entity), s.id).toEqual([]);
    }
  });

  it("without a campaign, extraction cannot tell whose name it is and adds nothing", () => {
    const claims = extractClaims({ subject: "", preheader: "", body: "Stay at W Riverton or Courtyard by Marriott." }, { referenceDate: "2026-11-10" });
    expect(claims.filter((c) => c.value.kind === "brand_term" && c.value.entity)).toEqual([]);
  });
});

describe("late checkout written as a verb phrase", () => {
  it("is the late-checkout benefit, so an all-members email escalates on eligibility", () => {
    const hits = inW("Check out as late as 4 pm on Sunday.");
    expect(hits.find((h) => /late as/i.test(h.claim.text))?.verdict).toMatchObject({ result: "ESCALATE", reasonCode: "AUDIENCE_NOT_ELIGIBLE" });
  });

  it("passes when the sentence limits it to the eligible tier", () => {
    const hits = inW("Gold Elite members can check out as late as 2 pm.");
    expect(hits.find((h) => /late as/i.test(h.claim.text))?.verdict.result).toBe("PASS");
  });
});

describe("restricted language: comparisons with every other hotel, named awards and star ratings", () => {
  for (const sentence of [
    "Simply better than any other hotel downtown.",
    "Dinner at our Michelin-starred restaurant.",
    "A proud AAA Four Diamond address.",
    "Expect a five-star hotel experience.",
    "Rated by Forbes Travel Guide.",
  ]) {
    it(`"${sentence}" needs substantiation and escalates under the US rule`, () => {
      const legal = inW(sentence).filter((h) => h.claim.value.kind === "restricted_phrase");
      expect(legal.length, sentence).toBeGreaterThan(0);
      expect(legal.every((h) => h.verdict.result === "ESCALATE" && h.verdict.reasonCode === "LEGAL_RULE")).toBe(true);
    });
  }

  it("ordinary uses are not restricted claims", () => {
    for (const sentence of ["Weekends here keep getting better than ever.", "Our guests leave five-star reviews."]) {
      const comparisons = inW(sentence).filter((h) => h.claim.value.kind === "restricted_phrase" && h.claim.value.category !== "review_rating");
      expect(comparisons, sentence).toEqual([]);
    }
  });
});

describe("a deadline no offer in its sentence anchors is held to the campaign's own window", () => {
  const deadline = (from: string, to: string) => {
    const body = FEE.draft.body.replace(from, to);
    const r = checkEmail({ ...FEE.draft, body }, FEE.campaign);
    const i = r.claims.findIndex((c) => c.value.kind === "date_range" && body.indexOf(c.text) >= body.indexOf(to.slice(0, 6)));
    return { claim: r.claims[i], verdict: r.verdicts[i] };
  };

  it("the scripted deadline, inside the campaign's booking window, still passes", () => {
    expect(deadline("Book by November 20.", "Book by November 20.").verdict).toMatchObject({ result: "PASS", reasonCode: "VERIFIED" });
  });

  it("a bare deadline past the campaign's booking window asks a person, even though one named offer runs that long", () => {
    const { verdict } = deadline("Book by November 20.", "Book by January 31, 2027.");
    expect(verdict).toMatchObject({ result: "CLARIFY", reasonCode: "PARTIAL_COVERAGE" });
    expect(verdict.checks.find((c) => c.id === "campaign_window")).toMatchObject({ status: "fail" });
    expect(verdict.explanation).toMatch(/checked only for those dates/);
    expect(verdict.nextSteps?.action).toMatch(/Widen the campaign's booking window/);
    // No date is invented: the only replacement offered is the brand's approved fallback copy, never a new date.
    if (verdict.fix.kind === "replace") throw new Error("a date replacement was offered");
  });

  it("a date tied to an offer in its own sentence keeps that offer's window", () => {
    const body = W.draft.body.replace("Members save 10% with the Member Rate.", "Members save 10% with the Member Rate through the end of next year.");
    const r = checkEmail({ ...W.draft, body }, W.campaign);
    const dated = r.claims.map((c, k) => ({ c, v: r.verdicts[k] })).filter((x) => x.c.value.kind === "date_range");
    expect(dated.every((x) => !x.v.checks.some((k) => k.id === "campaign_window"))).toBe(true);
  });

  it("a month named on its own says when, not until when, so it is not held to the campaign window", () => {
    const hits = inW("Make it a December to remember.");
    expect(hits.flatMap((h) => h.verdict.checks).some((k) => k.id === "campaign_window")).toBe(false);
  });
});
