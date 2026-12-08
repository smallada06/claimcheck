import { describe, expect, it } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { staticRegistry } from "@/lib/domain/registry";
import { findDates } from "@/lib/extract/dates";
import { emailChecks } from "@/lib/verify/email-checks";
import { ALL_CORPUS_SETS, loadCorpus } from "@/lib/eval/corpus";
import { scenarios } from "@/data/scenarios";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";

describe("Bug 1: Offer validity period extraction and verification", () => {
  const wHolidayCampaign: Campaign = {
    brandId: "w-hotels",
    propertyId: "w-riverton",
    region: "US",
    audience: "All guests",
    offerIntent: "Holiday campaign",
    sendDate: "2026-11-15",
    bookingWindow: { start: "2026-11-15", end: "2026-12-10" },
    stayWindow: { start: "2026-12-18", end: "2027-01-03" },
  };

  const bfCampaign: Campaign = {
    brandId: "w-hotels",
    propertyId: "w-riverton",
    region: "US",
    audience: "All guests",
    offerIntent: "Black Friday promotion",
    sendDate: "2026-11-27",
    bookingWindow: { start: "2026-11-27", end: "2026-12-01" },
    stayWindow: { start: "2026-12-15", end: "2027-01-10" },
  };

  const euCampaign: Campaign = {
    brandId: "courtyard",
    propertyId: "courtyard-lisbon-sample",
    region: "EU",
    audience: "All guests",
    offerIntent: "Winter discount",
    sendDate: "2026-11-10",
    bookingWindow: { start: "2026-11-01", end: "2026-12-15" },
    stayWindow: { start: "2026-12-18", end: "2027-01-03" },
  };

  it("extracts numeric dates according to campaign region (US M/D vs EU D/M)", () => {
    // 12/05 in US is Dec 5; in EU is May 12
    const usHits = findDates("Special rate available until 12/05.", "2026-11-15", { region: "US" });
    expect(usHits.length).toBeGreaterThan(0);
    expect(usHits[0].endDate).toBe("2026-12-05");

    const euHits = findDates("Special rate available until 12/05.", "2026-11-15", { region: "EU" });
    expect(euHits.length).toBeGreaterThan(0);
    expect(euHits[0].endDate).toBe("2027-05-12");
  });

  it("flags impossible numeric dates without silently coercing them", () => {
    expect(findDates("Offer valid until 2/31.", "2026-01-01", { region: "US" })[0]).toMatchObject({ invalid: true });
    expect(findDates("Offer valid until 2/29/2027.", "2026-01-01", { region: "US" })[0]).toMatchObject({ invalid: true });
    expect(findDates("Offer valid until 2/29.", "2026-01-01", { region: "US" })[0]?.endDate).toBe("2028-02-29");
    const draft: EmailDraft = {
      subject: "An offer for November",
      preheader: "Review the dates.",
      body: "Black Friday Flash Sale: 30% off, valid until 2/31.\n\nW Riverton · 100 Harbor Street, Riverton\nTerms apply. Unsubscribe.",
    };
    const result = checkEmail(draft, bfCampaign, staticRegistry);
    const index = result.claims.findIndex((claim) => claim.text === "valid until 2/31");
    expect(index).toBeGreaterThanOrEqual(0);
    expect(result.verdicts[index]).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE" });
  });

  it("extracts bound phrases (valid until, ends, book by)", () => {
    const hits1 = findDates("Save 25% with our package, valid until 12/31.", "2026-11-15", { region: "US" });
    expect(hits1.some((h) => h.endDate === "2026-12-31")).toBe(true);

    const hits2 = findDates("Special promo ends 12/10.", "2026-11-15", { region: "US" });
    expect(hits2.some((h) => h.endDate === "2026-12-10")).toBe(true);
  });

  it("flags vague validity periods (all winter) as CLARIFY / PARTIAL_COVERAGE when offer does not cover it", () => {
    const draft: EmailDraft = {
      subject: "Winter getaway savings",
      preheader: "Plan your winter retreat today.",
      body: "Holiday Weekend Takeover gives 20% off all winter.\n\nW Riverton · 100 Harbor Street, Riverton\nTerms apply. Unsubscribe.",
    };
    const res = checkEmail(draft, wHolidayCampaign, staticRegistry);
    const dateVerdict = res.verdicts.find((v) => {
      const c = res.claims.find((cl) => cl.id === v.claimId);
      return c?.text === "all winter";
    });
    expect(dateVerdict).toBeDefined();
    expect(dateVerdict?.result).toBe("CLARIFY");
    expect(dateVerdict?.reasonCode).toBe("PARTIAL_COVERAGE");
    expect(dateVerdict?.fix).toMatchObject({
      kind: "replace",
      replacement: "Dec 18 – Jan 3",
    });
    expect(dateVerdict?.nextSteps?.action).toContain("State the approved dates (Dec 18 – Jan 3)");
  });

  it("flags stated bounds beyond the offer window (valid until 12/31) as ESCALATE / CONTRADICTS_SOURCE", () => {
    const draft: EmailDraft = {
      subject: "Black Friday promotion",
      preheader: "Limited time savings.",
      body: "Black Friday Flash Sale: 30% off, valid until 12/31.\n\nW Riverton · 100 Harbor Street, Riverton\nTerms apply. Unsubscribe.",
    };
    const res = checkEmail(draft, bfCampaign, staticRegistry);
    const dateVerdict = res.verdicts.find((v) => {
      const c = res.claims.find((cl) => cl.id === v.claimId);
      return c?.text.includes("valid until 12/31");
    });
    expect(dateVerdict).toBeDefined();
    expect(dateVerdict?.result).toBe("ESCALATE");
    expect(dateVerdict?.reasonCode).toBe("CONTRADICTS_SOURCE");
  });

  it("verifies numeric date bound in EU format for EU campaign", () => {
    const draft: EmailDraft = {
      subject: "Winter discount",
      preheader: "Book by 15/12.",
      body: "Winter City Break: 15% off, valid until 15/12.\n\nCourtyard Lisbon · 12 Rua Exemplo, Lisbon\nTerms apply. Unsubscribe.",
    };
    const res = checkEmail(draft, euCampaign, staticRegistry);
    const dateVerdict = res.verdicts.find((v) => {
      const c = res.claims.find((cl) => cl.id === v.claimId);
      return c?.text.includes("valid until 15/12");
    });
    expect(dateVerdict).toBeDefined();
    expect(dateVerdict?.result).toBe("PASS");
  });

  it("does not extract generic time words when no offer is in the sentence", () => {
    const hits = findDates("Riverton is beautiful all winter and we welcome guests all year.", "2026-11-15", {
      region: "US",
      sources: staticRegistry.sources,
    });
    expect(hits).toHaveLength(0);
  });
});

describe("Bug 2 & Bug 3: Email-level postal address verification", () => {
  const cyUsCampaign: Campaign = {
    brandId: "courtyard",
    propertyId: "courtyard-riverton",
    region: "US",
    audience: "All guests",
    offerIntent: "Standard newsletter",
    sendDate: "2026-11-10",
    bookingWindow: { start: "2026-11-10", end: "2026-12-10" },
    stayWindow: { start: "2026-11-15", end: "2026-12-15" },
  };

  const cyLisbonCampaign: Campaign = {
    brandId: "courtyard",
    propertyId: "courtyard-lisbon-sample",
    region: "EU",
    audience: "All guests",
    offerIntent: "Standard newsletter",
    sendDate: "2026-11-10",
    bookingWindow: { start: "2026-11-10", end: "2026-12-10" },
    stayWindow: { start: "2026-11-15", end: "2026-12-15" },
  };

  it("fails footer check when email has generic receipt sentence with no postal address (Bug 2)", () => {
    const draft: EmailDraft = {
      subject: "Your stay details",
      preheader: "Important information about your stay.",
      body: "Thank you for staying with us.\n\nYou are receiving this email because you stayed with us. Terms and conditions apply. Unsubscribe.",
    };
    const checks = emailChecks(draft, cyUsCampaign, staticRegistry);
    const footerCheck = checks.find((c) => c.id === "footer");
    expect(footerCheck).toBeDefined();
    expect(footerCheck?.status).toBe("fail");
  });

  it("passes footer check when email contains the registered Lisbon address (Bug 3)", () => {
    const draft: EmailDraft = {
      subject: "Special rates in Lisbon",
      preheader: "Experience Portugal with Courtyard.",
      body: "Enjoy quiet comfort in Lisbon.\n\nCourtyard Lisbon · 12 Rua Exemplo, Lisbon\nTerms and conditions apply. Unsubscribe.",
    };
    const checks = emailChecks(draft, cyLisbonCampaign, staticRegistry);
    const footerCheck = checks.find((c) => c.id === "footer");
    expect(footerCheck).toBeDefined();
    expect(footerCheck?.status).toBe("pass");
  });

  it("accepts plausible postal addresses matching regional street conventions", () => {
    // US: Number + Street Name + Street Type + City
    const usDraft: EmailDraft = {
      subject: "Welcome",
      preheader: "Great rates await.",
      body: "Join us this season.\n\nCourtyard Riverton · 450 Maple Avenue, Riverton\nTerms apply. Unsubscribe.",
    };
    const usChecks = emailChecks(usDraft, cyUsCampaign, staticRegistry);
    expect(usChecks.find((c) => c.id === "footer")?.status).toBe("pass");

    // EU: Street-type-first form (e.g. Avenida, Rue, Via, Rua, Calle)
    const euDraft: EmailDraft = {
      subject: "Welcome",
      preheader: "Great rates await.",
      body: "Join us this season.\n\nCourtyard Lisbon · Avenida da Liberdade 100, Lisbon\nTerms apply. Unsubscribe.",
    };
    const euChecks = emailChecks(euDraft, cyLisbonCampaign, staticRegistry);
    expect(euChecks.find((c) => c.id === "footer")?.status).toBe("pass");
  });
});

describe("Bug 4: Regression test for email checks across corpus and scenarios", () => {
  it("accepts registered EU sender addresses across committed emails and scenarios", () => {
    let checked = 0;

    for (const set of ALL_CORPUS_SETS) {
      for (const item of loadCorpus(set)) {
        const property = staticRegistry.properties.find((p) => p.id === item.email.campaign.propertyId);
        const registered = property?.addressLine?.replace(/\s*\([^)]*\)\s*/g, " ").trim();
        if (property?.region !== "EU" || !registered || !item.email.email.body.includes(registered)) continue;
        checked++;
        const footer = emailChecks(item.email.email, item.email.campaign, staticRegistry).find((c) => c.id === "footer");
        expect(footer?.status, `${set}/${item.email.id}`).toBe("pass");
      }
    }

    for (const s of scenarios) {
      const property = staticRegistry.properties.find((p) => p.id === s.campaign.propertyId);
      const registered = property?.addressLine?.replace(/\s*\([^)]*\)\s*/g, " ").trim();
      if (property?.region !== "EU" || !registered || !s.draft.body.includes(registered)) continue;
      checked++;
      const footer = emailChecks(s.draft, s.campaign, staticRegistry).find((c) => c.id === "footer");
      expect(footer?.status, s.id).toBe("pass");
    }
    expect(checked).toBeGreaterThan(0);
  });
});
