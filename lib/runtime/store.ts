import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { staticRegistry, type Registry } from "@/lib/domain/registry";
import type { Source } from "@/lib/domain/schemas";
import { withoutPending } from "@/data/sources";
import { emptyState, RuntimeState, type ActivityEvent } from "./types";
import { demoNow, rearmClock } from "./clock";
import { runtimeDir } from "./paths";

/** Local JSON persistence for demo state. Single-process demo app: read-modify-write is serialized per call. */

const DIR = () => runtimeDir();
const FILE = () => path.join(DIR(), "state.json");
const PREV_FILE = () => path.join(DIR(), "state.prev.json");
const RECOVERED_FILE = () => path.join(DIR(), "recovered.json");

export interface RecoveryRecord {
  at: string;
  file: string;
  error: string;
}

export function readRecoveryRecord(): RecoveryRecord | null {
  try {
    if (existsSync(RECOVERED_FILE())) {
      return JSON.parse(readFileSync(RECOVERED_FILE(), "utf8"));
    }
  } catch {
    return null;
  }
  return null;
}

function handleCorruptState(filePath: string, errorMessage: string) {
  mkdirSync(DIR(), { recursive: true });
  const timestamp = Date.now();
  const corruptFile = path.join(DIR(), `state.corrupt-${timestamp}.json`);
  try {
    renameSync(filePath, corruptFile);
  } catch {
    // If rename fails, do not throw
  }
  const record: RecoveryRecord = {
    at: new Date().toISOString(),
    file: corruptFile,
    error: errorMessage,
  };
  try {
    writeFileSync(RECOVERED_FILE(), JSON.stringify(record, null, 2));
  } catch {
    // ignore write error
  }
}

export function readState(): RuntimeState {
  if (!existsSync(FILE())) {
    return emptyState();
  }
  let raw: string;
  try {
    raw = readFileSync(FILE(), "utf8");
  } catch (err) {
    // A failed read (permissions, a busy file) is not corruption: leave the file in place rather than moving good state
    // aside. Only unparseable or invalid content is recovered below.
    console.error("ClaimCheck: could not read runtime state; using an empty state for this request.", err instanceof Error ? err.message : err);
    return emptyState();
  }

  try {
    const json = JSON.parse(raw);
    const parsed = RuntimeState.safeParse(json);
    if (parsed.success) {
      return parsed.data;
    }
    handleCorruptState(FILE(), parsed.error.message);
    return emptyState();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    handleCorruptState(FILE(), msg);
    return emptyState();
  }
}

function writeState(state: RuntimeState) {
  mkdirSync(DIR(), { recursive: true });
  if (existsSync(FILE())) {
    try {
      copyFileSync(FILE(), PREV_FILE());
    } catch {
      // ignore copy failure
    }
  }
  const tmp = `${FILE()}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, FILE());
}

let queue: Promise<unknown> = Promise.resolve();

/** Apply a mutation to the runtime state (serialized so concurrent server actions don't clobber each other). */
export function updateState<T>(fn: (state: RuntimeState) => T): Promise<T> {
  const run = queue.then(() => {
    const state = readState();
    const result = fn(state);
    writeState(state);
    return result;
  });
  queue = run.catch(() => undefined);
  return run;
}

/** Log an event on the demo clock (sample-data clock + simulated offset), so the log lines up with ticket SLAs. */
export function logActivity(state: RuntimeState, type: string, message: string) {
  const ev: ActivityEvent = { at: new Date(demoNow(state)).toISOString(), type, message };
  state.activity.unshift(ev);
  state.activity = state.activity.slice(0, 200);
}

export function resetState() {
  rmSync(DIR(), { recursive: true, force: true });
  rearmClock();
}

/** Static sources with runtime overrides applied (status/windows edited in the demo). */
export function applyOverrides(sources: Source[], state: RuntimeState): Source[] {
  return sources.map((s) => {
    const o = state.overrides[s.id];
    if (!o) return s;
    const status = o.status ?? s.status;
    return {
      ...s,
      // A draft record is titled "… (pending)". Once its owner approves it, a claim that passes against it, the ticket
      // and the registry must not go on calling it pending.
      title: s.status === "draft" && status !== "draft" ? withoutPending(s.title) : s.title,
      status,
      publishWindow: o.publishWindow ?? s.publishWindow,
      bookingWindow: o.bookingWindow ?? s.bookingWindow,
      stayWindow: o.stayWindow ?? s.stayWindow,
      lastVerified: o.lastVerified ?? s.lastVerified,
    } as Source;
  });
}

export function effectiveRegistry(state: RuntimeState = readState()): Registry {
  return { ...staticRegistry, sources: applyOverrides(staticRegistry.sources, state) };
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
