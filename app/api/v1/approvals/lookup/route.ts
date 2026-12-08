import { ApprovalLookupRequest, approvalStatus, intentFromLookup } from "@/lib/api/v1";
import { apiError, apiOk, guardApi, MAX_BODY_BYTES, readJson } from "@/lib/api/http";
import { canonicalizeHtmlEmail } from "@/lib/extract/html";
import { textHash } from "@/lib/review/hash";
import { effectiveRegistry, readState } from "@/lib/runtime/store";
import { demoToday } from "@/lib/runtime/clock";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/approvals/lookup — pre-send check by draft content (see approvalStatus in lib/api/v1.ts).
 * Accepts draft (plain text or HTML) plus send intent (sendDate, propertyId, segment, minTier) and answers
 * exactly like GET /api/v1/approvals/{textSha256}.
 */
export async function POST(req: Request) {
  const guard = guardApi(req, { auth: true, rateLimit: true, maxBodyBytes: MAX_BODY_BYTES });
  if (!guard.ok) return guard.response;
  const body = await readJson(req, ApprovalLookupRequest, { maxBodyBytes: MAX_BODY_BYTES });
  if ("response" in body) return guard.wrap(body.response);

  const intent = intentFromLookup(body.data);
  const canonical = "html" in body.data.draft ? canonicalizeHtmlEmail(body.data.draft) : body.data.draft;
  const hash = textHash(canonical);

  const state = readState();
  const status = approvalStatus(
    hash,
    state.audits,
    effectiveRegistry(state),
    intent,
    demoToday(state)
  );

  return status
    ? guard.wrap(apiOk(status))
    : guard.wrap(
        apiError(
          {
            error: "not_found",
            message: "No approval on record for this exact text. Check and approve it in ClaimCheck first.",
          },
          404
        )
      );
}
