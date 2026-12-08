import { describe, expect, it, vi } from "vitest";
import pkg from "@/package.json";
import { GET } from "@/app/api/health/route";
import { healthChecks, type HealthResponse } from "@/lib/runtime/health";

describe("health check route (GET /api/health)", () => {
  it("returns status 200 and healthy JSON payload under normal conditions", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const data = (await response.json()) as HealthResponse;
    expect(data.status).toBe("ok");
    expect(data.version).toBe(pkg.version);
    expect(["mock", "llm"]).toContain(data.mode);
    expect(data.registry.valid).toBe(true);
    expect(data.registry.sources).toBeGreaterThan(0);
    expect(data.runtime.writable).toBe(true);

    const parsedDate = new Date(data.time);
    expect(Number.isNaN(parsedDate.getTime())).toBe(false);
  });

  it("returns 503 with status degraded when registry is invalid", async () => {
    const spy = vi.spyOn(healthChecks, "validateRegistry").mockReturnValue(false);
    try {
      const response = await GET();
      expect(response.status).toBe(503);
      const data = (await response.json()) as HealthResponse;
      expect(data.status).toBe("degraded");
      expect(data.registry.valid).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it("returns 503 with status degraded when filesystem is not writable", async () => {
    const spy = vi.spyOn(healthChecks, "isProjectWritable").mockResolvedValue(false);
    try {
      const response = await GET();
      expect(response.status).toBe(503);
      const data = (await response.json()) as HealthResponse;
      expect(data.status).toBe("degraded");
      expect(data.runtime.writable).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});
