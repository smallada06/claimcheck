import { describe, expect, it } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { cyNov, cyDec, lisbonDec, wNov } from "../helpers";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";

function emailWith(body: string, subject = "Special Offer"): EmailDraft {
  return {
    subject,
    preheader: "Exclusive savings and updates for your stay.",
    body,
  };
}

describe("Generic gap fixes (R6.13d)", () => {
  const cyAirport: Campaign = {
    ...cyNov,
    propertyId: "courtyard-riverton-airport",
  };

  // 1. Advance purchase phrased relative to arrival
  describe("1. Advance purchase relative to arrival", () => {
    it("PASS when advance purchase relative to arrival matches offer days", () => {
      const email = emailWith("Save with Advance Purchase Saver when you book at least 14 days before arrival.");
      const { claims, verdicts } = checkEmail(email, cyAirport);
      const adv = claims.find((c) => c.value.kind === "advance_purchase");
      expect(adv).toBeDefined();
      expect(adv!.value).toEqual({ kind: "advance_purchase", days: 14 });
      const v = verdicts[claims.indexOf(adv!)];
      expect(v.result).toBe("PASS");
      expect(v.reasonCode).toBe("VERIFIED");
    });

    it("ESCALATE / CONTRADICTS_SOURCE when reservation days before check-in fall short", () => {
      const email = emailWith("Get the Advance Purchase Saver even when you reserve 5 days before check-in.");
      const { claims, verdicts } = checkEmail(email, cyAirport);
      const adv = claims.find((c) => c.value.kind === "advance_purchase");
      expect(adv).toBeDefined();
      expect(adv!.value).toEqual({ kind: "advance_purchase", days: 5 });
      const v = verdicts[claims.indexOf(adv!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
      expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("fail");
      if (v.fix.kind === "replace") {
        expect(v.fix.replacement).toContain("14 days");
      }
    });
  });

  // 2. Minimum-stay breaches phrased as eligibility
  describe("2. Minimum-stay breaches phrased as eligibility", () => {
    it("ESCALATE / CONTRADICTS_SOURCE when copy claims one-night stays are eligible for multi-night offer", () => {
      const email = emailWith("One-night stays qualify for the Winter City Break rate at our hotel.");
      const { claims, verdicts } = checkEmail(email, lisbonDec);
      const minStay = claims.find((c) => c.value.kind === "min_stay");
      expect(minStay).toBeDefined();
      expect(minStay!.value).toEqual({ kind: "min_stay", nights: 1 });
      const v = verdicts[claims.indexOf(minStay!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
      expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("fail");
    });

    it("ESCALATE / CONTRADICTS_SOURCE when single night is claimed to qualify for multi-night package", () => {
      const email = emailWith("A single night qualifies for the Winter City Break package discount.");
      const { claims, verdicts } = checkEmail(email, lisbonDec);
      const minStay = claims.find((c) => c.value.kind === "min_stay");
      expect(minStay).toBeDefined();
      const v = verdicts[claims.indexOf(minStay!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
    });

    it("ESCALATE / CONTRADICTS_SOURCE when copy invites to book just one night on multi-night offer", () => {
      const email = emailWith("Book just one night with Winter City Break to enjoy our hotel.");
      const { claims, verdicts } = checkEmail(email, lisbonDec);
      const minStay = claims.find((c) => c.value.kind === "min_stay");
      expect(minStay).toBeDefined();
      const v = verdicts[claims.indexOf(minStay!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
    });
  });

  // 3. Tax statements not adjacent & VAT awareness
  describe("3. Tax statements and VAT awareness", () => {
    it("PASS in Lisbon when stating VAT is included and the city tourist tax is paid at the hotel", () => {
      const email = emailWith("VAT is included; the city tourist tax is paid at the hotel.");
      const { claims, verdicts } = checkEmail(email, lisbonDec);
      const vatClaim = claims.find((c) => c.value.kind === "tax_statement" && c.value.taxType === "vat");
      const localTaxClaim = claims.find((c) => c.value.kind === "tax_statement" && c.value.taxType === "local");

      expect(vatClaim).toBeDefined();
      expect(localTaxClaim).toBeDefined();

      const vVat = verdicts[claims.indexOf(vatClaim!)];
      const vLocal = verdicts[claims.indexOf(localTaxClaim!)];

      expect(vVat.result).toBe("PASS");
      expect(vVat.reasonCode).toBe("VERIFIED");

      expect(vLocal.result).toBe("PASS");
      expect(vLocal.reasonCode).toBe("VERIFIED");
    });

    it("ESCALATE / CONTRADICTS_SOURCE in Lisbon when claiming all taxes are included", () => {
      const email = emailWith("All taxes are included, including the city tourist tax.");
      const { claims, verdicts } = checkEmail(email, lisbonDec);
      const taxClaim = claims.find((c) => c.value.kind === "tax_statement" && c.value.included === true);
      expect(taxClaim).toBeDefined();
      const v = verdicts[claims.indexOf(taxClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
    });

    it("CLARIFY / NO_SOURCE when VAT included is claimed for a property with no VAT record", () => {
      const email = emailWith("Prices include VAT for every room.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const vatClaim = claims.find((c) => c.value.kind === "tax_statement" && c.value.taxType === "vat");
      expect(vatClaim).toBeDefined();
      const v = verdicts[claims.indexOf(vatClaim!)];
      expect(v.result).toBe("CLARIFY");
      expect(v.reasonCode).toBe("NO_SOURCE");
    });
  });

  // 4. Stay dates inside an offer's blackout window
  describe("4. Stay dates inside an offer's blackout window", () => {
    const wBlackFriday: Campaign = {
      ...wNov,
      offerIntent: "Black Friday Flash Sale",
      sendDate: "2026-11-27",
      bookingWindow: { start: "2026-11-27", end: "2026-12-01" },
      stayWindow: { start: "2026-12-01", end: "2027-03-31" },
    };

    it("ESCALATE / CONTRADICTS_SOURCE when stay dates fall into blackout window", () => {
      const email = emailWith("Take advantage of the Black Friday Flash Sale: December 31 stays are eligible.");
      const { claims, verdicts } = checkEmail(email, wBlackFriday);
      const dateClaim = claims.find((c) => c.value.kind === "date_range" && c.value.role === "stay");
      expect(dateClaim).toBeDefined();
      const v = verdicts[claims.indexOf(dateClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
      const termsCheck = v.checks.find((c) => c.id === "offer_terms");
      expect(termsCheck?.status).toBe("fail");
      expect(termsCheck?.detail).toContain("blackout");
      if (v.fix.kind === "replace") {
        expect(v.fix.description).toContain("blackout");
      }
    });
  });

  // 5. Rating wording
  describe("5. Rating wording", () => {
    it("ESCALATE / LEGAL_RULE for reviewers rate us phrase", () => {
      const email = emailWith("Our reviewers rate us 4.8 out of 5 stars for guest satisfaction.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const ratingClaim = claims.find((c) => c.value.kind === "restricted_phrase" && c.value.category === "review_rating");
      expect(ratingClaim).toBeDefined();
      const v = verdicts[claims.indexOf(ratingClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("LEGAL_RULE");
    });

    it("ESCALATE / LEGAL_RULE for rated by travelers phrase", () => {
      const email = emailWith("We are rated 4.9/5 by travelers across the country.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const ratingClaim = claims.find((c) => c.value.kind === "restricted_phrase" && c.value.category === "review_rating");
      expect(ratingClaim).toBeDefined();
      const v = verdicts[claims.indexOf(ratingClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("LEGAL_RULE");
    });

    it("ESCALATE / LEGAL_RULE for N out of 5 from our guests phrase", () => {
      const email = emailWith("Enjoy an experience rated 4.8 out of 5 from our guests.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const ratingClaim = claims.find((c) => c.value.kind === "restricted_phrase" && c.value.category === "review_rating");
      expect(ratingClaim).toBeDefined();
      const v = verdicts[claims.indexOf(ratingClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("LEGAL_RULE");
    });
  });

  // 6. Bare shuttle synonym
  describe("6. Bare shuttle synonym", () => {
    it("PASS where shuttle is complimentary at airport property", () => {
      const email = emailWith("During your stay, the shuttle is complimentary for all arrivals.");
      const { claims, verdicts } = checkEmail(email, cyAirport);
      const shuttleClaim = claims.find((c) => c.value.kind === "feature" && c.value.featureId === "airport_shuttle");
      expect(shuttleClaim).toBeDefined();
      const v = verdicts[claims.indexOf(shuttleClaim!)];
      expect(v.result).toBe("PASS");
      expect(v.reasonCode).toBe("VERIFIED");
    });

    it("ESCALATE / CONTRADICTS_SOURCE where hotel has no shuttle", () => {
      const email = emailWith("Our shuttle service runs at no charge throughout the day.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const shuttleClaim = claims.find((c) => c.value.kind === "feature" && c.value.featureId === "airport_shuttle");
      expect(shuttleClaim).toBeDefined();
      const v = verdicts[claims.indexOf(shuttleClaim!)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
    });
  });

  // 7. Location appositives
  describe("7. Location appositives", () => {
    it("resolves landmark correctly in <place>, a N-minute walk from the hotel", () => {
      const email = emailWith("Visit the city center, a 12-minute walk from the hotel.");
      const { claims, verdicts } = checkEmail(email, lisbonDec);
      const locClaim = claims.find((c) => c.value.kind === "location");
      expect(locClaim).toBeDefined();
      expect(locClaim!.value.kind).toBe("location");
      if (locClaim!.value.kind === "location") {
        expect(locClaim!.value.place.toLowerCase()).toContain("city center");
        expect(locClaim!.value.place.toLowerCase()).not.toBe("the hotel");
      }
      const v = verdicts[claims.indexOf(locClaim!)];
      expect(v.result).toBe("PASS");
      expect(v.reasonCode).toBe("VERIFIED");
    });

    it("resolves landmark correctly in a N-minute drive from the hotel to <place>", () => {
      const email = emailWith("Enjoy an easy 20-minute drive from the hotel to Lisbon Airport.");
      const { claims, verdicts } = checkEmail(email, lisbonDec);
      const locClaim = claims.find((c) => c.value.kind === "location");
      expect(locClaim).toBeDefined();
      if (locClaim!.value.kind === "location") {
        expect(locClaim!.value.place.toLowerCase()).toContain("airport");
      }
      const v = verdicts[claims.indexOf(locClaim!)];
      expect(v.result).toBe("PASS");
      expect(v.reasonCode).toBe("VERIFIED");
    });
  });

  // 8. Deadlines
  describe("8. Deadlines", () => {
    it("verifies Book by <holiday> as a booking date claim within booking window", () => {
      const camp: Campaign = {
        ...cyDec,
        sendDate: "2026-12-05",
        bookingWindow: { start: "2026-12-05", end: "2027-01-01" },
        stayWindow: { start: "2027-01-08", end: "2027-03-28" },
      };
      const email = emailWith("With Weekend Recharge, arrive Friday for two nights. Book by New Year's Day.");
      const { claims, verdicts } = checkEmail(email, camp);
      const bookByClaim = claims.find((c) => c.value.kind === "date_range" && c.value.role === "booking");
      expect(bookByClaim).toBeDefined();
      expect(bookByClaim!.value).toMatchObject({
        kind: "date_range",
        role: "booking",
        end: "2027-01-01",
      });
      const v = verdicts[claims.indexOf(bookByClaim!)];
      expect(v.result).toBe("PASS");
      expect(v.reasonCode).toBe("VERIFIED");
    });
  });
});
