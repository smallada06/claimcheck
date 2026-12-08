# ClaimCheck MCP server

The local Model Context Protocol (MCP) server exposes ClaimCheck's deterministic, read-only checks to an MCP client over stdio. It uses the same v1 handlers and effective registry as the web API. It can inspect approved sources, check a draft, and read an existing approval status. It never approves a draft, writes state, or sends email. The registry contains sample POC records, not a live Marriott connection.

## Run locally

From the repository root, install dependencies with `npm install`, then run:

```sh
npm run mcp
# equivalent: npx tsx /path/to/claimcheck/mcp/claimcheck-server.ts
```

The process reserves stdout for MCP messages; a client should launch it and communicate over stdin/stdout. It reads the effective registry and approvals from `.runtime/state.json` under the process working directory, when that file exists. Start it with the repository root as its working directory. It uses the static sample registry when no runtime state exists.

## Claude Desktop

In `claude_desktop_config.json`, add this entry to `mcpServers` (merge with any existing entries). Use absolute paths for your installation:

```json
{
  "mcpServers": {
    "claimcheck": {
      "command": "bash",
      "args": ["-lc", "cd /path/to/claimcheck && exec npx tsx /path/to/claimcheck/mcp/claimcheck-server.ts"]
    }
  }
}
```

On Windows with the repo inside WSL, Claude Desktop runs on Windows, so launch Linux Node through WSL instead. The `bash` command loads nvm and changes to the repository root before starting the server:

```json
{
  "mcpServers": {
    "claimcheck": {
      "command": "wsl.exe",
      "args": [
        "-d", "Ubuntu", "--cd", "/path/to/claimcheck", "--",
        "bash", "-lc",
        "source ~/.nvm/nvm.sh && exec npx tsx /path/to/claimcheck/mcp/claimcheck-server.ts"
      ]
    }
  }
}
```

Restart Claude Desktop after editing its configuration. [Claude Desktop's local MCP setup guide](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop) describes where to open the configuration file.

## Claude Code

Run this from a shell with Node and the repository dependencies available, preferably inside WSL for this checkout:

```sh
cd /path/to/claimcheck
claude mcp add claimcheck -- npx tsx /path/to/claimcheck/mcp/claimcheck-server.ts
claude mcp get claimcheck
```

The `--` separates Claude Code options from the stdio launch command. The [Claude Code MCP guide](https://code.claude.com/docs/en/mcp) documents this syntax. Start Claude Code from the repository root so the server reads the same runtime state as the app.

## Tools

All four tools return an MCP `structuredContent` JSON object and a text content item containing the same JSON. Invalid input or unknown references produce an `isError` result with the v1 API error shape. Dates are inclusive `YYYY-MM-DD` values. The campaign's booking and stay windows must be covered by a source's windows for that source to qualify.

The examples use the sample scenario's campaign. Outputs below show only selected fields; actual responses contain the complete records or verdicts.

### `claimcheck_scope`

Same result as `POST /api/v1/scope`. Shows included sources and this brand's excluded sources with reasons.

```json
{"campaign":{"brandId":"w-hotels","propertyId":"w-riverton","region":"US","audience":"Marriott Bonvoy members, leisure","audienceSegment":{"kind":"members"},"offerIntent":"Holiday Weekend Takeover","sendDate":"2026-11-10","bookingWindow":{"start":"2026-11-10","end":"2026-12-15"},"stayWindow":{"start":"2026-12-18","end":"2027-01-03"}}}
```

Response: `{"apiVersion":"1","included":[{"id":"...","title":"...","version":"...","status":"approved","claimType":"offer","ownerRole":"..."}],"excluded":[{"id":"...","reasons":["expired"]}]}`.

### `claimcheck_lookup_sources`

Add `claimType` to the scope input, for example `"claimType":"offer"`. Returns only approved, in-scope, date-valid records of that type and each record's owner. It does not include draft, expired, or out-of-scope records.

Response: `{"apiVersion":"1","sources":[{"id":"...","claimType":"offer","status":"approved","ownerId":"...","owner":{"id":"...","role":"..."}}]}`. Each source also includes its full registry value, scope, and windows.

### `claimcheck_check_draft`

Same result as `POST /api/v1/check`. Send the scope campaign plus the draft:

```json
{"campaign":{"brandId":"w-hotels","propertyId":"w-riverton","region":"US","audience":"Marriott Bonvoy members, leisure","audienceSegment":{"kind":"members"},"offerIntent":"Holiday Weekend Takeover","sendDate":"2026-11-10","bookingWindow":{"start":"2026-11-10","end":"2026-12-15"},"stayWindow":{"start":"2026-12-18","end":"2027-01-03"}},"draft":{"subject":"Holiday weekends","preheader":"A stay at W Riverton","body":"Draft your factual offer copy here."}}
```

Response fields include `apiVersion`, `checkedAt`, `textSha256`, `extraction`, `summary`, `claims`, `emailChecks`, and `sendWindow`. Each claim has a verdict, reason, supporting source references, owner, and any suggested fix. `summary.approvable` means the check found no blockers; a person must still approve the exact text in ClaimCheck.

### `claimcheck_approval_status`

Same status as `GET /api/v1/approvals/{textSha256}`. Use the `textSha256` from `claimcheck_check_draft`, plus what is about to be sent: the send date, the hotel and the recipient segment (all required; `minTier` too when the segment is `min_tier`):

```json
{"textSha256":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef","sendDate":"2026-11-10","propertyId":"w-riverton","audienceSegment":{"kind":"members"}}
```

An approval for a different hotel or segment comes back with `sendable: false` and `campaignMatches: false`.

If that exact draft has no human approval, the result is `{"error":"not_found","message":"No approval on record for this exact text. Check and approve it in ClaimCheck first."}`. An approved result includes `sendable`, drift and audit integrity checks, and any blockers. Reading this status does not approve or send the draft.

## Demo prompt

> Draft a W holiday email using only ClaimCheck sources, then check it.

For a concrete run, use `claimcheck_lookup_sources` with `claimType: "offer"` and the sample W holiday campaign above. Look up other claim types needed for the copy, write a draft using only those returned records, then call `claimcheck_check_draft` with that campaign and draft. Inspect every claim verdict and the email-level checks. If a claim does not pass, revise the copy or seek the named owner's source update. Human approval remains in the ClaimCheck review workspace.
