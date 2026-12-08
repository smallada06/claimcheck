import { describe, expect, it } from "vitest";
import { plural } from "@/lib/format";
import { recordMonitoringRun } from "@/lib/review/monitor";
import { emptyState, type MonitorRun } from "@/lib/runtime/types";

/** S1: the monitor action and POST /api/v1/monitor/run share one "run monitoring and record it" body. */
describe("recordMonitoringRun (S1)", () => {
  it("sets the alerts, keeps the newest 20 runs and logs the run under the given actor phrase", () => {
    const state = emptyState();
    state.monitorRuns = Array.from({ length: 20 }, (_, i) => ({ id: `RUN-old-${i}` }) as unknown as MonitorRun);
    const res = recordMonitoringRun(state, "Invented Tester ran");
    expect(state.alerts).toEqual(res.alerts);
    expect(state.monitorRuns).toHaveLength(20);
    expect(state.monitorRuns[0]).toEqual(res.run);
    expect(state.monitorRuns.some((r) => r.id === "RUN-old-19")).toBe(false);
    expect(state.activity[0].message).toBe(`Invented Tester ran monitoring: ${plural(res.emailsChecked, "email")} checked, ${plural(res.newAlerts.length, "new alert")}`);
    expect(state.activity[0].type).toBe("monitoring");
  });
});
