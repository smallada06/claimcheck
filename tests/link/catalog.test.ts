import { describe, expect, it } from "vitest";
import { staticRegistry } from "@/lib/domain/registry";
import { formatDate } from "@/lib/dates";
import { catalogText, factCatalog, findEntry } from "@/lib/link/catalog";
import { innCampaign as campaign, innSources, linkRegistry as registry } from "./fixture";

/** The fact catalog for source linking (lib/link/catalog.ts). */

describe("factCatalog", () => {
  it("gives every registry source at least one entry, with unique, sequential keys", () => {
    for (const reg of [staticRegistry, registry]) {
      const cat = factCatalog(campaign, reg);
      const ids = new Set(cat.map((e) => e.sourceId));
      for (const s of reg.sources) expect(ids.has(s.id), s.id).toBe(true);
      expect(new Set(cat.map((e) => e.key)).size).toBe(cat.length);
      expect(cat.map((e) => e.key)).toEqual(cat.map((_, i) => `F${i + 1}`));
    }
  });

  it("is stable: the same registry gives the same keys and statements", () => {
    expect(factCatalog(campaign, registry)).toEqual(factCatalog({ ...campaign }, registry));
    expect(catalogText(factCatalog(campaign, registry))).toBe(catalogText(factCatalog(campaign, registry)));
  });

  it("splits a fact sheet into one entry per amenity, location and renovation fact", () => {
    const sheet = factCatalog(campaign, registry).filter((e) => e.sourceId === "SRC-FACT-LQI");
    expect(sheet.map((e) => e.path)).toEqual([
      "amenities.bike_rental",
      "amenities.mobile_key",
      "amenities.self_parking",
      "amenities.airport_shuttle",
      "amenities.live_dj",
      "amenities.wifi",
      "location.0",
      "renovation",
    ]);
    for (const e of sheet) expect(e.statement.startsWith("Lantern Quay Inn (US): ")).toBe(true);
  });

  it("states values, never a record's status or validity dates", () => {
    const cat = factCatalog(campaign, registry);
    for (const s of innSources) {
      for (const e of cat.filter((x) => x.sourceId === s.id)) {
        expect(e.statement, e.key).not.toMatch(/\b(?:approved|draft|retired|expired|valid)\b/i);
        for (const w of [s.publishWindow, s.bookingWindow, s.stayWindow].filter((x) => x !== undefined)) {
          for (const d of [w.start, w.end]) {
            expect(e.statement).not.toContain(d);
            expect(e.statement).not.toContain(formatDate(d));
          }
        }
      }
    }
    // The draft offer is in the catalog like any other record (the model must be able to point at it).
    expect(cat.some((e) => e.sourceId === "SRC-OFF-LQI-WINTER")).toBe(true);
  });

  it("derives guard data from the structured value: a rate, a fee, an offer with minimum nights, an amenity with hours", () => {
    const cat = factCatalog(campaign, registry);
    const rate = findEntry(cat, { sourceId: "SRC-RATE-LQI-LOFT" })!;
    expect(rate.guard).toMatchObject({ numbers: [167], charged: true, free: false, available: true });
    const fee = findEntry(cat, { sourceId: "SRC-FEE-LQI-AMENITY" })!;
    expect(fee.guard).toMatchObject({ numbers: [13], charged: true, free: false });
    const offer = findEntry(cat, { sourceId: "SRC-OFF-LQI-LONG" })!;
    expect(offer.guard.numbers).toContain(3);
    expect(offer.guard).toMatchObject({ free: true, charged: false });
    const bikes = findEntry(cat, { sourceId: "SRC-FACT-LQI", path: "amenities.bike_rental" })!;
    expect(bikes.guard).toMatchObject({ times: [420, 1140], free: true, charged: false, everyDay: true, available: true });
    const trio = findEntry(cat, { sourceId: "SRC-FACT-LQI", path: "amenities.live_dj" })!;
    expect(trio.guard).toMatchObject({ times: [1200], free: true });
    expect([...trio.guard.days].sort()).toEqual([5, 6]);
    const parking = findEntry(cat, { sourceId: "SRC-FACT-LQI", path: "amenities.self_parking" })!;
    expect(parking.guard).toMatchObject({ numbers: [23], charged: true, free: false });
    const shuttle = findEntry(cat, { sourceId: "SRC-FACT-LQI", path: "amenities.airport_shuttle" })!;
    expect(shuttle.guard.available).toBe(false);
    const reno = findEntry(cat, { sourceId: "SRC-FACT-LQI", path: "renovation" })!;
    expect(reno.guard.dates).toContain("2026-03-14");
  });

  it("marks rule records as not backing facts", () => {
    const cat = factCatalog(campaign, staticRegistry);
    for (const e of cat) {
      const s = staticRegistry.sources.find((x) => x.id === e.sourceId)!;
      const rule = s.claimType === "brand_rule" || (s.claimType === "legal_rule" && s.value.ruleKind !== "substantiation") || (s.claimType === "partner_mark" && s.value.kind === "protected_mark");
      expect(e.backsFacts, e.key).toBe(!rule);
    }
  });
});
