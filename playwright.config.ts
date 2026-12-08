import { defineConfig, devices } from "@playwright/test";
import { e2ePort as port, e2eRuntimeDir } from "./e2e/paths";

// The app under test and the specs (which reset state between tests) share an isolated folder, never /.runtime.
process.env.CLAIMCHECK_RUNTIME_DIR = e2eRuntimeDir;
const baseURL = `http://localhost:${port}`;

/**
 * Smoke test of the main demo flow. Run with `npm run test:e2e` (builds first). Timeouts allow for LLM mode, where a
 * check takes several seconds and the first call after idle also loads the local model.
 */
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  timeout: 180_000,
  expect: { timeout: 45_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } }],
  webServer: {
    command: `npx next start -p ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    env: { CLAIMCHECK_RUNTIME_DIR: e2eRuntimeDir },
    timeout: 60_000,
  },
});
