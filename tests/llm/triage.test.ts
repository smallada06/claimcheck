import { afterEach, describe, expect, it, vi } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { LLM_SENTENCE_VALUE } from "@/lib/extract";
import { staticRegistry } from "@/lib/domain/registry";
import { verifyClaims } from "@/lib/verify/verify";
import { combineLlmClaims, isBareQuestion, llmCheckClaims, llmModeNote, llmTriageSentences, numberedSentences, TRIAGE_BATCH, TRIAGE_SYSTEM_PROMPT, type TriageSentence } from "@/lib/llm/triage";
import type { Claim, EmailDraft } from "@/lib/domain/schemas";
import { allCorpusItems, wNov } from "../helpers";

/**
 * The AI sentence pass (lib/llm/triage.ts), with the model mocked at the HTTP layer (Ollama provider). The pass may only
 * add scrutiny: it never changes a rule claim or verdict, and its claims can never pass.
 */

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Answer = { n: number; checkable: boolean };
interface Script {
  /** Answers for one triage batch, given the sentence numbers in it; a string fails the call with that HTTP status. */
  triage?: (numbers: number[]) => Answer[] | "fail";
  /** Claims returned by the extraction pass; "fail" fails it. */
  extract?: unknown[] | "fail";
}

/** Route mocked Ollama calls by system prompt: the sentence pass or the extraction pass. Returns the call log. */
function mockModel(script: Script) {
  vi.stubEnv("CLAIMCHECK_LLM", "ollama");
  const calls: Array<"triage" | "extract"> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) => {
      const req = JSON.parse(init.body) as { system: string; prompt: string };
      const isTriage = req.system.startsWith(TRIAGE_SYSTEM_PROMPT);
      calls.push(isTriage ? "triage" : "extract");
      if (isTriage) {
        const numbers = [...req.prompt.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
        const out = script.triage ? script.triage(numbers) : numbers.map((n) => ({ n, checkable: true }));
        if (out === "fail") return new Response("", { status: 500 });
        return new Response(JSON.stringify({ response: JSON.stringify({ sentences: out }), done_reason: "stop" }), { status: 200 });
      }
      if (script.extract === "fail") return new Response("", { status: 500 });
      return new Response(JSON.stringify({ response: JSON.stringify({ claims: script.extract ?? [] }), done_reason: "stop" }), { status: 200 });
    }),
  );
  return calls;
}

const allCheckable = (ns: number[]) => ns.map((n) => ({ n, checkable: true }));
const noneCheckable = (ns: number[]) => ns.map((n) => ({ n, checkable: false }));

/** One W Riverton draft: a rule-checked price, two fact sentences the rules have no pattern for, a mood line, a footer. */
const draft: EmailDraft = {
  subject: "November weekends at W Riverton",
  preheader: "Your city escape is waiting",
  body:
    "Wonderful King rooms are $289 per night. Order dinner to your door any night of the week. Change your plans until the day you arrive and pay nothing. We can't wait to see you.\n\n" +
    "Unsubscribe at any time. W Riverton, 100 Riverside Drive, Riverton (fictional)",
};
const DINNER = "Order dinner to your door any night of the week.";
const CHANGE = "Change your plans until the day you arrive and pay nothing.";
const MOOD = "We can't wait to see you.";

const isSentenceClaim = (c: Claim) => c.extractor === "llm" && c.value.kind === "feature" && c.value.name === LLM_SENTENCE_VALUE;

function extraction(part: "subject" | "preheader" | "body", quote: string, over: Record<string, unknown> = {}) {
  return {
    part, quote, kind: "feature", claimType: "property_fact", amount: null, currency: null, perNight: null, isTotal: null, number: null,
    featureName: null, complimentary: null, startDate: null, endDate: null, dateRole: null, category: null, ...over,
  };
}

const verdictsByText = (d: EmailDraft, extra: Claim[]) => {
  const r = checkEmail(d, wNov, staticRegistry, extra);
  return r.claims.map((c, i) => ({ id: c.id, text: c.text, extractor: c.extractor, result: r.verdicts[i].result, reason: r.verdicts[i].reasonCode, explanation: r.verdicts[i].explanation }));
};

describe("the AI sentence pass", () => {
  it("numbers subject, preheader and body sentences in one sequence", () => {
    const ns = numberedSentences(draft);
    expect(ns.map((s) => [s.n, s.part])).toEqual([[1, "subject"], [2, "preheader"], [3, "body"], [4, "body"], [5, "body"], [6, "body"], [7, "body"], [8, "body"]]);
    expect(ns[3].text).toBe(DINNER);
  });

  it("turns marks into CLARIFY / NO_SOURCE claims only for uncovered, non-boilerplate sentences", async () => {
    mockModel({ triage: allCheckable });
    const r = await llmCheckClaims(draft, wNov, staticRegistry);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const sentence = r.value.claims.filter(isSentenceClaim);
    // Every sentence was marked checkable, but the price sentence has a rule claim and the two footer lines are boilerplate.
    expect(sentence.map((c) => c.text)).toEqual(["November weekends at W Riverton", "Your city escape is waiting", DINNER, CHANGE, MOOD]);
    for (const c of sentence) {
      expect(draft[c.part].slice(c.start, c.end)).toBe(c.text);
      expect(c).toMatchObject({ claimType: "property_fact", confidence: 0.5, extractor: "llm", value: { featureId: null, unreviewed: true, complimentary: false } });
    }

    const rows = verdictsByText(draft, r.value.claims);
    for (const row of rows.filter((x) => x.extractor === "llm")) {
      expect(row).toMatchObject({ result: "CLARIFY", reason: "NO_SOURCE" });
      expect(row.explanation).toMatch(/^An AI reading flagged this sentence as stating a fact, and no approved source was matched to it/);
    }
    const checked = checkEmail(draft, wNov, staticRegistry, r.value.claims);
    const card = checked.verdicts.find((v) => checked.claims.find((c) => c.id === v.claimId)?.text === DINNER)!;
    // As for every unreviewed claim: the brand's approved fallback copy when it verifies, else remove-or-confirm wording.
    if (card.fix.kind === "replace_sentence") expect(card.fix).toMatchObject({ fallback: true });
    else expect(card.fix).toMatchObject({ kind: "remove_sentence", description: expect.stringMatching(/^No approved source was matched to this sentence\. Confirm it against a source, reword it, or ask /) });
    expect(card.nextSteps?.action).toMatch(/confirm it and record a source, or remove the claim/);
  });

  it("with no approved fallback copy, the card says to confirm, reword, ask the owner or remove", () => {
    const noFallbacks = { ...staticRegistry, brands: staticRegistry.brands.map(({ fallbacks: _omit, ...b }) => b as typeof staticRegistry.brands[number]) };
    const marks = numberedSentences(draft).map((s) => ({ ...s, checkable: true, answered: true }));
    const extra = combineLlmClaims(draft, wNov, noFallbacks, [], marks);
    const r = checkEmail(draft, wNov, noFallbacks, extra);
    const i = r.claims.findIndex((c) => c.text === DINNER);
    expect(r.verdicts[i]).toMatchObject({ result: "CLARIFY", reasonCode: "NO_SOURCE" });
    expect(r.verdicts[i].fix).toMatchObject({ kind: "remove_sentence", description: expect.stringMatching(/^No approved source was matched to this sentence\. Confirm it against a source, reword it, or ask .+; otherwise remove it\.$/) });
  });

  it("only those marked checkable become claims; the rest are reported as read and not checkable", async () => {
    mockModel({ triage: (ns) => ns.map((n) => ({ n, checkable: n === 4 || n === 5 })) });
    const r = await llmCheckClaims(draft, wNov, staticRegistry);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.claims.filter(isSentenceClaim).map((c) => c.text)).toEqual([DINNER, CHANGE]);
    expect(r.value.sentencePass).toMatchObject({ ok: true, claims: 2 });
    if (!r.value.sentencePass.ok) return;
    const notCheckable = r.value.sentencePass.notCheckable.map((x) => draft[x.part].slice(x.start, x.end));
    expect(notCheckable).toContain(MOOD);
    expect(notCheckable).not.toContain(DINNER);
    expect(llmModeNote(r.value)).toBeUndefined();
  });

  it("a 'not checkable' mark never changes a rule claim or verdict (every corpus email, every sentence marked not checkable)", () => {
    let compared = 0;
    for (const item of allCorpusItems()) {
      const { email, campaign } = item.email;
      const marks: TriageSentence[] = numberedSentences(email).map((s) => ({ ...s, checkable: false, answered: true }));
      const extra = combineLlmClaims(email, campaign, staticRegistry, [], marks);
      expect(extra, item.email.id).toEqual([]);
      const rules = checkEmail(email, campaign, staticRegistry);
      const withPass = checkEmail(email, campaign, staticRegistry, extra);
      expect(withPass, item.email.id).toEqual(rules);
      compared += 1;
    }
    expect(compared).toBeGreaterThan(100);
  });

  it("…and through the model call, rule verdicts are identical to rules-only even when typed LLM claims are present", async () => {
    mockModel({ triage: noneCheckable, extract: [extraction("body", "$289 per night", { kind: "money", claimType: "rate", amount: 289, currency: "USD", perNight: true, isTotal: false })] });
    const r = await llmCheckClaims(draft, wNov, staticRegistry);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.claims.filter(isSentenceClaim)).toEqual([]);
    const rulesOnly = verdictsByText(draft, []);
    const withLlm = verdictsByText(draft, r.value.claims).filter((x) => x.extractor === "rules");
    expect(withLlm).toEqual(rulesOnly);
  });

  it("marks only add claims: rule claims and their verdicts survive any mark pattern", () => {
    const rules = verdictsByText(draft, []);
    for (const pattern of [0, 0b11111111, 0b10101010, 0b01010101]) {
      const marks = numberedSentences(draft).map((s) => ({ ...s, checkable: Boolean(pattern & (1 << (s.n - 1))), answered: true }));
      const rows = verdictsByText(draft, combineLlmClaims(draft, wNov, staticRegistry, [], marks));
      expect(rows.filter((x) => x.extractor === "rules")).toEqual(rules);
    }
  });

  it("sentences the model does not answer for are treated as checkable (fail closed)", async () => {
    // Answers only for sentences 1 and 6 (both not checkable), plus a number that isn't in the email.
    mockModel({ triage: () => [{ n: 1, checkable: false }, { n: 6, checkable: false }, { n: 99, checkable: false }] });
    const t = await llmTriageSentences(draft, wNov, staticRegistry);
    expect(t.ok).toBe(true);
    if (!t.ok) return;
    expect(t.value.filter((s) => !s.checkable).map((s) => s.n)).toEqual([1, 6]);
    expect(t.value.find((s) => s.n === 4)).toMatchObject({ checkable: true, answered: false });
    const claims = combineLlmClaims(draft, wNov, staticRegistry, [], t.value);
    expect(claims.map((c) => c.text)).toEqual(["Your city escape is waiting", DINNER, CHANGE]);
  });

  it("conflicting answers for one sentence count as checkable", async () => {
    mockModel({ triage: (ns) => [...noneCheckable(ns), { n: 5, checkable: true }] });
    const t = await llmTriageSentences(draft, wNov, staticRegistry);
    expect(t.ok && t.value.find((s) => s.n === 5)?.checkable).toBe(true);
  });

  it("a sentence claim can never be PASS, even when its text names an amenity the hotel really has", () => {
    // Text naming the approved rooftop pool and spa; as a sentence claim it carries no feature id, so nothing matches it.
    const text = "Swim in the heated rooftop pool, then unwind at the spa.";
    const c: Claim = { id: "llm-sentence-body-0-56", part: "body", start: 0, end: text.length, text, sentenceId: "body:0", claimType: "property_fact", value: { kind: "feature", featureId: null, name: LLM_SENTENCE_VALUE, complimentary: false, unreviewed: true }, subjectRefs: [], confidence: 0.5, extractor: "llm" };
    const [v] = verifyClaims([c], wNov, staticRegistry, { subject: "", preheader: "", body: text });
    expect(v.result).not.toBe("PASS");
    expect(v.reasonCode).toBe("NO_SOURCE");
  });

  it("no sentence claim passes anywhere in the corpus with every sentence marked checkable", () => {
    let n = 0;
    for (const item of allCorpusItems()) {
      const { email, campaign } = item.email;
      const marks = numberedSentences(email).map((s) => ({ ...s, checkable: true, answered: true }));
      const extra = combineLlmClaims(email, campaign, staticRegistry, [], marks);
      const r = checkEmail(email, campaign, staticRegistry, extra);
      r.claims.forEach((c, i) => {
        if (!isSentenceClaim(c)) return;
        n += 1;
        expect(r.verdicts[i].result, `${item.email.id}: ${c.text}`).not.toBe("PASS");
      });
    }
    expect(n).toBeGreaterThan(50);
  });

  it("drops only unreviewed LLM-extraction claims in sentences marked not checkable", async () => {
    mockModel({
      triage: (ns) => ns.map((n) => ({ n, checkable: n !== 1 && n !== 6 })),
      extract: [
        // Subject line read as a property fact (no feature id): sentence 1 is marked not checkable → dropped.
        extraction("subject", "November weekends at W Riverton"),
        // Same kind of unverifiable claim, but its sentence is marked checkable → kept.
        extraction("body", "Order dinner to your door"),
        // A typed, source-checkable claim in a sentence marked not checkable → kept (only unverifiable claims are dropped).
        extraction("body", "see you", { kind: "feature", featureName: "rooftop pool" }),
      ],
    });
    const r = await llmCheckClaims(draft, wNov, staticRegistry);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const texts = r.value.claims.map((c) => c.text);
    expect(texts).not.toContain("November weekends at W Riverton");
    expect(texts).toContain("Order dinner to your door");
    expect(texts).toContain("see you");
    // The dinner sentence is covered by the extraction claim, so it gets no second (sentence) claim; the subject (marked
    // not checkable) gets none either.
    expect(r.value.claims.filter(isSentenceClaim).map((c) => c.text)).toEqual(["Your city escape is waiting", CHANGE]);
    // The rule claim is untouched.
    expect(verdictsByText(draft, r.value.claims).filter((x) => x.extractor === "rules")).toEqual(verdictsByText(draft, []));
  });

  it("an unverifiable extraction claim in a sentence that is also answered checkable is kept", () => {
    const marks = numberedSentences(draft).map((s) => ({ ...s, checkable: s.n !== 1, answered: true }));
    const quote = "Your city escape";
    const c: Claim = { id: "llm-preheader-0-16", part: "preheader", start: 0, end: quote.length, text: quote, sentenceId: "preheader:0", claimType: "property_fact", value: { kind: "feature", featureId: null, name: "city escape", complimentary: false }, subjectRefs: [], confidence: 0.7, extractor: "llm" };
    expect(combineLlmClaims(draft, wNov, staticRegistry, [c], marks)).toContainEqual(c);
  });

  it("triage fails, extraction succeeds: today's behaviour, and the mode note says so", async () => {
    mockModel({ triage: () => "fail", extract: [extraction("body", "Order dinner to your door")] });
    const r = await llmCheckClaims(draft, wNov, staticRegistry);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.claims.map((c) => c.text)).toEqual(["Order dinner to your door"]);
    expect(r.value.sentencePass).toEqual({ ok: false, error: "Ollama error 500" });
    expect(llmModeNote(r.value)).toBe("AI sentence pass unavailable (Ollama error 500); LLM extraction and rules only.");
  });

  it("extraction fails, triage succeeds: the sentence pass alone", async () => {
    mockModel({ triage: allCheckable, extract: "fail" });
    const r = await llmCheckClaims(draft, wNov, staticRegistry);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.claims.every(isSentenceClaim)).toBe(true);
    expect(r.value.claims.map((c) => c.text)).toContain(DINNER);
    expect(llmModeNote(r.value)).toMatch(/^LLM extraction unavailable \(Ollama error 500\)/);
  });

  it("both fail: { ok: false }", async () => {
    mockModel({ triage: () => "fail", extract: "fail" });
    expect(await llmCheckClaims(draft, wNov, staticRegistry)).toEqual({ ok: false, error: "Ollama error 500" });
  });

  it("long emails go in batches; one failed batch fails the pass", async () => {
    const long: EmailDraft = { subject: "S", preheader: "P", body: Array.from({ length: 48 }, (_, i) => `Line ${i + 1} of the note.`).join("\n") };
    const calls = mockModel({ triage: allCheckable });
    const ok = await llmTriageSentences(long, wNov, staticRegistry);
    expect(ok.ok && ok.value.length).toBe(50);
    expect(calls.filter((c) => c === "triage")).toHaveLength(Math.ceil(50 / TRIAGE_BATCH));

    let batch = 0;
    mockModel({ triage: (ns) => (++batch === 2 ? "fail" : allCheckable(ns)) });
    expect((await llmTriageSentences(long, wNov, staticRegistry)).ok).toBe(false);
  });

  it("output that fails validation fails the pass", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "ollama");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ response: JSON.stringify({ sentences: [{ n: "one", checkable: "yes" }] }), done_reason: "stop" }), { status: 200 })));
    expect(await llmTriageSentences(draft, wNov, staticRegistry)).toEqual({ ok: false, error: "output failed validation" });
  });

  it("with no LLM configured the pass fails closed without a call", async () => {
    vi.stubEnv("CLAIMCHECK_LLM", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await llmTriageSentences(draft, wNov, staticRegistry)).toEqual({ ok: false, error: "no LLM configured" });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("bare questions never become sentence claims", () => {
  // Invented lines: two bare questions, a question with a digit and one with a number word (no rule covers either), a
  // rule-priced question, a statement. Questions with "free" or "included" are covered by the rules' safety net anyway,
  // so the word list for those is exercised in the isBareQuestion cases.
  const BARE = "Heading downtown this winter?";
  const BARE2 = "Bringing the whole crew along?";
  const DIGIT = "Want dessert sent up after 9?";
  const WORD = "Two scoops of ice cream tonight?";
  const PRICED = "Ready for King rooms at $289 per night?";
  const STATEMENT = "Order dinner to your door any night of the week.";
  const q: EmailDraft = { subject: BARE, preheader: BARE2, body: `${DIGIT} ${WORD} ${PRICED} ${STATEMENT}` };
  const sentenceTexts = (claims: Claim[]) => claims.filter(isSentenceClaim).map((c) => c.text);

  it("isBareQuestion: a question with no figure, case-insensitive, whole words", () => {
    for (const t of [BARE, BARE2, "  Hungry?  ", "Someone special in mind?", "Looking for a weekend away?"]) expect(isBareQuestion(t), t).toBe(true);
    for (const t of [DIGIT, WORD, PRICED, "Did you know parking is free?", STATEMENT, "Two nights or three?", "Want HALF off?", "Is breakfast Included?", "Open until midnight?", "Save 20 percent?", "Lunch at noon?", "Complimentary valet?", "Double points?", "Book now."])
      expect(isBareQuestion(t), t).toBe(false);
  });

  it("marked checkable: bare questions give no claim; a question with a digit or a number word keeps its claim", () => {
    const marks = numberedSentences(q).map((s) => ({ ...s, checkable: true, answered: true }));
    expect(sentenceTexts(combineLlmClaims(q, wNov, staticRegistry, [], marks))).toEqual([DIGIT, WORD, STATEMENT]);
  });

  it("unanswered: a bare question still gives no claim; a statement fails closed and gives one", () => {
    const marks = numberedSentences(q).map((s) => ({ ...s, checkable: true, answered: false }));
    const out = sentenceTexts(combineLlmClaims(q, wNov, staticRegistry, [], marks));
    expect(out).not.toContain(BARE);
    expect(out).not.toContain(BARE2);
    expect(out).toContain(STATEMENT);
    // Sentences the pass never saw at all: same rule.
    expect(sentenceTexts(combineLlmClaims(q, wNov, staticRegistry, [], []))).toEqual([DIGIT, WORD, STATEMENT]);
  });

  it("a rule claim inside a question and a typed LLM claim in a bare question are untouched", () => {
    const marks = numberedSentences(q).map((s) => ({ ...s, checkable: true, answered: true }));
    const typed: Claim = { id: "llm-subject-0-16", part: "subject", start: 0, end: 16, text: BARE.slice(0, 16), sentenceId: "subject:0", claimType: "property_fact", value: { kind: "feature", featureId: null, name: "downtown", complimentary: false }, subjectRefs: [], confidence: 0.7, extractor: "llm" };
    const extra = combineLlmClaims(q, wNov, staticRegistry, [typed], marks);
    expect(extra).toContainEqual(typed);
    const rules = verdictsByText(q, []);
    expect(rules.some((r) => PRICED.includes(r.text))).toBe(true);
    expect(verdictsByText(q, extra).filter((x) => x.extractor === "rules")).toEqual(rules);
  });

  it("through the model call, a bare question is reported with the sentences judged not checkable", async () => {
    mockModel({ triage: allCheckable });
    const r = await llmCheckClaims(q, wNov, staticRegistry);
    expect(r.ok && r.value.sentencePass.ok).toBe(true);
    if (!r.ok || !r.value.sentencePass.ok) return;
    const notCheckable = r.value.sentencePass.notCheckable.map((x) => q[x.part].slice(x.start, x.end));
    expect(notCheckable).toEqual([BARE, BARE2]);
    expect(r.value.sentencePass.claims).toBe(3);
  });
});
