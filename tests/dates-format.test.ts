import { describe, expect, it } from "vitest";
import { formatDate } from "@/lib/dates";

describe("formatDate", () => {
  it("formats a calendar date", () => {
    expect(formatDate("2026-12-18")).toBe("Dec 18, 2026");
  });
  it("formats a full ISO timestamp by its date part", () => {
    expect(formatDate("2026-11-06T16:50:12.345Z")).toBe("Nov 6, 2026");
  });
});
