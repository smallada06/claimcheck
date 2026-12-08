import { guardApi } from "@/lib/api/http";
import { smePackCsv, smePackMarkdown } from "@/lib/sme/pack";
import { demoToday } from "@/lib/runtime/clock";
import { readState } from "@/lib/runtime/store";

export const dynamic = "force-dynamic";

/** SME briefing pack download: ?format=md (default) | csv */
export async function GET(req: Request) {
  const guard = guardApi(req, { auth: true });
  if (!guard.ok) return guard.response;
  const format = new URL(req.url).searchParams.get("format") ?? "md";
  const today = demoToday(readState());
  if (format === "csv") {
    return new Response(smePackCsv(), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="claimcheck-sme-inventory-${today}.csv"` },
    });
  }
  return new Response(smePackMarkdown(today), {
    headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; filename="claimcheck-sme-briefing-pack-${today}.md"` },
  });
}
