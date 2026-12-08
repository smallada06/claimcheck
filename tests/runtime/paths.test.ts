import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runtimeDir } from "@/lib/runtime/paths";
import { logActivity, readState, resetState, updateState } from "@/lib/runtime/store";

/** Existence and mtime of the checkout's own state folder, to prove tests leave it alone. */
function snapshotCheckout() {
  const entries = [".runtime", ".runtime/state.json", ".runtime/audit-key"].map((rel) => {
    const p = path.join(process.cwd(), rel);
    return [rel, existsSync(p) ? statSync(p).mtimeMs : null] as const;
  });
  return Object.fromEntries(entries);
}

afterEach(() => vi.unstubAllEnvs());

describe("runtime folder", () => {
  it("honors CLAIMCHECK_RUNTIME_DIR, resolved at call time", () => {
    vi.stubEnv("CLAIMCHECK_RUNTIME_DIR", "some/relative-rt");
    expect(runtimeDir()).toBe(path.resolve("some/relative-rt"));
    vi.stubEnv("CLAIMCHECK_RUNTIME_DIR", "/abs/rt");
    expect(runtimeDir()).toBe(path.resolve("/abs/rt"));
  });

  it("falls back to <cwd>/.runtime when the variable is unset or empty", () => {
    vi.stubEnv("CLAIMCHECK_RUNTIME_DIR", "");
    expect(runtimeDir()).toBe(path.join(process.cwd(), ".runtime"));
    vi.stubEnv("CLAIMCHECK_RUNTIME_DIR", "  ");
    expect(runtimeDir()).toBe(path.join(process.cwd(), ".runtime"));
    vi.stubEnv("CLAIMCHECK_RUNTIME_DIR", undefined);
    expect(runtimeDir()).toBe(path.join(process.cwd(), ".runtime"));
  });

  it("the test setup gives this file a temporary folder outside the checkout", () => {
    const dir = runtimeDir();
    expect(dir.startsWith(path.resolve(tmpdir()) + path.sep)).toBe(true);
    expect(dir.startsWith(process.cwd() + path.sep)).toBe(false);
  });

  it("state-mutating actions write to the configured folder and leave the checkout's .runtime untouched", async () => {
    const before = snapshotCheckout();

    resetState();
    await updateState((state) => logActivity(state, "test", "isolation probe"));

    expect(readState().activity[0]?.message).toBe("isolation probe");
    expect(JSON.parse(readFileSync(path.join(runtimeDir(), "state.json"), "utf8")).activity[0].message).toBe("isolation probe");

    resetState();
    expect(existsSync(runtimeDir())).toBe(false);

    expect(snapshotCheckout()).toEqual(before);
  });

  it("loads a state file written before the human-study fields were removed, dropping those fields", async () => {
    resetState();
    await updateState((state) => logActivity(state, "test", "before"));
    const file = path.join(runtimeDir(), "state.json");
    const old = JSON.parse(readFileSync(file, "utf8"));
    const legacy = {
      ...old,
      sessions: [{ id: "AUD-1", startedAt: "2026-11-10T15:00:00.000Z", endedAt: "2026-11-10T15:04:00.000Z", durationMs: 240000, brandId: "w-hotels", claims: 3, overridden: false }],
      ratings: [{ id: "RAT-1", at: "2026-11-10T15:05:00.000Z", score: 5, comment: "" }],
      blindTests: [],
    };
    writeFileSync(file, JSON.stringify(legacy));
    const state = readState();
    expect(state.activity[0]?.message).toBe("before");
    expect(state).not.toHaveProperty("sessions");
    expect(state).not.toHaveProperty("ratings");
    expect(state).not.toHaveProperty("blindTests");
    // Read as valid, so the file stays where it is (an invalid one would be moved aside).
    expect(existsSync(file)).toBe(true);
    resetState();
  });
});
