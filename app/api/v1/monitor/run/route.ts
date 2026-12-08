import { apiOk, guardApi } from "@/lib/api/http";
import { updateState } from "@/lib/runtime/store";
import { recordMonitoringRun } from "@/lib/review/monitor";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/monitor/run — run scheduled monitoring on approved emails.
 * Guarded with API authentication and rate limiting like the other v1 routes.
 * Returns the run summary and any new alerts raised.
 */
export async function POST(req: Request) {
  const guard = guardApi(req, { auth: true, rateLimit: true });
  if (!guard.ok) return guard.response;

  const summary = await updateState((state) => {
    const res = recordMonitoringRun(state, "API triggered");
    return {
      ok: true,
      run: res.run,
      emailsChecked: res.emailsChecked,
      newAlerts: res.newAlerts.length,
      alerts: res.newAlerts,
    };
  });

  return guard.wrap(apiOk(summary));
}
