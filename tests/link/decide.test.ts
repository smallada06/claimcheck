import { describe, expect, it } from "vitest";
import type { EmailDraft, LinkProposal } from "@/lib/domain/schemas";
import { hasProvenance } from "@/lib/eval/harness";
import { applyLinks, linkTargets, LINKED_PASS_NOTE } from "@/lib/link/apply";
import { factCatalog, findEntry, type CatalogEntry } from "@/lib/link/catalog";
import { decideLink, type ProposedEntry } from "@/lib/link/decide";
import { checkEmail } from "@/lib/pipeline";
import { assessSource } from "@/lib/scope/assess";
import { innCampaign as campaign, linkRegistry as registry, sentenceClaim } from "./fixture";

/** Source linking, the deterministic decision (lib/link/decide.ts) and its application to verdicts (lib/link/apply.ts). */

const catalog = factCatalog(campaign, registry);
const entry = (sourceId: string, path?: string): CatalogEntry => {
  const e = findEntry(catalog, { sourceId, path });
  if (!e) throw new Error(`no entry ${sourceId} ${path ?? ""}`);
  return e;
};
const prop = (e: CatalogEntry): ProposedEntry => ({ entry: e, assessment: assessSource(registry.sources.find((s) => s.id === e.sourceId)!, campaign, registry.participation) });
const BIKES = () => prop(entry("SRC-FACT-LQI", "amenities.bike_rental"));
const PARKING = () => prop(entry("SRC-FACT-LQI", "amenities.self_parking"));
const run = (text: string, relation: "same" | "conflicts" | "not_covered", proposed: ProposedEntry[]) => decideLink({ text, reference: campaign.sendDate, relation, proposed });

describe("decideLink", () => {
  it("leaves the verdict unchanged when the model found nothing", () => {
    expect(run("Borrow a bicycle between 7 am and 7 pm.", "not_covered", [BIKES()]).outcome).toBe("unchanged");
    expect(run("Borrow a bicycle between 7 am and 7 pm.", "same", []).outcome).toBe("unchanged");
  });

  it("passes a true paraphrase whose figures are all in a valid record", () => {
    const d = run("Borrow a bicycle any time between 7 am and 7 pm.", "same", [BIKES()]);
    expect(d).toMatchObject({ outcome: "passed", result: "PASS", reasonCode: "VERIFIED", guards: "passed" });
    expect(run("Your phone opens your door.", "same", [prop(entry("SRC-FACT-LQI", "amenities.mobile_key"))]).outcome).toBe("passed");
  });

  it("passes a paraphrase that relies on two records together (an offer's terms and the fact sheet)", () => {
    const d = run("Your car rests in our garage at no charge when you stay three nights or more.", "same", [prop(entry("SRC-OFF-LQI-LONG"))]);
    expect(d.outcome).toBe("passed");
  });

  it("escalates a wrong time or amount the model calls a conflict", () => {
    const time = run("Borrow a bicycle between 9 am and 9 pm.", "conflicts", [BIKES()]);
    expect(time).toMatchObject({ outcome: "contradiction", result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE", guards: "failed" });
    expect(time.guard!.mismatches.join(" ")).toContain("9 am");
    const amount = run("Garage parking is just $19 a night.", "conflicts", [PARKING()]);
    expect(amount.outcome).toBe("contradiction");
    expect(amount.guard!.mismatches.join(" ")).toContain("19");
  });

  it("never passes 'free' against a charged fact", () => {
    for (const relation of ["same", "conflicts"] as const) {
      const d = run("Park in our garage for free.", relation, [PARKING()]);
      expect(d.outcome).not.toBe("passed");
      expect(d.guard!.free).toBe(false);
    }
    expect(run("Park in our garage for free.", "conflicts", [PARKING()]).outcome).toBe("contradiction");
  });

  it("keeps CLARIFY when the model says 'same' but the sentence has a figure the record lacks", () => {
    const d = run("Borrow one of 40 bicycles between 7 am and 7 pm.", "same", [BIKES()]);
    expect(d).toMatchObject({ outcome: "closest_record", guards: "failed" });
    expect(d.why).toContain("40");
  });

  it("keeps CLARIFY when the model says 'conflicts' but no rule finds a difference", () => {
    expect(run("Borrow a bicycle between 7 am and 7 pm.", "conflicts", [BIKES()]).outcome).toBe("closest_record");
  });

  it("gives an expired, draft or other-hotel record's own reason", () => {
    expect(run("Save 17% on an autumn stay.", "same", [prop(entry("SRC-OFF-LQI-AUTUMN"))])).toMatchObject({ outcome: "source_status", result: "CLARIFY", reasonCode: "EXPIRED" });
    expect(run("Breakfast for two is included each morning.", "same", [prop(entry("SRC-OFF-LQI-WINTER"))])).toMatchObject({ outcome: "source_status", reasonCode: "NOT_YET_VALID" });
    expect(run("Join a guided canal kayak at 6:30 am on Sundays.", "same", [prop(entry("SRC-OFF-EXS-CANAL"))])).toMatchObject({ outcome: "source_status", reasonCode: "OUT_OF_SCOPE" });
  });

  it("does not take a record's status when the sentence's figures disagree with it", () => {
    expect(run("Save 25% on an autumn stay.", "same", [prop(entry("SRC-OFF-LQI-AUTUMN"))]).outcome).toBe("closest_record");
  });

  it("never passes against a fact saying the hotel does not offer the thing", () => {
    const shuttle = prop(entry("SRC-FACT-LQI", "amenities.airport_shuttle"));
    expect(run("A ride to the airport is waiting for you.", "same", [shuttle]).outcome).toBe("closest_record");
    expect(run("A ride to the airport is waiting for you.", "conflicts", [shuttle]).outcome).toBe("contradiction");
  });

  it("never passes, or finds a contradiction, on a record that states a rule", () => {
    // A rule record that shares a word with the sentence (one that shares none is dropped before deciding).
    const rule = catalog.find((e) => !e.backsFacts && e.claimType === "brand_rule" && e.terms.includes("bistro"))!;
    expect(run("Every bistro table is calm.", "same", [prop(rule)]).outcome).toBe("closest_record");
    expect(run("Bistro plates from $99.", "conflicts", [prop(rule)]).outcome).toBe("closest_record");
  });

  it("days and around-the-clock wording are checked like figures", () => {
    const trio = prop(entry("SRC-FACT-LQI", "amenities.live_dj"));
    expect(run("Catch the jazz trio on Fridays after 8 pm.", "same", [trio]).outcome).toBe("passed");
    expect(run("Catch the jazz trio every Sunday after 8 pm.", "conflicts", [trio]).outcome).toBe("contradiction");
    expect(run("Bicycles are yours around the clock.", "conflicts", [BIKES()]).outcome).toBe("contradiction");
  });
});

/* ------------------------------------------------------------------ */
/* Applied to a check                                                 */
/* ------------------------------------------------------------------ */

const PHONE = "Your phone opens your door.";
const BIKE_TRUE = "Borrow a bicycle any time between 7 am and 7 pm.";
const BIKE_WRONG = "Grab a bicycle between 9 am and 9 pm.";
const GARAGE = "Your car rests in our garage at no charge when you stay three nights or more.";
const RATE = "Loft rooms are $167 per night.";
const WRONG_RATE = "Loft rooms are $150 per night.";
const AUTUMN = "Autumn Lantern Nights is back.";
const LANTERN_EVENINGS = "Lantern evenings by the water return this autumn.";

const draft: EmailDraft = {
  subject: "Your quay weekend",
  preheader: "Settle in by the water",
  body: `${PHONE} ${BIKE_TRUE} ${BIKE_WRONG} ${GARAGE} ${RATE} ${WRONG_RATE} ${AUTUMN} ${LANTERN_EVENINGS}\n\nUnsubscribe. Lantern Quay Inn, 8 Lantern Quay, Riverton`,
};
const extra = [sentenceClaim(draft, "body", PHONE), sentenceClaim(draft, "body", BIKE_TRUE), sentenceClaim(draft, "body", BIKE_WRONG), sentenceClaim(draft, "body", LANTERN_EVENINGS)];
const base = checkEmail(draft, campaign, registry, extra);
/** The claim that is exactly this body sentence. */
const idx = (sentence: string) => {
  const i = base.claims.findIndex((c) => c.part === "body" && c.text === sentence);
  if (i < 0) throw new Error(`no claim for: ${sentence}`);
  return i;
};
const ref = (e: CatalogEntry) => ({ key: e.key, sourceId: e.sourceId, ...(e.path ? { path: e.path } : {}) });
const proposalFor = (i: number, relation: LinkProposal["relation"], entries: CatalogEntry[]): LinkProposal => {
  const t = { part: base.claims[i].part, text: base.claims[i].text };
  const sentence = draft.body.split(/(?<=\.)\s+/).find((s) => s.includes(t.text))!.trim();
  return { ...t, sentence, relation, refs: entries.map(ref) };
};

describe("applyLinks", () => {
  it("the fixture has the verdicts the tests rely on", () => {
    expect(base.verdicts[idx(PHONE)]).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE" });
    expect(base.verdicts[idx(GARAGE)]).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE" });
    expect(base.verdicts.some((v) => v.result === "PASS")).toBe(true);
    expect(base.verdicts.some((v) => v.result === "ESCALATE")).toBe(true);
    expect(base.verdicts.some((v) => v.result === "CLARIFY" && v.reasonCode !== "NO_SOURCE")).toBe(true);
    expect(linkTargets(draft, base.claims, base.verdicts).map((t) => t.claim.text)).toEqual(expect.arrayContaining([PHONE, BIKE_TRUE, BIKE_WRONG, GARAGE]));
  });

  it("a linked PASS carries its source, the model's provenance and the explanation that says so", () => {
    const links = [proposalFor(idx(BIKE_TRUE), "same", [entry("SRC-FACT-LQI", "amenities.bike_rental")])];
    const { verdicts, counts } = applyLinks(draft, campaign, registry, base.claims, base.verdicts, links);
    const v = verdicts[idx(BIKE_TRUE)];
    expect(v).toMatchObject({ result: "PASS", reasonCode: "VERIFIED", matchedSourceIds: ["SRC-FACT-LQI"], fix: { kind: "none" } });
    expect(v.link).toEqual({ by: "model", keys: [entry("SRC-FACT-LQI", "amenities.bike_rental").key], sourceIds: ["SRC-FACT-LQI"], relation: "same", guards: "passed", outcome: "passed" });
    expect(v.explanation).toContain(LINKED_PASS_NOTE);
    expect(v.nextSteps).toBeUndefined();
    expect(hasProvenance(v, registry)).toBe(true);
    expect(counts).toEqual({ passed: 1, sourceStatus: 0, contradiction: 0, closestRecord: 0 });
    // Through checkEmail, exactly as a stored check is replayed.
    expect(checkEmail(draft, campaign, registry, extra, { links }).verdicts).toEqual(verdicts);
  });

  it("a conflicting time escalates with the source and the mismatch named; a doubtful 'same' names the closest record", () => {
    const bikes = entry("SRC-FACT-LQI", "amenities.bike_rental");
    const { verdicts } = applyLinks(draft, campaign, registry, base.claims, base.verdicts, [proposalFor(idx(BIKE_WRONG), "conflicts", [bikes])]);
    expect(verdicts[idx(BIKE_WRONG)]).toMatchObject({ result: "ESCALATE", reasonCode: "CONTRADICTS_SOURCE", matchedSourceIds: ["SRC-FACT-LQI"] });
    expect(verdicts[idx(BIKE_WRONG)].explanation).toMatch(/9 am/);
    expect(verdicts[idx(BIKE_WRONG)].nextSteps).toBeDefined();
    const same = applyLinks(draft, campaign, registry, base.claims, base.verdicts, [proposalFor(idx(BIKE_WRONG), "same", [bikes])]).verdicts[idx(BIKE_WRONG)];
    expect(same).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE", matchedSourceIds: [] });
    expect(same.explanation).toContain("Lantern Quay Inn — property fact sheet");
    expect(same.link?.outcome).toBe("closest_record");
  });

  it("an expired proposed record gives EXPIRED with the source attached", () => {
    const { verdicts } = applyLinks(draft, campaign, registry, base.claims, base.verdicts, [proposalFor(idx(LANTERN_EVENINGS), "same", [entry("SRC-OFF-LQI-AUTUMN")])]);
    // The sentence states no figure and shares the offer's words, so guards pass and the expired record's status decides.
    expect(verdicts[idx(LANTERN_EVENINGS)]).toMatchObject({ result: "CLARIFY", reasonCode: "EXPIRED", matchedSourceIds: ["SRC-OFF-LQI-AUTUMN"], link: { outcome: "source_status" } });
    // The phone sentence shares nothing with that offer: the record is dropped and the verdict stays as it was.
    const phone = applyLinks(draft, campaign, registry, base.claims, base.verdicts, [proposalFor(idx(PHONE), "same", [entry("SRC-OFF-LQI-AUTUMN")])]);
    expect(phone.verdicts[idx(PHONE)]).toBe(base.verdicts[idx(PHONE)]);
    expect(phone.counts).toEqual({ passed: 0, sourceStatus: 0, contradiction: 0, closestRecord: 0 });
  });

  it("never changes a PASS, an ESCALATE or a CLARIFY with another reason, and never removes a claim", () => {
    const bikes = entry("SRC-FACT-LQI", "amenities.bike_rental");
    const untouched = base.claims.map((_, i) => i).filter((i) => !(base.verdicts[i].result === "CLARIFY" && base.verdicts[i].reasonCode === "NO_SOURCE"));
    expect(untouched.length).toBeGreaterThanOrEqual(3);
    const links = untouched.flatMap((i) => (["same", "conflicts"] as const).map((r) => proposalFor(i, r, [bikes])));
    const { verdicts } = applyLinks(draft, campaign, registry, base.claims, base.verdicts, links);
    expect(verdicts).toHaveLength(base.verdicts.length);
    for (const i of untouched) expect(verdicts[i]).toBe(base.verdicts[i]);
  });

  it("a hostile answer cannot produce a PASS: unknown records, and 'same' everywhere against an unrelated record with other figures", () => {
    const rate = entry("SRC-RATE-LQI-LOFT");
    const targets = linkTargets(draft, base.claims, base.verdicts);
    const hostile: LinkProposal[] = targets.flatMap((t) => [
      { part: t.claim.part, text: t.claim.text, sentence: t.sentence, relation: "same" as const, refs: [{ key: "F9999", sourceId: "SRC-NOT-THERE" }] },
    ]);
    expect(applyLinks(draft, campaign, registry, base.claims, base.verdicts, hostile).verdicts).toEqual(base.verdicts);
    const unrelated: LinkProposal[] = targets
      .filter((t) => t.claim.text !== PHONE) // the one sentence with no figure at all
      .map((t) => ({ part: t.claim.part, text: t.claim.text, sentence: t.sentence, relation: "same" as const, refs: [ref(rate)] }));
    const { verdicts } = applyLinks(draft, campaign, registry, base.claims, base.verdicts, unrelated);
    expect(verdicts.filter((v, i) => v.result === "PASS" && base.verdicts[i].result !== "PASS")).toEqual([]);
  });

  it("a proposal attaches only to the same statement in the same sentence", () => {
    const p = proposalFor(idx(BIKE_TRUE), "same", [entry("SRC-FACT-LQI", "amenities.bike_rental")]);
    const moved = { ...p, sentence: `${p.sentence} Also on Sundays.` };
    expect(applyLinks(draft, campaign, registry, base.claims, base.verdicts, [moved]).verdicts).toEqual(base.verdicts);
  });
});
