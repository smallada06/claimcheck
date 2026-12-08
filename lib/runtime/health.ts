import { existsSync } from "node:fs";
import { access, constants } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { staticRegistry } from "@/lib/domain/registry";
import { Brand, CampaignParticipation, Feature, Owner, Property, Source } from "@/lib/domain/schemas";
import { runtimeDir } from "./paths";

/** Liveness/readiness facts for GET /api/health. Kept out of the route file, which may only export handlers. */
export interface HealthResponse {
  status: "ok" | "degraded";
  version: string;
  mode: "mock" | "llm";
  registry: { sources: number; valid: boolean };
  runtime: {
    writable: boolean;
    recoveredFrom?: { at: string; file: string; error: string } | null;
  };
  time: string;
  /** The sample-data clock (see lib/runtime/clock.ts): "sample" when anchored, "real" on the real calendar. */
  clock: { mode: "sample" | "real"; today: string };
}

/** The static registry still validates against the domain schemas (a bad data edit makes the app degraded). */
function validateRegistry(): boolean {
  try {
    return (
      z.array(Source).safeParse(staticRegistry.sources).success &&
      z.array(Brand).safeParse(staticRegistry.brands).success &&
      z.array(Property).safeParse(staticRegistry.properties).success &&
      z.array(Owner).safeParse(staticRegistry.owners).success &&
      z.array(Feature).safeParse(staticRegistry.features).success &&
      z.array(CampaignParticipation).safeParse(staticRegistry.participation).success
    );
  } catch {
    return false;
  }
}

/**
 * Runtime state lives in runtimeDir() (/.runtime unless CLAIMCHECK_RUNTIME_DIR is set). Checks the folder if it exists,
 * else the nearest existing parent it would be created in, without writing the state file.
 */
async function isProjectWritable(): Promise<boolean> {
  let target = runtimeDir();
  while (!existsSync(target) && path.dirname(target) !== target) target = path.dirname(target);
  try {
    await access(target, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** Indirection so tests can simulate a degraded registry or a read-only disk. */
export const healthChecks = { validateRegistry, isProjectWritable };
