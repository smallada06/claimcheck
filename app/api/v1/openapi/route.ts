import { scenarios } from "@/data/scenarios";
import { openApiDocument } from "@/lib/api/openapi";

/** GET /api/v1/openapi — the OpenAPI 3.1 document for the v1 API (generated from the request/response schemas). */
export function GET() {
  const example = scenarios.find((s) => s.id === "w-black-friday-early") ?? scenarios[0];
  return Response.json(openApiDocument({ campaign: example.campaign, draft: example.draft }));
}
