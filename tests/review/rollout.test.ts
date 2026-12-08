import { describe, expect, it, vi } from "vitest";
import { staticRegistry } from "@/lib/domain/registry";
import { rolloutCheck, mergeTemplateTokens } from "@/lib/review/rollout";
import { rolloutAction } from "@/app/actions/rollout";
import * as runtimeStore from "@/lib/runtime/store";
import { scenarios } from "@/data/scenarios";
import type { EmailDraft } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";

describe("Rollout check (multi-hotel email verification)", () => {
  it("aligns claims across hotels so the same sentence lines up into a single row", () => {
    // Pick the first scenario and first two properties in the registry
    const scenario = scenarios[0];
    const properties = staticRegistry.properties.slice(0, 2);
    const propertyIds = properties.map((p) => p.id);

    const result = rolloutCheck({
      template: scenario.draft,
      base: {
        sendDate: scenario.campaign.sendDate,
        bookingWindow: scenario.campaign.bookingWindow,
        stayWindow: scenario.campaign.stayWindow,
        audience: scenario.campaign.audience,
        audienceSegment: scenario.campaign.audienceSegment,
        offerIntent: scenario.campaign.offerIntent,
      },
      propertyIds,
      registry: staticRegistry,
    });

    expect(result.hotels).toHaveLength(2);
    expect(result.claimRows.length).toBeGreaterThan(0);

    // Deterministic ordering: subject (0) -> preheader (1) -> body (2), then first offset
    const partOrder = { subject: 0, preheader: 1, body: 2 } as const;
    for (let i = 1; i < result.claimRows.length; i++) {
      const prev = result.claimRows[i - 1];
      const curr = result.claimRows[i];
      const orderDiff = partOrder[curr.part] - partOrder[prev.part];
      expect(orderDiff).toBeGreaterThanOrEqual(0);
      if (orderDiff === 0) {
        expect(curr.firstOffset).toBeGreaterThanOrEqual(prev.firstOffset);
      }
    }

    // Every claim row has cells for every requested hotel
    for (const row of result.claimRows) {
      for (const pid of propertyIds) {
        expect(row.cells).toHaveProperty(pid);
      }
      expect(row.totalHotels).toBe(2);
      expect(row.passesCount).toBeGreaterThanOrEqual(0);
      expect(row.passesCount).toBeLessThanOrEqual(2);
    }
  });

  it("fills merge tokens {{hotel_name}} and {{city}} per hotel and reports unknown tokens", () => {
    const propA = staticRegistry.properties[0];
    const propB = staticRegistry.properties[1];

    const template: EmailDraft = {
      subject: "Welcome to {{hotel_name}} in {{city}}",
      preheader: "Exclusive for {{city}} with token {{unknown_flag}}",
      body: "Experience the stay at {{hotel_name}}. Unsubscribe | Terms apply.",
    };

    const mergedA = mergeTemplateTokens(template, propA);
    expect(mergedA.draft.subject).toBe(`Welcome to ${propA.name} in ${propA.city}`);
    expect(mergedA.draft.preheader).toContain(`Exclusive for ${propA.city} with token {{unknown_flag}}`);
    expect(mergedA.draft.body).toContain(`Experience the stay at ${propA.name}`);
    expect(mergedA.unknownTokens).toEqual(["unknown_flag"]);

    const mergedB = mergeTemplateTokens(template, propB);
    expect(mergedB.draft.subject).toBe(`Welcome to ${propB.name} in ${propB.city}`);
    expect(mergedB.unknownTokens).toEqual(["unknown_flag"]);

    // Test inside rolloutCheck
    const result = rolloutCheck({
      template,
      base: {
        sendDate: "2026-11-10",
        bookingWindow: { start: "2026-11-10", end: "2026-12-10" },
        stayWindow: { start: "2026-12-01", end: "2026-12-20" },
        audience: "Leisure guests",
        offerIntent: "Winter escape",
      },
      propertyIds: [propA.id, propB.id],
      registry: staticRegistry,
    });

    expect(result.unknownTokens).toEqual(["unknown_flag"]);
    expect(result.hotels[0].mergedDraft.subject).toBe(`Welcome to ${propA.name} in ${propA.city}`);
    expect(result.hotels[1].mergedDraft.subject).toBe(`Welcome to ${propB.name} in ${propB.city}`);
  });

  it("takes region from each hotel and applies region-specific legal checks", () => {
    // Dynamically find a US property and an EU property from the registry
    const usProp = staticRegistry.properties.find((p) => p.region === "US")!;
    const euProp = staticRegistry.properties.find((p) => p.region === "EU")!;
    expect(usProp).toBeDefined();
    expect(euProp).toBeDefined();

    const scenario = scenarios[0];
    const result = rolloutCheck({
      template: scenario.draft,
      base: {
        sendDate: scenario.campaign.sendDate,
        bookingWindow: scenario.campaign.bookingWindow,
        stayWindow: scenario.campaign.stayWindow,
        audience: scenario.campaign.audience,
        offerIntent: scenario.campaign.offerIntent,
      },
      propertyIds: [usProp.id, euProp.id],
      registry: staticRegistry,
    });

    const usHotel = result.hotels.find((h) => h.property.id === usProp.id)!;
    const euHotel = result.hotels.find((h) => h.property.id === euProp.id)!;

    expect(usHotel.campaign.region).toBe("US");
    expect(euHotel.campaign.region).toBe("EU");
    expect(result.emailCheckRows.length).toBeGreaterThan(0);
  });

  it("derives hotel-specific fact differences dynamically without hard-coded strings", () => {
    // Dynamically find an enterprise campaign in participation data where one property opted in and another declined
    const campaignIds = Array.from(new Set(staticRegistry.participation.map((p) => p.campaignId)));
    let optedInPropId: string | null = null;
    let declinedPropId: string | null = null;
    let matchingCampaignId: string | null = null;

    for (const cid of campaignIds) {
      const parts = staticRegistry.participation.filter((p) => p.campaignId === cid);
      const opted = parts.find((p) => p.status === "opted_in");
      const dec = parts.find((p) => p.status === "declined");
      if (opted && dec) {
        optedInPropId = opted.propertyId;
        declinedPropId = dec.propertyId;
        matchingCampaignId = cid;
        break;
      }
    }

    expect(optedInPropId).not.toBeNull();
    expect(declinedPropId).not.toBeNull();
    expect(matchingCampaignId).not.toBeNull();

    // Dynamically find the source associated with this enterprise campaign
    const enterpriseSource = staticRegistry.sources.find(
      (s) => s.enterpriseCampaignId === matchingCampaignId && s.matchTerms.length > 0,
    );
    expect(enterpriseSource).toBeDefined();

    const term = enterpriseSource!.matchTerms[0];
    const optedInProp = staticRegistry.properties.find((p) => p.id === optedInPropId)!;
    const declinedProp = staticRegistry.properties.find((p) => p.id === declinedPropId)!;

    const template: EmailDraft = {
      subject: `Special with ${term}`,
      preheader: `Members enjoy ${term}`,
      body: `Join us and earn with ${term}. Offers subject to availability.\nUnsubscribe | Manage preferences`,
    };

    const result = rolloutCheck({
      template,
      base: {
        sendDate: enterpriseSource!.publishWindow.start,
        bookingWindow: enterpriseSource!.bookingWindow ?? enterpriseSource!.publishWindow,
        stayWindow: enterpriseSource!.stayWindow ?? enterpriseSource!.publishWindow,
        audience: "Marriott Bonvoy members",
        audienceSegment: { kind: "members" },
        offerIntent: "Enterprise campaign promotion",
      },
      propertyIds: [optedInProp.id, declinedProp.id],
      registry: staticRegistry,
    });

    // Find the claim row for the enterprise term
    const termRow = result.claimRows.find((r) => r.claimText.toLowerCase().includes(term.toLowerCase()));
    expect(termRow).toBeDefined();

    const optedCell = termRow!.cells[optedInProp.id];
    const declinedCell = termRow!.cells[declinedProp.id];

    expect(optedCell.found).toBe(true);
    expect(declinedCell.found).toBe(true);

    if (optedCell.found && declinedCell.found) {
      // Opted-in property passes, declined property gets NOT_PARTICIPATING (or CLARIFY)
      expect(optedCell.verdict).toBe("PASS");
      expect(declinedCell.verdict).toBe("CLARIFY");
      expect(declinedCell.reasonCode).toBe("NOT_PARTICIPATING");
    }
  });

  it("calculates readyToSend strictly based on claims and email checks", () => {
    // Clean scenario
    const cleanScenario = scenarios.find((s) => s.expect === "All PASS") ?? scenarios[0];
    const prop = staticRegistry.properties.find((p) => p.id === cleanScenario.campaign.propertyId)!;

    const result = rolloutCheck({
      template: cleanScenario.draft,
      base: {
        sendDate: cleanScenario.campaign.sendDate,
        bookingWindow: cleanScenario.campaign.bookingWindow,
        stayWindow: cleanScenario.campaign.stayWindow,
        audience: cleanScenario.campaign.audience,
        audienceSegment: cleanScenario.campaign.audienceSegment,
        offerIntent: cleanScenario.campaign.offerIntent,
      },
      propertyIds: [prop.id],
      registry: staticRegistry,
    });

    const hotel = result.hotels[0];
    const shouldBeReady =
      hotel.counts.clarify === 0 && hotel.counts.escalate === 0 && hotel.emailChecksPass;
    expect(hotel.readyToSend).toBe(shouldBeReady);
    expect(hotel.issuesCount).toBe(
      hotel.counts.clarify + hotel.counts.escalate + (hotel.emailChecksPass ? 0 : 1),
    );
  });

  it("server action validates input length caps, array bounds, and property registry existence", async () => {
    const validPropId = staticRegistry.properties[0].id;

    // Reject unknown property ID
    await expect(
      rolloutAction({
        template: { subject: "Subj", preheader: "Pre", body: "Body" },
        base: {
          sendDate: "2026-11-10",
          bookingWindow: { start: "2026-11-10", end: "2026-11-20" },
          stayWindow: { start: "2026-11-15", end: "2026-11-25" },
          audience: "Guests",
          offerIntent: "Promo",
        },
        propertyIds: ["non-existent-hotel-id-99999"],
      }),
    ).rejects.toThrow();

    // Reject oversize subject (> 500 chars)
    await expect(
      rolloutAction({
        template: { subject: "a".repeat(501), preheader: "Pre", body: "Body" },
        base: {
          sendDate: "2026-11-10",
          bookingWindow: { start: "2026-11-10", end: "2026-11-20" },
          stayWindow: { start: "2026-11-15", end: "2026-11-25" },
          audience: "Guests",
          offerIntent: "Promo",
        },
        propertyIds: [validPropId],
      }),
    ).rejects.toThrow();

    // Reject oversize preheader (> 500 chars)
    await expect(
      rolloutAction({
        template: { subject: "Subj", preheader: "b".repeat(501), body: "Body" },
        base: {
          sendDate: "2026-11-10",
          bookingWindow: { start: "2026-11-10", end: "2026-11-20" },
          stayWindow: { start: "2026-11-15", end: "2026-11-25" },
          audience: "Guests",
          offerIntent: "Promo",
        },
        propertyIds: [validPropId],
      }),
    ).rejects.toThrow();

    // Reject oversize body (> 50,000 chars)
    await expect(
      rolloutAction({
        template: { subject: "Subj", preheader: "Pre", body: "c".repeat(50001) },
        base: {
          sendDate: "2026-11-10",
          bookingWindow: { start: "2026-11-10", end: "2026-11-20" },
          stayWindow: { start: "2026-11-15", end: "2026-11-25" },
          audience: "Guests",
          offerIntent: "Promo",
        },
        propertyIds: [validPropId],
      }),
    ).rejects.toThrow();

    // Reject empty propertyIds
    await expect(
      rolloutAction({
        template: { subject: "Subj", preheader: "Pre", body: "Body" },
        base: {
          sendDate: "2026-11-10",
          bookingWindow: { start: "2026-11-10", end: "2026-11-20" },
          stayWindow: { start: "2026-11-15", end: "2026-11-25" },
          audience: "Guests",
          offerIntent: "Promo",
        },
        propertyIds: [],
      }),
    ).rejects.toThrow();

    // Reject > 20 properties
    const overTwenty = Array.from({ length: 21 }, () => validPropId);
    await expect(
      rolloutAction({
        template: { subject: "Subj", preheader: "Pre", body: "Body" },
        base: {
          sendDate: "2026-11-10",
          bookingWindow: { start: "2026-11-10", end: "2026-11-20" },
          stayWindow: { start: "2026-11-15", end: "2026-11-25" },
          audience: "Guests",
          offerIntent: "Promo",
        },
        propertyIds: overTwenty,
      }),
    ).rejects.toThrow();
  });

  it("performs no runtime-state writes or store updates", async () => {
    const updateSpy = vi.spyOn(runtimeStore, "updateState");
    const logSpy = vi.spyOn(runtimeStore, "logActivity");

    const scenario = scenarios[0];
    const propId = staticRegistry.properties[0].id;

    await rolloutAction({
      template: scenario.draft,
      base: {
        sendDate: scenario.campaign.sendDate,
        bookingWindow: scenario.campaign.bookingWindow,
        stayWindow: scenario.campaign.stayWindow,
        audience: scenario.campaign.audience,
        audienceSegment: scenario.campaign.audienceSegment,
        offerIntent: scenario.campaign.offerIntent,
      },
      propertyIds: [propId],
    });

    expect(updateSpy).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();

    updateSpy.mockRestore();
    logSpy.mockRestore();
  });
});

describe("rollout uses the registry with demo overrides (B7)", () => {
  const scenario = scenarios.find((s) => s.campaign.audienceSegment && s.campaign.propertyId === "w-riverton")!;
  const base = {
    sendDate: scenario.campaign.sendDate,
    bookingWindow: scenario.campaign.bookingWindow,
    stayWindow: scenario.campaign.stayWindow,
    audience: scenario.campaign.audience,
    audienceSegment: scenario.campaign.audienceSegment,
    offerIntent: scenario.campaign.offerIntent,
  };

  it("after a source is retired, rollout agrees with a check against the effective registry", async () => {
    runtimeStore.resetState();
    const before = checkEmail(scenario.draft, scenario.campaign, staticRegistry);
    const cited = before.verdicts.find((v) => v.result === "PASS" && v.matchedSourceIds.length)!.matchedSourceIds[0];
    await runtimeStore.updateState((st) => {
      st.overrides[cited] = { status: "retired", note: "Withdrawn for a test", updatedAt: "2026-11-01T00:00:00Z", by: "Test owner" };
    });
    const expected = checkEmail(scenario.draft, scenario.campaign, runtimeStore.effectiveRegistry());
    const count = (r: string) => expected.verdicts.filter((v) => v.result === r).length;
    expect(count("PASS")).toBeLessThan(before.verdicts.filter((v) => v.result === "PASS").length);

    const res = await rolloutAction({ template: scenario.draft, base, propertyIds: [scenario.campaign.propertyId] });
    expect(res.hotels[0].counts).toEqual({ pass: count("PASS"), clarify: count("CLARIFY"), escalate: count("ESCALATE") });
    runtimeStore.resetState();
  });

  it("de-duplicates property ids", async () => {
    const res = await rolloutAction({ template: scenario.draft, base, propertyIds: Array.from({ length: 5 }, () => scenario.campaign.propertyId) });
    expect(res.hotels).toHaveLength(1);
  });
});
