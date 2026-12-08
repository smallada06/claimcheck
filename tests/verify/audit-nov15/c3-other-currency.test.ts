import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import type { EmailDraft } from "@/lib/domain/schemas";
import { checkEmail } from "@/lib/pipeline";

/**
 * Audit Nov 15, C3: a price in a currency the registry does not model (£, GBP, CAD, ¥, a trailing "US$", "C$", "A$",
 * "HK$") is never read as US dollars and never left unread: the safety net sends it to a person (lib/extract/families.ts
 * `MONEY_RE`, lib/extract/rules.ts `NET_PRICE`). Sentences are invented; the hotel is the W Riverton demo scenario.
 */
const W = scenarios.find((s) => s.id === "w-destination-fee")!.campaign;
const FOOTER = "\n\nW Riverton · 100 Harbor Street, Riverton\nUnsubscribe | Manage preferences";
function check(body: string) {
  const draft: EmailDraft = { subject: "Harbor nights", preheader: "", body: body + FOOTER };
  const r = checkEmail(draft, W);
  return r.claims.map((c, i) => ({ claim: c, verdict: r.verdicts[i] })).filter((x) => x.claim.part === "body" && x.claim.start < body.length);
}

const OTHER = ["£240", "GBP 240", "240 CAD", "¥24000", "240 US$", "C$240", "A$240", "HK$240", "240 £"];

describe("a price in a currency the registry does not model", () => {
  for (const amount of OTHER) {
    it(`"${amount}" is not a US dollar price and goes to a person`, () => {
      const rows = check(`Harbor-view nights from ${amount} per night.`);
      expect(rows.some((x) => x.claim.value.kind === "money" && x.claim.value.currency === "USD")).toBe(false);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((x) => x.verdict.result !== "PASS")).toBe(true);
    });
  }

  it("is also flagged beside a checked claim in the same sentence", () => {
    const rows = check("Harbor-view nights from £240 per night, with complimentary Wi-Fi.");
    expect(rows.some((x) => x.verdict.result !== "PASS" && /240/.test(x.claim.text))).toBe(true);
  });

  it("unchanged: dollar, US$ and euro prices are read as before", () => {
    for (const [text, currency] of [["$289", "USD"], ["US$289", "USD"], ["289 USD", "USD"], ["€289", "EUR"], ["289 dollars", "USD"]] as const) {
      const rows = check(`A Wonderful King is ${text} per night.`);
      expect(rows.find((x) => x.claim.value.kind === "money")?.claim.value).toMatchObject({ amount: 289, currency });
    }
  });
});

describe("amounts in words", () => {
  it('"C$ fifty" is not read as US dollars either', () => {
    const rows = check("Valet parking is C$ fifty per night.");
    expect(rows.some((x) => x.claim.value.kind === "money" && x.claim.value.currency === "USD")).toBe(false);
  });
});
