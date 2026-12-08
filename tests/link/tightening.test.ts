import { describe, expect, it } from "vitest";
import { staticRegistry } from "@/lib/domain/registry";
import type { EmailDraft, LinkProposal } from "@/lib/domain/schemas";
import { applyLinks, namesProperty } from "@/lib/link/apply";
import { catalogGroups, DISTINCTIVE_SHARE, factCatalog, findEntry, OTHER_RECORDS_HEADING, OWN_RECORDS_HEADING, type CatalogEntry } from "@/lib/link/catalog";
import { decideLink, type ProposedEntry } from "@/lib/link/decide";
import { figuresIn, sentenceTerms, sharedTerms, stem } from "@/lib/link/guards";
import { LINK_SYSTEM_PROMPT } from "@/lib/llm/link";
import { checkEmail } from "@/lib/pipeline";
import { assessSource } from "@/lib/scope/assess";
import { innCampaign as campaign, linkRegistry as registry, sentenceClaim } from "./fixture";

/**
 * The tightened source-linking guards: distinctive terms, unread digits and hyphenated number words, this hotel's own
 * entry for a fact proposed from a sister hotel, the grouped prompt, and negatives that agree with a "not offered" record.
 * Invented sentences only.
 */

const catalog = factCatalog(campaign, registry);
const entry = (sourceId: string, path?: string): CatalogEntry => {
  const e = findEntry(catalog, { sourceId, path });
  if (!e) throw new Error(`no entry ${sourceId} ${path ?? ""}`);
  return e;
};
const prop = (e: CatalogEntry): ProposedEntry => ({ entry: e, assessment: assessSource(registry.sources.find((s) => s.id === e.sourceId)!, campaign, registry.participation) });
const run = (text: string, relation: "same" | "conflicts", entries: CatalogEntry[]) => decideLink({ text, reference: campaign.sendDate, relation, proposed: entries.map(prop) });
const BIKES = () => entry("SRC-FACT-LQI", "amenities.bike_rental");
const KEY = () => entry("SRC-FACT-LQI", "amenities.mobile_key");
const TRIO = () => entry("SRC-FACT-LQI", "amenities.live_dj");
const SHUTTLE = () => entry("SRC-FACT-LQI", "amenities.airport_shuttle");

describe("distinctive terms (A)", () => {
  it("every entry gets terms from its own data; generic hotel words are never among them", () => {
    for (const reg of [staticRegistry, registry]) {
      const cat = factCatalog(campaign, reg);
      const generic = ["hotel", "guest", "room", "night", "stay", "offered", "free"].map(stem);
      for (const e of cat) for (const g of generic) expect(e.terms, `${e.key} ${g}`).not.toContain(g);
      // No term is used by more than the distinctive share of entries.
      const df = new Map<string, number>();
      for (const e of cat) for (const t of e.terms) df.set(t, (df.get(t) ?? 0) + 1);
      for (const [t, n] of df) expect(n, t).toBeLessThanOrEqual(Math.max(1, DISTINCTIVE_SHARE * cat.length));
    }
    expect(BIKES().terms).toEqual(expect.arrayContaining([stem("bicycles"), stem("loaner")]));
    // Feature synonyms are phrase terms: "city bikes" counts as a phrase, never "city" alone.
    expect(BIKES().terms).toContain("city bik");
    expect(sharedTerms("The finest view in the city.", BIKES().terms)).toEqual([]);
    // The hotel's name is not a term of its records.
    expect(BIKES().terms).not.toContain(stem("lantern"));
  });

  it("numbers, months, weekdays and currency words are not terms", () => {
    const terms = sentenceTerms("Twenty dollars on Sundays in December, 2026, 3 euros");
    expect([...terms]).toEqual([]);
  });

  it("a figure-free superlative proposed against unrelated amenity entries is not covered", () => {
    const d = run("Simply the most unforgettable escape on the water.", "same", [BIKES(), KEY(), TRIO()]);
    expect(d.outcome).toBe("unchanged");
    expect(d.dropped.map((p) => p.entry.key)).toEqual([BIKES().key, KEY().key, TRIO().key]);
  });

  it("an appliance sentence proposed against an unrelated record is not covered", () => {
    expect(run("A coffee maker is available in your room on request.", "same", [entry("SRC-FEE-LQI-AMENITY")]).outcome).toBe("unchanged");
  });

  it("a paraphrase sharing a distinctive term still passes, and only the unrelated record is dropped", () => {
    const d = run("Loaner bikes are yours from 7 am to 7 pm.", "same", [BIKES(), TRIO()]);
    expect(d.outcome).not.toBe("unchanged");
    expect(d.dropped.map((p) => p.entry.key)).toEqual([TRIO().key]);
    expect(run("Loaner bikes are yours from 7 am to 7 pm.", "same", [BIKES()]).outcome).toBe("passed");
    expect(run("Tap your phone to open the door.", "same", [KEY()]).outcome).toBe("passed");
  });

  it("generic words alone never count as overlap", () => {
    const d = run("Every guest room at the hotel is ready for your stay tonight.", "same", [BIKES(), KEY()]);
    expect(d.outcome).toBe("unchanged");
  });

  it("a heading-like sentence proposed against an expired or other-hotel record is unchanged", () => {
    expect(run("Your weekend, sorted.", "same", [entry("SRC-OFF-LQI-AUTUMN")]).outcome).toBe("unchanged");
    expect(run("Book now.", "same", [entry("SRC-OFF-EXS-CANAL")]).outcome).toBe("unchanged");
    // The same records still give their status to a sentence that is about them.
    expect(run("Lantern evenings return this autumn.", "same", [entry("SRC-OFF-LQI-AUTUMN")])).toMatchObject({ outcome: "source_status", reasonCode: "EXPIRED" });
  });
});

describe("figures the rules cannot read (B)", () => {
  it("a digit run followed by letters fails the guard", () => {
    expect(figuresIn("Loft rates sit in the low 200s.", campaign.sendDate).unread).toEqual(["200s"]);
    const d = run("Loft rates sit in the low 200s.", "same", [entry("SRC-RATE-LQI-LOFT")]);
    expect(d).toMatchObject({ outcome: "closest_record", guards: "failed" });
    expect(d.why).toContain("200s");
    expect(run("Loft rates sit in the low 200s.", "conflicts", [entry("SRC-RATE-LQI-LOFT")]).outcome).toBe("contradiction");
  });

  it("times, dates, around-the-clock wording and plain numbers are read, so they are not unread", () => {
    for (const t of ["Bikes 7 am–7 pm.", "Open 24/7.", "Until Dec 15.", "Lofts are $167.", "Rated 4.5 stars.", "Earn 2X points."]) expect(figuresIn(t, campaign.sendDate).unread, t).toEqual([]);
    // A figure at the end of a sentence is read (and compared), not skipped.
    expect(figuresIn("Garage parking is $23.", campaign.sendDate).numbers).toEqual([23]);
    expect(run("Garage parking is $19.", "conflicts", [entry("SRC-FACT-LQI", "amenities.self_parking")]).outcome).toBe("contradiction");
  });

  it("a hyphenated number word is read as a number", () => {
    expect(figuresIn("Book a one-night stay.", campaign.sendDate).numbers).toEqual([1]);
    expect(figuresIn("A twenty-five minute stroll.", campaign.sendDate).numbers).toEqual([25]);
    const long = entry("SRC-OFF-LQI-LONG");
    const d = run("The Long Quay Weekend needs only a one-night stay.", "conflicts", [long]);
    expect(d.outcome).toBe("contradiction");
    expect(d.guard!.mismatches.join(" ")).toContain("states 1,");
    expect(run("The Long Quay Weekend needs only a one-night stay.", "same", [long]).outcome).toBe("closest_record");
    expect(run("The Long Quay Weekend starts at a three-night stay, with the garage at no charge.", "same", [long]).outcome).toBe("passed");
  });
});

describe("agreeing negatives (E)", () => {
  it("a negative sentence agrees with a record that says the thing is not offered", () => {
    const d = run("Airport shuttles aren't offered, though the front desk will gladly call a taxi.", "same", [SHUTTLE()]);
    expect(d).toMatchObject({ outcome: "passed", guards: "passed" });
    expect(d.guard!.available).toBe(true);
  });

  it("a sentence that does not negate still mismatches a 'not offered' record", () => {
    const d = run("Hop on the airport shuttle straight to your gate.", "same", [SHUTTLE()]);
    expect(d).toMatchObject({ outcome: "closest_record", guards: "failed" });
    expect(d.guard!.available).toBe(false);
    expect(run("Hop on the airport shuttle straight to your gate.", "conflicts", [SHUTTLE()]).outcome).toBe("contradiction");
  });
});

/* ------------------------------------------------------------------ */
/* Same fact at this hotel (C), through applyLinks                     */
/* ------------------------------------------------------------------ */

// Sentences the wording rules do not tie to a feature (so they reach linking), sharing words with one fact sheet only.
const WIFI = "Stream all evening, fast and wireless.";
const WIFI_IN_CITY = "Streaming is fast and wireless, like nowhere else in Riverton.";
const WIFI_THERE = "Over at Example Stays Riverton, streaming is fast and wireless too.";
const FITNESS = "Keep up your routine in the fitness room.";
const KAYAK = "Join a guided canal kayak at sunrise.";
const draft: EmailDraft = {
  subject: "Your quay weekend",
  preheader: "Settle in by the water",
  body: `${WIFI} ${WIFI_IN_CITY} ${WIFI_THERE} ${FITNESS} ${KAYAK}\n\nUnsubscribe. Lantern Quay Inn, 8 Lantern Quay, Riverton`,
};
const extra = [WIFI, WIFI_IN_CITY, WIFI_THERE, FITNESS].map((s) => sentenceClaim(draft, "body", s));
const base = checkEmail(draft, campaign, registry, extra);
/** The claim for a sentence: the whole sentence, or the one the rules found in it ("kayak"). */
const idx = (sentence: string) => {
  const i = base.claims.findIndex((c) => c.part === "body" && (c.text === sentence || (sentence === KAYAK && c.text === "kayak")));
  if (i < 0) throw new Error(`no claim for: ${sentence}`);
  return i;
};
const proposalFor = (sentence: string, entries: CatalogEntry[]): LinkProposal => ({
  part: "body",
  text: base.claims[idx(sentence)].text,
  sentence,
  relation: "same",
  refs: entries.map((e) => ({ key: e.key, sourceId: e.sourceId, ...(e.path ? { path: e.path } : {}) })),
});
const link = (sentence: string, entries: CatalogEntry[]) => applyLinks(draft, campaign, registry, base.claims, base.verdicts, [proposalFor(sentence, entries)]).verdicts[idx(sentence)];
const SISTER_WIFI = () => entry("SRC-FACT-EXS", "amenities.wifi");

describe("same fact at this hotel (C)", () => {
  it("the fixture has the verdicts the tests rely on", () => {
    for (const s of [WIFI, WIFI_IN_CITY, FITNESS, KAYAK]) expect(base.verdicts[idx(s)], s).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE" });
    expect(assessSource(registry.sources.find((s) => s.id === "SRC-FACT-EXS")!, campaign, registry.participation).propertyInScope).toBe(false);
  });

  it("a sister hotel's amenity entry is replaced by this hotel's entry for the same amenity", () => {
    const v = link(WIFI, [SISTER_WIFI()]);
    expect(v).toMatchObject({ result: "PASS", reasonCode: "VERIFIED", matchedSourceIds: ["SRC-FACT-LQI"] });
    // The city name alone does not name the sister hotel.
    expect(link(WIFI_IN_CITY, [SISTER_WIFI()])).toMatchObject({ result: "PASS", matchedSourceIds: ["SRC-FACT-LQI"] });
  });

  it("not when the sentence names the other hotel", () => {
    // Since the Nov 18 audit the rules flag the sister hotel's full name itself (another hotel in a one-hotel campaign),
    // so that sentence is a question for a person before linking could consider it.
    const named = base.claims.findIndex((c) => c.part === "body" && c.text === "Example Stays Riverton");
    expect(base.verdicts[named]).toMatchObject({ result: "CLARIFY", reasonCode: "OUT_OF_SCOPE" });
    const own = registry.properties.find((p) => p.id === campaign.propertyId)!;
    const sister = registry.properties.find((p) => p.id === "example-stays-riverton")!;
    expect(namesProperty(WIFI_THERE, sister, own, registry)).toBe(true);
    expect(namesProperty("Lovely in riverton.", sister, own, registry)).toBe(false); // the city alone
    expect(namesProperty("Stay at Example Stays Riverton tonight.", sister, own, registry)).toBe(true);
  });

  it("not when this hotel has no entry for that fact", () => {
    expect(link(FITNESS, [entry("SRC-FACT-EXS", "amenities.fitness_center")])).toMatchObject({ result: "CLARIFY", reasonCode: "OUT_OF_SCOPE", matchedSourceIds: ["SRC-FACT-EXS"] });
  });

  it("never for an offer: quoting another hotel's offer is still out of scope", () => {
    expect(link(KAYAK, [entry("SRC-OFF-EXS-CANAL")])).toMatchObject({ result: "CLARIFY", reasonCode: "OUT_OF_SCOPE", matchedSourceIds: ["SRC-OFF-EXS-CANAL"] });
  });
});

/* ------------------------------------------------------------------ */
/* The prompt (D)                                                     */
/* ------------------------------------------------------------------ */

describe("grouped catalog in the prompt (D)", () => {
  it("lists this hotel's, brand-wide and group-wide records first, then the rest; every key once", () => {
    const { own, other } = catalogGroups(catalog, campaign, registry);
    expect(own.length + other.length).toBe(catalog.length);
    expect(new Set([...own, ...other].map((e) => e.key)).size).toBe(catalog.length);
    expect(own.map((e) => e.key)).toContain(BIKES().key);
    expect(other.map((e) => e.key)).toEqual(expect.arrayContaining([SISTER_WIFI().key, entry("SRC-OFF-EXS-CANAL").key]));
    const bySource = new Map(registry.sources.map((s) => [s.id, s]));
    for (const e of own) {
      const sc = bySource.get(e.sourceId)!.scope;
      expect(!sc.propertyIds.length || sc.propertyIds.includes(campaign.propertyId), e.key).toBe(true);
      expect(!sc.brandIds.length || sc.brandIds.includes(campaign.brandId), e.key).toBe(true);
    }
    // Group-wide records (no brand, no property) are in the first group.
    expect(own.some((e) => !bySource.get(e.sourceId)!.scope.brandIds.length)).toBe(true);
    expect(OWN_RECORDS_HEADING).not.toBe(OTHER_RECORDS_HEADING);
  });

  it("the system prompt prefers the first group and treats headings as not covered", () => {
    expect(LINK_SYSTEM_PROMPT).toMatch(/Prefer a record from the first group/);
    expect(LINK_SYSTEM_PROMPT).toMatch(/heading, a greeting or a call to action[^.]*is "not_covered"/);
  });
});
