import { describe, expect, it } from "vitest";
import { escHtml, renderPrintableAudit } from "@/app/api/audit/[id]/print-report";
import { GET } from "@/app/api/audit/[id]/route";
import type { AuditRecord } from "@/lib/runtime/types";
import { updateState } from "@/lib/runtime/store";

const mockAudit: AuditRecord = {
  id: "aud-test-123",
  approvedAt: "2026-11-05T14:30:00.000Z",
  reviewer: "Jane Doe <marketer@marriott.com>",
  approvedBy: { personaId: "marketing-manager", label: "Property Marketing Lead", kind: "property" },
  propertyName: "W Riverton South Beach",
  brandName: "W Hotels",
  campaign: {
    brandId: "w-hotels",
    propertyId: "w-riverton",
    region: "US",
    sendDate: "2026-11-10",
    bookingWindow: { start: "2026-11-10", end: "2026-12-01" },
    stayWindow: { start: "2026-12-01", end: "2026-12-25" },
    audience: "Loyalty elite members",
    offerIntent: "Winter escape package",
  },
  draft: {
    subject: "Exclusive Winter Offer <script>alert('xss')</script>",
    preheader: "Rates from $299/night & perks",
    body: "Experience Miami luxury.\n\nEnjoy daily cocktails and $299 rates.",
  },
  summary: { pass: 1, clarify: 1, escalate: 0 },
  overrideJustification: 'Approved per VP exception "<test-override>"',
  reviewDurationMs: 42000,
  mode: "mock",
  dataVersion: "v5.7",
  statement: "ClaimCheck never sends email. This record documents a human approval decision; sending happens outside this tool.",
  textHash: "abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890",
  checkedAt: "2026-11-05T14:28:00.000Z",
  recordHash: "1111222233334444555566667777888899990000aaaabbbbccccddddeeeeffff",
  prevHash: "9999888877776666555544443333222211110000ffffeeeeddddccccbbbbaaaa",
  submissionId: "SUB-test-123",
  sendWindow: {
    planned: "2026-11-10",
    range: { start: "2026-11-01", end: "2026-12-31" },
    window: { start: "2026-11-05", end: "2026-11-20" },
    nearest: null,
    persistent: 0,
  },
  emailChecks: [
    { id: "opt-out", label: "Opt-out link included", status: "pass", detail: "Footer contains valid unsubscribe url", basis: "legal", sourceIds: ["SRC-LEG-US-CANSPAM"] },
  ],
  claims: [
    {
      text: "$299 rates <img src=x onerror=alert(1)>",
      part: "body",
      claimType: "rate",
      result: "PASS",
      reasonCode: "VERIFIED",
      explanation: "Matches approved rate schedule.",
      sources: [
        {
          id: "SRC-W-RIV-RATES-2026",
          title: "W Riverton Winter 2026 Rates",
          version: "1.2",
          status: "approved",
          provenance: "SAMPLE — Revenue management schedule",
          publishWindow: { start: "2026-10-01", end: "2026-12-31" },
          bookingWindow: { start: "2026-10-01", end: "2026-12-15" },
          stayWindow: { start: "2026-12-01", end: "2026-12-31" },
        },
      ],
      owner: { id: "revenue-lead", role: "Director of Revenue" },
      checks: [{ label: "Stay window coverage", status: "pass", detail: "Source stay window covers campaign stay window" }],
    },
    {
      text: "Daily cocktails included",
      part: "body",
      claimType: "offer",
      result: "CLARIFY",
      reasonCode: "EXCEPTION_ACTIVE",
      explanation: "Property-specific blackout applies to event weekends.",
      sources: [],
      owner: { id: "property-ops", role: "Hotel Operations Lead" },
      checks: [{ label: "Property exception", status: "fail", detail: "Exception register contains active restriction" }],
      nextStep: "Confirm blackout dates with Hotel Operations Lead.",
    },
  ],
};

describe("Printable audit report", () => {
  it("escapes all user-generated content and injection payloads", () => {
    expect(escHtml("<script>alert('xss')</script>")).toBe("&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;");
    expect(escHtml('"><img src=x onerror=foo()>')).toBe("&quot;&gt;&lt;img src=x onerror=foo()&gt;");
    expect(escHtml("A & B")).toBe("A &amp; B");
    expect(escHtml(null)).toBe("");
  });

  it("renders a styled, print-friendly HTML report with all required sections", () => {
    const html = renderPrintableAudit(mockAudit);

    // Document structure & print styles
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("@media print");
    expect(html).toContain("no-print-bar");
    expect(html).toContain("window.print()");

    // Executive summary & metadata
    expect(html).toContain("W Riverton South Beach");
    expect(html).toContain("W Hotels");
    expect(html).toContain("Property Marketing Lead (Jane Doe &lt;marketer@marriott.com&gt;)");
    expect(html).toContain("<strong>1</strong> PASS");
    expect(html).toContain("<strong>1</strong> CLARIFY");
    expect(html).toContain("<strong>0</strong> ESCALATE");
    expect(html).toContain("Approved per VP exception &quot;&lt;test-override&gt;&quot;");

    // Email content with XSS safely escaped
    expect(html).not.toContain("<script>alert('xss')</script>");
    expect(html).toContain("Exclusive Winter Offer &lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;");
    expect(html).toContain("Experience Miami luxury.");

    // Claims table & XSS injection payload in claim text
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).toContain("$299 rates &lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("W Riverton Winter 2026 Rates");
    expect(html).toContain("Director of Revenue");
    expect(html).toContain("Hotel Operations Lead");
    expect(html).toContain("Confirm blackout dates with Hotel Operations Lead.");

    // Integrity section
    expect(html).toContain("abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890");
    expect(html).toContain("1111222233334444555566667777888899990000aaaabbbbccccddddeeeeffff");
    expect(html).toContain("9999888877776666555544443333222211110000ffffeeeeddddccccbbbbaaaa");
    expect(html).toContain("Send Window:");
    expect(html).toContain("Authority Data Version");
    expect(html).toContain("Franchise Submission");
    expect(html).toContain("SUB-test-123");
    expect(html).toContain("Source windows at approval: publication Oct 1 – Dec 31, 2026 · booking Oct 1 – Dec 15, 2026 · stay Dec 1 – Dec 31, 2026");
    expect(html).toContain("source changes may affect sendability and require a pre-send recheck");
  });

  it("handles GET route with print, markdown, and json formats", async () => {
    // Seed state
    await updateState((state) => {
      state.audits = [...state.audits.filter((a) => a.id !== mockAudit.id), mockAudit];
    });

    try {
      // Print format
      const reqPrint = new Request("http://localhost:3000/api/audit/aud-test-123?format=print");
      const resPrint = await GET(reqPrint, { params: Promise.resolve({ id: "aud-test-123" }) });
      expect(resPrint.status).toBe(200);
      expect(resPrint.headers.get("Content-Type")).toContain("text/html");
      const htmlPrint = await resPrint.text();
      expect(htmlPrint).toContain("<!doctype html>");
      expect(htmlPrint).toContain("aud-test-123");
      expect(htmlPrint).toContain("Printable Audit Report");

      // Markdown format
      const reqMd = new Request("http://localhost:3000/api/audit/aud-test-123?format=md");
      const resMd = await GET(reqMd, { params: Promise.resolve({ id: "aud-test-123" }) });
      expect(resMd.status).toBe(200);
      expect(resMd.headers.get("Content-Type")).toContain("text/markdown");
      expect(resMd.headers.get("Content-Disposition")).toContain('attachment; filename="aud-test-123-audit.md"');
      const textMd = await resMd.text();
      expect(textMd).toContain("# ClaimCheck audit record aud-test-123");

      // JSON format
      const reqJson = new Request("http://localhost:3000/api/audit/aud-test-123?format=json");
      const resJson = await GET(reqJson, { params: Promise.resolve({ id: "aud-test-123" }) });
      expect(resJson.status).toBe(200);
      expect(resJson.headers.get("Content-Disposition")).toContain('attachment; filename="aud-test-123-audit.json"');
      const dataJson = await resJson.json();
      expect(dataJson.id).toBe("aud-test-123");
    } finally {
      await updateState((state) => {
        state.audits = state.audits.filter((a) => a.id !== mockAudit.id);
      });
    }
  });
});
