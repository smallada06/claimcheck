import { tmpdir } from "node:os";
import path from "node:path";

/**
 * The folder the e2e app instance keeps its state in, so Playwright never touches the checkout's /.runtime (demo state,
 * audit key). Deterministic per port, because playwright.config.ts is evaluated in the runner and again in each worker.
 * The specs wipe this folder between tests, so it is always this temporary one: a CLAIMCHECK_RUNTIME_DIR already set in
 * the shell is deliberately ignored.
 */
export const e2ePort = Number(process.env.CLAIMCHECK_E2E_PORT ?? 3210);
if (!Number.isInteger(e2ePort) || e2ePort < 1 || e2ePort > 65535) {
  throw new Error("CLAIMCHECK_E2E_PORT must be a valid TCP port");
}

const base = path.join(tmpdir(), `claimcheck-e2e-${e2ePort}`);

export const e2eRuntimeDir = path.join(base, "runtime");
