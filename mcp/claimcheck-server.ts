import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CheckRequest, ScopeRequest } from "@/lib/api/v1";
import { ApprovalRequest, LookupRequest, approvalStatusTool, checkDraftTool, lookupSourcesTool, scopeTool } from "./tools";

const server = new McpServer({ name: "claimcheck", version: "0.1.0" });
const safety = "Read-only. ClaimCheck never approves, writes state, or sends email.";

server.registerTool("claimcheck_scope", {
  description: `Show sources included and excluded for a campaign, with reasons. ${safety}`,
  inputSchema: ScopeRequest,
  annotations: { readOnlyHint: true, destructiveHint: false },
}, (input) => scopeTool(input));

server.registerTool("claimcheck_lookup_sources", {
  description: `Look up only approved, in-scope, date-valid records of one claim type, with owners. ${safety}`,
  inputSchema: LookupRequest,
  annotations: { readOnlyHint: true, destructiveHint: false },
}, (input) => lookupSourcesTool(input));

server.registerTool("claimcheck_check_draft", {
  description: `Check a draft against the registry using the deterministic v1 API handler. A passing check still requires human approval. ${safety}`,
  inputSchema: CheckRequest,
  annotations: { readOnlyHint: true, destructiveHint: false },
}, (input) => checkDraftTool(input));

server.registerTool("claimcheck_approval_status", {
  description: `Read approval and drift status for an exact draft hash, for the hotel, recipient segment and send date about to be used. This is a status check only. ${safety}`,
  inputSchema: ApprovalRequest,
  annotations: { readOnlyHint: true, destructiveHint: false },
}, (input) => approvalStatusTool(input));

server.connect(new StdioServerTransport()).catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
