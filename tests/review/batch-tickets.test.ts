import { describe, expect, it, beforeEach, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

import { scenarios } from "@/data/scenarios";
import { effectiveRegistry, readState, updateState } from "@/lib/runtime/store";
import { checkEmail } from "@/lib/pipeline";
import { createTicketAction, requestAllFromOwnersAction } from "@/app/actions/review";
import { resolveTicketAction } from "@/app/actions/registry";
import { asPersona } from "../helpers";

describe("batch owner requests and resolution", () => {
  beforeEach(async () => {
    await updateState((s) => {
      s.tickets = [];
      s.overrides = {};
    });
    asPersona("rev-brand");
  });

  it("creates one ticket per owner with all its items", async () => {
    const sc = scenarios.find((s) => s.id === "cy-december-rates")!;
    const checkBefore = checkEmail(sc.draft, sc.campaign, effectiveRegistry());
    const nonPassClaims = checkBefore.claims.filter((_, i) => checkBefore.verdicts[i].result !== "PASS");
    expect(nonPassClaims.length).toBe(2);

    const tickets = await requestAllFromOwnersAction({
      campaign: sc.campaign,
      draft: sc.draft,
      note: "Please review and approve December rates.",
    });

    expect(tickets).toHaveLength(1);
    const ticket = tickets[0];
    expect(ticket.ownerId).toBe("own-revenue-fr");
    expect(ticket.kind).toBe("clarification");
    expect(ticket.items).toBeDefined();
    expect(ticket.items).toHaveLength(2);

    // First item is mirrored in top-level fields
    expect(ticket.claimText).toBe(ticket.items![0].claimText);
    expect(ticket.claimType).toBe(ticket.items![0].claimType);
    expect(ticket.result).toBe(ticket.items![0].result);
    expect(ticket.reasonCode).toBe(ticket.items![0].reasonCode);
    expect(ticket.explanation).toBe(ticket.items![0].explanation);
  });

  it("recomputes verdicts on server and ignores forged client inputs", async () => {
    const sc = scenarios.find((s) => s.id === "cy-december-rates")!;
    // Attempt to pass forged verdicts/claims indicating everything passed or different results
    const forgedInput = {
      campaign: sc.campaign,
      draft: sc.draft,
      note: "Forged note",
      forgedVerdicts: [{ result: "PASS" }],
      forgedResult: "PASS",
    };

    const tickets = await requestAllFromOwnersAction(forgedInput as unknown);
    // The server ignores forged inputs and recomputes the 2 clarification claims
    expect(tickets).toHaveLength(1);
    expect(tickets[0].items).toHaveLength(2);
    expect(tickets[0].result).toBe("CLARIFY");
  });

  it("skips claims already in an open ticket for the same text", async () => {
    const sc = scenarios.find((s) => s.id === "cy-december-rates")!;
    // Create first batch ticket
    const tickets1 = await requestAllFromOwnersAction({
      campaign: sc.campaign,
      draft: sc.draft,
    });
    expect(tickets1).toHaveLength(1);

    // Call again with same draft: claims are already in an open ticket, so 0 tickets created
    const tickets2 = await requestAllFromOwnersAction({
      campaign: sc.campaign,
      draft: sc.draft,
    });
    expect(tickets2).toHaveLength(0);
  });

  it("resolving a batch ticket approves every item's draft source and a re-check then passes", async () => {
    const sc = scenarios.find((s) => s.id === "cy-december-rates")!;
    const check1 = checkEmail(sc.draft, sc.campaign, effectiveRegistry());
    expect(check1.verdicts.filter((v) => v.result !== "PASS")).toHaveLength(2);

    const tickets = await requestAllFromOwnersAction({
      campaign: sc.campaign,
      draft: sc.draft,
      note: "Batch request",
    });
    const ticket = tickets[0];

    // Act as the owner to resolve the ticket
    asPersona(`owner-${ticket.ownerId}`);
    const res = await resolveTicketAction({
      ticketId: ticket.id,
      note: "Approved December rates for all items",
      approveSourceId: ticket.sourceIds[0],
      by: "Owner's Revenue Manager",
    });
    expect(res.ok).toBe(true);

    const state = readState();
    const resolvedTicket = state.tickets.find((t) => t.id === ticket.id);
    expect(resolvedTicket?.status).toBe("resolved");
    expect(resolvedTicket?.resolution?.action).toBe("approved_source");

    // All draft sources of the ticket's items must be approved
    const reg = effectiveRegistry();
    for (const item of ticket.items!) {
      for (const sId of item.sourceIds) {
        const source = reg.sources.find((s) => s.id === sId);
        expect(source?.status).toBe("approved");
      }
    }

    // Re-check now passes completely!
    const check2 = checkEmail(sc.draft, sc.campaign, reg);
    expect(check2.verdicts.filter((v) => v.result !== "PASS")).toHaveLength(0);
  });

  it("single-claim tickets keep working unchanged", async () => {
    const sc = scenarios.find((s) => s.id === "cy-december-rates")!;
    const check = checkEmail(sc.draft, sc.campaign, effectiveRegistry());
    const c = check.claims[0];
    const v = check.verdicts[0];

    const singleTicket = await createTicketAction({
      kind: "clarification",
      campaign: sc.campaign,
      claimText: c.text,
      claimType: c.claimType,
      result: v.result,
      reasonCode: v.reasonCode,
      explanation: v.explanation,
      sourceIds: v.matchedSourceIds,
      ownerId: v.ownerId,
      note: "Single ticket test",
    });

    expect(singleTicket.id).toBeDefined();
    expect(singleTicket.claimText).toBe(c.text);
    expect(singleTicket.status).toBe("open");

    asPersona(`owner-${singleTicket.ownerId}`);
    const res = await resolveTicketAction({
      ticketId: singleTicket.id,
      note: "Resolved single ticket",
      approveSourceId: singleTicket.sourceIds[0],
    });
    expect(res.ok).toBe(true);

    const resolved = readState().tickets.find((t) => t.id === singleTicket.id);
    expect(resolved?.status).toBe("resolved");
  });

  it("enforces permissions for requestAllFromOwnersAction", async () => {
    asPersona("mkt-courtyard-riverton-downtown");
    const wSc = scenarios.find((s) => s.id === "w-destination-fee")!;
    // Marketer of Courtyard cannot request owner for W hotel campaign
    await expect(
      requestAllFromOwnersAction({
        campaign: wSc.campaign,
        draft: wSc.draft,
      }),
    ).rejects.toThrow();
  });
});
