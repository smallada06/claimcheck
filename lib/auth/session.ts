import { cookies } from "next/headers";
import { DEFAULT_PERSONA_ID, getPersona, type Persona } from "@/data/personas";
import { PERSONA_COOKIE } from "./session-cookie";

export { PERSONA_COOKIE };

let testPersonaId: string | null = null;

/** Override the session persona in test environments. */
export function setTestPersona(id: string | null) {
  testPersonaId = id;
}

/**
 * Returns the currently signed-in persona from the `cc_persona` cookie.
 * Falls back to DEFAULT_PERSONA_ID when the cookie is missing, unknown,
 * or when called outside a Next.js request context.
 */
export async function currentPersona(): Promise<Persona> {
  if (testPersonaId !== null) {
    return getPersona(testPersonaId);
  }
  try {
    const cookieStore = await cookies();
    const cookieValue = cookieStore.get(PERSONA_COOKIE)?.value;
    return getPersona(cookieValue);
  } catch {
    return getPersona(DEFAULT_PERSONA_ID);
  }
}

export { switchPersonaAction } from "@/app/actions/auth";
