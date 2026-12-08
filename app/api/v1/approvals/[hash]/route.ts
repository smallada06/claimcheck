import { approvalStatus, sendIntentFromQuery } from "@/lib/api/v1";
import { apiError, apiOk, guardApi } from "@/lib/api/http";
import { effectiveRegistry, readState } from "@/lib/runtime/store";
import { demoToday } from "@/lib/runtime/clock";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/approvals/{textSha256}?sendDate=YYYY-MM-DD&propertyId=…&segment=…[&minTier=…] — the pre-send check (see
 * approvalStatus in lib/api/v1.ts). The send date, hotel and recipient segment are required: an approval holds only for
 * the campaign it was checked against.
 */
export async function GET(req: Request, { params }: { params: Promise<{ hash: string }> }) {
  const guard = guardApi(req, { auth: true, rateLimit: true });
  if (!guard.ok) return guard.response;
  const { hash } = await params;
  if (!/^[0-9a-f]{64}$/.test(hash)) return guard.wrap(apiError({ error: "invalid_request", message: "textSha256 must be 64 lower-case hex characters." }, 400));
  const intent = sendIntentFromQuery(new URL(req.url).searchParams);
  if ("error" in intent) return guard.wrap(apiError(intent.error, 400));
  const state = readState();
  const status = approvalStatus(hash, state.audits, effectiveRegistry(state), intent.data, demoToday(state));
  return status ? guard.wrap(apiOk(status)) : guard.wrap(apiError({ error: "not_found", message: "No approval on record for this exact text. Check and approve it in ClaimCheck first." }, 404));
}
