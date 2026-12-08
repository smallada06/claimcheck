import { describe, expect, it } from "vitest";
import { ALL_CORPUS_SETS, ErrorType, loadCorpus, locateSpan } from "@/lib/eval/corpus";
import { assessSource } from "@/lib/scope/assess";
import { sources } from "@/data/sources";

const main = loadCorpus("main");

describe("main test corpus", () => {
  it("has 24 planted-mistake emails (12 W, 12 Courtyard) and 6 clean controls (3 each)", () => {
    const planted = main.filter((x) => x.email.kind === "planted");
    const controls = main.filter((x) => x.email.kind === "control");
    expect(planted).toHaveLength(24);
    expect(controls).toHaveLength(6);
    expect(planted.filter((x) => x.email.brandId === "w-hotels")).toHaveLength(12);
    expect(controls.filter((x) => x.email.brandId === "courtyard")).toHaveLength(3);
  });

  it("every planted email has 1–3 mistakes and controls have none", () => {
    for (const { email, truth } of main) {
      if (email.kind === "control") expect(truth.planted, email.id).toHaveLength(0);
      else {
        expect(truth.planted.length, email.id).toBeGreaterThanOrEqual(1);
        expect(truth.planted.length, email.id).toBeLessThanOrEqual(3);
      }
    }
  });

  it("covers every required error type at least twice", () => {
    const counts = new Map<string, number>();
    for (const { truth } of main) for (const m of truth.planted) counts.set(m.errorType, (counts.get(m.errorType) ?? 0) + 1);
    // The original error types (corpus v2 types are covered by the v2 corpus below; holdout-i types are pre-registered).
    const V2_TYPES = ["unapproved_link", "invented_link", "exception_overridden_perk", "not_participating", "unresolved_placeholder", "added_after_edit", "audience_not_eligible", "misleading_from_price"];
    const HOLDOUT_I_TYPES = ["unlicensed_mark", "implied_affiliation", "partner_agreement_expired", "partner_not_yet_valid", "partner_out_of_scope", "partner_partial_coverage", "unregistered_third_party_name"];
    const HOLDOUT_K_TYPES = [
      "past_deadline",
      "invalid_date",
      "unsupported_savings",
      "fictitious_reference_price",
      "offer_terms_violation",
      "false_tax_claim",
      "unsubstantiated_review_claim",
      "false_urgency",
      "unbacked_location_claim",
      "unbacked_property_claim",
      "unapproved_contact",
      "unsafe_link",
    ];
    for (const t of ErrorType.options.filter((x) => x !== "not_yet_valid_offer" && !V2_TYPES.includes(x) && !HOLDOUT_I_TYPES.includes(x) && !HOLDOUT_K_TYPES.includes(x))) {
      expect(counts.get(t) ?? 0, t).toBeGreaterThanOrEqual(2);
    }
  });

  it("every ground-truth span exists verbatim in its email part", () => {
    for (const { email, truth } of main) {
      for (const m of truth.planted) for (const s of m.spans) expect(locateSpan(email.email, s), `${m.id} "${s.text}"`).not.toBeNull();
      for (const c of truth.correct) expect(locateSpan(email.email, c), `${email.id} "${c.text}"`).not.toBeNull();
    }
  });

  it("every email has a campaign whose brand matches its property", () => {
    for (const { email } of main) {
      expect(email.campaign.brandId).toBe(email.brandId);
      expect(email.campaign.propertyId.startsWith(email.brandId === "w-hotels" ? "w-" : "courtyard-")).toBe(true);
    }
  });

  it("each campaign has at least one in-scope approved source (sanity of campaign contexts)", () => {
    for (const { email } of main) {
      expect(sources.some((s) => assessSource(s, email.campaign).valid), email.id).toBe(true);
    }
  });
});

describe("all corpus sets", () => {
  it("loads every set and validates the new holdout ID prefixes", () => {
    const prefixes: Record<string, string> = { "holdout-e": "HE-", "holdout-f": "HF-", "holdout-d": "HD-", "holdout-i": "HI-", "holdout-j": "HJ-", "holdout-k": "HK-", "holdout-l": "HL-", "holdout-m": "HM-", "holdout-n": "HN-", "holdout-o": "HP-", "holdout-p": "HQ-", "holdout-q": "HR-", "holdout-r": "HS-" };
    for (const set of ALL_CORPUS_SETS) {
      const items = loadCorpus(set);
      if (prefixes[set]) for (const { email } of items) expect(email.id, set).toMatch(new RegExp(`^${prefixes[set]}\\d{2}$`));
    }
  });
});

describe("Holdout J preregistration", () => {
  it("has six planted mistakes, two controls and resolvable ground-truth spans", () => {
    const items = loadCorpus("holdout-j");
    expect(items).toHaveLength(8);
    expect(items.flatMap(({ truth }) => truth.planted)).toHaveLength(6);
    expect(items.filter(({ truth }) => truth.planted.length === 0)).toHaveLength(2);
    for (const { email, truth } of items) {
      for (const m of truth.planted) for (const s of m.spans) expect(locateSpan(email.email, s), `${m.id}: ${s.text}`).not.toBeNull();
      for (const c of truth.correct) expect(locateSpan(email.email, c), `${email.id}: ${c.text}`).not.toBeNull();
      expect(sources.some((s) => assessSource(s, email.campaign).valid), email.id).toBe(true);
    }
  });
});

describe("Holdout K preregistration", () => {
  it("has 24 emails, 32 planted mistakes, four controls (HK-21..HK-24) and resolvable ground-truth spans", () => {
    const items = loadCorpus("holdout-k");
    expect(items).toHaveLength(24);
    expect(items.flatMap(({ truth }) => truth.planted)).toHaveLength(32);
    const controls = ["HK-21", "HK-22", "HK-23", "HK-24"];
    for (const id of controls) {
      const item = items.find(({ email }) => email.id === id);
      expect(item, `missing control email ${id}`).toBeDefined();
      expect(item!.truth.planted, `${id} should have no planted mistakes`).toHaveLength(0);
    }
    expect(items.filter(({ truth }) => truth.planted.length === 0)).toHaveLength(4);
    for (const { email, truth } of items) {
      for (const m of truth.planted) for (const s of m.spans) expect(locateSpan(email.email, s), `${m.id}: ${s.text}`).not.toBeNull();
      for (const c of truth.correct) expect(locateSpan(email.email, c), `${email.id}: ${c.text}`).not.toBeNull();
      expect(sources.some((s) => assessSource(s, email.campaign).valid), email.id).toBe(true);
    }
  });
});

describe("Holdout L preregistration", () => {
  it("has 10 emails, 20 planted mistakes, two controls (HL-09, HL-10) and resolvable ground-truth spans", () => {
    const items = loadCorpus("holdout-l");
    expect(items).toHaveLength(10);
    expect(items.flatMap(({ truth }) => truth.planted)).toHaveLength(20);
    const controls = ["HL-09", "HL-10"];
    for (const id of controls) {
      const item = items.find(({ email }) => email.id === id);
      expect(item, `missing control email ${id}`).toBeDefined();
      expect(item!.truth.planted, `${id} should have no planted mistakes`).toHaveLength(0);
    }
    expect(items.filter(({ truth }) => truth.planted.length === 0)).toHaveLength(2);
    for (const { email, truth } of items) {
      for (const m of truth.planted) for (const s of m.spans) expect(locateSpan(email.email, s), `${m.id}: ${s.text}`).not.toBeNull();
      for (const c of truth.correct) expect(locateSpan(email.email, c), `${email.id}: ${c.text}`).not.toBeNull();
      expect(sources.some((s) => assessSource(s, email.campaign).valid), email.id).toBe(true);
    }
  });
});

describe("Holdout M preregistration", () => {
  it("has 14 emails, 67 planted mistakes, two controls (HM-13, HM-14) and resolvable ground-truth spans", () => {
    const items = loadCorpus("holdout-m");
    expect(items).toHaveLength(14);
    expect(items.flatMap(({ truth }) => truth.planted)).toHaveLength(67);
    const controls = ["HM-13", "HM-14"];
    for (const id of controls) {
      const item = items.find(({ email }) => email.id === id);
      expect(item, `missing control email ${id}`).toBeDefined();
      expect(item!.truth.planted, `${id} should have no planted mistakes`).toHaveLength(0);
    }
    expect(items.filter(({ truth }) => truth.planted.length === 0)).toHaveLength(2);
    for (const { email, truth } of items) {
      for (const m of truth.planted) for (const s of m.spans) expect(locateSpan(email.email, s), `${m.id}: ${s.text}`).not.toBeNull();
      for (const c of truth.correct) expect(locateSpan(email.email, c), `${email.id}: ${c.text}`).not.toBeNull();
      expect(sources.some((s) => assessSource(s, email.campaign).valid), email.id).toBe(true);
    }
  });
});

describe("Holdout N preregistration", () => {
  it("has 12 emails, 27 planted mistakes, two controls (HN-11, HN-12) and resolvable ground-truth spans", () => {
    const items = loadCorpus("holdout-n");
    expect(items).toHaveLength(12);
    expect(items.flatMap(({ truth }) => truth.planted)).toHaveLength(27);
    const controls = ["HN-11", "HN-12"];
    for (const id of controls) {
      const item = items.find(({ email }) => email.id === id);
      expect(item, `missing control email ${id}`).toBeDefined();
      expect(item!.truth.planted, `${id} should have no planted mistakes`).toHaveLength(0);
    }
    expect(items.filter(({ truth }) => truth.planted.length === 0)).toHaveLength(2);
    for (const { email, truth } of items) {
      for (const m of truth.planted) for (const s of m.spans) expect(locateSpan(email.email, s), `${m.id}: ${s.text}`).not.toBeNull();
      for (const c of truth.correct) expect(locateSpan(email.email, c), `${email.id}: ${c.text}`).not.toBeNull();
      expect(sources.some((s) => assessSource(s, email.campaign).valid), email.id).toBe(true);
    }
  });
});

describe("Holdout O preregistration", () => {
  it("has 16 emails, 45 planted mistakes, 185 correct claims, three controls (HP-06, HP-10, HP-13) and resolvable ground-truth spans", () => {
    const items = loadCorpus("holdout-o");
    expect(items).toHaveLength(16);
    expect(items.flatMap(({ truth }) => truth.planted)).toHaveLength(45);
    expect(items.flatMap(({ truth }) => truth.correct)).toHaveLength(185);
    const controls = ["HP-06", "HP-10", "HP-13"];
    for (const id of controls) {
      const item = items.find(({ email }) => email.id === id);
      expect(item, `missing control email ${id}`).toBeDefined();
      expect(item!.truth.planted, `${id} should have no planted mistakes`).toHaveLength(0);
    }
    expect(items.filter(({ truth }) => truth.planted.length === 0)).toHaveLength(3);
    for (const { email, truth } of items) {
      for (const m of truth.planted) for (const s of m.spans) expect(locateSpan(email.email, s), `${m.id}: ${s.text}`).not.toBeNull();
      for (const c of truth.correct) expect(locateSpan(email.email, c), `${email.id}: ${c.text}`).not.toBeNull();
      expect(sources.some((s) => assessSource(s, email.campaign).valid), email.id).toBe(true);
    }
  });
});

describe("Holdout P preregistration", () => {
  it("has 18 emails, 50 planted mistakes, 297 correct claims, four controls (HQ-07, HQ-11, HQ-15, HQ-18) and resolvable ground-truth spans", () => {
    const items = loadCorpus("holdout-p");
    expect(items).toHaveLength(18);
    expect(items.flatMap(({ truth }) => truth.planted)).toHaveLength(50);
    expect(items.flatMap(({ truth }) => truth.correct)).toHaveLength(297);
    const controls = ["HQ-07", "HQ-11", "HQ-15", "HQ-18"];
    for (const id of controls) {
      const item = items.find(({ email }) => email.id === id);
      expect(item, `missing control email ${id}`).toBeDefined();
      expect(item!.truth.planted, `${id} should have no planted mistakes`).toHaveLength(0);
    }
    expect(items.filter(({ truth }) => truth.planted.length === 0)).toHaveLength(4);
    for (const { email, truth } of items) {
      for (const m of truth.planted) for (const s of m.spans) expect(locateSpan(email.email, s), `${m.id}: ${s.text}`).not.toBeNull();
      for (const c of truth.correct) expect(locateSpan(email.email, c), `${email.id}: ${c.text}`).not.toBeNull();
      expect(sources.some((s) => assessSource(s, email.campaign).valid), email.id).toBe(true);
    }
  });
});

describe("holdout B corpus (written after the M10a iteration)", () => {
  const b = loadCorpus("holdout-b");
  it("has 8 emails whose ground-truth spans all exist", () => {
    expect(b).toHaveLength(8);
    for (const { email, truth } of b) {
      for (const m of truth.planted) for (const s of m.spans) expect(locateSpan(email.email, s), `${m.id} "${s.text}"`).not.toBeNull();
      for (const c of truth.correct) expect(locateSpan(email.email, c), `${email.id} "${c.text}"`).not.toBeNull();
    }
  });
});

describe("corpus v2 (sponsor-feedback error types; written before the new detectors)", () => {
  const v2 = loadCorpus("v2");
  const NEW_TYPES = ["unapproved_link", "invented_link", "exception_overridden_perk", "not_participating", "unresolved_placeholder", "added_after_edit"];

  it("has at least 8 emails, including clean controls, and every ground-truth span exists", () => {
    expect(v2.length).toBeGreaterThanOrEqual(8);
    expect(v2.some((x) => x.email.kind === "control")).toBe(true);
    for (const { email, truth } of v2) {
      expect(truth.emailId).toBe(email.id);
      for (const m of truth.planted) for (const s of m.spans) expect(locateSpan(email.email, s), `${m.id} "${s.text}"`).not.toBeNull();
      for (const c of truth.correct) expect(locateSpan(email.email, c), `${email.id} "${c.text}"`).not.toBeNull();
    }
  });

  it("covers every new error type at least twice", () => {
    const counts = new Map<string, number>();
    for (const { truth } of v2) for (const m of truth.planted) counts.set(m.errorType, (counts.get(m.errorType) ?? 0) + 1);
    for (const t of NEW_TYPES) expect(counts.get(t) ?? 0, t).toBeGreaterThanOrEqual(2);
  });

  it("claim-added-after-editing cases carry the previously checked version, and the planted text is absent from it", () => {
    const edited = v2.filter((x) => x.truth.planted.some((m) => m.errorType === "added_after_edit"));
    expect(edited.length).toBeGreaterThanOrEqual(2);
    for (const { email, truth } of edited) {
      expect(email.previousEmail, email.id).toBeDefined();
      for (const m of truth.planted.filter((p) => p.errorType === "added_after_edit")) {
        for (const s of m.spans) expect(email.previousEmail![s.part].includes(s.text), `${m.id} already in the checked version`).toBe(false);
      }
    }
  });

  it("each campaign has at least one in-scope approved source", () => {
    for (const { email } of v2) expect(sources.some((s) => assessSource(s, email.campaign).valid), email.id).toBe(true);
  });
});

describe("holdout v2 (written after the sponsor-feedback detectors, phrased differently)", () => {
  const hv = loadCorpus("holdout-v2");
  it("has 8 emails whose ground-truth spans all exist, and edit cases carry the checked version", () => {
    expect(hv).toHaveLength(8);
    for (const { email, truth } of hv) {
      for (const m of truth.planted) for (const s of m.spans) expect(locateSpan(email.email, s), `${m.id} "${s.text}"`).not.toBeNull();
      for (const c of truth.correct) expect(locateSpan(email.email, c), `${email.id} "${c.text}"`).not.toBeNull();
      if (truth.planted.some((m) => m.errorType === "added_after_edit")) expect(email.previousEmail, email.id).toBeDefined();
    }
  });
});
