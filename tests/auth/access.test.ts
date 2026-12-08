import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeAccessCookie,
  computeSessionCookie,
  getAccessCodeKey,
  getProxyDecision,
  isAccessCodeConfigured,
  isValidAccessCookie,
  isValidSessionCookie,
  sanitizeNextPath,
  verifyAccessCode,
} from "@/lib/auth/access";
import { getClientKey, guardApi, resetRateLimiter } from "@/lib/api/http";
import { loginAction } from "@/app/actions/access";

// Mock next/headers and next/navigation for loginAction testing
let mockCookies: Map<string, { value: string; options: Record<string, unknown> }>;
let mockHeaders: Map<string, string>;
let redirectedTo: string | null;

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    set: (name: string, value: string, options: Record<string, unknown>) => {
      mockCookies.set(name, { value, options });
    },
    get: (name: string) => {
      const c = mockCookies.get(name);
      return c ? { value: c.value } : undefined;
    },
  })),
  headers: vi.fn(async () => ({
    get: (name: string) => mockHeaders.get(name.toLowerCase()) ?? null,
  })),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    redirectedTo = url;
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

describe("lib/auth/access.ts - access decision module", () => {
  beforeEach(() => {
    delete process.env.CLAIMCHECK_ACCESS_CODE;
    delete process.env.CLAIMCHECK_SESSION_SECRET;
  });

  describe("sanitizeNextPath", () => {
    it("handles valid relative paths starting with /", () => {
      expect(sanitizeNextPath("/")).toBe("/");
      expect(sanitizeNextPath("/review")).toBe("/review");
      expect(sanitizeNextPath("/api-docs?section=auth")).toBe("/api-docs?section=auth");
      expect(sanitizeNextPath("/approved#audit-1")).toBe("/approved#audit-1");
    });

    it("rejects protocol-relative paths starting with //", () => {
      expect(sanitizeNextPath("//evil.example.com")).toBe("/");
      expect(sanitizeNextPath("///evil.example.com/test")).toBe("/");
    });

    it("rejects absolute URLs and scheme-based redirects", () => {
      expect(sanitizeNextPath("https://evil.example.com")).toBe("/");
      expect(sanitizeNextPath("http://evil.example.com")).toBe("/");
      expect(sanitizeNextPath("javascript:alert(1)")).toBe("/");
    });

    it("rejects empty, null, or undefined inputs", () => {
      expect(sanitizeNextPath("")).toBe("/");
      expect(sanitizeNextPath(null)).toBe("/");
      expect(sanitizeNextPath(undefined)).toBe("/");
      expect(sanitizeNextPath("   ")).toBe("/");
    });

    it("prevents redirect loops back to login", () => {
      expect(sanitizeNextPath("/login")).toBe("/");
      expect(sanitizeNextPath("/login?next=/review")).toBe("/");
      expect(sanitizeNextPath("/login/path")).toBe("/");
    });
  });

  describe("verifyAccessCode constant-time check", () => {
    it("returns false when CLAIMCHECK_ACCESS_CODE is unset or empty", () => {
      delete process.env.CLAIMCHECK_ACCESS_CODE;
      expect(isAccessCodeConfigured()).toBe(false);
      expect(verifyAccessCode("anything")).toBe(false);

      process.env.CLAIMCHECK_ACCESS_CODE = "   ";
      expect(isAccessCodeConfigured()).toBe(false);
      expect(verifyAccessCode("anything")).toBe(false);

      process.env.CLAIMCHECK_ACCESS_CODE = "code";
      expect(isAccessCodeConfigured()).toBe(true);
    });

    it("returns false for incorrect access codes", () => {
      process.env.CLAIMCHECK_ACCESS_CODE = "secret-pass-2026";
      expect(verifyAccessCode("wrong-code")).toBe(false);
      expect(verifyAccessCode("secret-pass")).toBe(false);
      expect(verifyAccessCode("")).toBe(false);
      expect(verifyAccessCode(null)).toBe(false);
    });

    it("returns true for matching access code", () => {
      process.env.CLAIMCHECK_ACCESS_CODE = "secret-pass-2026";
      expect(verifyAccessCode("secret-pass-2026")).toBe(true);
      expect(verifyAccessCode("  secret-pass-2026  ")).toBe(true);
    });
  });

  describe("cookie validation: isValidAccessCookie and isValidSessionCookie", () => {
    it("validates cc_access cookie matching HMAC-SHA-256", () => {
      process.env.CLAIMCHECK_ACCESS_CODE = "my-access-code";
      const validCookie = computeAccessCookie();
      expect(isValidAccessCookie(validCookie)).toBe(true);
      expect(isValidAccessCookie("invalid-signature")).toBe(false);
      expect(isValidAccessCookie(null)).toBe(false);
      expect(isValidAccessCookie("")).toBe(false);
    });

    it("uses CLAIMCHECK_SESSION_SECRET for cc_access when configured", () => {
      process.env.CLAIMCHECK_ACCESS_CODE = "my-access-code";
      process.env.CLAIMCHECK_SESSION_SECRET = "custom-session-key";
      expect(getAccessCodeKey()).toBe("custom-session-key");

      const validCookie = computeAccessCookie();
      expect(isValidAccessCookie(validCookie)).toBe(true);
    });

    it("validates cc_session cookie matching HMAC-SHA-256", () => {
      const validCookie = computeSessionCookie();
      expect(isValidSessionCookie(validCookie)).toBe(true);
      expect(isValidSessionCookie("tampered-session")).toBe(false);
      expect(isValidSessionCookie(null)).toBe(false);
    });
  });

  describe("getProxyDecision when access code is configured", () => {
    beforeEach(() => {
      process.env.CLAIMCHECK_ACCESS_CODE = "hosted-demo-code";
    });

    const createReq = (
      pathname: string,
      search = "",
      cookies: Record<string, string> = {},
      headers: Record<string, string> = {},
    ) => {
      const all: Record<string, string> = { ...headers };
      const cookie = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ");
      if (cookie) all.cookie = cookie;
      return { pathname, search, headers: { get: (name: string) => all[name.toLowerCase()] ?? null } };
    };

    it("allows exempt routes unconditionally: /login, /api/health, /_next/*, /favicon.ico", () => {
      expect(getProxyDecision(createReq("/login"))).toEqual({ type: "allow" });
      expect(getProxyDecision(createReq("/api/health"))).toEqual({ type: "allow" });
      expect(getProxyDecision(createReq("/_next/static/chunk.js"))).toEqual({ type: "allow" });
      expect(getProxyDecision(createReq("/_next/image"))).toEqual({ type: "allow" });
      expect(getProxyDecision(createReq("/favicon.ico"))).toEqual({ type: "allow" });
    });

    it("allows page requests carrying a valid cc_access cookie", () => {
      const cookie = computeAccessCookie();
      const req = createReq("/", "", { cc_access: cookie });
      expect(getProxyDecision(req)).toEqual({ type: "allow" });

      const reviewReq = createReq("/review", "?id=1", { cc_access: cookie });
      expect(getProxyDecision(reviewReq)).toEqual({ type: "allow" });
    });

    it("redirects page requests without valid cc_access cookie to /login?next=<path>", () => {
      const reqRoot = createReq("/");
      expect(getProxyDecision(reqRoot)).toEqual({ type: "redirect", url: "/login" });

      const reqReview = createReq("/review", "?campaign=w-nov");
      expect(getProxyDecision(reqReview)).toEqual({
        type: "redirect",
        url: "/login?next=%2Freview%3Fcampaign%3Dw-nov",
      });

      const reqWithWrongCookie = createReq("/review", "", { cc_access: "forged" });
      expect(getProxyDecision(reqWithWrongCookie)).toEqual({
        type: "redirect",
        url: "/login?next=%2Freview",
      });
    });

    it("returns 401 for /api/* requests without valid cc_access cookie", () => {
      const reqApi = createReq("/api/v1/check");
      expect(getProxyDecision(reqApi)).toEqual({
        type: "unauthorized",
        status: 401,
        body: {
          error: "unauthorized",
          message: "A valid access code cookie or API key is required.",
        },
      });
    });

    it("allows /api/* requests with Authorization: Bearer to reach route guard when an API key is configured", () => {
      process.env.CLAIMCHECK_API_KEY = "configured-key";
      try {
        const reqApi = createReq("/api/v1/check", "", {}, { authorization: "Bearer some-key" });
        expect(getProxyDecision(reqApi)).toEqual({ type: "allow" });
      } finally {
        delete process.env.CLAIMCHECK_API_KEY;
      }
    });

    it("allows /api/* requests with X-API-Key to reach route guard when an API key is configured", () => {
      process.env.CLAIMCHECK_API_KEY = "configured-key";
      try {
        const reqApi = createReq("/api/v1/check", "", {}, { "x-api-key": "some-key" });
        expect(getProxyDecision(reqApi)).toEqual({ type: "allow" });
      } finally {
        delete process.env.CLAIMCHECK_API_KEY;
      }
    });

    it("B1: with no API key configured, a junk Bearer or X-API-Key header does not get past the access-code gate", () => {
      delete process.env.CLAIMCHECK_API_KEY;
      const junk: Record<string, string>[] = [{ authorization: "Bearer anything-at-all" }, { "x-api-key": "anything-at-all" }];
      for (const headers of junk) {
        for (const path of ["/api/audit/AUD-1", "/api/eval", "/api/sme-pack", "/api/v1/monitor/run"]) {
          const decision = getProxyDecision(createReq(path, "", {}, headers));
          expect(decision.type).toBe("unauthorized");
        }
      }
    });
  });

  describe("getProxyDecision when access code is NOT configured", () => {
    const createReq = (
      pathname: string,
      cookies: Record<string, string> = {},
    ) => {
      const cookie = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ");
      return { pathname, headers: { get: (name: string) => (name.toLowerCase() === "cookie" && cookie ? cookie : null) } };
    };

    it("redirects /login to / when access code is not set", () => {
      expect(getProxyDecision(createReq("/login"))).toEqual({ type: "redirect", url: "/" });
    });

    it("issues a cc_session cookie on page responses when missing or invalid", () => {
      const reqNoCookie = createReq("/");
      const decision = getProxyDecision(reqNoCookie);
      expect(decision.type).toBe("allow");
      if (decision.type === "allow") {
        expect(decision.setSessionCookie).toBeDefined();
        expect(isValidSessionCookie(decision.setSessionCookie)).toBe(true);
      }
    });

    it("does not re-issue session cookie on pages when valid cc_session cookie exists", () => {
      const cookie = computeSessionCookie();
      const reqWithCookie = createReq("/review", { cc_session: cookie });
      const decision = getProxyDecision(reqWithCookie);
      expect(decision).toEqual({ type: "allow" });
    });

    it("does not issue session cookies on API routes or static paths", () => {
      const reqApi = createReq("/api/v1/check");
      expect(getProxyDecision(reqApi)).toEqual({ type: "allow" });

      const reqNext = createReq("/_next/data/test.json");
      expect(getProxyDecision(reqNext)).toEqual({ type: "allow" });
    });
  });
});

describe("app/actions/access.ts - loginAction", () => {
  beforeEach(() => {
    mockCookies = new Map();
    mockHeaders = new Map();
    redirectedTo = null;
    process.env.CLAIMCHECK_ACCESS_CODE = "test-access-code";
    delete process.env.CLAIMCHECK_SESSION_SECRET;
  });

  it("returns error on invalid access code without setting cookie or redirecting", async () => {
    const fd = new FormData();
    fd.set("code", "wrong-code");
    fd.set("next", "/review");

    const result = await loginAction(fd);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Invalid access code/);
    expect(mockCookies.has("cc_access")).toBe(false);
    expect(redirectedTo).toBeNull();
  });

  it("verifies code, sets HttpOnly, SameSite=Lax, 12h cookie and redirects to relative next path", async () => {
    const fd = new FormData();
    fd.set("code", "test-access-code");
    fd.set("next", "/review?item=123");

    await expect(loginAction(fd)).rejects.toThrow("NEXT_REDIRECT:/review?item=123");

    expect(redirectedTo).toBe("/review?item=123");
    const cookie = mockCookies.get("cc_access");
    expect(cookie).toBeDefined();
    expect(isValidAccessCookie(cookie?.value)).toBe(true);
    expect(cookie?.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: false, // http in test
      maxAge: 43200, // 12 hours
      path: "/",
    });
  });

  it("sets secure: true when request is https", async () => {
    mockHeaders.set("x-forwarded-proto", "https");

    const fd = new FormData();
    fd.set("code", "test-access-code");
    fd.set("next", "/");

    await expect(loginAction(fd)).rejects.toThrow("NEXT_REDIRECT:/");
    const cookie = mockCookies.get("cc_access");
    expect(cookie?.options.secure).toBe(true);
  });

  it("sanitizes open-redirect attempts in next parameter", async () => {
    const fd = new FormData();
    fd.set("code", "test-access-code");
    fd.set("next", "//evil.example.com");

    await expect(loginAction(fd)).rejects.toThrow("NEXT_REDIRECT:/");
    expect(redirectedTo).toBe("/");
  });
});

describe("lib/api/http.ts - guardApi & getClientKey", () => {
  beforeEach(() => {
    delete process.env.CLAIMCHECK_API_KEY;
    delete process.env.CLAIMCHECK_ACCESS_CODE;
    delete process.env.CLAIMCHECK_TRUST_PROXY;
    delete process.env.CLAIMCHECK_RATE_LIMIT_PER_MIN;
    resetRateLimiter();
  });

  describe("guardApi authentication", () => {
    it("allows all requests when CLAIMCHECK_API_KEY is unset", () => {
      const req = new Request("http://test/api/v1/check", { method: "POST" });
      const res = guardApi(req, { auth: true });
      expect(res.ok).toBe(true);
    });

    it("rejects requests with Sec-Fetch-Site alone when CLAIMCHECK_API_KEY is set (exemption removed)", () => {
      process.env.CLAIMCHECK_API_KEY = "api-secret-key";
      const req = new Request("http://test/api/v1/check", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
      });
      const res = guardApi(req, { auth: true });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.response.status).toBe(401);
      }
    });

    it("accepts valid API key via Authorization: Bearer or X-API-Key", () => {
      process.env.CLAIMCHECK_API_KEY = "api-secret-key";

      const bearerReq = new Request("http://test/api/v1/check", {
        method: "POST",
        headers: { authorization: "Bearer api-secret-key" },
      });
      expect(guardApi(bearerReq, { auth: true }).ok).toBe(true);

      const xApiKeyReq = new Request("http://test/api/v1/check", {
        method: "POST",
        headers: { "x-api-key": "api-secret-key" },
      });
      expect(guardApi(xApiKeyReq, { auth: true }).ok).toBe(true);

      const badKeyReq = new Request("http://test/api/v1/check", {
        method: "POST",
        headers: { "x-api-key": "wrong-key" },
      });
      const badRes = guardApi(badKeyReq, { auth: true });
      expect(badRes.ok).toBe(false);
      if (!badRes.ok) expect(badRes.response.status).toBe(401);
    });

    it("in local demo (no access code), accepts cc_session cookie", () => {
      process.env.CLAIMCHECK_API_KEY = "api-secret-key";
      const req = new Request("http://test/api/v1/check", {
        method: "POST",
        headers: { cookie: `cc_session=${computeSessionCookie()}` },
      });
      expect(guardApi(req, { auth: true }).ok).toBe(true);
    });

    it("in hosted demo (access code set), accepts cc_access cookie and rejects cc_session cookie alone", () => {
      process.env.CLAIMCHECK_API_KEY = "api-secret-key";
      process.env.CLAIMCHECK_ACCESS_CODE = "demo-access";

      const sessionReq = new Request("http://test/api/v1/check", {
        method: "POST",
        headers: { cookie: `cc_session=${computeSessionCookie()}` },
      });
      const sessionRes = guardApi(sessionReq, { auth: true });
      expect(sessionRes.ok).toBe(false);

      const accessReq = new Request("http://test/api/v1/check", {
        method: "POST",
        headers: { cookie: `cc_access=${computeAccessCookie()}` },
      });
      expect(guardApi(accessReq, { auth: true }).ok).toBe(true);
    });
  });

  describe("getClientKey rate-limit keying with and without CLAIMCHECK_TRUST_PROXY", () => {
    it("keys by API-key fingerprint when an API key is present", () => {
      const req = new Request("http://test/api/v1/check", {
        headers: { authorization: "Bearer test-api-key", "x-forwarded-for": "1.2.3.4" },
      });
      const key = getClientKey(req);
      expect(key.startsWith("key:")).toBe(true);
    });

    it("ignores X-Forwarded-For when CLAIMCHECK_TRUST_PROXY is unset or 0", () => {
      delete process.env.CLAIMCHECK_TRUST_PROXY;
      const req = new Request("http://test/api/v1/check", {
        headers: { "x-forwarded-for": "198.51.100.42, 10.0.0.1" },
      });
      expect(getClientKey(req)).toBe("anon");

      process.env.CLAIMCHECK_TRUST_PROXY = "0";
      expect(getClientKey(req)).toBe("anon");
    });

    it("uses X-Forwarded-For first hop only when CLAIMCHECK_TRUST_PROXY=1", () => {
      process.env.CLAIMCHECK_TRUST_PROXY = "1";
      const req = new Request("http://test/api/v1/check", {
        headers: { "x-forwarded-for": "198.51.100.42, 10.0.0.1" },
      });
      expect(getClientKey(req)).toBe("ip:198.51.100.42");
    });

    it("keys by cookie fingerprint when no key and proxy is untrusted", () => {
      delete process.env.CLAIMCHECK_TRUST_PROXY;
      // Only validly signed cookies get their own bucket (review change); forged values fall into "anon".
      const prevCode = process.env.CLAIMCHECK_ACCESS_CODE;
      process.env.CLAIMCHECK_ACCESS_CODE = "bucket-test-code";
      try {
        const reqAccess = new Request("http://test/api/v1/check", {
          headers: { cookie: `cc_access=${computeAccessCookie()}`, "x-forwarded-for": "1.2.3.4" },
        });
        expect(getClientKey(reqAccess).startsWith("cookie:")).toBe(true);
      } finally {
        if (prevCode === undefined) delete process.env.CLAIMCHECK_ACCESS_CODE; else process.env.CLAIMCHECK_ACCESS_CODE = prevCode;
      }

      const reqSession = new Request("http://test/api/v1/check", {
        headers: { cookie: `cc_session=${computeSessionCookie()}` },
      });
      expect(getClientKey(reqSession).startsWith("cookie:")).toBe(true);
    });

    it("falls back to shared anon bucket when no key, no cookie, and untrusted proxy", () => {
      delete process.env.CLAIMCHECK_TRUST_PROXY;
      const req = new Request("http://test/api/v1/check");
      expect(getClientKey(req)).toBe("anon");
    });
  });
});

describe("cc_session key is shared across module copies (review)", () => {
  it("derives the same session cookie in separately loaded copies of the module when an API key is set", async () => {
    const prev = { key: process.env.CLAIMCHECK_API_KEY, secret: process.env.CLAIMCHECK_SESSION_SECRET };
    process.env.CLAIMCHECK_API_KEY = "review-key";
    delete process.env.CLAIMCHECK_SESSION_SECRET;
    try {
      const { vi } = await import("vitest");
      vi.resetModules();
      const a = await import("@/lib/auth/access");
      vi.resetModules();
      const b = await import("@/lib/auth/access");
      expect(a.computeSessionCookie()).toBe(b.computeSessionCookie());
      expect(b.isValidSessionCookie(a.computeSessionCookie())).toBe(true);
    } finally {
      if (prev.key === undefined) delete process.env.CLAIMCHECK_API_KEY; else process.env.CLAIMCHECK_API_KEY = prev.key;
      if (prev.secret !== undefined) process.env.CLAIMCHECK_SESSION_SECRET = prev.secret;
    }
  });
});

describe("next-path sanitizing rejects backslash tricks (review)", () => {
  it("never returns a path a browser could read as protocol-relative", async () => {
    const { sanitizeNextPath } = await import("@/lib/auth/access");
    for (const bad of ["/\\evil.example", "/\\/evil.example", "\\\\evil.example", "/ok\u0000", "//evil.example", "https://evil.example"]) {
      expect(sanitizeNextPath(bad)).toBe("/");
    }
    expect(sanitizeNextPath("/review?step=2")).toBe("/review?step=2");
  });
});

describe("rate-limit keying ignores forged cookies (review)", () => {
  it("puts requests with invalid cc_session values in the shared anonymous bucket", async () => {
    const { getClientKey } = await import("@/lib/api/http");
    const req = (cookie: string) => new Request("http://localhost/api/v1/check", { headers: { cookie } });
    expect(getClientKey(req("cc_session=forged-1"))).toBe("anon");
    expect(getClientKey(req("cc_session=forged-2"))).toBe("anon");
  });
});
