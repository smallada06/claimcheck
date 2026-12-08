import { describe, expect, it } from "vitest";
import { z } from "zod";
import { brands } from "@/data/brands";
import { features } from "@/data/features";
import { owners, OWNER_ROUTING, routeOwner } from "@/data/owners";
import { inventory } from "@/data/inventory";
import { ENTERPRISE_DOMAINS } from "@/data/links";
import { participation } from "@/data/participation";
import { pastEmails } from "@/data/past-emails";
import { properties } from "@/data/properties";
import { sources } from "@/data/sources";
import { restrictedPhrasePatterns } from "@/data/lexicon";
import { loadCorpus } from "@/lib/eval/corpus";
import { Brand, CampaignParticipation, ClaimType, Feature, InventoryEntry, OperatingModel, Owner, PastEmail, Property, Source } from "@/lib/domain/schemas";

describe("static data validates against the Zod schemas", () => {
  it("owners", () => expect(() => z.array(Owner).parse(owners)).not.toThrow());
  it("brands", () => expect(() => z.array(Brand).parse(brands)).not.toThrow());
  it("features", () => expect(() => z.array(Feature).parse(features)).not.toThrow());
  it("properties", () => expect(() => z.array(Property).parse(properties)).not.toThrow());
  it("inventory, participation and past emails", () => {
    expect(() => z.array(InventoryEntry).parse(inventory)).not.toThrow();
    expect(() => z.array(CampaignParticipation).parse(participation)).not.toThrow();
    expect(() => z.array(PastEmail).parse(pastEmails)).not.toThrow();
  });
  it("sources", () => {
    const result = z.array(Source).safeParse(sources);
    if (!result.success) throw new Error(z.prettifyError(result.error));
  });
});

describe("referential integrity", () => {
  const ownerIds = new Set(owners.map((o) => o.id));
  const propertyIds = new Set(properties.map((p) => p.id));
  const featureIds = new Set(features.map((f) => f.id));

  // BUILD_BRIEF asked for ~35–50; the registry was later expanded to a Marriott-scale sample (rate grid, elite benefits,
  // more legal rule sets, a second Courtyard). The upper bound only guards against runaway generated data.
  it("has 35–250 sources with unique ids", () => {
    expect(sources.length).toBeGreaterThanOrEqual(35);
    expect(sources.length).toBeLessThanOrEqual(250);
    expect(new Set(sources.map((s) => s.id)).size).toBe(sources.length);
  });

  it("every source has a known owner who owns that claim type", () => {
    for (const s of sources) {
      expect(ownerIds.has(s.ownerId), s.id).toBe(true);
      const owner = owners.find((o) => o.id === s.ownerId)!;
      expect(owner.owns, s.id).toContain(s.claimType);
    }
  });

  it("each claim type has exactly one owner per operating model (and it is the routed owner)", () => {
    for (const ct of ClaimType.options) {
      for (const model of OperatingModel.options) {
        const owning = owners.filter((o) => o.owns.includes(ct) && (o.operatingModels.length === 0 || o.operatingModels.includes(model)));
        expect(owning, `${ct}/${model}`).toHaveLength(1);
        expect(OWNER_ROUTING[ct][model]).toBe(owning[0].id);
      }
    }
  });

  it("property-level sources are owned by the owner routed for that hotel's operating model (F12)", () => {
    for (const s of sources) {
      if (s.scope.propertyIds.length !== 1) continue;
      const p = properties.find((x) => x.id === s.scope.propertyIds[0])!;
      expect(s.ownerId, s.id).toBe(routeOwner(s.claimType, p.operatingModel));
    }
    expect(properties.find((p) => p.brandId === "w-hotels")?.operatingModel).toBe("managed");
    expect(properties.find((p) => p.id === "courtyard-riverton-downtown")?.operatingModel).toBe("franchised");
    expect(routeOwner("rate", "franchised")).not.toBe(routeOwner("rate", "managed"));
  });

  it("every owner has a response SLA, an approved FAQ link from the link repository, a sample helpline and an escalation path", () => {
    for (const o of owners) {
      const faq = sources.find((s) => s.id === o.faqLinkId);
      expect(faq?.claimType === "link" && faq.value.purpose === "faq" && faq.status === "approved", o.id).toBe(true);
      expect(o.helpline, o.id).toMatch(/555-01\d\d/);
      expect(o.slaHours).toBeGreaterThan(0);
      expect(o.escalatesTo.length).toBeGreaterThan(3);
    }
  });

  it("source scopes reference known properties consistent with brand and region", () => {
    for (const s of sources) {
      for (const pid of s.scope.propertyIds) {
        expect(propertyIds.has(pid), `${s.id} → ${pid}`).toBe(true);
        const p = properties.find((x) => x.id === pid)!;
        if (s.scope.brandIds.length) expect(s.scope.brandIds, s.id).toContain(p.brandId);
        if (s.scope.regions.length) expect(s.scope.regions, s.id).toContain(p.region);
      }
    }
  });

  it("feature references resolve", () => {
    for (const p of properties) for (const a of p.amenities) expect(featureIds.has(a.featureId), `${p.id}:${a.featureId}`).toBe(true);
    for (const s of sources) {
      if (s.claimType === "offer") for (const f of s.value.includes) expect(featureIds.has(f), `${s.id}:${f}`).toBe(true);
      if (s.claimType === "loyalty_perk" && s.value.featureId) expect(featureIds.has(s.value.featureId), s.id).toBe(true);
    }
  });

  it("property fact sheets mirror the property amenity lists", () => {
    for (const p of properties) {
      const sheet = sources.find((s) => s.claimType === "property_fact" && s.scope.propertyIds.includes(p.id));
      expect(sheet, p.id).toBeDefined();
      if (sheet?.claimType === "property_fact") expect(sheet.value.amenities).toEqual(p.amenities);
    }
  });

  it("mandatory fees on properties have an approved fee source with the same amount", () => {
    for (const p of properties) {
      const feeSources = sources.filter((s) => s.claimType === "fee" && s.scope.propertyIds.includes(p.id));
      const mandatory = feeSources.find((s) => s.claimType === "fee" && s.value.kind === "mandatory");
      if (p.mandatoryFee) {
        expect(mandatory?.claimType === "fee" && mandatory.value.amount).toBe(p.mandatoryFee.amount);
      } else {
        expect(mandatory, p.id).toBeUndefined();
      }
    }
  });

  it("windows and statuses cover the scenarios the brief requires", () => {
    expect(sources.some((s) => s.claimType === "rate" && s.status === "draft" && s.stayWindow?.start.startsWith("2026-12"))).toBe(true);
    expect(sources.some((s) => s.claimType === "offer" && s.status === "retired")).toBe(true);
    expect(sources.some((s) => s.claimType === "offer" && s.publishWindow.start > "2026-12-31")).toBe(true);
    const keys = new Map<string, number>();
    for (const s of sources.filter((x) => x.status === "approved")) keys.set(s.subjectKey, (keys.get(s.subjectKey) ?? 0) + 1);
    expect([...keys.values()].some((n) => n >= 2)).toBe(true); // deliberate conflict
  });

  it("PUBLIC provenance always carries a URL and citation; everything else is labeled SAMPLE", () => {
    for (const s of sources) {
      if (s.provenance.kind === "PUBLIC") {
        expect(s.provenance.url.startsWith("https://")).toBe(true);
        expect(s.provenance.citation.length).toBeGreaterThan(10);
      } else {
        expect(s.provenance.kind).toBe("SAMPLE");
      }
    }
  });

  it("brand exclusive terms match the exclusive-terms brand rules", () => {
    for (const b of brands) {
      const rule = sources.find((s) => s.claimType === "brand_rule" && s.value.ruleKind === "exclusive_terms" && s.value.exclusiveTo === b.id);
      expect(rule?.claimType === "brand_rule" && rule.value.ruleKind === "exclusive_terms" && rule.value.terms).toEqual(b.exclusiveTerms);
    }
  });

  it("link repository URLs use the brand's own domains or a shared enterprise domain, and are unique", () => {
    const links = sources.filter((s) => s.claimType === "link");
    expect(links.length).toBeGreaterThanOrEqual(10);
    expect(new Set(links.map((s) => s.claimType === "link" && s.value.url)).size).toBe(links.length);
    for (const s of links) {
      if (s.claimType !== "link") continue;
      if (s.value.url.startsWith("tel:")) {
        expect(s.value.url, s.id).toMatch(/^tel:\+\d+$/);
        continue;
      }
      const host = s.value.url.startsWith("mailto:")
        ? s.value.url.slice(s.value.url.indexOf("@") + 1)
        : new URL(s.value.url).hostname;
      const allowed = s.scope.brandIds.length ? s.scope.brandIds.flatMap((b) => brands.find((x) => x.id === b)!.domains) : [];
      expect([...allowed, ...ENTERPRISE_DOMAINS], s.id).toContain(host);
      expect(host.endsWith(".example"), s.id).toBe(true);
    }
  });

  it("the exception register and campaign participation reference real records (F9, F13)", () => {
    const exceptions = sources.filter((s) => s.claimType === "loyalty_perk" && s.value.kind === "property_exception");
    expect(exceptions.length).toBeGreaterThanOrEqual(1);
    for (const e of exceptions) {
      if (e.claimType !== "loyalty_perk" || !e.value.exception) throw new Error(`${e.id} has no exception payload`);
      expect(sources.some((s) => s.id === e.value.exception!.replacesSourceId), e.id).toBe(true);
      expect(featureIds.has(e.value.exception.substitute.featureId), e.id).toBe(true);
      expect(e.scope.propertyIds, e.id).toHaveLength(1);
    }
    const campaigns = new Set(sources.map((s) => s.enterpriseCampaignId).filter(Boolean));
    for (const p of participation) {
      expect(campaigns.has(p.campaignId), p.id).toBe(true);
      expect(propertyIds.has(p.propertyId), p.id).toBe(true);
    }
    expect(participation.some((p) => p.status === "opted_in" && p.propertyId === "w-riverton")).toBe(true);
    expect(participation.some((p) => p.status !== "opted_in" && p.propertyId === "courtyard-riverton-downtown")).toBe(true);
  });

  it("lexicon patterns compile", () => {
    for (const p of restrictedPhrasePatterns) expect(() => new RegExp(p.pattern, "i")).not.toThrow();
    for (const b of brands) for (const el of b.requiredElements) for (const p of el.patterns) expect(() => new RegExp(p, "i")).not.toThrow();
  });
});

describe("data source inventory (F3) and grounded sample data (F4)", () => {
  const inventoryIds = new Set(inventory.map((e) => e.id));
  const records: Array<{ id: string; inventoryId: string }> = [...sources, ...brands, ...properties, ...owners, ...participation, ...pastEmails];

  it("has a proposed connection and production analog for every entry", () => {
    for (const entry of inventory) {
      expect(["mcp", "api", "sql", "file", "web", "manual"], entry.id).toContain(entry.connection);
      expect(entry.productionAnalog.trim().length, entry.id).toBeGreaterThan(0);
    }
  });

  it("has the twelve required entries across the enterprise, property and governance levels", () => {
    const names = inventory.map((e) => e.name.toLowerCase());
    for (const n of ["brand voice", "past emails", "bonvoy", "legal", "assets", "link", "campaign calendar", "rate and fee", "property facts", "participation", "exception", "ownership"]) {
      expect(names.some((x) => x.includes(n)), n).toBe(true);
    }
    expect(new Set(inventory.map((e) => e.level))).toEqual(new Set(["enterprise", "property", "governance"]));
    for (const e of inventory) expect(e.whyNeeded.length, e.id).toBeGreaterThan(40);
  });

  it("every data record links to a known inventory entry, and every entry backs at least one record", () => {
    for (const r of records) expect(inventoryIds.has(r.inventoryId), r.id).toBe(true);
    const used = new Set(records.map((r) => r.inventoryId));
    for (const e of inventory) expect(used.has(e.id), e.id).toBe(true);
  });

  it("every SAMPLE record carries a groundedIn note", () => {
    const missing: string[] = [];
    for (const s of sources) if (s.provenance.kind === "SAMPLE" && !s.provenance.groundedIn?.trim()) missing.push(s.id);
    for (const r of [...brands, ...properties, ...owners, ...participation, ...pastEmails]) if (!r.groundedIn?.trim()) missing.push(r.id);
    expect(missing).toEqual([]);
    expect(sources.filter((s) => s.provenance.kind === "SAMPLE").length).toBeGreaterThan(40);
  });

  it("holdout-i loads the preregistered emails and matching ground truth", () => {
    const items = loadCorpus("holdout-i");
    expect(items.map(({ email }) => email.id)).toEqual(Array.from({ length: 8 }, (_, i) => `HI-${String(i + 1).padStart(2, "0")}`));
    for (const { email, truth } of items) expect(truth.emailId).toBe(email.id);
  });

  it("rights register has partner agreements and protected marks backed by INV-RIGHTS and owned by own-ip", () => {
    const rights = sources.filter((s) => s.claimType === "partner_mark");
    expect(rights.length).toBeGreaterThanOrEqual(20);
    for (const r of rights) {
      expect(r.inventoryId).toBe("INV-RIGHTS");
      expect(r.ownerId).toBe("own-ip");
      expect(r.provenance.kind).toBe("SAMPLE");
      if (r.provenance.kind === "SAMPLE") {
        expect(r.provenance.groundedIn.length).toBeGreaterThanOrEqual(20);
      }
    }
  });
});
