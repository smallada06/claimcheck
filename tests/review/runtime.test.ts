import { describe, expect, it } from "vitest";
import { staticRegistry } from "@/lib/domain/registry";
import { PENDING_SUFFIX, withoutPending } from "@/data/sources";
import { applyOverrides } from "@/lib/runtime/store";
import { emptyState, RuntimeState } from "@/lib/runtime/types";
import { assessSource } from "@/lib/scope/assess";
import { cyDec, cyNov } from "../helpers";

describe("runtime overrides", () => {
  it("empty runtime state validates", () => {
    expect(RuntimeState.safeParse(emptyState()).success).toBe(true);
  });

  it("approving a draft source via override makes it valid without touching /data", () => {
    const state = emptyState();
    state.overrides["SRC-RATE-CYR-KING-2612"] = { status: "approved", note: "test", updatedAt: "2026-11-01T00:00:00Z", by: "Revenue Management" };
    const sources = applyOverrides(staticRegistry.sources, state);
    const s = sources.find((x) => x.id === "SRC-RATE-CYR-KING-2612")!;
    expect(assessSource(s, cyDec).valid).toBe(true);
    expect(staticRegistry.sources.find((x) => x.id === "SRC-RATE-CYR-KING-2612")!.status).toBe("draft");
  });

  it("an approved draft source stops being titled as pending; one still in draft keeps the label", () => {
    const drafts = staticRegistry.sources.filter((x) => x.status === "draft" && x.title.endsWith(PENDING_SUFFIX));
    expect(drafts.length).toBeGreaterThan(1);
    const [approved, untouched] = drafts;
    const state = emptyState();
    state.overrides[approved.id] = { status: "approved", note: "test", updatedAt: "2026-11-01T00:00:00Z", by: "owner" };
    state.overrides[untouched.id] = { note: "windows only", updatedAt: "2026-11-01T00:00:00Z", by: "owner" };
    const sources = applyOverrides(staticRegistry.sources, state);
    expect(sources.find((x) => x.id === approved.id)!.title).toBe(withoutPending(approved.title));
    expect(sources.find((x) => x.id === approved.id)!.title).not.toContain("pending");
    expect(sources.find((x) => x.id === untouched.id)!.title).toBe(untouched.title);
  });

  it("shortening a window via override can invalidate a source", () => {
    const state = emptyState();
    state.overrides["SRC-RATE-CYR-KING-2611"] = {
      stayWindow: { start: "2026-11-01", end: "2026-11-15" },
      note: "test",
      updatedAt: "2026-11-01T00:00:00Z",
      by: "x",
    };
    const s = applyOverrides(staticRegistry.sources, state).find((x) => x.id === "SRC-RATE-CYR-KING-2611")!;
    expect(assessSource(s, cyNov).stay).toBe("partial");
  });
});
