import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_DATA_AS_OF } from "@/data/config";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { checkEmail } from "@/lib/pipeline";
import { approvalStatus } from "@/lib/api/v1";
import { buildAuditRecord } from "@/lib/review/audit";
import { GENESIS, sealAudit } from "@/lib/review/chain";
import { textHash } from "@/lib/review/hash";
import { freshnessReport } from "@/lib/sme/freshness";
import { clientClockOffsetMs, clockAnchor, clockBaseMs, clockInfo, demoIso, demoNow, demoToday, rearmClock, sampleClockNote } from "@/lib/runtime/clock";
import { emptyState, type RuntimeState } from "@/lib/runtime/types";
import { sendIntent } from "../helpers";

// The approvals route reads runtime state; serve it from memory so this file never touches .runtime/.
const mem = vi.hoisted(() => ({ state: null as RuntimeState | null }));
vi.mock("@/lib/runtime/store", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/runtime/store")>();
  return { ...actual, readState: () => mem.state ?? actual.readState() };
});
const { GET: approvalsRoute } = await import("@/app/api/v1/approvals/[hash]/route");

const HOUR = 3_600_000;
const ENV = "CLAIMCHECK_DEMO_DATE";
let savedEnv: string | undefined;

/** Pretend the real calendar says `iso`, and re-arm the clock there (as a server started at that moment would be). */
function realDay(iso: string) {
  vi.setSystemTime(new Date(iso));
  rearmClock();
}

beforeEach(() => {
  savedEnv = process.env[ENV];
  delete process.env[ENV];
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  if (savedEnv === undefined) delete process.env[ENV];
  else process.env[ENV] = savedEnv;
  rearmClock();
  vi.restoreAllMocks();
  mem.state = null;
});

describe("sample-data clock", () => {
  it("starts at 15:00 UTC on SAMPLE_DATA_AS_OF by default, whatever the real date and time of day, then runs in real time", () => {
    realDay("2027-06-01T02:25:00Z");
    expect(clockAnchor()).toBe(SAMPLE_DATA_AS_OF);
    expect(clockInfo()).toEqual({ mode: "sample", anchor: SAMPLE_DATA_AS_OF });
    expect(demoIso(emptyState())).toBe(`${SAMPLE_DATA_AS_OF}T15:00:00.000Z`);
    expect(demoToday(emptyState())).toBe(SAMPLE_DATA_AS_OF);
    vi.setSystemTime(new Date("2027-06-01T02:55:00Z"));
    expect(demoIso(emptyState())).toBe(`${SAMPLE_DATA_AS_OF}T15:30:00.000Z`);
    // A weekday, so a ticket's business-hours SLA starts counting at once.
    expect(new Date(demoNow(emptyState())).getUTCDay()).toBeGreaterThanOrEqual(1);
    expect(new Date(demoNow(emptyState())).getUTCDay()).toBeLessThanOrEqual(5);
    expect(sampleClockNote()).toMatch(/sample-data clock, which starts on Nov 10, 2026/);
  });

  it("an empty CLAIMCHECK_DEMO_DATE is the same as unset", () => {
    process.env[ENV] = "  ";
    realDay("2027-06-01T09:00:00Z");
    expect(clockAnchor()).toBe(SAMPLE_DATA_AS_OF);
  });

  it("CLAIMCHECK_DEMO_DATE=YYYY-MM-DD moves the anchor", () => {
    process.env[ENV] = "2026-12-11";
    realDay("2027-06-01T09:00:00Z");
    expect(clockAnchor()).toBe("2026-12-11");
    expect(demoIso(emptyState())).toBe("2026-12-11T15:00:00.000Z");
  });

  it("CLAIMCHECK_DEMO_DATE=real (any case) uses the real calendar", () => {
    process.env[ENV] = "ReAl";
    realDay("2027-06-01T09:00:00Z");
    expect(clockAnchor()).toBeNull();
    expect(clockInfo()).toEqual({ mode: "real", anchor: null });
    expect(clockBaseMs()).toBe(0);
    expect(demoToday(emptyState())).toBe("2027-06-01");
    expect(sampleClockNote()).toBeNull();
  });

  it("an invalid value falls back to the sample-data date and warns once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const bad of ["tomorrow", "2026-02-30", "2026-1-5"]) {
      process.env[ENV] = bad;
      realDay("2027-06-01T09:00:00Z");
      expect(clockAnchor(), bad).toBe(SAMPLE_DATA_AS_OF);
      clockAnchor();
      clockBaseMs();
    }
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it("the base stays constant between re-arms, so the clock runs on in real time without a jump at midnight", () => {
    realDay("2027-06-01T23:30:00Z");
    const base = clockBaseMs();
    expect(demoIso(emptyState())).toBe(`${SAMPLE_DATA_AS_OF}T15:00:00.000Z`);
    vi.setSystemTime(new Date("2027-06-02T00:45:00Z"));
    expect(clockBaseMs()).toBe(base);
    expect(demoIso(emptyState())).toBe(`${SAMPLE_DATA_AS_OF}T16:15:00.000Z`);
    vi.setSystemTime(new Date("2027-06-02T09:30:00Z"));
    expect(clockBaseMs()).toBe(base);
    expect(demoIso(emptyState())).toBe("2026-11-11T01:00:00.000Z");
  });

  it("rearmClock puts the clock back on the anchor date", () => {
    realDay("2027-06-01T10:00:00Z");
    vi.setSystemTime(new Date("2027-06-04T10:00:00Z"));
    expect(demoToday(emptyState())).toBe("2026-11-13");
    rearmClock();
    expect(demoToday(emptyState())).toBe(SAMPLE_DATA_AS_OF);
  });

  it("the simulated offset adds on top of the base; the client offset is base + simulated", () => {
    realDay("2027-06-01T10:00:00Z");
    const state = { ...emptyState(), clockOffsetMs: 30 * HOUR };
    const realNow = Date.now();
    expect(demoNow(state, realNow)).toBe(realNow + clockBaseMs() + 30 * HOUR);
    expect(demoIso(state)).toBe("2026-11-11T21:00:00.000Z");
    expect(clientClockOffsetMs(state)).toBe(clockBaseMs() + 30 * HOUR);
    expect(realNow + clientClockOffsetMs(state)).toBe(demoNow(state, realNow));
  });
});

describe("pre-send gate and data-sources 'today' follow the demo clock, not the real calendar", () => {
  const s = scenarios.find((x) => x.campaign.audienceSegment && x.campaign.sendDate <= "2026-11-20" && x.campaign.sendDate >= "2026-10-01")!;
  function sealedApproval() {
    const { claims, verdicts, emailChecks } = checkEmail(s.draft, s.campaign, staticRegistry);
    const audit = buildAuditRecord({ id: "AUD-clock", reviewer: "Reviewer", campaign: s.campaign, draft: s.draft, claims, verdicts, emailChecks, overrideJustification: null, reviewDurationMs: 1, mode: "mock", registry: staticRegistry, textHash: textHash(s.draft), validUntil: "2026-11-20" });
    return sealAudit(audit, GENESIS);
  }
  async function viaRoute() {
    const audit = sealedApproval();
    mem.state = { ...emptyState(), audits: [audit] };
    const i = sendIntent(s.campaign);
    const seg = i.audienceSegment;
    const q = new URLSearchParams({ sendDate: i.sendDate, propertyId: i.propertyId, segment: seg.kind, ...(seg.kind === "min_tier" ? { minTier: seg.minTier } : {}) });
    const res = await approvalsRoute(new Request(`http://test/api/v1/approvals/${audit.textHash}?${q}`), { params: Promise.resolve({ hash: audit.textHash! }) });
    expect(res.status).toBe(200);
    return (await res.json()) as { blockers: string[]; today?: string };
  }

  it("on 2027-06-01 (real) an approval valid until 2026-11-20 is not reported as expired", async () => {
    realDay("2027-06-01T12:00:00Z");
    const body = await viaRoute();
    expect(body.blockers.join(" ")).not.toMatch(/expired/);
    const audit = sealedApproval();
    expect(approvalStatus(audit.textHash!, [audit], staticRegistry, sendIntent(s.campaign), "2026-11-10")?.blockers).toEqual(body.blockers);
  });

  it("control: on the real calendar the same approval is expired (the test can tell the clocks apart)", async () => {
    process.env[ENV] = "real";
    realDay("2027-06-01T12:00:00Z");
    const body = await viaRoute();
    expect(body.blockers.join(" ")).toMatch(/Approval expired on 2026-11-20/);
  });

  it("the freshness report the data-sources page shows is the sample-data date's, whatever the real date", () => {
    realDay("2027-06-01T12:00:00Z");
    const today = demoToday(emptyState());
    expect(today).toBe(SAMPLE_DATA_AS_OF);
    const asOfAnchor = freshnessReport(staticRegistry, SAMPLE_DATA_AS_OF);
    expect(freshnessReport(staticRegistry, today)).toEqual(asOfAnchor);
    expect(asOfAnchor.counts.stale).toBeGreaterThan(0);
    expect(freshnessReport(staticRegistry, "2027-06-01").counts.lapsed).toBeGreaterThan(asOfAnchor.counts.lapsed);
  });
});
