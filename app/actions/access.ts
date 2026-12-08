"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  computeAccessCookie,
  sanitizeNextPath,
  verifyAccessCode,
} from "@/lib/auth/access";

export interface LoginActionResult {
  ok?: boolean;
  error?: string;
}

/**
 * Server action to verify access code in constant time and set cc_access cookie.
 * On success, sets HttpOnly, SameSite=Lax, maxAge=12h cookie and redirects to relative next path.
 */
export async function loginAction(
  first: FormData | LoginActionResult | undefined,
  second?: FormData,
): Promise<LoginActionResult> {
  let formData: FormData;
  if (first instanceof FormData) {
    formData = first;
  } else if (second instanceof FormData) {
    formData = second;
  } else {
    return { ok: false, error: "Missing form submission." };
  }

  const code = formData.get("code");
  const nextParam = formData.get("next");

  const rawCode = typeof code === "string" ? code : "";
  const rawNext = typeof nextParam === "string" ? nextParam : "/";

  if (!verifyAccessCode(rawCode)) {
    return { ok: false, error: "Invalid access code. Please try again." };
  }

  const headerList = await headers();
  const isHttps =
    headerList.get("x-forwarded-proto") === "https" ||
    headerList.get("x-forwarded-ssl") === "on";

  const cookieStore = await cookies();
  cookieStore.set("cc_access", computeAccessCookie(), {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    maxAge: 12 * 60 * 60, // 12 hours
    path: "/",
  });

  const safeTarget = sanitizeNextPath(rawNext);
  redirect(safeTarget);
}
