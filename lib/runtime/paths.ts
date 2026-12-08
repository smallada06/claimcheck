import path from "node:path";

/**
 * Where ClaimCheck keeps local, gitignored state. Resolved at call time so a test (or a second app instance) can point
 * it at another folder through the environment:
 * - CLAIMCHECK_RUNTIME_DIR: demo state (state.json, audit-key, eval-latest.json). Default <cwd>/.runtime.
 */

function fromEnv(name: string): string | null {
  const value = process.env[name];
  return value && value.trim().length > 0 ? path.resolve(value) : null;
}

export function runtimeDir(): string {
  return fromEnv("CLAIMCHECK_RUNTIME_DIR") ?? path.join(process.cwd(), ".runtime");
}
