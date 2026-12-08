import { SAMPLE_DATA_AS_OF } from "@/data/config";
import { formatDate } from "@/lib/dates";
import type { RuntimeState } from "./types";

/**
 * One clock for everything stored in runtime state or compared with sample-data dates.
 *
 * The sample registry and scenarios carry fixed dates, so by default the clock is anchored: it starts at
 * START_HOUR_UTC on SAMPLE_DATA_AS_OF (or CLAIMCHECK_DEMO_DATE) when the app first reads it, or when the demo is reset,
 * and then runs on in real time. CLAIMCHECK_DEMO_DATE=real uses the real calendar. The simulated offset ("move the
 * clock forward") is added on top. Pure apart from reading the environment and Date.now().
 *
 * The start is a fixed time of day, not the real one, so a demo reads the same in the morning and in the evening: the
 * date shown in local time and the UTC date the code compares with stay the same day for hours after a start or reset
 * (15:00 UTC is 10 AM US Eastern, 7 AM Pacific, 4 PM Central European), and tickets open on a weekday.
 */
const START_HOUR_UTC = 15;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

interface ClockGlobal {
  /** The real instant at which the clock was first read or last re-armed. */
  epochMs?: number;
  warned?: string;
}

// On globalThis, not module scope: Next.js bundles route handlers, server components and server actions separately, and
// module-level state would differ between them.
const KEY = Symbol.for("claimcheck.clock");
function store(): ClockGlobal {
  const g = globalThis as unknown as Record<symbol, ClockGlobal | undefined>;
  return (g[KEY] ??= {});
}

function validDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s;
}

/** The date the clock starts on, or null for the real calendar. */
export function clockAnchor(): string | null {
  const raw = (process.env.CLAIMCHECK_DEMO_DATE ?? "").trim();
  if (!raw) return SAMPLE_DATA_AS_OF;
  if (raw.toLowerCase() === "real") return null;
  if (validDate(raw)) return raw;
  const s = store();
  if (s.warned !== raw) {
    s.warned = raw;
    console.warn(`ClaimCheck: CLAIMCHECK_DEMO_DATE="${raw}" is not YYYY-MM-DD or "real"; using the sample-data date ${SAMPLE_DATA_AS_OF}.`);
  }
  return SAMPLE_DATA_AS_OF;
}

function epochMs(realNow = Date.now()): number {
  const s = store();
  if (s.epochMs === undefined) s.epochMs = realNow;
  return s.epochMs;
}

/** Re-arm the clock so it starts on the anchor date again now (called by Reset demo). */
export function rearmClock(realNow = Date.now()): void {
  store().epochMs = realNow;
}

/** Milliseconds added to real time by the anchor (0 on the real calendar). Constant between re-arms. */
export function clockBaseMs(): number {
  const anchor = clockAnchor();
  if (!anchor) return 0;
  const [y, m, d] = anchor.split("-").map(Number);
  return Date.UTC(y, m - 1, d, START_HOUR_UTC) - epochMs();
}

/** The demo's "now": real time + the anchor base + the simulated offset. */
export function demoNow(state: Pick<RuntimeState, "clockOffsetMs">, realNow = Date.now()): number {
  return realNow + clockBaseMs() + (state.clockOffsetMs ?? 0);
}

/** The demo clock's date, YYYY-MM-DD (UTC). */
export function demoToday(state: Pick<RuntimeState, "clockOffsetMs">): string {
  return demoIso(state).slice(0, 10);
}

/** The demo clock's time as an ISO timestamp. */
export function demoIso(state: Pick<RuntimeState, "clockOffsetMs">): string {
  return new Date(demoNow(state)).toISOString();
}

/** Total offset from the real clock (anchor base + simulated), for client components that tick on Date.now(). */
export function clientClockOffsetMs(state: Pick<RuntimeState, "clockOffsetMs">): number {
  return clockBaseMs() + (state.clockOffsetMs ?? 0);
}

export interface ClockInfo {
  mode: "sample" | "real";
  anchor: string | null;
}

export function clockInfo(): ClockInfo {
  const anchor = clockAnchor();
  return { mode: anchor ? "sample" : "real", anchor };
}

/** One line for exports and the inbox when the clock is anchored; null on the real calendar. */
export function sampleClockNote(): string | null {
  const anchor = clockAnchor();
  return anchor ? `Timestamps use ClaimCheck's sample-data clock, which starts on ${formatDate(anchor)} when the app starts or the demo is reset.` : null;
}
