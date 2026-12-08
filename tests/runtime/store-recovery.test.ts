import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { readRecoveryRecord, readState, resetState, updateState } from "@/lib/runtime/store";
import { runtimeDir } from "@/lib/runtime/paths";
import { GET } from "@/app/api/health/route";
import type { HealthResponse } from "@/lib/runtime/health";

const DIR = runtimeDir();
const FILE = path.join(DIR, "state.json");
const PREV_FILE = path.join(DIR, "state.prev.json");
const RECOVERED_FILE = path.join(DIR, "recovered.json");

describe("runtime store recovery (R6.12 item 2)", () => {
  beforeEach(() => {
    resetState();
  });

  it("moves a malformed JSON file aside to state.corrupt-<timestamp>.json and starts from an empty state", async () => {
    await updateState((st) => {
      st.clockOffsetMs = 5000;
    });
    expect(existsSync(FILE)).toBe(true);

    // Corrupt the file with invalid JSON
    writeFileSync(FILE, "{ malformed json: not valid");

    const state = readState();
    expect(state.version).toBe(1);
    expect(state.clockOffsetMs).toBe(0);

    // Check corrupt file was moved
    const files = readdirSync(DIR);
    const corruptFile = files.find((f) => f.startsWith("state.corrupt-") && f.endsWith(".json"));
    expect(corruptFile).toBeDefined();

    const corruptContent = readFileSync(path.join(DIR, corruptFile!), "utf8");
    expect(corruptContent).toBe("{ malformed json: not valid");

    // Check recovered.json was written
    expect(existsSync(RECOVERED_FILE)).toBe(true);
    const rec = readRecoveryRecord();
    expect(rec).not.toBeNull();
    expect(rec?.file).toContain(corruptFile!);
    expect(rec?.error).toBeTruthy();
    expect(rec?.at).toBeTruthy();

    // Check /api/health reports runtime.recoveredFrom
    const healthRes = await GET();
    expect(healthRes.status).toBe(200);
    const healthData = (await healthRes.json()) as HealthResponse;
    expect(healthData.runtime.recoveredFrom).toBeDefined();
    expect(healthData.runtime.recoveredFrom?.file).toContain(corruptFile!);
  });

  it("moves a schema-invalid JSON file aside to state.corrupt-<timestamp>.json and records recovery", async () => {
    await updateState((st) => {
      st.clockOffsetMs = 1000;
    });

    // Valid JSON but invalid schema
    writeFileSync(FILE, JSON.stringify({ version: 999, invalidField: true }));

    const state = readState();
    expect(state.version).toBe(1);
    expect(state.clockOffsetMs).toBe(0);

    const files = readdirSync(DIR);
    const corruptFile = files.find((f) => f.startsWith("state.corrupt-") && f.endsWith(".json"));
    expect(corruptFile).toBeDefined();

    const rec = readRecoveryRecord();
    expect(rec).not.toBeNull();
    expect(rec?.file).toContain(corruptFile!);
  });

  it("every write copies the current state to state.prev.json", async () => {
    await updateState((st) => {
      st.clockOffsetMs = 1111;
    });
    // First write created FILE; PREV_FILE does not exist yet since there was no existing file before write
    expect(existsSync(FILE)).toBe(true);

    // Second write copies the existing state.json (clockOffsetMs: 1111) to state.prev.json
    await updateState((st) => {
      st.clockOffsetMs = 2222;
    });
    expect(existsSync(PREV_FILE)).toBe(true);

    const prevJson = JSON.parse(readFileSync(PREV_FILE, "utf8"));
    expect(prevJson.clockOffsetMs).toBe(1111);

    const currentJson = JSON.parse(readFileSync(FILE, "utf8"));
    expect(currentJson.clockOffsetMs).toBe(2222);

    // Third write updates state.prev.json with 2222
    await updateState((st) => {
      st.clockOffsetMs = 3333;
    });
    const prevJson2 = JSON.parse(readFileSync(PREV_FILE, "utf8"));
    expect(prevJson2.clockOffsetMs).toBe(2222);
  });
});
