import { beforeEach, describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import {
  approveAction,
  checkAction,
  resubmitDraftAction,
  returnSubmissionAction,
  submitDraftAction,
} from "@/app/actions/review";
import { readState, resetState, updateState } from "@/lib/runtime/store";
import { computeRevisionDiff } from "@/lib/review/revisions";
import { buildQueueItems, canViewSubmission } from "@/lib/review/queue";
import { effectiveRegistry } from "@/lib/runtime/store";
import { getPersona } from "@/data/personas";
import { asPersona } from "../helpers";

describe("R5.8 franchise review submissions", () => {
  const downtownScenario = scenarios.find((s) => s.campaign.propertyId === "courtyard-riverton-downtown")!;
  const managedScenario = scenarios.find((s) => s.campaign.propertyId === "w-riverton")!;

  beforeEach(() => {
    resetState();
  });

  describe("server permissions and access boundaries", () => {
    it("shows a submission only to its submitter and brand reviewers", async () => {
      asPersona("mkt-courtyard-riverton-downtown");
      const check = await checkAction({ campaign: downtownScenario.campaign, draft: downtownScenario.draft, useLlm: false });
      const submitted = await submitDraftAction({ campaign: downtownScenario.campaign, draft: downtownScenario.draft, checkedHash: check.textHash, checkedDigest: check.resultDigest });
      expect(submitted.ok).toBe(true);
      if (!submitted.ok) return;
      expect(canViewSubmission(getPersona("mkt-courtyard-riverton-downtown"), submitted.submission)).toBe(true);
      expect(canViewSubmission(getPersona("mkt-w-riverton"), submitted.submission)).toBe(false);
      expect(canViewSubmission(getPersona("admin-demo"), submitted.submission)).toBe(false);
      expect(canViewSubmission(getPersona("rev-brand"), submitted.submission)).toBe(true);
    });

    it("rejects duplicate pending submissions of the same checked email", async () => {
      asPersona("mkt-courtyard-riverton-downtown");
      const check = await checkAction({ campaign: downtownScenario.campaign, draft: downtownScenario.draft, useLlm: false });
      const input = { campaign: downtownScenario.campaign, draft: downtownScenario.draft, checkedHash: check.textHash, checkedDigest: check.resultDigest };
      expect((await submitDraftAction(input)).ok).toBe(true);
      expect(await submitDraftAction(input)).toMatchObject({ ok: false, error: expect.stringMatching(/already pending/) });
      expect(readState().submissions).toHaveLength(1);
    });

    it("marketer may submit only for their own hotel", async () => {
      // Courtyard Downtown marketer checking and submitting for downtown
      asPersona("mkt-courtyard-riverton-downtown");
      const check = await checkAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        useLlm: false,
      });

      const res = await submitDraftAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
      });
      expect(res.ok).toBe(true);

      // Same marketer attempting to submit for Courtyard Lisbon (wrong hotel)
      const lisbonScenario = scenarios.find((s) => s.campaign.propertyId === "courtyard-lisbon-sample")!;
      // Lisbon check by Downtown marketer should fail scope check
      await expect(
        checkAction({
          campaign: lisbonScenario.campaign,
          draft: lisbonScenario.draft,
          useLlm: false,
        }),
      ).rejects.toThrow(/marketer/);

      // Or submitting with wrong hotel
      const wrongSub = await submitDraftAction({
        campaign: lisbonScenario.campaign,
        draft: lisbonScenario.draft,
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
      });
      expect(wrongSub.ok).toBe(false);
      if (!wrongSub.ok) {
        expect(wrongSub.error).toMatch(/Marketers can only submit emails for their own hotel/);
      }
    });

    it("non-marketers cannot submit", async () => {
      asPersona("mkt-courtyard-riverton-downtown");
      const check = await checkAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        useLlm: false,
      });

      // Reviewer persona tries to submit
      asPersona("rev-brand");
      const reviewerSub = await submitDraftAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
      });
      expect(reviewerSub.ok).toBe(false);
      if (!reviewerSub.ok) {
        expect(reviewerSub.error).toMatch(/Only a property marketer can submit/);
      }
    });

    it("only a reviewer can return a submission", async () => {
      asPersona("mkt-courtyard-riverton-downtown");
      const check = await checkAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        useLlm: false,
      });
      const sub = await submitDraftAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
      });
      expect(sub.ok).toBe(true);
      const subId = (sub as { ok: true; submission: { id: string } }).submission.id;

      // Marketer tries to return their own submission
      asPersona("mkt-courtyard-riverton-downtown");
      const markReturn = await returnSubmissionAction({
        submissionId: subId,
        comment: "Marketer trying to return",
      });
      expect(markReturn.ok).toBe(false);
      if (!markReturn.ok) {
        expect(markReturn.error).toMatch(/Only a brand reviewer can return/);
      }

      // Reviewer can return
      asPersona("rev-brand");
      const returnRes = await returnSubmissionAction({
        submissionId: subId,
        comment: "Please clarify hotel policies",
      });
      expect(returnRes.ok).toBe(true);
    });

    it("enforces approver != submitter separation of duties (self-approval fails)", async () => {
      asPersona("rev-brand");
      const check = await checkAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        useLlm: false,
      });

      // Seed a pending submission where submitterId is "rev-brand"
      await updateState((s) => {
        s.submissions.push({
          id: "SUB-self-review",
          campaign: downtownScenario.campaign,
          draft: downtownScenario.draft,
          textHash: check.textHash,
          submitterId: "rev-brand",
          submitterLabel: "Brand reviewer",
          submittedAt: new Date().toISOString(),
          status: "pending",
          checkDigest: "0".repeat(64),
          revision: 1,
          history: [],
        });
      });

      // Same persona rev-brand tries to approve the submission they submitted
      const approveRes = await approveAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
        submissionId: "SUB-self-review",
        overrideJustification: null,
        startedAt: null,
      });
      expect(approveRes.ok).toBe(false);
      if (!approveRes.ok) {
        expect(approveRes.error).toMatch(/self-approval is not permitted/);
      }
    });

    it("tampered submission ID fails", async () => {
      asPersona("mkt-courtyard-riverton-downtown");
      const check = await checkAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        useLlm: false,
      });
      const sub = await submitDraftAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
      });
      expect(sub.ok).toBe(true);

      asPersona("rev-brand");
      const approveRes = await approveAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
        submissionId: "SUB-fake-id-9999",
        overrideJustification: null,
        startedAt: null,
      });
      expect(approveRes.ok).toBe(false);
      if (!approveRes.ok) {
        expect(approveRes.error).toMatch(/not found/);
      }
    });
  });

  describe("state transitions: submit -> return -> revise/resubmit -> approve", () => {
    it("rejects resubmission by a marketer who is not the original submitter", async () => {
      asPersona("mkt-courtyard-riverton-downtown");
      const check = await checkAction({ campaign: downtownScenario.campaign, draft: downtownScenario.draft, useLlm: false });
      const submitted = await submitDraftAction({ campaign: downtownScenario.campaign, draft: downtownScenario.draft, checkedHash: check.textHash, checkedDigest: check.resultDigest });
      expect(submitted.ok).toBe(true);
      if (!submitted.ok) return;
      asPersona("rev-brand");
      expect((await returnSubmissionAction({ submissionId: submitted.submission.id, comment: "Please revise this copy." })).ok).toBe(true);
      // Model a second marketer for the same hotel: hotel scope alone cannot grant ownership of the returned item.
      await updateState((state) => { state.submissions[0].submitterId = "mkt-second-downtown"; });
      asPersona("mkt-courtyard-riverton-downtown");
      expect(await resubmitDraftAction({ submissionId: submitted.submission.id, campaign: downtownScenario.campaign, draft: downtownScenario.draft, checkedHash: check.textHash, checkedDigest: check.resultDigest })).toMatchObject({ ok: false, error: expect.stringMatching(/original submitter/) });
      expect(readState().submissions[0].status).toBe("returned");
    });

    it("does not seal an audit when return and approval race on one pending submission", async () => {
      asPersona("mkt-courtyard-riverton-downtown");
      const check = await checkAction({ campaign: downtownScenario.campaign, draft: downtownScenario.draft, useLlm: false });
      const submitted = await submitDraftAction({ campaign: downtownScenario.campaign, draft: downtownScenario.draft, checkedHash: check.textHash, checkedDigest: check.resultDigest });
      expect(submitted.ok).toBe(true);
      if (!submitted.ok) return;
      asPersona("rev-brand");
      const [approval, returned] = await Promise.all([
        approveAction({ campaign: downtownScenario.campaign, draft: downtownScenario.draft, checkedHash: check.textHash, checkedDigest: check.resultDigest, submissionId: submitted.submission.id, overrideJustification: "Revenue manager confirmed the December rate for this exact campaign.", startedAt: null }),
        returnSubmissionAction({ submissionId: submitted.submission.id, comment: "Please revise the rate wording." }),
      ]);
      expect(Number(approval.ok) + Number(returned.ok)).toBe(1);
      const state = readState();
      expect(state.audits).toHaveLength(approval.ok ? 1 : 0);
      expect(state.submissions[0].status).toBe(approval.ok ? "approved" : "returned");
      expect(state.submissions[0].auditId).toBe(approval.ok ? state.audits[0].id : undefined);
    });

    it("unsubmitted franchise draft cannot be approved directly", async () => {
      asPersona("rev-brand");
      const check = await checkAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        useLlm: false,
      });

      const res = await approveAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
        overrideJustification: null,
        startedAt: null,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toMatch(/Franchise hotel emails/);
        expect(res.error).toMatch(/brand review queue/);
      }
    });

    it("managed hotel draft can approve directly without a submission", async () => {
      asPersona("rev-brand");
      const check = await checkAction({
        campaign: managedScenario.campaign,
        draft: managedScenario.draft,
        useLlm: false,
      });

      const res = await approveAction({
        campaign: managedScenario.campaign,
        draft: managedScenario.draft,
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
        overrideJustification: "Manual verification for managed hotel",
        startedAt: null,
      });
      // Managed hotel should not be blocked by franchise submission gate
      if (!res.ok) {
        expect(res.error).not.toMatch(/Franchise hotel emails/);
      }
    });

    it("full lifecycle: submit -> return -> resubmit -> approve with atomic audit seal", async () => {
      // 1. Marketer checks and submits
      asPersona("mkt-courtyard-riverton-downtown");
      const check1 = await checkAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        useLlm: false,
      });

      const submitRes = await submitDraftAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        checkedHash: check1.textHash, checkedDigest: check1.resultDigest,
      });
      expect(submitRes.ok).toBe(true);
      const sub = (submitRes as { ok: true; submission: { id: string } }).submission;
      expect(sub.id).toMatch(/^SUB-/);

      let state = readState();
      expect(state.submissions).toHaveLength(1);
      expect(state.submissions[0].status).toBe("pending");
      expect(state.submissions[0].revision).toBe(1);
      expect(state.submissions[0].submitterId).toBe("mkt-courtyard-riverton-downtown");

      // 2. Reviewer inspects and returns with comments
      asPersona("rev-brand");
      const returnRes = await returnSubmissionAction({
        submissionId: sub.id,
        comment: "Please update the king room rates copy.",
      });
      expect(returnRes.ok).toBe(true);

      state = readState();
      expect(state.submissions[0].status).toBe("returned");
      expect(state.submissions[0].returnComment).toBe("Please update the king room rates copy.");
      expect(state.submissions[0].reviewerId).toBe("rev-brand");

      // 3. Marketer revises the text and resubmits
      asPersona("mkt-courtyard-riverton-downtown");
      const revisedDraft = {
        ...downtownScenario.draft,
        body: downtownScenario.draft.body.replace("King rooms", "Spacious King guest rooms"),
      };

      const check2 = await checkAction({
        campaign: downtownScenario.campaign,
        draft: revisedDraft,
        useLlm: false,
      });

      const resubmitRes = await resubmitDraftAction({
        submissionId: sub.id,
        campaign: downtownScenario.campaign,
        draft: revisedDraft,
        checkedHash: check2.textHash, checkedDigest: check2.resultDigest,
      });
      expect(resubmitRes.ok).toBe(true);

      state = readState();
      const updatedSub = state.submissions.find((s) => s.id === sub.id)!;
      expect(updatedSub.status).toBe("pending");
      expect(updatedSub.revision).toBe(2);
      expect(updatedSub.history).toHaveLength(1);
      expect(updatedSub.history[0].revision).toBe(1);
      expect(updatedSub.history[0].returnComment).toBe("Please update the king room rates copy.");
      expect(updatedSub.history[0].diff?.bodyChanged).toBe(true);

      // 4. Reviewer approves
      asPersona("rev-brand");
      // Use clean scenario or override justification if needed
      const approveRes = await approveAction({
        campaign: downtownScenario.campaign,
        draft: revisedDraft,
        checkedHash: check2.textHash, checkedDigest: check2.resultDigest,
        submissionId: sub.id,
        overrideJustification: "Approved revised copy after phone confirmation",
        startedAt: null,
      });
      expect(approveRes.ok).toBe(true);

      state = readState();
      const approvedSub = state.submissions.find((s) => s.id === sub.id)!;
      expect(approvedSub.status).toBe("approved");
      expect(approvedSub.reviewerId).toBe("rev-brand");
      expect(state.audits).toHaveLength(1);
      expect(state.audits[0].submissionId).toBe(sub.id);
    });

    it("submitting or resubmitting with stale text fails", async () => {
      asPersona("mkt-courtyard-riverton-downtown");
      const check = await checkAction({
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        useLlm: false,
      });

      // Tamper with text after check
      const tamperedDraft = {
        ...downtownScenario.draft,
        body: `${downtownScenario.draft.body} Stale unreviewed words.`,
      };

      const res = await submitDraftAction({
        campaign: downtownScenario.campaign,
        draft: tamperedDraft,
        checkedHash: check.textHash, checkedDigest: check.resultDigest,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toMatch(/No check on record|re-check/i);
      }
    });
  });

  describe("revision diff utility", () => {
    it("computes accurate diff metadata and word counts", () => {
      const d1 = {
        subject: "Original subject",
        preheader: "Original preheader",
        body: "Come visit us this weekend. Rates are $159.",
      };
      const d2 = {
        subject: "Updated subject",
        preheader: "Original preheader",
        body: "Come visit our hotel this weekend. Rates are $159.",
      };

      const diff = computeRevisionDiff(d1, downtownScenario.campaign, d2, downtownScenario.campaign);
      expect(diff.subjectChanged).toBe(true);
      expect(diff.preheaderChanged).toBe(false);
      expect(diff.bodyChanged).toBe(true);
      expect(diff.campaignChanged).toBe(false);
      expect(diff.bodyAddedWords).toBeGreaterThan(0);
      expect(diff.summary).toContain("Body revised");
      expect(diff.summary).toContain("subject updated");
    });
  });

  describe("queue risk calculation and sorting", () => {
    it("sorts items by actionable risk derived server-side", () => {
      const sub1 = {
        id: "SUB-1",
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        textHash: "a".repeat(64),
        submitterId: "mkt-courtyard-riverton-downtown",
        submitterLabel: "Downtown Marketer",
        submittedAt: new Date(Date.now() - 3600000).toISOString(),
        status: "pending" as const,
        checkDigest: "dig1",
        revision: 1,
        history: [],
      };

      const sub2 = {
        id: "SUB-2",
        campaign: downtownScenario.campaign,
        draft: downtownScenario.draft,
        textHash: "b".repeat(64),
        submitterId: "mkt-courtyard-riverton-downtown",
        submitterLabel: "Downtown Marketer",
        submittedAt: new Date().toISOString(),
        status: "approved" as const,
        checkDigest: "dig2",
        revision: 1,
        history: [],
      };

      const items = buildQueueItems([sub2, sub1], effectiveRegistry());
      expect(items).toHaveLength(2);
      // Pending item should rank higher than approved item
      expect(items[0].submission.id).toBe("SUB-1");
      expect(items[0].riskScore).toBeGreaterThan(items[1].riskScore);
      expect(items[1].submission.status).toBe("approved");
    });
  });
});

describe("B8: the queue shows the submitted check, not a newer check of the same text", () => {
  beforeEach(() => resetState());

  it("uses the check whose digest the submission recorded", async () => {
    const scenario = scenarios.find((s) => s.campaign.propertyId === "courtyard-riverton-downtown")!;
    asPersona("mkt-courtyard-riverton-downtown");
    const check = await checkAction({ campaign: scenario.campaign, draft: scenario.draft, useLlm: false });
    const submitted = await submitDraftAction({ campaign: scenario.campaign, draft: scenario.draft, checkedHash: check.textHash, checkedDigest: check.resultDigest });
    expect(submitted.ok).toBe(true);
    // A newer check of the same text with an extra model-found claim (as an LLM-mode check by someone else would have).
    const sentence = scenario.draft.body.split(/(?<=[.!?])\s+/)[0];
    const start = scenario.draft.body.indexOf(sentence);
    await updateState((st) => {
      st.checks.unshift({
        ...st.checks[0],
        at: "2026-11-10T12:00:00Z",
        mode: "llm",
        resultDigest: "e".repeat(64),
        llmClaims: [{
          id: "llm-q1", part: "body", start, end: start + sentence.length, text: sentence, sentenceId: "body:llm-q1", claimType: "property_fact",
          value: { kind: "feature", featureId: "rooftop_pool", name: "rooftop pool", complimentary: false }, subjectRefs: [], confidence: 0.8, extractor: "llm",
        }],
      });
    });
    const state = readState();
    const [item] = buildQueueItems(state.submissions, effectiveRegistry(state), state.checks);
    expect(item.checkMissing).toBe(false);
    expect(item.drift).toBe(false);
  });
});
