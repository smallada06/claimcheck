import { guardApi } from "@/lib/api/http";
import { readState } from "@/lib/runtime/store";
import { auditToMarkdown, emailToHtml } from "@/lib/review/audit";
import { renderPrintableAudit } from "./print-report";

export const dynamic = "force-dynamic";

/** Download an approved email or its audit record: ?format=json | md | markdown | html | print */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = guardApi(req, { auth: true });
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  const audit = readState().audits.find((a) => a.id === id);
  if (!audit) return new Response("Audit record not found", { status: 404 });
  const format = new URL(req.url).searchParams.get("format") ?? "json";
  const attach = (name: string) => ({ "Content-Disposition": `attachment; filename="${name}"` });
  switch (format) {
    case "md":
    case "markdown":
      return new Response(auditToMarkdown(audit), { headers: { "Content-Type": "text/markdown; charset=utf-8", ...attach(`${id}-audit.md`) } });
    case "html":
      return new Response(emailToHtml(audit), { headers: { "Content-Type": "text/html; charset=utf-8", ...attach(`${id}-email.html`) } });
    case "print":
      return new Response(
        renderPrintableAudit(audit),
        { headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    default:
      return Response.json(audit, { headers: attach(`${id}-audit.json`) });
  }
}
