"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

interface Example {
  id: string;
  title: string;
  request: unknown;
}

interface Result {
  label: string;
  status: number;
  ms: number;
  body: unknown;
}

/** Live console for the v1 API: send a check, then ask the pre-send question for the same text's SHA-256. */
export function ApiConsole({ examples }: { examples: Example[] }) {
  const [exampleId, setExampleId] = useState(examples[0]?.id ?? "");
  const [apiKey, setApiKey] = useState("");
  const [request, setRequest] = useState(() => JSON.stringify(examples[0]?.request ?? {}, null, 2));
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const lastHash = (() => {
    const check = results.find((r) => r.label.startsWith("POST /api/v1/check") && r.status === 200);
    const body = check?.body as { textSha256?: string } | undefined;
    return body?.textSha256 ?? null;
  })();
  // The pre-send check names what is about to be sent; the console takes it from the request's campaign.
  const presendQuery = () => {
    try {
      const c = (JSON.parse(request) as { campaign?: { sendDate?: string; propertyId?: string; audienceSegment?: { kind?: string; minTier?: string } } }).campaign;
      const q = new URLSearchParams({ sendDate: c?.sendDate ?? "", propertyId: c?.propertyId ?? "", segment: c?.audienceSegment?.kind ?? "" });
      if (c?.audienceSegment?.minTier) q.set("minTier", c.audienceSegment.minTier);
      return q.toString();
    } catch {
      return "";
    }
  };

  const lookupBody = () => {
    try {
      const parsed = JSON.parse(request) as {
        campaign?: { sendDate?: string; propertyId?: string; audienceSegment?: { kind?: string; minTier?: string } };
        draft?: unknown;
      };
      const c = parsed.campaign;
      return JSON.stringify(
        {
          draft: parsed.draft,
          sendDate: c?.sendDate,
          propertyId: c?.propertyId,
          segment: c?.audienceSegment?.kind,
          ...(c?.audienceSegment?.minTier ? { minTier: c.audienceSegment.minTier } : {}),
        },
        null,
        2
      );
    } catch {
      return "{}";
    }
  };

  const call = async (label: string, url: string, init?: RequestInit) => {
    setBusy(true);
    const t0 = performance.now();
    try {
      const headers = new Headers(init?.headers);
      if (apiKey.trim()) {
        headers.set("X-API-Key", apiKey.trim());
      }
      const res = await fetch(url, { ...init, headers });
      const body = await res.json().catch(() => null);
      setResults((r) => [{ label, status: res.status, ms: Math.round(performance.now() - t0), body }, ...r].slice(0, 4));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6 rounded-xl border border-line-strong bg-paper p-4 sm:p-5 lg:grid-cols-2">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex max-w-full min-w-0 flex-col font-label text-[0.8125rem] text-ink-soft">
            Example request
            <select
              className="mt-1 h-10 max-w-full rounded-md border border-control bg-paper px-2.5 text-sm text-ink"
              value={exampleId}
              onChange={(e) => {
                const ex = examples.find((x) => x.id === e.target.value);
                setExampleId(e.target.value);
                if (ex) setRequest(JSON.stringify(ex.request, null, 2));
              }}
            >
              {examples.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          </label>
          <label className="flex max-w-full min-w-0 flex-col font-label text-[0.8125rem] text-ink-soft">
            API key (optional)
            <input
              type="password"
              placeholder="X-API-Key header"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="mt-1 h-10 rounded-md border border-control bg-paper px-2.5 font-mono text-[0.8125rem] text-ink"
            />
          </label>
        </div>
        <label htmlFor="api-request" className="sr-only">
          Request body (JSON)
        </label>
        <textarea
          id="api-request"
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          spellCheck={false}
          rows={20}
          className="w-full rounded-lg border border-control bg-paper px-4 py-3 font-mono text-[0.8125rem] leading-6 text-ink"
        />
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={busy}
            onClick={() => call("POST /api/v1/check", "/api/v1/check", { method: "POST", headers: { "content-type": "application/json" }, body: request })}
          >
            Send POST /api/v1/check
          </Button>
          <Button
            variant="secondary"
            disabled={busy || !lastHash}
            title={lastHash ? undefined : "Run a check first: the pre-send check uses its textSha256"}
            onClick={() => call(`GET /api/v1/approvals/${lastHash!.slice(0, 10)}…`, `/api/v1/approvals/${lastHash}?${presendQuery()}`)}
          >
            Pre-send check for this text
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            title="Pre-send check by draft content (POST)"
            onClick={() =>
              call("POST /api/v1/approvals/lookup", "/api/v1/approvals/lookup", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: lookupBody(),
              })
            }
          >
            Lookup approval (POST)
          </Button>
        </div>
        <p className="text-[0.8125rem] leading-6 text-muted">
          The pre-send check returns 404 until a person approves this exact text in the review workspace; after that it says whether the approval still holds for
          the hotel, audience segment and send date in the request above.
        </p>
      </div>
      <div className="min-w-0 space-y-3" aria-live="polite">
        {results.length === 0 ? (
          <div className="flex h-full min-h-48 items-center justify-center rounded-lg bg-canvas p-6 text-center text-sm text-ink-soft">
            Responses appear here.
          </div>
        ) : (
          results.map((r, i) => (
            <div key={i} className={cn("overflow-clip rounded-lg", i === 0 ? "bg-ink" : "bg-ink-deep")}>
              <p className="flex flex-wrap items-center gap-2 border-b border-on-ink-line px-4 py-2.5 text-xs">
                <span className="font-mono text-[0.8125rem] text-white">{r.label}</span>
                <span className={cn("rounded-sm px-1.5 py-0.5 font-mono font-semibold tabular-nums", r.status < 300 ? "bg-pass-soft text-pass" : "bg-clarify-soft text-clarify")}>{r.status}</span>
                <span className="text-on-ink-soft">{r.ms} ms round trip</span>
              </p>
              <pre className="max-h-96 overflow-auto px-4 py-3 font-mono text-[0.8125rem] leading-6 text-on-ink-soft">{JSON.stringify(r.body, null, 2)}</pre>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
