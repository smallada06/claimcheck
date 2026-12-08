"use server";

import { z } from "zod";
import { brandPacks } from "@/data/brand-packs";
import { draftVoiceProfile } from "@/lib/llm/voice-profile";
import type { VoiceProfileDraft } from "@/lib/llm/voice-profile";

const Input = z.object({ brandId: z.string().regex(/^[a-z0-9-]+$/), sample: z.string().trim().min(1).max(30_000) });

/** Preview only: this action has no filesystem or runtime-state writes. */
export async function draftVoiceProfileAction(input: unknown): Promise<{ ok: true; value: VoiceProfileDraft } | { ok: false; error: string }> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose a brand and paste a sample of up to 30,000 characters." };
  const brand = brandPacks.find((item) => item.id === parsed.data.brandId);
  if (!brand) return { ok: false, error: "Unknown brand." };
  return draftVoiceProfile(brand, [{ source: "Pasted sample", text: parsed.data.sample }]);
}
