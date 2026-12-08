import { guardApi } from "@/lib/api/http";
import { currentPersona } from "@/lib/auth/session";
import { navCounts } from "@/lib/review/nav-counts";
import { effectiveRegistry, readState } from "@/lib/runtime/store";

export const dynamic = "force-dynamic";

/** The masthead's live workflow counts for the current persona (lib/review/nav-counts.ts). Read-only. */
export async function GET(req: Request) {
  const guard = guardApi(req, { auth: true });
  if (!guard.ok) return guard.response;
  const state = readState();
  const counts = navCounts(state, effectiveRegistry(state), await currentPersona());
  return guard.wrap(Response.json(counts, { headers: { "Cache-Control": "no-store" } }));
}
