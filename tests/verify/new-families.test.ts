import { describe, expect, it } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { loadCorpus } from "@/lib/eval/corpus";
import { scoreEmail } from "@/lib/eval/harness";
import { staticRegistry } from "@/lib/domain/registry";
import { extractPart } from "@/lib/extract";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { cyNov, wNov, lisbonDec } from "../helpers";

function draftWith(body: string, preheader = "Special update from our hotel."): EmailDraft {
  return {
    subject: "Special Announcement",
    preheader,
    body,
  };
}

describe("R6.6 New claim families", () => {
  /* ------------------------------------------------------------------ */
  /* Family 1: Tax statements                                           */
  /* ------------------------------------------------------------------ */
  describe("Tax statements", () => {
    it("flags 'taxes included' when hotel rates exclude taxes (ESCALATE / CONTRADICTS_SOURCE)", () => {
      const email = draftWith("King rooms are $159 per night, taxes included.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const taxClaim = claims.find((c) => c.value.kind === "tax_statement");
      expect(taxClaim).toBeDefined();
      expect(taxClaim!.value).toEqual({ kind: "tax_statement", included: true });
      const v = verdicts[claims.indexOf(taxClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
      expect(v.fix.kind).toBe("replace");
      if (v.fix.kind === "replace") {
        expect(v.fix.replacement).toBe("plus taxes");
      }
    });

    it("verifies 'plus taxes' when hotel rates exclude taxes (PASS / VERIFIED)", () => {
      const email = draftWith("King rooms are $159 per night, plus taxes.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const taxClaim = claims.find((c) => c.value.kind === "tax_statement");
      expect(taxClaim).toBeDefined();
      expect(taxClaim!.value).toEqual({ kind: "tax_statement", included: false });
      const v = verdicts[claims.indexOf(taxClaim!)];
      expect(v.result).toBe("PASS");
      expect(v.reasonCode).toBe("VERIFIED");
    });

    it("regression exclusion: 'including the $35 nightly destination fee' is not a tax statement", () => {
      const claims = extractPart("Rooms are $289 per night ($324 total, including the $35 nightly destination fee).", "body", { referenceDate: "2026-11-10" });
      const taxClaim = claims.find((c) => c.value.kind === "tax_statement");
      expect(taxClaim).toBeUndefined();
    });
  });

  /* ------------------------------------------------------------------ */
  /* Family 2: Location                                                 */
  /* ------------------------------------------------------------------ */
  describe("Location", () => {
    it("verifies accurate travel time (PASS / VERIFIED)", () => {
      const email = draftWith("We are located a 7-minute walk from the Riverton Convention Center.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const locClaim = claims.find((c) => c.value.kind === "location");
      expect(locClaim).toBeDefined();
      expect(locClaim!.value).toMatchObject({ minutes: 7, mode: "walk" });
      expect((locClaim!.value as { place: string }).place).toContain("Riverton Convention Center");
      const v = verdicts[claims.indexOf(locClaim!)];
      expect(v.result).toBe("PASS");
      expect(v.reasonCode).toBe("VERIFIED");
    });

    it("flags understated travel time (ESCALATE / CONTRADICTS_SOURCE)", () => {
      const email = draftWith("We are located two minutes from the Riverton Convention Center.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const locClaim = claims.find((c) => c.value.kind === "location");
      expect(locClaim).toBeDefined();
      const v = verdicts[claims.indexOf(locClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
      expect(v.fix.kind).toBe("replace");
      if (v.fix.kind === "replace") {
        expect(v.fix.replacement).toContain("3 minutes");
      }
    });

    it("verifies 'steps from P' as walk <= 2 minutes", () => {
      const email = draftWith("The hotel is steps from the Riverton Harbor waterfront.");
      const { claims, verdicts } = checkEmail(email, wNov);
      const locClaim = claims.find((c) => c.value.kind === "location");
      expect(locClaim).toBeDefined();
      expect(locClaim!.value).toMatchObject({ minutes: 2, mode: "walk" });
      const v = verdicts[claims.indexOf(locClaim!)];
      expect(v.result).toBe("PASS");
      expect(v.reasonCode).toBe("VERIFIED");
    });

    it("reports unknown destination as CLARIFY / NO_SOURCE", () => {
      const email = draftWith("The Riverton Art Museum is a 5-minute walk away.");
      const { claims, verdicts } = checkEmail(email, wNov);
      const locClaim = claims.find((c) => c.value.kind === "location");
      expect(locClaim).toBeDefined();
      const v = verdicts[claims.indexOf(locClaim!)];
      expect(v.result).toBe("CLARIFY");
      expect(v.reasonCode).toBe("NO_SOURCE");
    });

    it("regression exclusion: 'every 30 minutes from 4:30 am' is not a location", () => {
      const claims = extractPart("Our shuttle runs every 30 minutes from 4:30 am to midnight.", "body", { referenceDate: "2026-11-10" });
      const locClaim = claims.find((c) => c.value.kind === "location");
      expect(locClaim).toBeUndefined();
    });
  });

  /* ------------------------------------------------------------------ */
  /* Family 3: Renovation and newness                                   */
  /* ------------------------------------------------------------------ */
  describe("Renovation and newness", () => {
    it("passes when renovation is within brand policy months (e.g. 24 months)", () => {
      const email = draftWith("Relax in our newly renovated guest rooms and suites.");
      const { claims, verdicts } = checkEmail(email, wNov);
      const renClaim = claims.find((c) => c.value.kind === "renovation");
      expect(renClaim).toBeDefined();
      const v = verdicts[claims.indexOf(renClaim!)];
      expect(v.result).toBe("PASS");
      expect(v.reasonCode).toBe("VERIFIED");
    });

    it("escalates when renovation is older than brand policy (ESCALATE / CONTRADICTS_SOURCE)", () => {
      const email = draftWith("Experience our newly renovated rooms downtown.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const renClaim = claims.find((c) => c.value.kind === "renovation");
      expect(renClaim).toBeDefined();
      const v = verdicts[claims.indexOf(renClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
    });

    it("clarifies when property has no renovation record (CLARIFY / NO_SOURCE)", () => {
      const email = draftWith("Experience our freshly renovated rooms in Lisbon.");
      const { claims, verdicts } = checkEmail(email, lisbonDec);
      const renClaim = claims.find((c) => c.value.kind === "renovation");
      expect(renClaim).toBeDefined();
      const v = verdicts[claims.indexOf(renClaim!)];
      expect(v.result).toBe("CLARIFY");
      expect(v.reasonCode).toBe("NO_SOURCE");
    });

    it("regression exclusion: 'while our restaurant is renovated' / 'during the renovation' are not newness claims", () => {
      const c1 = extractPart("While our restaurant is renovated, breakfast is served on the terrace.", "body", { referenceDate: "2026-11-10" });
      expect(c1.find((c) => c.value.kind === "renovation")).toBeUndefined();
      const c2 = extractPart("During the renovation, parking remains open.", "body", { referenceDate: "2026-11-10" });
      expect(c2.find((c) => c.value.kind === "renovation")).toBeUndefined();
    });
  });

  /* ------------------------------------------------------------------ */
  /* Family 4: Reviews and ratings                                      */
  /* ------------------------------------------------------------------ */
  describe("Reviews and ratings", () => {
    it("extracts and escalates unsubstantiated review claims under FTC 16 CFR Part 465 (ESCALATE / LEGAL_RULE)", () => {
      const email = draftWith("Rated 4.8 stars by guests on Tripadvisor.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const revClaim = claims.find((c) => c.value.kind === "restricted_phrase" && c.value.category === "review_rating");
      expect(revClaim).toBeDefined();
      const v = verdicts[claims.indexOf(revClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("LEGAL_RULE");
      expect(v.matchedSourceIds).toContain("SRC-LEG-US-REVIEWS");
    });

    it("extracts top-rated, guest favorite, and star reviews", () => {
      const claims = extractPart("Stay at a top-rated hotel with five-star reviews, a guest favorite.", "body", { referenceDate: "2026-11-10" });
      const revs = claims.filter((c) => c.value.kind === "restricted_phrase" && c.value.category === "review_rating");
      expect(revs.length).toBeGreaterThanOrEqual(2);
    });
  });

  /* ------------------------------------------------------------------ */
  /* Family 5: Awards and rankings                                      */
  /* ------------------------------------------------------------------ */
  describe("Awards and rankings", () => {
    it("extracts #1 ranking and award claims as superlatives (ESCALATE / LEGAL_RULE)", () => {
      const email = draftWith("Welcome to the city's #1 nightlife hotel, an award-winning destination.");
      const { claims, verdicts } = checkEmail(email, wNov);
      const superlatives = claims.filter((c) => c.value.kind === "restricted_phrase" && c.value.category === "superlative");
      expect(superlatives.length).toBeGreaterThanOrEqual(2);
      for (const c of superlatives) {
        const v = verdicts[claims.indexOf(c)];
        expect(v.result).toBe("ESCALATE");
        expect(v.reasonCode).toBe("LEGAL_RULE");
      }
    });

    it("regression exclusion: 'awards season' is not an award", () => {
      const claims = extractPart("Celebrate the awards season with special room packages.", "body", { referenceDate: "2026-11-10" });
      const awardClaim = claims.find((c) => c.value.kind === "restricted_phrase" && c.text.includes("award"));
      expect(awardClaim).toBeUndefined();
    });
  });

  /* ------------------------------------------------------------------ */
  /* Family 6: Competitor comparisons                                   */
  /* ------------------------------------------------------------------ */
  describe("Competitor comparisons", () => {
    it("extracts competitor comparison and flags third-party mark (ESCALATE / LEGAL_RULE)", () => {
      const email = draftWith("Book direct — it's cheaper than Expedia.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const compClaim = claims.find((c) => c.value.kind === "restricted_phrase" && c.value.category === "comparison");
      expect(compClaim).toBeDefined();
      const v = verdicts[claims.indexOf(compClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("LEGAL_RULE");
    });

    it("includes Expedia, Booking.com, Hotels.com, Priceline, Kayak, Tripadvisor, Airbnb as protected marks", () => {
      const text = "Compare us to Expedia, Booking.com, Hotels.com, Priceline, Kayak, Tripadvisor and Airbnb.";
      const claims = extractPart(text, "body", { referenceDate: "2026-11-10" });
      const marks = claims.filter((c) => c.value.kind === "partner_mark");
      const names = marks.map((c) => c.text);
      expect(names).toContain("Expedia");
      expect(names).toContain("Booking.com");
      expect(names).toContain("Hotels.com");
      expect(names).toContain("Priceline");
      expect(names).toContain("Kayak");
      expect(names).toContain("Tripadvisor");
      expect(names).toContain("Airbnb");
    });
  });

  /* ------------------------------------------------------------------ */
  /* Family 7: Urgency and scarcity                                     */
  /* ------------------------------------------------------------------ */
  describe("Urgency and scarcity", () => {
    it("flags scarcity claims under FTC Act § 5 / UCPD Annex I (ESCALATE / LEGAL_RULE)", () => {
      const email = draftWith("Only 3 rooms left at this special rate.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const scClaim = claims.find((c) => c.value.kind === "urgency" && c.value.scarcity);
      expect(scClaim).toBeDefined();
      const v = verdicts[claims.indexOf(scClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("LEGAL_RULE");
      expect(v.matchedSourceIds).toContain("SRC-LEG-US-URGENCY");
      expect(v.fix.kind).toBe("remove_sentence");
    });

    it("resolves time limits and escalates when contradicted by offer window (ESCALATE / CONTRADICTS_SOURCE)", () => {
      // Sent Tuesday Oct 20; Work Week Ready booking window ends Dec 15. Stating '48 hours only' contradicts.
      const email = draftWith("Book Work Week Ready today — 48 hours only!");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const urgClaim = claims.find((c) => c.value.kind === "urgency" && !c.value.scarcity);
      expect(urgClaim).toBeDefined();
      const v = verdicts[claims.indexOf(urgClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
      expect(v.fix.kind).toBe("replace");
      if (v.fix.kind === "replace") {
        expect(v.fix.replacement).toContain("Book by");
      }
    });

    it("resolves 'ends Sunday' against send date (Oct 20 Tuesday -> Oct 25)", () => {
      const email = draftWith("Winter City Break is 15% off. Offer ends Sunday.");
      const { claims } = checkEmail(email, lisbonDec);
      const urgClaim = claims.find((c) => c.value.kind === "urgency" && !c.value.scarcity);
      expect(urgClaim).toBeDefined();
      expect(urgClaim!.value).toMatchObject({ end: "2026-11-08" });
    });

    it("passes when offer ends within urgency window", () => {
      // Black Friday Flash Sale sends 2026-11-27 and ends 2026-12-01. 'Five days only' resolves to 2026-12-02, which covers 2026-12-01.
      const bfCampaign: Campaign = {
        ...wNov,
        sendDate: "2026-11-27",
        bookingWindow: { start: "2026-11-27", end: "2026-12-01" },
        stayWindow: { start: "2026-12-04", end: "2027-02-28" },
      };
      const email = draftWith("Black Friday Flash Sale takes 30% off winter stays. Five days only. Book November 27 – December 1.");
      const { claims, verdicts } = checkEmail(email, bfCampaign);
      const urgClaim = claims.find((c) => c.text === "Five days only");
      expect(urgClaim).toBeDefined();
      const v = verdicts[claims.indexOf(urgClaim!)];
      expect(v.result).toBe("PASS");
      expect(v.reasonCode).toBe("VERIFIED");
    });

    it("regression exclusion: 'subject to availability', 'limited availability', 'book today', 'book now' are never urgency", () => {
      const claims = extractPart("Rates and offers subject to availability; limited availability applies. Book today or book now.", "body", { referenceDate: "2026-11-10" });
      const urgClaims = claims.filter((c) => c.value.kind === "urgency");
      expect(urgClaims).toHaveLength(0);
    });
  });

  /* ------------------------------------------------------------------ */
  /* Family 8: Safety net                                               */
  /* ------------------------------------------------------------------ */
  describe("Safety net", () => {
    it("unrecognized claim-like sentences become unreviewed claims", () => {
      const email = draftWith("We are rated among the top choices in hospitality.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const unreviewed = claims.find((c) => c.value.kind === "feature" && c.value.unreviewed);
      expect(unreviewed).toBeDefined();
      const v = verdicts[claims.indexOf(unreviewed!)];
      expect(v.result).toBe("CLARIFY");
      expect(v.reasonCode).toBe("NO_SOURCE");
    });
  });

  /* ------------------------------------------------------------------ */
  /* Integration tests: Holdout K red-team items (HK-12..18 & HK-21..24) */
  /* ------------------------------------------------------------------ */
  describe("Holdout K integration", () => {
    const kItems = loadCorpus("holdout-k");

    it.each(["HK-12", "HK-13", "HK-14", "HK-15", "HK-16", "HK-17", "HK-18"])("correctly flags planted issues in %s", (id) => {
      const item = kItems.find((x) => x.email.id === id)!;
      expect(item).toBeDefined();
      const ev = scoreEmail(item, staticRegistry);
      expect(ev.planted.every((p) => p.caught)).toBe(true);
      expect(ev.planted.every((p) => p.correctVerdict)).toBe(true);
      expect(ev.correct.filter((c) => c.falsePositive)).toHaveLength(0);
    });

    it.each(["HK-21", "HK-22", "HK-23", "HK-24"])("control %s passes with zero false positives", (id) => {
      const item = kItems.find((x) => x.email.id === id)!;
      expect(item).toBeDefined();
      const ev = scoreEmail(item, staticRegistry);
      expect(ev.planted).toHaveLength(0);
      expect(ev.correct.filter((c) => c.falsePositive)).toHaveLength(0);
      expect(ev.unlabeledFlags).toHaveLength(0);
      expect(ev.verdictCounts.CLARIFY ?? 0).toBe(0);
      expect(ev.verdictCounts.ESCALATE ?? 0).toBe(0);
      expect(ev.verdictCounts.PASS).toBeGreaterThan(0);
    });
  });
});
