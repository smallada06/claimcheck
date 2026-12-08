import { effectiveRegistry } from "@/lib/runtime/store";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { runtimeDir } from "@/lib/runtime/paths";
import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { apiCheck, apiScope, approvalStatus, CheckRequest } from "@/lib/api/v1";
import { checkEmail } from "@/lib/pipeline";
import { buildAuditRecord } from "@/lib/review/audit";
import { GENESIS, sealAudit } from "@/lib/review/chain";
import { textHash } from "@/lib/review/hash";
import { selectSources } from "@/lib/scope/assess";
import { approvalStatusTool, checkDraftTool, lookupSourcesTool, scopeTool } from "@/mcp/tools";
import { sendIntent } from "../helpers";

const body = (result: ReturnType<typeof scopeTool>) => {
  expect(result.content).toEqual([{ type: "text", text: JSON.stringify(result.structuredContent) }]);
  return result.structuredContent;
};

describe("ClaimCheck MCP tools", () => {
  it("scope and check_draft return the v1 handler result for every demo scenario", () => {
    const now = new Date("2026-10-30T12:00:00.000Z");
    for (const scenario of scenarios) {
      expect(body(scopeTool({ campaign: scenario.campaign }, staticRegistry)), scenario.id).toEqual(apiScope(scenario.campaign, staticRegistry));
      // Checks need a recipient segment; the edge scenarios without one are rejected like the HTTP route does.
      if (!scenario.campaign.audienceSegment) {
        expect(checkDraftTool({ campaign: scenario.campaign, draft: scenario.draft }, staticRegistry, now).isError, scenario.id).toBe(true);
        continue;
      }
      const request = CheckRequest.parse({ campaign: scenario.campaign, draft: scenario.draft });
      expect(body(checkDraftTool(request, staticRegistry, now)), scenario.id).toEqual(apiCheck(request, staticRegistry, now));
    }
  });

  it("lookup returns only approved, in-scope, date-valid records of the requested type with owners", () => {
    for (const scenario of scenarios) {
      for (const claimType of ["rate", "fee", "offer", "loyalty_perk", "property_fact", "brand_rule", "legal_rule", "link"] as const) {
        const output = body(lookupSourcesTool({ campaign: scenario.campaign, claimType }, staticRegistry)) as { apiVersion: string; sources: Array<{ id: string; claimType: string; status: string; owner: { id: string; role: string } }> };
        const expected = selectSources(scenario.campaign, staticRegistry.sources, staticRegistry.participation).included
          .map(({ source }) => source).filter((source) => source.claimType === claimType);
        expect(output.sources.map((source) => source.id), `${scenario.id}/${claimType}`).toEqual(expected.map((source) => source.id));
        expect(output.sources.every((source) => source.claimType === claimType && source.status === "approved" && Boolean(source.owner.id && source.owner.role))).toBe(true);
      }
    }
  });

  it("approval_status matches the v1 handler for an approved hash and returns the API error for an unknown hash", () => {
    const scenario = scenarios.find((item) => item.expect === "All PASS")!;
    const { claims, verdicts, emailChecks } = checkEmail(scenario.draft, scenario.campaign, staticRegistry);
    const audit = sealAudit(buildAuditRecord({
      id: "AUD-MCP", reviewer: "Reviewer", campaign: scenario.campaign, draft: scenario.draft,
      claims, verdicts, emailChecks, overrideJustification: null, reviewDurationMs: 1,
      mode: "mock", registry: staticRegistry, textHash: textHash(scenario.draft),
    }), GENESIS);
    const intent = sendIntent(scenario.campaign);
    const sendDate = intent.sendDate;
    expect(body(approvalStatusTool({ textSha256: audit.textHash, ...intent }, staticRegistry, [audit], sendDate)))
      .toEqual(approvalStatus(audit.textHash!, [audit], staticRegistry, intent, sendDate));
    // Like the HTTP route, the tool needs to know what is about to be sent.
    expect(approvalStatusTool({ textSha256: audit.textHash }, staticRegistry, [audit]).isError).toBe(true);
    const unknown = approvalStatusTool({ textSha256: "0".repeat(64), ...intent }, staticRegistry, [audit]);
    expect(unknown.isError).toBe(true);
    expect(body(unknown)).toEqual({ error: "not_found", message: "No approval on record for this exact text. Check and approve it in ClaimCheck first." });
  });

  it("rejects malformed and unknown inputs without returning source data", () => {
    expect(scopeTool({ campaign: {} }, staticRegistry).isError).toBe(true);
    expect(checkDraftTool({ campaign: scenarios[0].campaign, draft: { subject: "x" } }, staticRegistry).isError).toBe(true);
    expect(lookupSourcesTool({ campaign: { ...scenarios[0].campaign, propertyId: "unknown" }, claimType: "rate" }, staticRegistry).isError).toBe(true);
    expect(approvalStatusTool({ textSha256: "bad" }, staticRegistry, []).isError).toBe(true);
  });

  it("speaks stdio with the SDK client", async () => {
    const client = new Client({ name: "claimcheck-test", version: "0.1.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), path.join(process.cwd(), "mcp/claimcheck-server.ts")],
      cwd: process.cwd(),
      // The SDK passes only a minimal environment to the child; hand it this file's runtime folder too.
      env: {
        ...getDefaultEnvironment(),
        CLAIMCHECK_RUNTIME_DIR: runtimeDir(),
      },
      stderr: "pipe",
    });
    try {
      await client.connect(transport);
      const listed = await client.listTools();
      expect(listed.tools.map((tool) => tool.name).sort()).toEqual([
        "claimcheck_approval_status", "claimcheck_check_draft", "claimcheck_lookup_sources", "claimcheck_scope",
      ]);
      const result = await client.callTool({ name: "claimcheck_scope", arguments: { campaign: scenarios[0].campaign } });
      // The spawned server reads the same runtime state (demo overrides) as this process, so compare against the
      // effective registry, not the static one: leftover demo state from another run must not fail the test.
      expect(result.structuredContent).toEqual(apiScope(scenarios[0].campaign, effectiveRegistry()));
      expect(result.content).toEqual([{ type: "text", text: JSON.stringify(result.structuredContent) }]);
    } finally {
      await client.close();
    }
  }, 20_000);

  it("MCP tool tests still pass with an API key configured (in-process calls bypass HTTP auth by design)", () => {
    // In-process MCP tool calls bypass HTTP authentication by design
    const origKey = process.env.CLAIMCHECK_API_KEY;
    process.env.CLAIMCHECK_API_KEY = "strictly-required-api-key-999";
    try {
      const scenario = scenarios[0];
      const res = scopeTool({ campaign: scenario.campaign }, staticRegistry);
      expect(res.isError).toBeUndefined();
      expect(body(res)).toEqual(apiScope(scenario.campaign, staticRegistry));
    } finally {
      if (origKey !== undefined) process.env.CLAIMCHECK_API_KEY = origKey;
      else delete process.env.CLAIMCHECK_API_KEY;
    }
  });

  it("check_draft tool accepts an HTML draft and returns canonical text with matching SHA-256", () => {
    const scenario = scenarios.find((s) => s.id === "w-holiday-clean")!;
    const now = new Date("2026-10-30T12:00:00.000Z");
    const htmlReq = {
      campaign: scenario.campaign,
      draft: {
        subject: scenario.draft.subject,
        html: `<html><body><span style="display:none">${scenario.draft.preheader}</span><p>${scenario.draft.body}</p></body></html>`,
      },
    };
    const toolRes = checkDraftTool(htmlReq, staticRegistry, now);
    expect(toolRes.isError).toBeUndefined();
    const result = body(toolRes) as { canonical?: { subject: string; preheader: string; body: string }; textSha256: string };
    expect(result.canonical).toBeDefined();
    expect(result.canonical!.subject).toBe(scenario.draft.subject);
    expect(result.canonical!.preheader).toBe(scenario.draft.preheader);
    expect(result.canonical!.body).toBe(scenario.draft.body);
    expect(result.textSha256).toBe(textHash(result.canonical!));
    expect(toolRes.structuredContent).toEqual(apiCheck(CheckRequest.parse(htmlReq), staticRegistry, now));
  });
});
