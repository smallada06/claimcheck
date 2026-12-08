import { describe, expect, it } from "vitest";
import { cn } from "@/lib/cn";

describe("scaffold", () => {
  it("joins class names and skips falsy parts", () => {
    expect(cn("a", false, null, "b", undefined)).toBe("a b");
  });
});
