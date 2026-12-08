import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getProxyDecision } from "./lib/auth/access";

/**
 * Next.js 16 Proxy: runs before route completion.
 * Enforces optional access code gate, sets demo session cookies on page responses,
 * and routes API or page requests appropriately.
 */
export function proxy(request: NextRequest) {
  const decision = getProxyDecision({
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    headers: request.headers,
  });

  if (decision.type === "redirect") {
    return NextResponse.redirect(new URL(decision.url, request.url));
  }

  if (decision.type === "unauthorized") {
    return NextResponse.json(decision.body, {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const response = NextResponse.next();

  if (decision.setSessionCookie) {
    const isHttps =
      request.nextUrl.protocol === "https:" ||
      request.headers.get("x-forwarded-proto") === "https";

    response.cookies.set("cc_session", decision.setSessionCookie, {
      httpOnly: true,
      sameSite: "strict",
      secure: isHttps,
      path: "/",
    });
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon metadata)
     */
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
