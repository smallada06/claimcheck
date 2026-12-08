import { afterEach, describe, expect, it, vi } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { llmExtractClaims } from "@/lib/llm/client";
import { llmCheckClaims, TRIAGE_SYSTEM_PROMPT } from "@/lib/llm/triage";
import { numbersWrittenIn, UNREVIEWED_LLM_VALUE } from "@/lib/extract";
import { staticRegistry } from "@/lib/domain/registry";
import { wNov } from "../helpers";
import type { Claim, EmailDraft } from "@/lib/domain/schemas";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function mockLlmClaims(claims: unknown[]) {
  vi.stubEnv("CLAIMCHECK_LLM", "ollama");
  const reply = new Response(
    JSON.stringify({ response: JSON.stringify({ claims }), done_reason: "stop" }),
    { status: 200 },
  );
  vi.stubGlobal("fetch", vi.fn(async () => reply));
}

describe("R6.4 LLM claims trust boundary", () => {
  it("audit case: LLM claim quoting 'all-in nightly price' does not clear fee disclosure for base rate", async () => {
    const draft: EmailDraft = {
      subject: "W Riverton Special",
      preheader: "Exclusive getaway",
      body: "Wonderful King rooms are $289 per night. Your all-in nightly price is shown at checkout.",
    };

    // 1. When an LLM model emits an invented total claim quoting text with no amount
    const quote = "all-in nightly price";
    mockLlmClaims([
      {
        part: "body",
        quote,
        kind: "money",
        claimType: "rate",
        amount: 324,
        currency: "USD",
        perNight: true,
        isTotal: true,
        number: null,
        featureName: null,
        complimentary: null,
        startDate: null,
        endDate: null,
        dateRole: null,
        category: null,
      },
    ]);

    const extracted = await llmExtractClaims(draft, wNov, staticRegistry);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    // The LLM claim failed numeric cross-check and was downgraded to UNREVIEWED_LLM_VALUE
    const llmClaim = extracted.value.find((c) => c.text === quote);
    expect(llmClaim).toBeDefined();
    expect(llmClaim?.value.kind).toBe("feature");
    if (llmClaim?.value.kind === "feature") {
      expect(llmClaim.value.name).toBe(UNREVIEWED_LLM_VALUE);
      expect(llmClaim.value.unreviewed).toBe(true);
    }

    // Checking email with this extracted LLM claim:
    // Base rate must stay ESCALATE / FEE_DISCLOSURE, and LLM claim gets CLARIFY / NO_SOURCE with explanation
    const result = checkEmail(draft, wNov, staticRegistry, extracted.value);
    const rateVerdict = result.verdicts.find((v) => v.claimId.includes("body-25-39"));
    expect(rateVerdict?.result).toBe("ESCALATE");
    expect(rateVerdict?.reasonCode).toBe("FEE_DISCLOSURE");

    const llmVerdict = result.verdicts.find((v) => v.claimId === llmClaim?.id);
    expect(llmVerdict?.result).toBe("CLARIFY");
    expect(llmVerdict?.reasonCode).toBe("NO_SOURCE");
    expect(llmVerdict?.explanation).toBe(
      "The AI extraction pass read a value that isn't written in this text, so nothing was checked against the registry. A person must confirm it or it must be removed.",
    );
  });

  it("legal evidence ignores claims with extractor: 'llm' even if total flag is set", () => {
    const draft: EmailDraft = {
      subject: "W Riverton Special",
      preheader: "Exclusive getaway",
      body: "Wonderful King rooms are $289 per night. Your all-in nightly price is shown at checkout.",
    };

    // Handcrafted LLM claim with isTotal: true directly injected via extraClaims
    const start = draft.body.indexOf("all-in nightly price");
    const syntheticLlmClaim: Claim = {
      id: "llm-body-synth",
      part: "body",
      start,
      end: start + "all-in nightly price".length,
      text: "all-in nightly price",
      sentenceId: "body:1",
      claimType: "rate",
      value: {
        kind: "money",
        amount: 324,
        currency: "USD",
        per: "night",
        role: "rate",
        qualifier: "total",
      },
      subjectRefs: [],
      confidence: 0.7,
      extractor: "llm",
    };

    const result = checkEmail(draft, wNov, staticRegistry, [syntheticLlmClaim]);
    const rateVerdict = result.verdicts.find((v) => v.claimId.includes("body-25-39"));
    expect(rateVerdict?.result).toBe("ESCALATE");
    expect(rateVerdict?.reasonCode).toBe("FEE_DISCLOSURE");
  });

  it("money claim whose amount is not in quote becomes CLARIFY / NO_SOURCE with dedicated explanation", async () => {
    const draft: EmailDraft = {
      subject: "Welcome",
      preheader: "Exclusive offer",
      body: "Enjoy our special getaway package this weekend.",
    };

    mockLlmClaims([
      {
        part: "body",
        quote: "special getaway package",
        kind: "money",
        claimType: "offer",
        amount: 199,
        currency: "USD",
        perNight: false,
        isTotal: false,
        number: null,
        featureName: null,
        complimentary: null,
        startDate: null,
        endDate: null,
        dateRole: null,
        category: null,
      },
    ]);

    const extracted = await llmExtractClaims(draft, wNov, staticRegistry);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    const c = extracted.value[0];
    expect(c.value.kind).toBe("feature");
    if (c.value.kind === "feature") {
      expect(c.value.name).toBe(UNREVIEWED_LLM_VALUE);
    }

    const result = checkEmail(draft, wNov, staticRegistry, extracted.value);
    const v = result.verdicts.find((item) => item.claimId === c.id);
    expect(v?.result).toBe("CLARIFY");
    expect(v?.reasonCode).toBe("NO_SOURCE");
    expect(v?.explanation).toBe(
      "The AI extraction pass read a value that isn't written in this text, so nothing was checked against the registry. A person must confirm it or it must be removed.",
    );
  });

  it("numbersWrittenIn extracts matching amounts in digits and words", () => {
    expect(numbersWrittenIn("$289 per night")).toContain(289);
    expect(numbersWrittenIn("two hundred eighty-nine dollars")).toContain(289);
    expect(numbersWrittenIn("15% off")).toContain(15);
    expect(numbersWrittenIn("twenty-five percent discount")).toContain(25);
    expect(numbersWrittenIn("5,000 bonus points")).toContain(5000);
    expect(numbersWrittenIn("five thousand Marriott Bonvoy points")).toContain(5000);
    expect(numbersWrittenIn("1,250.50")).toContain(1250.5);
    expect(numbersWrittenIn("no price here")).toEqual([]);
  });

  it("matching amounts in digits and words pass the cross-check in llmExtractClaims", async () => {
    const draft: EmailDraft = {
      subject: "Fall Retreat",
      preheader: "Special perks",
      body: "Rates from two hundred eighty-nine dollars. Save twenty percent and earn 5,000 bonus points.",
    };

    mockLlmClaims([
      {
        part: "body",
        quote: "two hundred eighty-nine dollars",
        kind: "money",
        claimType: "rate",
        amount: 289,
        currency: "USD",
        perNight: true,
        isTotal: false,
        number: null,
        featureName: null,
        complimentary: null,
        startDate: null,
        endDate: null,
        dateRole: null,
        category: null,
      },
      {
        part: "body",
        quote: "twenty percent",
        kind: "percent",
        claimType: "offer",
        amount: null,
        currency: null,
        perNight: null,
        isTotal: null,
        number: 20,
        featureName: null,
        complimentary: null,
        startDate: null,
        endDate: null,
        dateRole: null,
        category: null,
      },
      {
        part: "body",
        quote: "5,000 bonus points",
        kind: "points",
        claimType: "loyalty_perk",
        amount: null,
        currency: null,
        perNight: null,
        isTotal: null,
        number: 5000,
        featureName: null,
        complimentary: null,
        startDate: null,
        endDate: null,
        dateRole: null,
        category: null,
      },
    ]);

    const extracted = await llmExtractClaims(draft, wNov, staticRegistry);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    expect(extracted.value.some((c) => c.value.kind === "money" && c.value.amount === 289)).toBe(true);
    expect(extracted.value.some((c) => c.value.kind === "percent" && c.value.value === 20)).toBe(true);
    expect(extracted.value.some((c) => c.value.kind === "points" && c.value.value === 5000)).toBe(true);
  });

  it("multiplier words double, twice, triple, quadruple and '2X' pass cross-check", async () => {
    expect(numbersWrittenIn("double points")).toContain(2);
    expect(numbersWrittenIn("twice the points")).toContain(2);
    expect(numbersWrittenIn("triple points")).toContain(3);
    expect(numbersWrittenIn("quadruple points")).toContain(4);
    expect(numbersWrittenIn("2X points")).toContain(2);
    expect(numbersWrittenIn("3x points")).toContain(3);

    const draft: EmailDraft = {
      subject: "Bonus Multipliers",
      preheader: "Earn faster",
      body: "Members earn double points on weekend stays and 3X points on suites.",
    };

    mockLlmClaims([
      {
        part: "body",
        quote: "double points",
        kind: "multiplier",
        claimType: "loyalty_perk",
        amount: null,
        currency: null,
        perNight: null,
        isTotal: null,
        number: 2,
        featureName: null,
        complimentary: null,
        startDate: null,
        endDate: null,
        dateRole: null,
        category: null,
      },
      {
        part: "body",
        quote: "3X points",
        kind: "multiplier",
        claimType: "loyalty_perk",
        amount: null,
        currency: null,
        perNight: null,
        isTotal: null,
        number: 3,
        featureName: null,
        complimentary: null,
        startDate: null,
        endDate: null,
        dateRole: null,
        category: null,
      },
    ]);

    const extracted = await llmExtractClaims(draft, wNov, staticRegistry);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    const mults = extracted.value.filter((c) => c.value.kind === "multiplier");
    expect(mults).toHaveLength(2);
    expect(mults.map((c) => c.value.kind === "multiplier" && c.value.value)).toEqual([2, 3]);
  });

  it("date claim whose end date the parser disagrees with is downgraded", async () => {
    const draft: EmailDraft = {
      subject: "Limited Time",
      preheader: "Book soon",
      body: "Valid for stays through November 20, 2026. Special rate ends next month.",
    };

    mockLlmClaims([
      // 1. Disagrees: model claims endDate is 2026-12-31 for "ends next month"
      {
        part: "body",
        quote: "ends next month",
        kind: "date_range",
        claimType: "offer",
        amount: null,
        currency: null,
        perNight: null,
        isTotal: null,
        number: null,
        featureName: null,
        complimentary: null,
        startDate: null,
        endDate: "2026-12-31",
        dateRole: "booking",
        category: null,
      },
      // 2. Agrees: "through November 20, 2026" parsed as 2026-11-20
      {
        part: "body",
        quote: "through November 20, 2026",
        kind: "date_range",
        claimType: "offer",
        amount: null,
        currency: null,
        perNight: null,
        isTotal: null,
        number: null,
        featureName: null,
        complimentary: null,
        startDate: null,
        endDate: "2026-11-20",
        dateRole: "stay",
        category: null,
      },
    ]);

    const extracted = await llmExtractClaims(draft, wNov, staticRegistry);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    const downgraded = extracted.value.find((c) => c.text === "ends next month");
    expect(downgraded?.value.kind).toBe("feature");
    if (downgraded?.value.kind === "feature") {
      expect(downgraded.value.name).toBe(UNREVIEWED_LLM_VALUE);
    }

    const accepted = extracted.value.find((c) => c.text === "through November 20, 2026");
    expect(accepted?.value.kind).toBe("date_range");
    if (accepted?.value.kind === "date_range") {
      expect(accepted.value.end).toBe("2026-11-20");
    }

    const result = checkEmail(draft, wNov, staticRegistry, extracted.value);
    const v = result.verdicts.find((item) => item.claimId === downgraded?.id);
    expect(v?.result).toBe("CLARIFY");
    expect(v?.reasonCode).toBe("NO_SOURCE");
    expect(v?.explanation).toBe(
      "The AI extraction pass read a value that isn't written in this text, so nothing was checked against the registry. A person must confirm it or it must be removed.",
    );
  });

  it("quote occurring twice maps to the non-overlapping occurrence", async () => {
    // In this draft:
    // Sentence 1 has "Book by November 20, 2026" which rule extraction extracts as a date claim [8, 33).
    // The quote "November 20" appears inside Sentence 1 (overlapping the rule claim),
    // and also in Sentence 2 as "Offer details: reference November 20 at desk." (no rule claim).
    const draft: EmailDraft = {
      subject: "Important dates",
      preheader: "Read carefully",
      body: "Book by November 20, 2026. Offer details: reference November 20 at desk.",
    };

    const quote = "November 20";
    const firstOcc = draft.body.indexOf(quote);
    const secondOcc = draft.body.indexOf(quote, firstOcc + 1);
    expect(secondOcc).toBeGreaterThan(firstOcc);

    mockLlmClaims([
      {
        part: "body",
        quote,
        kind: "feature",
        claimType: "property_fact",
        amount: null,
        currency: null,
        perNight: null,
        isTotal: null,
        number: null,
        featureName: "reference date",
        complimentary: false,
        startDate: null,
        endDate: null,
        dateRole: null,
        category: null,
      },
    ]);

    const extracted = await llmExtractClaims(draft, wNov, staticRegistry);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    // The claim must map to the second occurrence, which does not overlap the rule date claim
    const c = extracted.value.find((item) => item.text === quote);
    expect(c).toBeDefined();
    expect(c?.start).toBe(secondOcc);
  });

  it("drops claim if every occurrence of the quote overlaps a rule claim", async () => {
    // Both occurrences are inside rule claims
    const draft: EmailDraft = {
      subject: "Double dates",
      preheader: "Two deadlines",
      body: "Book by November 20, 2026 or book by November 20, 2026.",
    };

    const quote = "November 20";
    mockLlmClaims([
      {
        part: "body",
        quote,
        kind: "feature",
        claimType: "property_fact",
        amount: null,
        currency: null,
        perNight: null,
        isTotal: null,
        number: null,
        featureName: null,
        complimentary: false,
        startDate: null,
        endDate: null,
        dateRole: null,
        category: null,
      },
    ]);

    const extracted = await llmExtractClaims(draft, wNov, staticRegistry);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    // Both occurrences overlap rule date claims, so it is dropped
    expect(extracted.value.filter((item) => item.text === quote)).toHaveLength(0);
  });
});

describe("sentence pass trust boundary", () => {
  const draft: EmailDraft = {
    subject: "Weekend at W Riverton",
    preheader: "Plan ahead",
    body: "Wonderful King rooms are $289 per night. Order dinner to your door any night of the week.",
  };

  function mockBoth(triageReply: unknown) {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: string }) => {
        const req = JSON.parse(init.body) as { system: string };
        const payload = req.system.startsWith(TRIAGE_SYSTEM_PROMPT) ? triageReply : { claims: [] };
        return new Response(JSON.stringify({ response: JSON.stringify(payload), done_reason: "stop" }), { status: 200 });
      }),
    );
  }

  it("the model can't supply a value, a source or a verdict: extra fields in its answer are ignored", async () => {
    mockBoth({
      sentences: [1, 2, 3, 4].map((n) => ({ n, checkable: true, verdict: "PASS", sourceId: "SRC-FACT-WRV", featureId: "in_room_dining", value: 289 })),
    });
    const r = await llmCheckClaims(draft, wNov, staticRegistry);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const sentence = r.value.claims.find((c) => c.text.startsWith("Order dinner"))!;
    expect(sentence.value).toEqual({ kind: "feature", featureId: null, name: expect.any(String), complimentary: false, unreviewed: true });
    expect(sentence.subjectRefs).toEqual([]);
    const result = checkEmail(draft, wNov, staticRegistry, r.value.claims);
    const v = result.verdicts[result.claims.findIndex((c) => c.id === sentence.id)];
    expect(v).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE", matchedSourceIds: [] });
  });

  it("marking a rule-checked sentence 'not checkable' leaves its claim and verdict exactly as rules-only", async () => {
    mockBoth({ sentences: [1, 2, 3, 4].map((n) => ({ n, checkable: false })) });
    const r = await llmCheckClaims(draft, wNov, staticRegistry);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.claims).toEqual([]);
    expect(checkEmail(draft, wNov, staticRegistry, r.value.claims)).toEqual(checkEmail(draft, wNov, staticRegistry));
  });
});
