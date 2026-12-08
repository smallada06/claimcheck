import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { apiCheck, CheckRequest } from "@/lib/api/v1";
import { staticRegistry } from "@/lib/domain/registry";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { SEVERITY } from "@/lib/domain/severity";
import { checkEmail } from "@/lib/pipeline";
import { locate, preflightRequest, preflightView } from "@/lib/review/preflight";

/** Exactly what the draft step does: the request it sends, through the API's own parser and handler. */
const check = (campaign: Campaign, draft: EmailDraft) => apiCheck(CheckRequest.parse(preflightRequest(campaign, draft)), staticRegistry);
const PARTS = ["subject", "preheader", "body"];
/** The check API requires a recipient segment; the edge scenarios without one are covered by the API tests. */
const segmented = scenarios.filter((x) => x.campaign.audienceSegment);

describe("pre-flight while drafting", () => {
  it("reports what the full rule-based check finds, on every scenario with a segment (the panel asks for one otherwise)", () => {
    for (const s of segmented) {
      const full = checkEmail(s.draft, s.campaign, staticRegistry);
      const view = preflightView(check(s.campaign, s.draft));
      const open = full.verdicts.filter((v) => v.result !== "PASS");
      expect(view.summary.claims, s.id).toBe(full.claims.length);
      expect(view.summary.escalate + view.summary.clarify, s.id).toBe(open.length);
      expect(view.issues.length + view.more, s.id).toBe(open.length);
      expect(view.missing, s.id).toEqual(full.emailChecks.filter((c) => c.status === "fail").map((c) => c.label));
      expect(view.summary.approvable, s.id).toBe(open.length === 0 && view.missing.length === 0);
    }
  });

  it("skips the send-window sweep (Step 4 shows it)", () => {
    const s = scenarios[0];
    expect(check(s.campaign, s.draft).sendWindow).toBeUndefined();
  });

  it("lists the most severe first, then in reading order, and counts what it doesn't list", () => {
    const busy = segmented
      .map((s) => ({ s, res: check(s.campaign, s.draft) }))
      .filter(({ res }) => res.summary.clarify + res.summary.escalate >= 2);
    expect(busy.length).toBeGreaterThan(0);
    for (const { s, res } of busy) {
      const { issues } = preflightView(res);
      for (let i = 1; i < issues.length; i++) {
        const [a, b] = [issues[i - 1], issues[i]];
        const order = SEVERITY[b.verdict] - SEVERITY[a.verdict] || PARTS.indexOf(a.part) - PARTS.indexOf(b.part) || a.start - b.start;
        expect(order, s.id).toBeLessThanOrEqual(0);
      }
      const capped = preflightView(res, 1);
      expect(capped.issues).toHaveLength(1);
      expect(capped.more).toBe(res.summary.clarify + res.summary.escalate - 1);
      expect(capped.issues[0].verdict).toBe(res.summary.escalate ? "ESCALATE" : "CLARIFY");
    }
  });

  it("names the owner to ask for every listed issue", () => {
    for (const s of segmented) {
      for (const issue of preflightView(check(s.campaign, s.draft)).issues) expect(issue.ownerRole.length, s.id).toBeGreaterThan(0);
    }
  });

  it("finds an issue's text in the current draft, even after an edit moved it", () => {
    const issue = { start: 6, end: 11, text: "world" };
    expect(locate("Hello world", issue)).toEqual({ start: 6, end: 11 });
    expect(locate("Oh, hello world", issue)).toEqual({ start: 10, end: 15 });
    expect(locate("Hello there", issue)).toBeNull();
  });
});
