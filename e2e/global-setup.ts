import { rmSync } from "node:fs";
import { e2eRuntimeDir } from "./paths";

/** Start every run from an empty, isolated state folder (see e2e/paths.ts). */
export default function globalSetup() {
  rmSync(e2eRuntimeDir, { recursive: true, force: true });
}
