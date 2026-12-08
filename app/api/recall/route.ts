import { guardApi } from "@/lib/api/http";
import { effectiveRegistry, readState } from "@/lib/runtime/store";
import { demoNow } from "@/lib/runtime/sla";
import { recallCsv } from "@/lib/review/recall";

export const dynamic = "force-dynamic";

/** Download a review list; ClaimCheck never sends messages to guests. */
export function GET(req: Request) {
  const guard = guardApi(req, { auth: true });
  if (!guard.ok) return guard.response;
  const state = readState();
  const today = new Date(demoNow(state)).toISOString().slice(0, 10);
  return new Response(recallCsv(state.audits, effectiveRegistry(state), today), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="claimcheck-recall-${today}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
