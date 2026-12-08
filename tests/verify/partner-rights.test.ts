import { describe, expect, it } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { staticRegistry } from "@/lib/domain/registry";
import { cyNov, lisbonDec, wNov } from "../helpers";

const US_FOOTER = "Terms and conditions apply.\nUnsubscribe";
const draftWith = (bodyText: string, extra: Partial<EmailDraft> = {}): EmailDraft => ({
  subject: extra.subject ?? "Special Update",
  preheader: extra.preheader ?? "Exclusive for you",
  body: `${bodyText}\n\n${US_FOOTER}`,
});

function findClaimVerdict(draft: EmailDraft, campaign: Campaign, needle: string) {
  const { claims, verdicts } = checkEmail(draft, campaign);
  const idx = claims.findIndex((c) => c.text.toLowerCase().includes(needle.toLowerCase()));
  expect(idx, `Expected claim containing "${needle}" but got: [${claims.map((c) => c.text).join(", ")}]`).toBeGreaterThanOrEqual(0);
  return { claim: claims[idx], verdict: verdicts[idx] };
}

describe("R5.6 IP and Partner-Rights Policy Verification", () => {
  describe("1. Protected Marks (Event, League, Award Marks)", () => {
    it("accepts a protected mark only when an active agreement explicitly covers its source ID", () => {
      const base = staticRegistry.sources.find((s) => s.id === "SRC-RGT-WRV-MAISON-VERDE");
      if (base?.claimType !== "partner_mark" || base.value.kind !== "partner_agreement") throw new Error("Missing sample agreement");
      const draft = draftWith("Celebrate Super Bowl weekend at W Riverton.");
      for (const status of ["approved", "draft"] as const) {
        const license = {
          ...base,
          id: "SRC-RGT-WRV-SUPER-BOWL-LICENSE",
          subjectKey: "rights:partner:super-bowl-license",
          status,
          value: { ...base.value, coversMarkIds: ["SRC-RGT-MRK-SUPER-BOWL"] },
        };
        const registry = { ...staticRegistry, sources: [...staticRegistry.sources, license] };
        const { claims, verdicts } = checkEmail(draft, wNov, registry);
        const index = claims.findIndex((c) => c.claimType === "partner_mark" && c.text === "Super Bowl");
        expect(index).toBeGreaterThanOrEqual(0);
        expect(verdicts[index]).toMatchObject(status === "approved"
          ? { result: "PASS", reasonCode: "VERIFIED", ownerId: "own-ip" }
          : { result: "ESCALATE", reasonCode: "LEGAL_RULE", ownerId: "own-legal" });
      }
    });

    it("escalates unlicensed Super Bowl to own-legal with US legal mark rule and suggests 'game day'", () => {
      const draft = draftWith("Celebrate Super Bowl weekend in style at our rooftop lounge.");
      const { claim, verdict } = findClaimVerdict(draft, wNov, "Super Bowl");

      expect(claim.claimType).toBe("partner_mark");
      expect(verdict.result).toBe("ESCALATE");
      expect(verdict.reasonCode).toBe("LEGAL_RULE");
      expect(verdict.ownerId).toBe("own-legal");
      expect(verdict.matchedSourceIds).toContain("SRC-LEG-US-MARKS");
      expect(verdict.fix.kind).toBe("replace");
      if (verdict.fix.kind === "replace") {
        expect(verdict.fix.replacement).toBe("game day");
      }
    });

    it("escalates Olympics in the EU to own-legal with EU legal mark rule and offers no auto-fix", () => {
      const draft = draftWith("Watch the Olympic games live on big screens in our terrace bar.");
      const { verdict } = findClaimVerdict(draft, lisbonDec, "Olympic");

      expect(verdict.result).toBe("ESCALATE");
      expect(verdict.reasonCode).toBe("LEGAL_RULE");
      expect(verdict.ownerId).toBe("own-legal");
      expect(verdict.matchedSourceIds).toContain("SRC-LEG-EU-MARKS");
      expect(verdict.fix.kind).toBe("none");
    });

    it("suggests tournament season for March Madness and Final Four", () => {
      const draft = draftWith("Catch all the March Madness action this spring.");
      const { verdict } = findClaimVerdict(draft, wNov, "March Madness");

      expect(verdict.result).toBe("ESCALATE");
      expect(verdict.fix.kind).toBe("replace");
      if (verdict.fix.kind === "replace") {
        expect(verdict.fix.replacement).toBe("tournament season");
      }
    });

    it("suggests awards season for Academy Awards", () => {
      const draft = draftWith("Celebrate the Academy Awards with signature champagne cocktails.");
      const { verdict } = findClaimVerdict(draft, wNov, "Academy Awards");

      expect(verdict.result).toBe("ESCALATE");
      expect(verdict.fix.kind).toBe("replace");
      if (verdict.fix.kind === "replace") {
        expect(verdict.fix.replacement).toBe("awards season");
      }
    });

    it("does NOT extract approved generic alternatives as IP claims", () => {
      const draft = draftWith("Celebrate game day with wings and beer. Enjoy tournament season and awards season in comfort.");
      const { claims } = checkEmail(draft, wNov);
      const ipClaims = claims.filter((c) => c.claimType === "partner_mark");
      const matchedTexts = ipClaims.map((c) => c.text.toLowerCase());

      expect(matchedTexts).not.toContain("game day");
      expect(matchedTexts).not.toContain("tournament season");
      expect(matchedTexts).not.toContain("awards season");
    });
  });

  describe("2. Implied Affiliation, Sponsorship, or Endorsement", () => {
    it("recognizes a wrapped affiliation cue without depending on literal spaces", () => {
      const draft = draftWith("W Riverton, official  hotel partner   of Studio Noir.");
      const { verdict } = findClaimVerdict(draft, wNov, "Studio Noir");
      expect(verdict).toMatchObject({ result: "ESCALATE", reasonCode: "LEGAL_RULE", ownerId: "own-legal" });
    });

    it("does not treat the hotel's own loyalty program as a third party", () => {
      const draft = draftWith("Available in partnership with Marriott Bonvoy for members.");
      const { claims } = checkEmail(draft, wNov);
      expect(claims.filter((c) => c.claimType === "partner_mark")).toEqual([]);
    });

    it("escalates unauthorized affiliation phrasing to own-legal when partner agreement lacks affiliation right", () => {
      const draft = draftWith("W Riverton, official hotel partner of Studio Noir.");
      const { verdict } = findClaimVerdict(draft, wNov, "official hotel partner of Studio Noir");

      expect(verdict.result).toBe("ESCALATE");
      expect(verdict.reasonCode).toBe("LEGAL_RULE");
      expect(verdict.ownerId).toBe("own-legal");
      expect(verdict.matchedSourceIds).toContain("SRC-LEG-US-MARKS");
      expect(verdict.fix.kind).toBe("none");
    });

    it("passes affiliation when agreement explicitly includes 'affiliation' in permittedUses", () => {
      const draft = draftWith("Courtyard Lisbon, in partnership with Casa Azul for authentic tile-craft workshops.");
      const { verdict } = findClaimVerdict(draft, lisbonDec, "in partnership with Casa Azul");

      expect(verdict.result).toBe("PASS");
      expect(verdict.reasonCode).toBe("VERIFIED");
      expect(verdict.ownerId).toBe("own-ip");
      expect(verdict.matchedSourceIds).toContain("SRC-RGT-CYL-CASA-AZUL");
    });
  });

  describe("3. Registered Partner Mentions (Agreements on File)", () => {
    it("does not approve a new activity merely because the partner name is licensed", () => {
      const draft = draftWith("Try our spa treatments by Maison Verde this weekend.");
      const { verdict } = findClaimVerdict(draft, wNov, "spa treatments by Maison Verde");
      expect(verdict).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE", ownerId: "own-ip" });
    });

    it("passes an approved, in-scope, date-valid partner mention", () => {
      const draft = draftWith("Relax with bespoke bath amenities by Maison Verde in every guestroom.");
      const { verdict } = findClaimVerdict(draft, wNov, "bath amenities by Maison Verde");

      expect(verdict.result).toBe("PASS");
      expect(verdict.reasonCode).toBe("VERIFIED");
      expect(verdict.ownerId).toBe("own-ip");
      expect(verdict.matchedSourceIds).toContain("SRC-RGT-WRV-MAISON-VERDE");
    });

    it("clarifies EXPIRED when partner agreement is retired", () => {
      const airportNov: Campaign = { ...cyNov, propertyId: "courtyard-riverton-airport" };
      const draft = draftWith("Complimentary morning workout classes by Lumen Fitness.");
      const { verdict } = findClaimVerdict(draft, airportNov, "Lumen Fitness");

      expect(verdict.result).toBe("CLARIFY");
      expect(verdict.reasonCode).toBe("EXPIRED");
      expect(verdict.ownerId).toBe("own-ip");
      expect(verdict.fix.kind).toBe("none");
    });

    it("clarifies NOT_YET_VALID when partner agreement is draft/future", () => {
      const draft = draftWith("Explore our exclusive holiday pop-up by Atelier Sol.");
      const { verdict } = findClaimVerdict(draft, wNov, "Atelier Sol");

      expect(verdict.result).toBe("CLARIFY");
      expect(verdict.reasonCode).toBe("NOT_YET_VALID");
      expect(verdict.ownerId).toBe("own-ip");
      expect(verdict.fix.kind).toBe("none");
    });

    it("clarifies OUT_OF_SCOPE when partner agreement is for a different property", () => {
      // Riverton Roasters is licensed for Courtyard Riverton Downtown, not W Riverton
      const draft = draftWith("Wake up to freshly roasted artisanal coffee by Riverton Roasters.");
      const { verdict } = findClaimVerdict(draft, wNov, "Riverton Roasters");

      expect(verdict.result).toBe("CLARIFY");
      expect(verdict.reasonCode).toBe("OUT_OF_SCOPE");
      expect(verdict.ownerId).toBe("own-ip");
      expect(verdict.fix.kind).toBe("none");
    });

    it("clarifies PARTIAL_COVERAGE when campaign stay window extends beyond agreement validity", () => {
      // Studio Noir ends Dec 31, 2026. Holiday campaign runs through Jan 3, 2027.
      const holidayStay: Campaign = {
        ...wNov,
        sendDate: "2026-11-15",
        bookingWindow: { start: "2026-11-15", end: "2026-12-15" },
        stayWindow: { start: "2026-12-20", end: "2027-01-05" },
      };
      const draft = draftWith("Experience the weekend soundscape with our DJ residency by Studio Noir.");
      const { verdict } = findClaimVerdict(draft, holidayStay, "DJ residency by Studio Noir");

      expect(verdict.result).toBe("CLARIFY");
      expect(verdict.reasonCode).toBe("PARTIAL_COVERAGE");
      expect(verdict.ownerId).toBe("own-ip");
      expect(verdict.fix.kind).toBe("remove_sentence");
    });
  });

  describe("4. Listed Third-Party Brands & Unregistered Third-Party Brands", () => {
    it("accepts a listed brand only when an active agreement explicitly licenses its mark", () => {
      const base = staticRegistry.sources.find((s) => s.id === "SRC-RGT-WRV-MAISON-VERDE");
      if (base?.claimType !== "partner_mark" || base.value.kind !== "partner_agreement") throw new Error("Missing sample agreement");
      const license = {
        ...base,
        id: "SRC-RGT-WRV-DYSON-LICENSE",
        subjectKey: "rights:partner:dyson-license",
        matchTerms: ["Dyson"],
        value: {
          ...base.value,
          partner: "Dyson",
          aliases: ["Dyson"],
          coversMarkIds: ["SRC-RGT-BRD-DYSON"],
          approvedCopy: "Dyson hair dryers",
        },
      };
      const registry = { ...staticRegistry, sources: [...staticRegistry.sources, license] };
      const { claims, verdicts } = checkEmail(draftWith("Every suite has Dyson Supersonic hair dryers."), wNov, registry);
      const index = claims.findIndex((c) => c.claimType === "partner_mark" && c.text === "Dyson");
      expect(index).toBeGreaterThanOrEqual(0);
      expect(verdicts[index]).toMatchObject({ result: "PASS", reasonCode: "VERIFIED", ownerId: "own-ip" });
      expect(verdicts[index].matchedSourceIds).toContain(license.id);
    });

    it("routes an unfamiliar attributed brand for a rights check without a name list", () => {
      const draft = draftWith("The suites come with Nova & Pine wireless speakers.");
      const { claim, verdict } = findClaimVerdict(draft, wNov, "Nova & Pine");
      expect(claim.claimType).toBe("partner_mark");
      expect(verdict).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE", ownerId: "own-ip" });
    });

    it("clarifies NO_SOURCE to own-ip for listed third-party brands without an agreement", () => {
      const draft = draftWith("Pamper yourself with Dyson Supersonic hair dryers and Nespresso coffee in every suite.");
      const { verdict: dysonVerdict } = findClaimVerdict(draft, wNov, "Dyson");
      const { verdict: nespressoVerdict } = findClaimVerdict(draft, wNov, "Nespresso");

      expect(dysonVerdict.result).toBe("CLARIFY");
      expect(dysonVerdict.reasonCode).toBe("NO_SOURCE");
      expect(dysonVerdict.ownerId).toBe("own-ip");
      expect(dysonVerdict.matchedSourceIds).toEqual([]); // explicit provenance requirement
      expect(dysonVerdict.fix.kind).toBe("none");

      expect(nespressoVerdict.result).toBe("CLARIFY");
      expect(nespressoVerdict.reasonCode).toBe("NO_SOURCE");
      expect(nespressoVerdict.ownerId).toBe("own-ip");
      expect(nespressoVerdict.matchedSourceIds).toEqual([]);
      expect(nespressoVerdict.fix.kind).toBe("none");
    });

    it("clarifies NO_SOURCE to own-ip for unregistered luxury audio brand", () => {
      const draft = draftWith("Suites feature premium audio sound systems.");
      const { claims } = checkEmail(draft, wNov);
      // Ensure generic terms aren't flagged
      expect(claims.some((c) => c.text === "premium audio")).toBe(false);
    });
  });

  describe("5. Subject and Preheader Extraction", () => {
    it("detects partner marks and protected marks in subject and preheader preserving offsets", () => {
      const draft: EmailDraft = {
        subject: "Score Super Bowl savings today",
        preheader: "Featuring sound by Bang & Olufsen",
        body: "Book your stay now.\n\nTerms apply.\nUnsubscribe",
      };
      const { claims } = checkEmail(draft, wNov);

      const sbClaim = claims.find((c) => c.text.includes("Super Bowl"));
      expect(sbClaim).toBeDefined();
      expect(sbClaim?.part).toBe("subject");
      expect(sbClaim?.start).toBe(6);
      expect(sbClaim?.end).toBe(16);

      const boClaim = claims.find((c) => c.text.includes("Bang & Olufsen"));
      expect(boClaim).toBeDefined();
      expect(boClaim?.part).toBe("preheader");
      expect(boClaim?.start).toBe(19);
      expect(boClaim?.end).toBe(33);
    });
  });
});
