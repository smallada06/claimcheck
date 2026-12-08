"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { findPersona, getPersona } from "@/data/personas";
import { PERSONA_COOKIE } from "@/lib/auth/session-cookie";
import { logActivity, updateState } from "@/lib/runtime/store";

const PersonaIdSchema = z.string().refine((id) => Boolean(findPersona(id)), {
  message: "Unknown persona ID",
});

export async function switchPersonaAction(personaIdInput: unknown): Promise<{ ok: true; personaId: string }> {
  const personaId = PersonaIdSchema.parse(personaIdInput);
  const persona = getPersona(personaId);
  const cookieStore = await cookies();
  cookieStore.set(PERSONA_COOKIE, persona.id, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
  await updateState((state) => {
    logActivity(state, "auth", `Signed in (simulated) as ${persona.label}`);
  });
  return { ok: true, personaId: persona.id };
}
