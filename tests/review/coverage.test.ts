import { describe, expect, it } from "vitest";
import type { Claim, EmailDraft, EmailPart } from "@/lib/domain/schemas";
import { claimSentenceScope, coverageForCampaign, emailCoverage, notExaminedRanges, passScopeNote, type CoverageContext } from "@/lib/review/coverage";
import { footer, terms, unsubscribe } from "@/data/brand-packs/enterprise";
import { scenarios } from "@/data/scenarios";
import { checkEmail } from "@/lib/pipeline";
import { buildAuditRecord, auditToMarkdown } from "@/lib/review/audit";
import { staticRegistry } from "@/lib/domain/registry";

/** A claim on the exact phrase `phrase` in `text` (first occurrence). */
function claimOn(part: EmailPart, text: string, phrase: string, id = `${part}-${phrase}`): Claim {
  const start = text.indexOf(phrase);
  if (start < 0) throw new Error(`"${phrase}" not in text`);
  return {
    id,
    part,
    start,
    end: start + phrase.length,
    text: phrase,
    sentenceId: `${part}:0`,
    claimType: "property_fact",
    value: { kind: "feature", featureId: null, name: phrase, complimentary: false },
    subjectRefs: [],
    confidence: 1,
    extractor: "rules",
  } as Claim;
}

const ctx: CoverageContext = { requiredElements: [unsubscribe, terms, footer], region: "US" };

const body = [
  "Unwind by the lagoon pool this spring.",
  "After a long day, order dinner straight to your room. The lagoon pool is open 24 hours a day.",
  "",
  "Sample Lodge · 42 Example Street, Sampletown",
  "Rates subject to availability. Terms apply.",
  "Unsubscribe | Manage preferences",
  "—",
].join("\n");
const draft: EmailDraft = { subject: "A spring weekend at Sample Lodge", preheader: "Rooms from $199 per night.", body };

describe("emailCoverage", () => {
  const claims = [
    claimOn("preheader", draft.preheader, "$199 per night"),
    claimOn("body", body, "lagoon pool"),
    // The second "lagoon pool" (in the "open 24 hours" sentence).
    { ...claimOn("body", body, "lagoon pool", "body-pool-2"), start: body.lastIndexOf("lagoon pool"), end: body.lastIndexOf("lagoon pool") + "lagoon pool".length },
  ];
  const cov = emailCoverage(draft, claims, ctx);
  const status = (part: EmailPart) => cov.parts[part].map((s) => [s.text, s.status]);

  it("marks the subject and preheader per sentence", () => {
    expect(status("subject")).toEqual([["A spring weekend at Sample Lodge", "not_examined"]]);
    expect(status("preheader")).toEqual([["Rooms from $199 per night.", "checked"]]);
  });

  it("splits a multi-sentence body: checked, not examined and boilerplate", () => {
    expect(status("body")).toEqual([
      ["Unwind by the lagoon pool this spring.", "checked"],
      ["After a long day, order dinner straight to your room.", "not_examined"],
      ["The lagoon pool is open 24 hours a day.", "checked"],
      ["Sample Lodge · 42 Example Street, Sampletown", "boilerplate"],
      ["Rates subject to availability.", "boilerplate"],
      ["Terms apply.", "boilerplate"],
      ["Unsubscribe | Manage preferences", "boilerplate"],
      ["—", "boilerplate"],
    ]);
  });

  it("totals count content sentences only", () => {
    expect(cov.totals).toEqual({ sentences: 5, checked: 3, notExamined: 2, boilerplate: 5 });
  });

  it("returns offsets that slice back to the sentence", () => {
    for (const part of ["subject", "preheader", "body"] as const) {
      for (const s of cov.parts[part]) expect(draft[part].slice(s.start, s.end)).toBe(s.text);
    }
    expect(notExaminedRanges(cov, "body").map((r) => body.slice(r.start, r.end))).toEqual(["After a long day, order dinner straight to your room."]);
  });

  it("treats a body that is only a footer line as boilerplate, with nothing to examine", () => {
    const only = emailCoverage({ subject: "", preheader: "", body: "Unsubscribe" }, [], ctx);
    expect(only.parts.body).toEqual([{ part: "body", start: 0, end: 11, text: "Unsubscribe", status: "boilerplate" }]);
    expect(only.totals).toEqual({ sentences: 0, checked: 0, notExamined: 0, boilerplate: 1 });
  });

  it("keeps a sentence with real wording next to footer wording as not examined", () => {
    const t = "Dinner is delivered to your room every night, terms apply.";
    expect(emailCoverage({ subject: "", preheader: "", body: t }, [], ctx).parts.body[0].status).toBe("not_examined");
    // Without the brand's terms patterns, "Terms apply." is still recognised by the standard qualifier wording.
    expect(emailCoverage({ subject: "", preheader: "", body: "Terms apply." }, [], {}).parts.body[0].status).toBe("boilerplate");
  });

  it("prefers checked over boilerplate when a claim sits in a footer line", () => {
    const t = "Terms apply to the $50 credit.";
    const c = emailCoverage({ subject: "", preheader: "", body: t }, [claimOn("body", t, "$50 credit")], ctx);
    expect(c.parts.body[0].status).toBe("checked");
  });

  it("is pure: the same input gives the same output and the input is not changed", () => {
    const before = JSON.stringify({ draft, claims });
    const a = emailCoverage(draft, claims, ctx);
    const b = emailCoverage(draft, claims, ctx);
    expect(b).toEqual(a);
    expect(JSON.stringify({ draft, claims })).toBe(before);
  });
});

describe("PASS scope note", () => {
  const t = "The lagoon pool is open 24 hours a day.";
  const pool = claimOn("body", t, "lagoon pool");
  const d: EmailDraft = { subject: "", preheader: "", body: t };

  it("says what the pass confirms and that the rest of the sentence was not checked", () => {
    const scope = claimSentenceScope(pool, [pool], emailCoverage(d, [pool]));
    expect(scope).toEqual({ otherClaims: 0, uncheckedWording: true });
    expect(passScopeNote(pool.text, "Sample Lodge — property fact sheet", scope)).toBe(
      "Confirms “lagoon pool” against Sample Lodge — property fact sheet. Other wording in this sentence was not checked.",
    );
  });

  it("says nothing more when the claim covers the whole sentence", () => {
    const whole = claimOn("body", t, t);
    const scope = claimSentenceScope(whole, [whole], emailCoverage(d, [whole]));
    expect(scope.uncheckedWording).toBe(false);
    expect(passScopeNote(whole.text, undefined, scope)).toBe(`Confirms “${t}”.`);
  });

  it("names other claims in the sentence", () => {
    const hours = claimOn("body", t, "open 24 hours a day");
    const scope = claimSentenceScope(pool, [pool, hours], emailCoverage(d, [pool, hours]));
    expect(scope.otherClaims).toBe(1);
    expect(passScopeNote(pool.text, "X", scope)).toContain("Other claims in this sentence have their own cards");
  });
});

describe("coverage on a demo scenario and in the audit record", () => {
  const s = scenarios.find((x) => x.id === "w-destination-fee")!;
  const { claims, verdicts, emailChecks } = checkEmail(s.draft, s.campaign);

  it("counts the sentences in which no claim was found", () => {
    expect(coverageForCampaign(s.draft, claims, s.campaign).totals).toMatchObject({ sentences: 8, checked: 6, notExamined: 2 });
  });

  it("goes into the audit record (JSON and Markdown)", () => {
    const audit = buildAuditRecord({
      id: "AUD-cov",
      reviewer: "Reviewer",
      campaign: s.campaign,
      draft: s.draft,
      claims,
      verdicts,
      emailChecks,
      overrideJustification: null,
      reviewDurationMs: 1,
      mode: "mock",
      registry: staticRegistry,
    });
    expect(audit.coverage).toEqual({ sentences: 8, checked: 6, notExamined: 2 });
    expect(auditToMarkdown(audit)).toContain("- **Coverage:** 6 of 8 sentences contained a checked claim · 2 not examined (no claim found); footer lines not counted");
  });
});
