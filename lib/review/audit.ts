import { formatDate, formatWindow } from "@/lib/dates";
import { plural } from "@/lib/format";
import { CLAIM_TYPE_LABEL, linkLabel, REASON_LABEL } from "@/lib/domain/labels";
import { getBrand, getOwner, getProperty, type Registry } from "@/lib/domain/registry";
import type { Campaign, Claim, EmailDraft, VerdictRecord } from "@/lib/domain/schemas";
import type { AuditRecord } from "@/lib/runtime/types";
import { auditValidUntil } from "@/lib/runtime/types";
import { DATA_VERSION } from "@/data/config";
import { demoNow, sampleClockNote } from "@/lib/runtime/clock";
import type { EmailCheck } from "@/lib/verify/email-checks";
import { coverageForCampaign } from "./coverage";

export const NEVER_SENDS = "ClaimCheck never sends email. This record documents a human approval decision; sending happens outside this tool.";

export function buildAuditRecord(input: {
  id: string;
  /** When the approval happened; defaults to the sample-data clock with no simulated offset. */
  approvedAt?: string;
  reviewer: string;
  approvedBy?: { personaId: string; label: string; kind: string };
  campaign: Campaign;
  draft: EmailDraft;
  claims: Claim[];
  verdicts: VerdictRecord[];
  emailChecks?: EmailCheck[];
  overrideJustification: string | null;
  reviewDurationMs: number | null;
  mode: "mock" | "llm";
  registry: Registry;
  textHash?: string;
  checkedAt?: string;
  sendWindow?: AuditRecord["sendWindow"];
  /** Source-linking answers the approved check used (LLM mode); stored so monitoring replays them. */
  links?: AuditRecord["links"];
  validUntil?: string | null;
  submissionId?: string;
  overrideCosignedBy?: { personaId: string; label: string };
  overrideCosignNote?: string;
}): AuditRecord {
  const { campaign, registry } = input;
  const summary = { pass: 0, clarify: 0, escalate: 0 };
  for (const v of input.verdicts) summary[v.result.toLowerCase() as "pass" | "clarify" | "escalate"] += 1;
  const { sentences, checked, notExamined } = coverageForCampaign(input.draft, input.claims, campaign, registry).totals;
  const validUntil =
    input.validUntil !== undefined
      ? input.validUntil
      : input.sendWindow?.window
        ? input.sendWindow.window.end
        : null;
  return {
    id: input.id,
    approvedAt: input.approvedAt ?? new Date(demoNow({ clockOffsetMs: 0 })).toISOString(),
    reviewer: input.reviewer,
    ...(input.approvedBy ? { approvedBy: input.approvedBy } : {}),
    ...(input.overrideCosignedBy ? { overrideCosignedBy: input.overrideCosignedBy } : {}),
    ...(input.overrideCosignNote ? { overrideCosignNote: input.overrideCosignNote } : {}),
    campaign,
    propertyName: getProperty(campaign.propertyId, registry).name,
    brandName: getBrand(campaign.brandId, registry).name,
    draft: input.draft,
    summary,
    overrideJustification: input.overrideJustification,
    reviewDurationMs: input.reviewDurationMs,
    mode: input.mode,
    dataVersion: DATA_VERSION,
    statement: NEVER_SENDS,
    ...(input.submissionId ? { submissionId: input.submissionId } : {}),
    ...(input.textHash ? { textHash: input.textHash } : {}),
    ...(input.checkedAt ? { checkedAt: input.checkedAt } : {}),
    ...(input.emailChecks ? { emailChecks: input.emailChecks.map(({ id, label, status, detail, basis, sourceIds }) => ({ id, label, status, detail, basis, sourceIds })) } : {}),
    coverage: { sentences, checked, notExamined },
    ...(input.sendWindow ? { sendWindow: input.sendWindow } : {}),
    validUntil,
    reviewedClaims: input.claims,
    ...(input.links?.length ? { links: input.links } : {}),
    claims: input.claims.map((c, i) => {
      const v = input.verdicts[i];
      const owner = getOwner(v.ownerId, registry);
      return {
        text: c.text,
        part: c.part,
        claimType: c.claimType,
        result: v.result,
        reasonCode: v.reasonCode,
        explanation: v.explanation,
        sources: v.matchedSourceIds.map((id) => {
          const s = registry.sources.find((x) => x.id === id)!;
          return {
            id,
            title: s.title,
            version: s.version,
            status: s.status,
            provenance: s.provenance.kind === "PUBLIC" ? `PUBLIC — ${s.provenance.citation} ${s.provenance.url}` : `SAMPLE — ${s.provenance.note}`,
            publishWindow: s.publishWindow,
            ...(s.bookingWindow ? { bookingWindow: s.bookingWindow } : {}),
            ...(s.stayWindow ? { stayWindow: s.stayWindow } : {}),
          };
        }),
        owner: { id: owner.id, role: owner.role },
        checks: v.checks.map((k) => ({ label: k.label, status: k.status, detail: k.detail })),
        ...(v.nextSteps ? { nextStep: v.nextSteps.action } : {}),
        ...(v.link ? { link: v.link } : {}),
      };
    }),
  };
}

/** "Nov 1 – Dec 15, 2026 (planned Nov 10, 2026)" — the send dates on which the approved text works. */
export function sendWindowLine(w: NonNullable<AuditRecord["sendWindow"]>): string {
  const persistent = w.persistent ? `; ${plural(w.persistent, "claim")} ${w.persistent === 1 ? "fails" : "fail"} on every date` : "";
  if (w.window) return `${formatWindow(w.window)} (planned ${formatDate(w.planned)}${persistent})`;
  if (w.nearest) return `not on the planned ${formatDate(w.planned)}; works ${formatWindow(w.nearest)}${persistent}`;
  return `no workable send date between ${formatWindow(w.range)}${persistent}`;
}

/** "6 of 8 sentences contained a checked claim · 2 not examined (no claim found); footer lines not counted". */
export function coverageLine(c: NonNullable<AuditRecord["coverage"]>): string {
  return `${c.checked} of ${c.sentences} sentences contained a checked claim · ${c.notExamined} not examined (no claim found); footer lines not counted`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const mdCell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function auditToMarkdown(r: AuditRecord): string {
  const c = r.campaign;
  const validUntil = auditValidUntil(r);
  const clockNote = sampleClockNote();
  const lines = [
    `# ClaimCheck audit record ${r.id}`,
    "",
    `> ${r.statement}`,
    "",
    `- **Approved:** ${r.approvedAt} by **${r.reviewer}**`,
    ...(clockNote ? [`- **Clock:** ${clockNote}`] : []),
    `- **Brand / property:** ${r.brandName} — ${r.propertyName} (${c.region})`,
    `- **Dates checked:** send ${formatDate(c.sendDate)} · booking ${formatWindow(c.bookingWindow)} · stay ${formatWindow(c.stayWindow)}`,
    `- **Audience / intent:** ${c.audience || "—"} / ${c.offerIntent || "—"}`,
    `- **Result:** ${r.summary.pass} pass · ${r.summary.clarify} clarify · ${r.summary.escalate} escalate`,
    ...(r.coverage ? [`- **Coverage:** ${coverageLine(r.coverage)}`] : []),
    ...(r.submissionId ? [`- **Franchise submission:** ${r.submissionId}`] : []),
    `- **Reviewer override:** ${r.overrideJustification ? `YES — "${r.overrideJustification}"` : "no"}`,
    ...(r.overrideCosignedBy ? [`- **Override co-signed by:** **${r.overrideCosignedBy.label}**${r.overrideCosignNote ? ` — "${r.overrideCosignNote}"` : ""}`] : []),
    `- **Review time:** ${r.reviewDurationMs != null ? `${Math.round(r.reviewDurationMs / 1000)} s` : "—"} · mode ${r.mode} · data ${r.dataVersion}`,
    `- **Approved text SHA-256:** ${r.textHash ?? "—"}${r.checkedAt ? ` (checked ${r.checkedAt})` : ""}`,
    ...(r.sendWindow ? [`- **Send window:** ${sendWindowLine(r.sendWindow)}`] : []),
    ...(validUntil ? [`- **Valid until:** ${formatDate(validUntil)}`] : []),
    ...(r.recordHash ? [`- **Audit chain:** record SHA-256 ${r.recordHash} · previous ${r.prevHash}`] : []),
    "",
    "## Email",
    "",
    `**Subject:** ${r.draft.subject}  `,
    `**Preheader:** ${r.draft.preheader}`,
    "",
    "```text",
    r.draft.body,
    "```",
    "",
    "## Claims",
    "",
    "| # | Claim | Type | Verdict | Reason | Source(s) | Owner |",
    "|---|---|---|---|---|---|---|",
    ...r.claims.map(
      (x, i) =>
        `| ${i + 1} | ${mdCell(x.text)} | ${CLAIM_TYPE_LABEL[x.claimType]} | **${x.result}** | ${REASON_LABEL[x.reasonCode]} | ${mdCell(
          x.sources.length ? x.sources.map((s) => `${s.id} ${s.version} (${s.status})`).join("; ") : "No source found",
        )} | ${x.owner.role} |`,
    ),
    "",
    ...(r.emailChecks?.length
      ? [
          "## Email-level checks",
          "",
          ...r.emailChecks.map((k) => `- ${k.status === "pass" ? "✓" : "✗"} ${k.label} (${k.basis === "legal" ? "legal rule" : "brand standard"}: ${k.sourceIds.join(", ") || "—"}): ${k.detail}`),
          "",
        ]
      : []),
    "## Details",
    "",
    ...r.claims.flatMap((x, i) => [
      `### ${i + 1}. "${x.text}" — ${x.result}`,
      "",
      x.explanation,
      "",
      ...(x.link ? [`- **${linkLabel(x.link)}** (keys ${x.link.keys.join(", ")}; figures ${x.link.guards === "passed" ? "all in the record" : "not all in the record"})`] : []),
      ...x.sources.map((s) => `- Source: **${s.title}** (${s.id} ${s.version}, ${s.status}) — ${s.provenance}`),
      ...x.checks.map((k) => `- ${k.status === "pass" ? "✓" : k.status === "fail" ? "✗" : "–"} ${k.label}: ${k.detail}`),
      ...(x.nextStep ? [`- **Next step:** ${x.nextStep}`] : []),
      "",
    ]),
  ];
  return lines.join("\n");
}

/** A plain, inline-styled HTML rendering of the approved email (text wordmark only — no logos). */
export function emailToHtml(r: Pick<AuditRecord, "draft" | "brandName" | "propertyName" | "id">): string {
  const paragraphs = r.draft.body
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 16px;line-height:1.55">${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(r.draft.subject)}</title>
</head>
<body style="margin:0;background:#f4f4f5;font-family:Helvetica,Arial,sans-serif;color:#111">
<span style="display:none">${esc(r.draft.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:8px">
<tr><td style="padding:28px 32px 8px;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#555">${esc(r.propertyName)}</td></tr>
<tr><td style="padding:0 32px 8px;font-size:22px;font-weight:bold">${esc(r.draft.subject)}</td></tr>
<tr><td style="padding:8px 32px 24px;font-size:15px">${paragraphs}</td></tr>
</table>
<p style="font-size:11px;color:#777">Approved in ClaimCheck (audit ${esc(r.id)}). Sample data — not Marriott data or systems. ClaimCheck never sends email.</p>
</td></tr></table>
</body>
</html>
`;
}
