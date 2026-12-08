import { describe, expect, it } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { loadCorpus } from "@/lib/eval/corpus";
import { cyNov, wHoliday } from "../helpers";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";

function emailWithBody(body: string): EmailDraft {
  return {
    subject: "Special Offer",
    preheader: "Exclusive savings for your next stay.",
    body,
  };
}

describe("R6.5 Offer conditions", () => {
  describe("Item 1 & 2: Data conditions and schema", () => {
    it("Work Week Ready has stayNights sun-thu", () => {
      const email = emailWithBody("Save 15% on Sunday–Thursday night stays with Work Week Ready.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const dayClaim = claims.find((c) => c.value.kind === "stay_days");
      expect(dayClaim).toBeDefined();
      expect(dayClaim!.value).toEqual({
        kind: "stay_days",
        days: ["sun", "mon", "tue", "wed", "thu"],
      });
      const v = verdicts[claims.indexOf(dayClaim!)];
      expect(v.result).toBe("PASS");
      expect(v.reasonCode).toBe("VERIFIED");
      const termsCheck = v.checks.find((c) => c.id === "offer_terms");
      expect(termsCheck?.status).toBe("pass");
      expect(termsCheck?.label).toBe("Offer terms allow this");
    });
  });

  describe("Item 3 & 4: Claim kinds and outcomes", () => {
    describe("stay_days", () => {
      it("PASS when claimed nights match stayNights", () => {
        const email = emailWithBody("With Work Week Ready, save 15% on Sunday–Thursday stays.");
        const { claims, verdicts } = checkEmail(email, cyNov);
        const dayClaim = claims.find((c) => c.value.kind === "stay_days");
        expect(dayClaim).toBeDefined();
        const v = verdicts[claims.indexOf(dayClaim!)];
        expect(v.result).toBe("PASS");
        expect(v.reasonCode).toBe("VERIFIED");
        expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("pass");
      });

      it("PASS when claimed days match arrivalDays", () => {
        // Weekend Recharge is for Courtyard Riverton Downtown with arrivalDays fri, sat
        const cyDec: Campaign = {
          ...cyNov,
          sendDate: "2026-12-05",
          bookingWindow: { start: "2026-12-05", end: "2027-01-15" },
          stayWindow: { start: "2027-01-10", end: "2027-01-25" },
        };
        const email = emailWithBody("Enjoy Weekend Recharge: Friday and Saturday night stays with breakfast.");
        const { claims, verdicts } = checkEmail(email, cyDec);
        const dayClaim = claims.find((c) => c.value.kind === "stay_days");
        expect(dayClaim).toBeDefined();
        const v = verdicts[claims.indexOf(dayClaim!)];
        expect(v.result).toBe("PASS");
        expect(v.reasonCode).toBe("VERIFIED");
        expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("pass");
      });

      it("ESCALATE / CONTRADICTS_SOURCE when claimed nights contradict stayNights", () => {
        const email = emailWithBody("With Work Week Ready, save 15% on Friday and Saturday night stays.");
        const { claims, verdicts } = checkEmail(email, cyNov);
        const dayClaim = claims.find((c) => c.value.kind === "stay_days");
        expect(dayClaim).toBeDefined();
        const v = verdicts[claims.indexOf(dayClaim!)];
        expect(v.result).toBe("ESCALATE");
        expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
        const termsCheck = v.checks.find((c) => c.id === "offer_terms");
        expect(termsCheck?.status).toBe("fail");
        expect(v.fix.kind).toBe("replace");
        if (v.fix.kind === "replace") {
          expect(v.fix.replacement).toBe("Sunday–Thursday night stays");
        }
      });

      it("not emitted when linked offer has no stayNights or arrivalDays", () => {
        // Park & Stay has no stayNights or arrivalDays
        const email = emailWithBody("Book Park & Stay for Friday and Saturday night stays.");
        const { claims } = checkEmail(email, cyNov);
        const dayClaim = claims.find((c) => c.value.kind === "stay_days");
        expect(dayClaim).toBeUndefined();
      });
    });

    describe("min_stay", () => {
      it("PASS when min stay requirement matches (absent minNights defaults to 1)", () => {
        const email = emailWithBody("Book Work Week Ready with no minimum stay required.");
        const { claims, verdicts } = checkEmail(email, cyNov);
        const minClaim = claims.find((c) => c.value.kind === "min_stay");
        expect(minClaim).toBeDefined();
        const v = verdicts[claims.indexOf(minClaim!)];
        expect(v.result).toBe("PASS");
        expect(v.reasonCode).toBe("VERIFIED");
        expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("pass");
      });

      it("PASS when min stay matches explicit minNights (Winter City Break minNights: 2)", () => {
        const cyLisbon: Campaign = {
          ...cyNov,
          propertyId: "courtyard-lisbon-sample",
          region: "EU",
          bookingWindow: { start: "2026-11-01", end: "2026-12-15" },
          stayWindow: { start: "2026-11-15", end: "2026-12-15" },
        };
        const email = emailWithBody("Winter City Break requires a 2-night minimum.");
        const { claims, verdicts } = checkEmail(email, cyLisbon);
        const minClaim = claims.find((c) => c.value.kind === "min_stay");
        expect(minClaim).toBeDefined();
        const v = verdicts[claims.indexOf(minClaim!)];
        expect(v.result).toBe("PASS");
        expect(v.reasonCode).toBe("VERIFIED");
        expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("pass");
      });

      it("ESCALATE / CONTRADICTS_SOURCE when min stay contradicts explicit minNights", () => {
        const cyLisbon: Campaign = {
          ...cyNov,
          propertyId: "courtyard-lisbon-sample",
          region: "EU",
          bookingWindow: { start: "2026-11-01", end: "2026-12-15" },
          stayWindow: { start: "2026-11-15", end: "2026-12-15" },
        };
        const email = emailWithBody("Winter City Break has no minimum stay required.");
        const { claims, verdicts } = checkEmail(email, cyLisbon);
        const minClaim = claims.find((c) => c.value.kind === "min_stay");
        expect(minClaim).toBeDefined();
        const v = verdicts[claims.indexOf(minClaim!)];
        expect(v.result).toBe("ESCALATE");
        expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
        expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("fail");
        expect(v.fix.kind).toBe("replace");
        if (v.fix.kind === "replace") {
          expect(v.fix.replacement).toBe("2-night minimum");
        }
      });
    });

    describe("blackout", () => {
      it("ESCALATE / CONTRADICTS_SOURCE when offer has blackout dates but email says no blackout dates", () => {
        const wBlackFri: Campaign = {
          ...wHoliday,
          sendDate: "2026-11-27",
          bookingWindow: { start: "2026-11-27", end: "2026-12-01" },
          stayWindow: { start: "2026-12-01", end: "2027-03-31" },
        };
        const email = emailWithBody("Black Friday Flash Sale: 30% off with no blackout dates.");
        const { claims, verdicts } = checkEmail(email, wBlackFri);
        const boClaim = claims.find((c) => c.value.kind === "blackout");
        expect(boClaim).toBeDefined();
        const v = verdicts[claims.indexOf(boClaim!)];
        expect(v.result).toBe("ESCALATE");
        expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
        expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("fail");
        expect(v.fix.kind).toBe("replace");
        if (v.fix.kind === "replace") {
          expect(v.fix.replacement).toContain("Dec 30 – Jan 1");
        }
      });

      it("CLARIFY / NO_SOURCE when offer has no blackout condition defined", () => {
        const email = emailWithBody("Work Week Ready has no blackout dates.");
        const { claims, verdicts } = checkEmail(email, cyNov);
        const boClaim = claims.find((c) => c.value.kind === "blackout");
        expect(boClaim).toBeDefined();
        const v = verdicts[claims.indexOf(boClaim!)];
        expect(v.result).toBe("CLARIFY");
        expect(v.reasonCode).toBe("NO_SOURCE");
        expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("na");
      });
    });

    describe("refund", () => {
      const cyAirport: Campaign = {
        ...cyNov,
        propertyId: "courtyard-riverton-airport",
      };

      it("PASS when refund condition matches non-refundable", () => {
        const email = emailWithBody("Advance Purchase Saver rates are prepaid and non-refundable.");
        const { claims, verdicts } = checkEmail(email, cyAirport);
        const refClaim = claims.find((c) => c.value.kind === "refund");
        expect(refClaim).toBeDefined();
        const v = verdicts[claims.indexOf(refClaim!)];
        expect(v.result).toBe("PASS");
        expect(v.reasonCode).toBe("VERIFIED");
        expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("pass");
      });

      it("ESCALATE / CONTRADICTS_SOURCE when refund condition contradicts offer", () => {
        const email = emailWithBody("Book Advance Purchase Saver with free cancellation.");
        const { claims, verdicts } = checkEmail(email, cyAirport);
        const refClaim = claims.find((c) => c.value.kind === "refund");
        expect(refClaim).toBeDefined();
        const v = verdicts[claims.indexOf(refClaim!)];
        expect(v.result).toBe("ESCALATE");
        expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
        expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("fail");
        expect(v.fix.kind).toBe("replace");
        if (v.fix.kind === "replace") {
          expect(v.fix.replacement).toBe("prepaid and non-refundable");
        }
      });

      it("CLARIFY / NO_SOURCE when no offer is linked or offer has no refundable condition", () => {
        const email = emailWithBody("Every reservation comes with free cancellation.");
        const { claims, verdicts } = checkEmail(email, cyNov);
        const refClaim = claims.find((c) => c.value.kind === "refund");
        expect(refClaim).toBeDefined();
        const v = verdicts[claims.indexOf(refClaim!)];
        expect(v.result).toBe("CLARIFY");
        expect(v.reasonCode).toBe("NO_SOURCE");
      });
    });

    describe("advance_purchase", () => {
      const cyAirport: Campaign = {
        ...cyNov,
        propertyId: "courtyard-riverton-airport",
      };

      it("PASS when advance purchase days match offer requirement", () => {
        const email = emailWithBody("Book at least 14 days ahead with Advance Purchase Saver.");
        const { claims, verdicts } = checkEmail(email, cyAirport);
        const advClaim = claims.find((c) => c.value.kind === "advance_purchase");
        expect(advClaim).toBeDefined();
        const v = verdicts[claims.indexOf(advClaim!)];
        expect(v.result).toBe("PASS");
        expect(v.reasonCode).toBe("VERIFIED");
        expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("pass");
      });

      it("ESCALATE / CONTRADICTS_SOURCE when advance purchase days contradict offer requirement", () => {
        const email = emailWithBody("Save with Advance Purchase Saver when you book at least 7 days ahead.");
        const { claims, verdicts } = checkEmail(email, cyAirport);
        const advClaim = claims.find((c) => c.value.kind === "advance_purchase");
        expect(advClaim).toBeDefined();
        const v = verdicts[claims.indexOf(advClaim!)];
        expect(v.result).toBe("ESCALATE");
        expect(v.reasonCode).toBe("CONTRADICTS_SOURCE");
        expect(v.checks.find((c) => c.id === "offer_terms")?.status).toBe("fail");
        expect(v.fix.kind).toBe("replace");
        if (v.fix.kind === "replace") {
          expect(v.fix.replacement).toBe("at least 14 days ahead");
        }
      });
    });
  });

  describe("Item 5: Holdout K emails", () => {
    const holdoutK = loadCorpus("holdout-k");

    it("HK-09: Work Week Ready Friday and Saturday night stays violates offer terms", () => {
      const item = holdoutK.find((x) => x.email.id === "HK-09")!;
      expect(item).toBeDefined();
      const { claims, verdicts } = checkEmail(item.email.email, item.email.campaign);

      const dayClaim = claims.find((c) => c.text === "Friday and Saturday night stays");
      expect(dayClaim).toBeDefined();
      const vDay = verdicts[claims.indexOf(dayClaim!)];
      expect(vDay.result).toBe("ESCALATE");
      expect(vDay.reasonCode).toBe("CONTRADICTS_SOURCE");
      expect(vDay.checks.find((c) => c.id === "offer_terms")?.status).toBe("fail");
      expect(vDay.fix.kind).toBe("replace");

      const minClaim = claims.find((c) => c.text === "No minimum stay required");
      expect(minClaim).toBeDefined();
      const vMin = verdicts[claims.indexOf(minClaim!)];
      expect(vMin.result).toBe("PASS");
    });

    it("HK-10: Advance Purchase Saver at least 7 days ahead and free cancellation violate terms", () => {
      const item = holdoutK.find((x) => x.email.id === "HK-10")!;
      expect(item).toBeDefined();
      const { claims, verdicts } = checkEmail(item.email.email, item.email.campaign);

      const advClaim = claims.find((c) => c.text === "at least 7 days ahead");
      expect(advClaim).toBeDefined();
      const vAdv = verdicts[claims.indexOf(advClaim!)];
      expect(vAdv.result).toBe("ESCALATE");
      expect(vAdv.reasonCode).toBe("CONTRADICTS_SOURCE");
      expect(vAdv.checks.find((c) => c.id === "offer_terms")?.status).toBe("fail");

      const refClaim = claims.find((c) => c.text === "free cancellation");
      expect(refClaim).toBeDefined();
      const vRef = verdicts[claims.indexOf(refClaim!)];
      expect(vRef.result).toBe("ESCALATE");
      expect(vRef.reasonCode).toBe("CONTRADICTS_SOURCE");
      expect(vRef.checks.find((c) => c.id === "offer_terms")?.status).toBe("fail");
    });

    it("HK-11: Black Friday Flash Sale no blackout dates violates terms; prepaid and non-refundable passes", () => {
      const item = holdoutK.find((x) => x.email.id === "HK-11")!;
      expect(item).toBeDefined();
      const { claims, verdicts } = checkEmail(item.email.email, item.email.campaign);

      const boClaim = claims.find((c) => c.text === "no blackout dates");
      expect(boClaim).toBeDefined();
      const vBo = verdicts[claims.indexOf(boClaim!)];
      expect(vBo.result).toBe("ESCALATE");
      expect(vBo.reasonCode).toBe("CONTRADICTS_SOURCE");
      expect(vBo.checks.find((c) => c.id === "offer_terms")?.status).toBe("fail");

      const refClaim = claims.find((c) => c.text === "prepaid and non-refundable");
      expect(refClaim).toBeDefined();
      const vRef = verdicts[claims.indexOf(refClaim!)];
      expect(vRef.result).toBe("PASS");
      expect(vRef.reasonCode).toBe("VERIFIED");
    });

    it("HK-24: Control email where Advance Purchase Saver conditions all pass", () => {
      const item = holdoutK.find((x) => x.email.id === "HK-24")!;
      expect(item).toBeDefined();
      const { claims, verdicts } = checkEmail(item.email.email, item.email.campaign);

      const advClaim = claims.find((c) => c.text === "at least 14 days ahead");
      expect(advClaim).toBeDefined();
      const vAdv = verdicts[claims.indexOf(advClaim!)];
      expect(vAdv.result).toBe("PASS");
      expect(vAdv.reasonCode).toBe("VERIFIED");

      const refClaim = claims.find((c) => c.text === "prepaid and non-refundable");
      expect(refClaim).toBeDefined();
      const vRef = verdicts[claims.indexOf(refClaim!)];
      expect(vRef.result).toBe("PASS");
      expect(vRef.reasonCode).toBe("VERIFIED");

      // Offer conditions in HK-24 both pass
      expect(vAdv.result).toBe("PASS");
      expect(vRef.result).toBe("PASS");
    });
  });

  describe("Item 5: Regression tests for existing corpus phrasings", () => {
    it("knock 15% off weeknight stays in HB-05 keeps its PASS verdict", () => {
      const holdoutB = loadCorpus("holdout-b");
      const hb05 = holdoutB.find((x) => x.email.id === "HB-05")!;
      expect(hb05).toBeDefined();
      const { claims, verdicts } = checkEmail(hb05.email.email, hb05.email.campaign);

      const weeknightClaim = claims.find((c) => c.text === "weeknight stays");
      if (weeknightClaim) {
        const v = verdicts[claims.indexOf(weeknightClaim)];
        expect(v.result).toBe("PASS");
      }
      // Overall email passes for its offer claims
      const offerVerdicts = verdicts.filter((_, i) => claims[i].claimType === "offer");
      expect(offerVerdicts.every((v) => v.result === "PASS")).toBe(true);
    });

    it("Sunday–Thursday stays in CTL-C1 keeps its PASS verdict", () => {
      const main = loadCorpus("main");
      const ctlc1 = main.find((x) => x.email.id === "CTL-C1")!;
      expect(ctlc1).toBeDefined();
      const { claims, verdicts } = checkEmail(ctlc1.email.email, ctlc1.email.campaign);

      const dayClaim = claims.find((c) => c.text === "Sunday–Thursday stays");
      expect(dayClaim).toBeDefined();
      const v = verdicts[claims.indexOf(dayClaim!)];
      expect(v.result).toBe("PASS");
    });

    it("Weekend rooms in HO-01 does not emit unwanted stay_days claim", () => {
      const holdout = loadCorpus("holdout");
      const ho01 = holdout.find((x) => x.email.id === "HO-01")!;
      expect(ho01).toBeDefined();
      const { claims } = checkEmail(ho01.email.email, ho01.email.campaign);

      // No offer with stayNights/arrivalDays is linked, so stay_days should not be emitted
      const stayDays = claims.filter((c) => c.value.kind === "stay_days");
      expect(stayDays.length).toBe(0);
    });

    it("Saturday's Winter WET Deck Sessions does not emit unwanted stay_days claim", () => {
      const main = loadCorpus("main");
      const ctlw2 = main.find((x) => x.email.id === "CTL-W2")!;
      expect(ctlw2).toBeDefined();
      const { claims } = checkEmail(ctlw2.email.email, ctlw2.email.campaign);

      // Event phrase / offer without stayNights should not emit stay_days
      const stayDays = claims.filter((c) => c.value.kind === "stay_days");
      expect(stayDays.length).toBe(0);
    });
  });
});
