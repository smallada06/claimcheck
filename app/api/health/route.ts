import pkg from "@/package.json";
import { staticRegistry } from "@/lib/domain/registry";
import { llmConfigured } from "@/lib/llm/config";
import { healthChecks, type HealthResponse } from "@/lib/runtime/health";
import { readRecoveryRecord, readState } from "@/lib/runtime/store";
import { clockInfo, demoToday } from "@/lib/runtime/clock";

export const dynamic = "force-dynamic";

/** Liveness and readiness for a load balancer or uptime check. Never calls a model; never writes state. */
export async function GET(): Promise<Response> {
  const registryValid = healthChecks.validateRegistry();
  const runtimeWritable = await healthChecks.isProjectWritable();
  const recovery = readRecoveryRecord();
  const healthy = registryValid && runtimeWritable;
  const data: HealthResponse = {
    status: healthy ? "ok" : "degraded",
    version: pkg.version,
    mode: llmConfigured() ? "llm" : "mock",
    registry: { sources: staticRegistry.sources.length, valid: registryValid },
    runtime: {
      writable: runtimeWritable,
      ...(recovery ? { recoveredFrom: recovery } : {}),
    },
    time: new Date().toISOString(),
    clock: { mode: clockInfo().mode, today: demoToday(readState()) },
  };
  return Response.json(data, { status: healthy ? 200 : 503, headers: { "cache-control": "no-store" } });
}
