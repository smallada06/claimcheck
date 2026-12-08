import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Fallback for the cc_session key when CLAIMCHECK_SESSION_SECRET is unset. It must be the same in every bundle: Next
 * loads proxy.ts and the route handlers as separate module copies, so a module-level random value would differ between
 * them and the cookie the proxy issues would never validate. With an API key configured (the only case where cc_session
 * matters) the key is derived from it, so it also survives restarts and multiple instances; otherwise a random value is
 * kept on process.env, which every bundle in the process shares.
 */
function fallbackSessionSecret(): string {
  const apiKey = process.env.CLAIMCHECK_API_KEY?.trim();
  if (apiKey) return createHash("sha256").update(`cc-session-secret-v1:${apiKey}`).digest("hex");
  const slot = "CLAIMCHECK_RUNTIME_SESSION_SECRET";
  if (!process.env[slot]) process.env[slot] = randomBytes(32).toString("hex");
  return process.env[slot]!;
}

/** Credentials a request carries: the API key (Bearer or X-API-Key) and the raw cc_access / cc_session cookie values. */
export interface RequestCredentials {
  key: string | null;
  accessCookie: string | null;
  sessionCookie: string | null;
}

function cookieValue(cookieHeader: string | null, name: string): string | null {
  const match = cookieHeader?.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  if (!match) return null;
  try {
    return decodeURIComponent(match[1].trim());
  } catch {
    return match[1].trim();
  }
}

/** Read the API key and the two signed cookies from request headers. The proxy and the route guard both use this. */
export function readCredentials(headers: { get(name: string): string | null }): RequestCredentials {
  const bearer = headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const xApiKey = headers.get("x-api-key")?.trim();
  const cookieHeader = headers.get("cookie");
  return {
    key: bearer || xApiKey || null,
    accessCookie: cookieValue(cookieHeader, "cc_access"),
    sessionCookie: cookieValue(cookieHeader, "cc_session"),
  };
}

/** The configured API key, trimmed, or null when none is set. */
export function configuredApiKey(): string | null {
  return process.env.CLAIMCHECK_API_KEY?.trim() || null;
}

/** Check if access code protection is enabled. */
export function isAccessCodeConfigured(): boolean {
  const code = process.env.CLAIMCHECK_ACCESS_CODE;
  return typeof code === "string" && code.trim().length > 0;
}

/** Secret used for cc_access cookie: CLAIMCHECK_SESSION_SECRET or CLAIMCHECK_ACCESS_CODE. */
export function getAccessCodeKey(): string {
  const sessionSecret = process.env.CLAIMCHECK_SESSION_SECRET?.trim();
  if (sessionSecret) return sessionSecret;
  const accessCode = process.env.CLAIMCHECK_ACCESS_CODE?.trim();
  return accessCode || "";
}

/** Compute expected cc_access cookie value: base64url(HMAC-SHA-256(key, "cc-access-v1")). */
export function computeAccessCookie(): string {
  const key = getAccessCodeKey();
  return createHmac("sha256", key).update("cc-access-v1").digest("base64url");
}

/** Verify a cc_access cookie value in constant time. */
export function isValidAccessCookie(cookieValue: string | null | undefined): boolean {
  if (!cookieValue || typeof cookieValue !== "string") return false;
  if (!isAccessCodeConfigured()) return false;
  const expected = computeAccessCookie();
  const hProvided = createHash("sha256").update(cookieValue).digest();
  const hExpected = createHash("sha256").update(expected).digest();
  return timingSafeEqual(hProvided, hExpected);
}

/** Verify an entered access code in constant time. */
export function verifyAccessCode(providedCode: string | null | undefined): boolean {
  if (!providedCode || typeof providedCode !== "string") return false;
  const configured = process.env.CLAIMCHECK_ACCESS_CODE?.trim();
  if (!configured) return false;
  const hProvided = createHash("sha256").update(providedCode.trim()).digest();
  const hConfigured = createHash("sha256").update(configured).digest();
  return timingSafeEqual(hProvided, hConfigured);
}

/** Secret used for cc_session cookie: CLAIMCHECK_SESSION_SECRET or per-process secret. */
export function getSessionSecret(): string {
  const sessionSecret = process.env.CLAIMCHECK_SESSION_SECRET?.trim();
  return sessionSecret || fallbackSessionSecret();
}

/** Compute expected cc_session cookie value: base64url(HMAC-SHA-256(key, "cc-session-v1")). */
export function computeSessionCookie(): string {
  const key = getSessionSecret();
  return createHmac("sha256", key).update("cc-session-v1").digest("base64url");
}

/** Verify a cc_session cookie value in constant time. */
export function isValidSessionCookie(cookieValue: string | null | undefined): boolean {
  if (!cookieValue || typeof cookieValue !== "string") return false;
  const expected = computeSessionCookie();
  const hProvided = createHash("sha256").update(cookieValue).digest();
  const hExpected = createHash("sha256").update(expected).digest();
  return timingSafeEqual(hProvided, hExpected);
}

/**
 * Sanitize next path: must be a relative path starting with "/" and not "//".
 * Defaults to "/".
 */
export function sanitizeNextPath(next: string | null | undefined): string {
  if (!next || typeof next !== "string") return "/";
  const trimmed = next.trim();
  // Browsers treat "\" like "/" in URLs, so "/\evil.example" would become the protocol-relative "//evil.example".
  if (/[\\\u0000-\u001f]/.test(trimmed)) return "/";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    // Avoid redirect loops if next points back to login
    if (trimmed === "/login" || trimmed.startsWith("/login?") || trimmed.startsWith("/login/")) {
      return "/";
    }
    return trimmed;
  }
  return "/";
}

export type ProxyDecision =
  | { type: "allow"; setSessionCookie?: string }
  | { type: "redirect"; url: string }
  | { type: "unauthorized"; status: 401; body: { error: string; message: string } };

export interface ProxyRequestLike {
  pathname: string;
  search?: string;
  /** Request headers; the API key and the cc_access / cc_session cookies are read from these (see readCredentials). */
  headers: { get(name: string): string | null };
}

/**
 * Pure decision logic for proxy.ts.
 * Evaluates whether a request should be allowed, redirected to /login,
 * rejected with 401 (for API routes), or issued a session cookie.
 */
export function getProxyDecision(req: ProxyRequestLike): ProxyDecision {
  const { pathname, search = "" } = req;
  const credentials = readCredentials(req.headers);

  // 1. If access code is configured
  if (isAccessCodeConfigured()) {
    // Exempt routes: /login, /api/health, /_next/*, /favicon.ico
    if (
      pathname === "/login" ||
      pathname === "/api/health" ||
      pathname.startsWith("/_next/") ||
      pathname === "/favicon.ico"
    ) {
      return { type: "allow" };
    }

    if (isValidAccessCookie(credentials.accessCookie)) {
      return { type: "allow" };
    }

    // Missing or invalid cc_access cookie
    if (pathname.startsWith("/api/")) {
      // A request carrying an API key goes on to the route, which checks the key, but only when a key is configured:
      // with none set the route has nothing to compare against, so any header would otherwise open the API.
      if (credentials.key && configuredApiKey()) {
        return { type: "allow" };
      }
      return {
        type: "unauthorized",
        status: 401,
        body: {
          error: "unauthorized",
          message: "A valid access code cookie or API key is required.",
        },
      };
    }

    // Page requests: redirect to /login?next=<path>
    const fullPath = pathname + search;
    const safeNext = sanitizeNextPath(fullPath);
    const redirectUrl = safeNext === "/" ? "/login" : `/login?next=${encodeURIComponent(safeNext)}`;
    return { type: "redirect", url: redirectUrl };
  }

  // 2. When access code is NOT configured
  // If user visits /login, redirect to /
  if (pathname === "/login") {
    return { type: "redirect", url: "/" };
  }

  // Page responses receive a signed cc_session cookie as a local demo convenience
  const isPageRequest =
    !pathname.startsWith("/api/") &&
    !pathname.startsWith("/_next/") &&
    pathname !== "/favicon.ico";

  if (isPageRequest) {
    if (!isValidSessionCookie(credentials.sessionCookie)) {
      return { type: "allow", setSessionCookie: computeSessionCookie() };
    }
  }

  return { type: "allow" };
}
