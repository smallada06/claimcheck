import { guardApi } from "@/lib/api/http";
import { loadHostedEval, loadLatestEval, stripBlind } from "@/lib/eval/load";
import { evalToCsv } from "@/lib/eval/csv";

export const dynamic = "force-dynamic";

/** Export the latest evaluation: ?format=csv | json */
export async function GET(req: Request) {
  const guard = guardApi(req, { auth: true });
  if (!guard.ok) return guard.response;
  const mode = new URL(req.url).searchParams.get("mode");
  const hosted = mode === "hosted" ? loadHostedEval() : null;
  const latest = hosted ? { file: hosted } : mode === "hosted" ? null : loadLatestEval();
  if (!latest) return new Response("No evaluation has been run yet. Run `npm run eval`.", { status: 404 });
  const format = new URL(req.url).searchParams.get("format") ?? "json";
  const stamp = latest.file.generatedAt.slice(0, 19).replace(/[:T]/g, "-");
  // The blind set leaves the server as totals only (B11), in both formats and both modes.
  const file = stripBlind(latest.file);
  if (format === "csv") {
    return new Response(evalToCsv(file), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="claimcheck-eval-${stamp}.csv"` },
    });
  }
  return Response.json(file, { headers: { "Content-Disposition": `attachment; filename="claimcheck-eval-${stamp}.json"` } });
}
