import { describe, expect, it, vi } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { resetRateLimiter } from "@/lib/api/http";
import { openApiDocument } from "@/lib/api/openapi";
import { POST as checkRoute } from "@/app/api/v1/check/route";
import { checkDraftTool } from "@/mcp/tools";
import { asPersona } from "../helpers";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
import { canonicalizeHtmlAction } from "@/app/actions/review";

/** B14: HTML that canonicalises to more than 20,000 characters of body is refused before any check runs. Invented copy. */
const campaign = scenarios.find((s) => s.campaign.audienceSegment)!.campaign;
const paragraph = "<p>Plain invented filler sentence for a size test, with no figures at all in it.</p>";
const bigHtml = paragraph.repeat(Math.ceil(24_000 / 80)); // under the 64 KB HTML cap, over 20,000 characters once canonical
const smallHtml = paragraph.repeat(3);

describe("canonical body size cap (B14)", () => {
  it("the fixture is under the HTML field cap but over the body cap", () => {
    expect(bigHtml.length).toBeLessThan(65_536);
  });

  it("POST /api/v1/check refuses it with too_large", async () => {
    resetRateLimiter();
    const res = await checkRoute(new Request("http://test/api/v1/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ campaign, draft: { subject: "Size test", html: bigHtml } }) }));
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: "too_large", message: expect.stringMatching(/20,000 characters/) });
    const ok = await checkRoute(new Request("http://test/api/v1/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ campaign, draft: { subject: "Size test", html: smallHtml } }) }));
    expect(ok.status).toBe(200);
  });

  it("the MCP check tool refuses it with too_large", () => {
    const res = checkDraftTool({ campaign, draft: { subject: "Size test", html: bigHtml } }, staticRegistry, new Date("2026-11-10T12:00:00Z"));
    expect(res.isError).toBe(true);
    expect(res.structuredContent).toMatchObject({ error: "too_large" });
    expect(checkDraftTool({ campaign, draft: { subject: "Size test", html: smallHtml } }, staticRegistry, new Date("2026-11-10T12:00:00Z")).isError).toBeFalsy();
  });

  it("canonicalizeHtmlAction returns an error result for it", async () => {
    asPersona("rev-brand");
    expect(await canonicalizeHtmlAction({ campaign, html: bigHtml, subject: "Size test" })).toMatchObject({ ok: false, error: expect.stringMatching(/20,000 characters/) });
    expect(await canonicalizeHtmlAction({ campaign, html: smallHtml, subject: "Size test" })).toMatchObject({ ok: true, draft: { subject: "Size test" } });
  });

  it("the OpenAPI document states the limit", () => {
    expect(JSON.stringify(openApiDocument())).toMatch(/20,000 characters/);
  });
});
