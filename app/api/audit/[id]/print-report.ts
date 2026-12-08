import { readFileSync } from "node:fs";
import path from "node:path";
import type { AuditRecord } from "@/lib/runtime/types";
import { auditValidUntil } from "@/lib/runtime/types";
import { formatDate, formatWindow } from "@/lib/dates";
import { CLAIM_TYPE_LABEL, linkLabel, REASON_LABEL } from "@/lib/domain/labels";
import { coverageLine, sendWindowLine } from "@/lib/review/audit";
import { sampleClockNote } from "@/lib/runtime/clock";

/** Strict HTML escaping for injection prevention */
export function escHtml(str: unknown): string {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const LATIN_RANGE =
  "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
const LATIN_EXT_RANGE = "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF";
let archivoCss: string | undefined;

/**
 * The app's self-hosted Archivo variable font (app/fonts, SIL OFL 1.1), embedded as data: URIs so the printed or saved
 * report keeps the design system's type (weights and the font-stretch widths below) on a machine without Archivo
 * installed, and still works offline. CSP allows `font-src data:`. If the files can't be read, the report falls back to
 * the system sans-serif stack, as before.
 */
export function archivoFontFaceCss(root = process.cwd()): string {
  if (archivoCss !== undefined) return archivoCss;
  const face = (file: string, range: string) => {
    const b64 = readFileSync(path.join(/* turbopackIgnore: true */ root, "app", "fonts", file)).toString("base64");
    return `@font-face { font-family: Archivo; src: url(data:font/woff2;base64,${b64}) format("woff2"); font-weight: 100 900; font-stretch: 62% 125%; font-style: normal; font-display: swap; unicode-range: ${range}; }`;
  };
  try {
    archivoCss = [face("archivo-latin-wdth-normal.woff2", LATIN_RANGE), face("archivo-latin-ext-wdth-normal.woff2", LATIN_EXT_RANGE)].join("\n    ");
  } catch {
    archivoCss = "";
  }
  return archivoCss;
}

export function renderPrintableAudit(r: AuditRecord): string {
  const c = r.campaign;
  const validUntil = auditValidUntil(r);
  const reviewerLabel = r.approvedBy ? `${r.approvedBy.label} (${r.reviewer})` : r.reviewer;
  const hasOverride = Boolean(r.overrideJustification);
  const clockNote = sampleClockNote();

  const paragraphs = r.draft.body
    .split(/\n{2,}/)
    .map((p) => `<p style="margin: 0 0 12px 0; line-height: 1.6;">${escHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ClaimCheck Audit Report — ${escHtml(r.id)}</title>
  <style>
    ${archivoFontFaceCss()}
    /* Design tokens copied from app/globals.css ("the official form"); this document is standalone, so no app CSS. */
    :root {
      --paper: #ffffff; --canvas: #f4f6fb; --line: #d9deea; --line-strong: #b9c1d4;
      --ink: #171c33; --ink-soft: #343b57; --muted: #5a6480;
      --accent: #27348b; --accent-soft: #eceffa;
      --pass: #047857; --pass-soft: #ecfdf5; --pass-line: #6ee7b7;
      --clarify: #b45309; --clarify-soft: #fffbeb; --clarify-line: #fcd34d;
      --escalate: #be123c; --escalate-soft: #fff1f2; --escalate-line: #fda4af;
      --mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
    }
    *, *::before, *::after { box-sizing: border-box; }
    body {
      font-family: Archivo, "Helvetica Neue", Arial, sans-serif;
      color: var(--ink);
      background: var(--paper);
      margin: 0;
      padding: 24px;
      line-height: 1.5;
      font-size: 14px;
      -webkit-font-smoothing: antialiased;
    }
    .container { max-width: 960px; margin: 0 auto; }
    code, .mono { font-family: var(--mono); font-size: 0.92em; overflow-wrap: anywhere; }
    p, li { overflow-wrap: break-word; }
    :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

    /* Toolbar: light and ruled; one primary action. */
    .no-print-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 0 0 16px 0;
      border-bottom: 1px solid var(--line);
      margin-bottom: 28px;
      color: var(--ink-soft);
      font-size: 13px;
    }
    .toolbar-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 36px;
      padding: 0 14px;
      font: inherit;
      font-size: 13px;
      font-weight: 500;
      border-radius: 4px;
      cursor: pointer;
      text-decoration: none;
      white-space: nowrap;
    }
    .btn-primary { background: var(--accent); color: #ffffff; border: 1px solid var(--accent); }
    .btn-primary:hover { background: var(--ink); border-color: var(--ink); }
    .btn-secondary { background: var(--paper); color: var(--ink); border: 1px solid var(--line-strong); }
    .btn-secondary:hover { background: var(--canvas); border-color: var(--ink-soft); }

    header { border-bottom: 1px solid var(--line); padding-bottom: 20px; margin-bottom: 28px; }
    .header-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 12px 16px; }
    .brand-eyebrow { font-size: 13px; font-stretch: 88%; font-weight: 500; color: var(--accent); margin: 0 0 4px 0; }
    h1 { font-size: 26px; font-stretch: 112%; font-weight: 650; letter-spacing: -0.02em; line-height: 1.2; margin: 0 0 6px 0; color: var(--ink); }
    .audit-id { font-size: 13px; color: var(--muted); margin: 2px 0 0 0; }
    .statement-banner {
      background: var(--canvas);
      padding: 12px 16px;
      margin-top: 16px;
      font-size: 13px;
      color: var(--ink-soft);
      border-radius: 6px;
    }
    .statement-banner strong { color: var(--ink); }

    section { margin-bottom: 36px; }
    h2 {
      font-size: 16px;
      font-stretch: 104%;
      font-weight: 600;
      color: var(--ink);
      border-bottom: 1px solid var(--line);
      padding-bottom: 8px;
      margin: 0 0 16px 0;
      break-after: avoid;
      page-break-after: avoid;
    }
    h3 { font-size: 14px; font-weight: 600; margin: 16px 0 8px 0; color: var(--ink); }

    .meta-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 14px 24px;
      margin-bottom: 20px;
    }
    .meta-item { display: flex; flex-direction: column; min-width: 0; }
    .meta-label { font-size: 12px; font-stretch: 88%; font-weight: 500; color: var(--muted); }
    .meta-val { font-size: 13px; font-weight: 500; color: var(--ink); margin-top: 2px; overflow-wrap: anywhere; }

    .verdict-pills { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; margin-bottom: 20px; }
    .total-claims { margin-left: auto; color: var(--muted); font-size: 13px; }

    /* The verdict stamp: square, a 1.5px rule in the verdict colour, the narrow cut in bold capitals. */
    .stamp {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 8px;
      border-radius: 3px;
      font-stretch: 84%;
      font-weight: 700;
      font-size: 12px;
      letter-spacing: 0.06em;
      line-height: 1;
      white-space: nowrap;
      box-shadow: inset 0 0 0 1.5px currentColor;
    }
    .stamp-sm { padding: 3px 6px; font-size: 11px; }
    .stamp-pass { color: var(--pass); background: var(--pass-soft); }
    .stamp-clarify { color: var(--clarify); background: var(--clarify-soft); }
    .stamp-escalate { color: var(--escalate); background: var(--escalate-soft); }
    /* A state that is not a verdict: a square tag, not a stamp. */
    .tag {
      display: inline-flex;
      align-items: center;
      padding: 3px 8px;
      border-radius: 3px;
      font-size: 12px;
      font-stretch: 88%;
      font-weight: 500;
      white-space: nowrap;
    }
    .tag-pass { color: var(--pass); background: var(--pass-soft); box-shadow: inset 0 0 0 1px var(--pass-line); }
    .tag-clarify { color: var(--clarify); background: var(--clarify-soft); box-shadow: inset 0 0 0 1px var(--clarify-line); }
    .tag-escalate { color: var(--escalate); background: var(--escalate-soft); box-shadow: inset 0 0 0 1px var(--escalate-line); }

    .override-box { border-left: 3px solid var(--clarify); padding: 2px 0 2px 14px; margin-bottom: 20px; }
    .override-box.no-override { border-left-color: var(--line-strong); }
    .override-title { margin: 0 0 4px 0; font-weight: 600; font-size: 13px; color: var(--clarify); }
    .no-override .override-title { color: var(--ink-soft); }
    .override-text { margin: 0; font-size: 13px; color: var(--ink-soft); }
    .no-override .override-text { color: var(--muted); }

    .email-preview { background: var(--paper); border: 1px solid var(--line); border-radius: 8px; padding: 20px 24px; font-size: 14px; }
    .email-meta { border-bottom: 1px solid var(--line); padding-bottom: 12px; margin-bottom: 16px; }
    .email-meta p { margin: 4px 0; font-size: 13px; }

    /* Tables scroll inside their own box on narrow screens; the page itself never scrolls sideways. */
    .table-scroll { overflow-x: auto; margin: 12px 0; }
    .table-scroll table { min-width: 720px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
    th, td { border-bottom: 1px solid var(--line); padding: 8px 10px; text-align: left; vertical-align: top; }
    th { background: var(--canvas); font-stretch: 88%; font-weight: 500; color: var(--muted); border-top: 1px solid var(--line); }
    .muted { color: var(--muted); }

    .claim-card { border-top: 1px solid var(--line); padding: 14px 0; break-inside: avoid; page-break-inside: avoid; }
    .claim-card:last-child { border-bottom: 1px solid var(--line); }
    .claim-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px 12px; margin-bottom: 8px; }
    .claim-title { font-weight: 600; font-size: 14px; min-width: 0; }
    .claim-expl { margin: 0 0 10px 0; font-size: 13px; color: var(--ink-soft); }
    .claim-list { font-size: 12px; margin-bottom: 8px; }
    .claim-list ul { margin: 4px 0 0 0; padding-left: 20px; }
    .next-step { margin: 8px 0 0 0; font-size: 12px; color: var(--ink-soft); border-left: 2px solid var(--clarify); padding: 2px 0 2px 10px; }
    .next-step strong { color: var(--clarify); }

    .integrity-box { background: var(--canvas); border-radius: 6px; padding: 16px 20px; font-size: 13px; line-height: 1.7; }
    .integrity-box > div { overflow-wrap: anywhere; }
    .integrity-note { margin-top: 8px; color: var(--muted); }

    @media (max-width: 640px) {
      body { padding: 16px; }
      .email-preview { padding: 16px; }
      .total-claims { margin-left: 0; flex-basis: 100%; }
    }

    @media print {
      body { background: #ffffff; padding: 0; font-size: 12px; }
      .container { max-width: 100%; }
      .no-print, .no-print-bar { display: none !important; }
      a { text-decoration: none; color: inherit; }
      .table-scroll { overflow: visible; }
      .table-scroll table { min-width: 0; }
      table { page-break-inside: auto; }
      thead { display: table-header-group; }
      tr { page-break-inside: avoid; break-inside: avoid; }
      .claim-card { page-break-inside: avoid; break-inside: avoid; }
      .stamp, .tag, th, .integrity-box, .statement-banner { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      @page { margin: 1.5cm; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="no-print-bar">
      <div>
        <strong>Printable Audit Report</strong> · Ready for print or PDF export
      </div>
      <div class="toolbar-actions">
        <button type="button" class="btn btn-primary" onclick="window.print()">Print Report</button>
        <a class="btn btn-secondary" href="/api/audit/${escHtml(encodeURIComponent(r.id))}?format=md">Download MD</a>
        <a class="btn btn-secondary" href="/api/audit/${escHtml(encodeURIComponent(r.id))}?format=json">Download JSON</a>
        <a class="btn btn-secondary" href="/api/audit/${escHtml(encodeURIComponent(r.id))}?format=html">Email HTML</a>
      </div>
    </div>

    <header>
      <div class="header-top">
        <div>
          <p class="brand-eyebrow">ClaimCheck · Temporal Authority Audit</p>
          <h1>Promotional Email Approval Record</h1>
          <p class="audit-id">Audit ID: <strong class="mono">${escHtml(r.id)}</strong> · Approved on ${escHtml(formatDate(r.approvedAt.slice(0, 10)))}</p>${clockNote ? `
          <p class="audit-id">${escHtml(clockNote)}</p>` : ""}
        </div>
        <div>
          <span class="tag ${r.summary.escalate > 0 ? "tag-escalate" : r.summary.clarify > 0 ? "tag-clarify" : "tag-pass"}">
            ${hasOverride ? "Approved with Override" : r.summary.escalate > 0 || r.summary.clarify > 0 ? "Approval with Flagged Claims" : "All Checks Passed"}
          </span>
        </div>
      </div>
      <div class="statement-banner">
        <strong>Authority Boundary:</strong> ${escHtml(r.statement)}
      </div>
    </header>

    <section aria-labelledby="sec-summary">
      <h2 id="sec-summary">1. Executive Decision Summary</h2>
      <div class="verdict-pills">
        <span class="stamp stamp-pass"><strong>${r.summary.pass}</strong> PASS</span>
        <span class="stamp stamp-clarify"><strong>${r.summary.clarify}</strong> CLARIFY</span>
        <span class="stamp stamp-escalate"><strong>${r.summary.escalate}</strong> ESCALATE</span>
        <span class="total-claims">
          Total Claims Checked: <strong>${r.claims.length}</strong>
        </span>
      </div>

      <div class="meta-grid">
        <div class="meta-item">
          <span class="meta-label">Brand & Hotel</span>
          <span class="meta-val">${escHtml(r.brandName)} — ${escHtml(r.propertyName)}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Region</span>
          <span class="meta-val">${escHtml(c.region)}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Send Date</span>
          <span class="meta-val">${escHtml(formatDate(c.sendDate))}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Valid Until</span>
          <span class="meta-val">${escHtml(validUntil ? formatDate(validUntil) : "Not date-bound")}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Booking Window</span>
          <span class="meta-val">${escHtml(formatWindow(c.bookingWindow))}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Stay Window</span>
          <span class="meta-val">${escHtml(formatWindow(c.stayWindow))}</span>
        </div>
${r.coverage ? `        <div class="meta-item">
          <span class="meta-label">Sentence Coverage</span>
          <span class="meta-val">${escHtml(coverageLine(r.coverage))}</span>
        </div>
` : ""}        <div class="meta-item">
          <span class="meta-label">Audience & Intent</span>
          <span class="meta-val">${escHtml(c.audience || "—")} / ${escHtml(c.offerIntent || "—")}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Approved By</span>
          <span class="meta-val">${escHtml(reviewerLabel)}</span>
        </div>
        ${r.overrideCosignedBy ? `
        <div class="meta-item">
          <span class="meta-label">Co-signed By</span>
          <span class="meta-val">${escHtml(r.overrideCosignedBy.label)}</span>
        </div>` : ""}
        ${r.submissionId ? `<div class="meta-item"><span class="meta-label">Franchise Submission</span><span class="meta-val">${escHtml(r.submissionId)}</span></div>` : ""}
        <div class="meta-item">
          <span class="meta-label">Verification Mode & Time</span>
          <span class="meta-val">${escHtml(r.mode === "mock" ? "Sample-data mode" : "LLM mode")} · ${r.reviewDurationMs != null ? `${Math.round(r.reviewDurationMs / 1000)}s` : "—"}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Authority Data Version</span>
          <span class="meta-val">${escHtml(r.dataVersion)}</span>
        </div>
      </div>

      <div class="override-box ${hasOverride ? "" : "no-override"}">
        <p class="override-title">
          ${hasOverride ? "⚠ Reviewer Override Recorded" : "No Override Recorded"}
        </p>
        <p class="override-text">
          ${hasOverride ? `Justification: “${escHtml(r.overrideJustification)}” — recorded by ${escHtml(reviewerLabel)}` : "The reviewer did not record an override for this decision."}
        </p>
        ${r.overrideCosignedBy ? `
        <p class="override-text" style="margin-top: 6px;">
          Co-signed by: <strong>${escHtml(r.overrideCosignedBy.label)}</strong>${r.overrideCosignNote ? ` — “${escHtml(r.overrideCosignNote)}”` : ""}
        </p>` : ""}
      </div>
    </section>

    <section aria-labelledby="sec-email">
      <h2 id="sec-email">2. Approved Email Content</h2>
      <div class="email-preview">
        <div class="email-meta">
          <p><strong>Subject:</strong> ${escHtml(r.draft.subject)}</p>
          <p><strong>Preheader:</strong> ${escHtml(r.draft.preheader)}</p>
        </div>
        <div>
          ${paragraphs}
        </div>
      </div>
    </section>

    <section aria-labelledby="sec-claims">
      <h2 id="sec-claims">3. Claims Verification Register</h2>
      <div class="table-scroll" tabindex="0" role="region" aria-label="Claims verification register table">
      <table>
        <thead>
          <tr>
            <th style="width: 30px;">#</th>
            <th>Claim Text</th>
            <th>Type</th>
            <th>Verdict</th>
            <th>Reason</th>
            <th>Authoritative Sources</th>
            <th>Routed Owner</th>
          </tr>
        </thead>
        <tbody>
          ${r.claims.map((x, i) => {
            const verdictCls = x.result === "PASS" ? "stamp-pass" : x.result === "CLARIFY" ? "stamp-clarify" : "stamp-escalate";
            const sourcesList = x.sources.length
              ? x.sources.map((s) => `${escHtml(s.title)} (${escHtml(s.id)} v${escHtml(s.version)})`).join("<br>")
              : '<span class="muted">No matching source</span>';
            return `
              <tr>
                <td>${i + 1}</td>
                <td><strong>“${escHtml(x.text)}”</strong></td>
                <td>${escHtml(CLAIM_TYPE_LABEL[x.claimType] ?? x.claimType)}</td>
                <td><span class="stamp stamp-sm ${verdictCls}">${escHtml(x.result)}</span></td>
                <td>${escHtml(REASON_LABEL[x.reasonCode] ?? x.reasonCode)}</td>
                <td>${sourcesList}</td>
                <td>${escHtml(x.owner.role)}</td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
      </div>
    </section>

    ${r.emailChecks?.length ? `
    <section aria-labelledby="sec-email-checks">
      <h2 id="sec-email-checks">4. Email-Level Compliance Checks</h2>
      <div class="table-scroll" tabindex="0" role="region" aria-label="Email-level compliance checks table">
      <table>
        <thead>
          <tr>
            <th>Status</th>
            <th>Check</th>
            <th>Basis</th>
            <th>Citing Sources</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          ${r.emailChecks.map((k) => `
            <tr>
              <td>
                <span class="stamp stamp-sm ${k.status === "pass" ? "stamp-pass" : "stamp-escalate"}">
                  ${k.status === "pass" ? "✓ PASS" : "✕ FAIL"}
                </span>
              </td>
              <td><strong>${escHtml(k.label)}</strong></td>
              <td>${escHtml(k.basis === "legal" ? "Legal Rule" : "Brand Standard")}</td>
              <td>${escHtml(k.sourceIds.join(", ") || "—")}</td>
              <td>${escHtml(k.detail)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
      </div>
    </section>
    ` : ""}

    <section aria-labelledby="sec-details">
      <h2 id="sec-details">5. Detailed Evidence & Checks</h2>
      ${r.claims.map((x, i) => {
        const verdictCls = x.result === "PASS" ? "stamp-pass" : x.result === "CLARIFY" ? "stamp-clarify" : "stamp-escalate";
        return `
          <div class="claim-card">
            <div class="claim-header">
              <span class="claim-title">
                ${i + 1}. “${escHtml(x.text)}”
              </span>
              <span class="stamp stamp-sm ${verdictCls}">${escHtml(x.result)}</span>
            </div>
            <p class="claim-expl">
              ${escHtml(x.explanation)}
            </p>
            ${x.link ? `
              <p class="claim-expl"><strong>${escHtml(linkLabel(x.link))}</strong> (keys ${escHtml(x.link.keys.join(", "))}): ${x.link.outcome === "closest_record" ? "rules could not confirm the proposed record, so the result stays with a person." : "the match in meaning was judged by the model; status, scope, dates and figures were checked by rules."}</p>
            ` : ""}
            ${x.sources.length ? `
              <div class="claim-list">
                <strong>Sources:</strong>
                <ul>
                  ${x.sources.map((s) => `
                    <li>
                      <strong>${escHtml(s.title)}</strong> (<code>${escHtml(s.id)}</code> v${escHtml(s.version)}, ${escHtml(s.status)}) — ${escHtml(s.provenance)}
                      <br><span class="muted">Source windows at approval: ${escHtml([
                        s.publishWindow && `publication ${formatWindow(s.publishWindow)}`,
                        s.bookingWindow && `booking ${formatWindow(s.bookingWindow)}`,
                        s.stayWindow && `stay ${formatWindow(s.stayWindow)}`,
                      ].filter(Boolean).join(" · ") || "none recorded")}</span>
                    </li>
                  `).join("")}
                </ul>
              </div>
            ` : ""}
            ${x.checks.length ? `
              <div class="claim-list">
                <strong>Checks:</strong>
                <ul>
                  ${x.checks.map((k) => `
                    <li>
                      ${k.status === "pass" ? "✓" : k.status === "fail" ? "✕" : "–"} <strong>${escHtml(k.label)}</strong>: ${escHtml(k.detail)}
                    </li>
                  `).join("")}
                </ul>
              </div>
            ` : ""}
            ${x.nextStep ? `
              <p class="next-step">
                <strong>Next Step:</strong> ${escHtml(x.nextStep)}
              </p>
            ` : ""}
          </div>
        `;
      }).join("")}
    </section>

    <section aria-labelledby="sec-integrity">
      <h2 id="sec-integrity">6. Integrity & Tamper Evidence</h2>
      <div class="integrity-box">
        <div><strong>Approved Text SHA-256:</strong> ${r.textHash ? `<code>${escHtml(r.textHash)}</code>` : "Not recorded"}</div>
        ${r.checkedAt ? `<div><strong>Checked Timestamp:</strong> ${escHtml(r.checkedAt)}</div>` : ""}
        ${r.sendWindow ? `<div><strong>Send Window:</strong> ${escHtml(sendWindowLine(r.sendWindow))}</div>` : ""}
        <div><strong>Valid Until:</strong> ${escHtml(validUntil ? formatDate(validUntil) : "Not date-bound")}</div>
        ${r.recordHash ? `<div><strong>Record Hash (SHA-256):</strong> <code>${escHtml(r.recordHash)}</code></div>` : ""}
        ${r.prevHash ? `<div><strong>Previous Record Hash:</strong> <code>${escHtml(r.prevHash)}</code></div>` : ""}
        <div class="integrity-note">
          This report shows the approval snapshot. The approved-text hash binds the decision to the exact email content; source changes may affect sendability and require a pre-send recheck.
        </div>
      </div>
    </section>
  </div>
</body>
</html>`;
}
