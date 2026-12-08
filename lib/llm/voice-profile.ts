import type { Brand } from "@/lib/domain/schemas";
import { llmProvider } from "./config";
import { llmProposeVoiceProfile, type LlmResult } from "./client";
import {
  assembleVoiceProfileProposal, voiceProposalMarkdown, VoiceProfileResponse, type VoiceProfileProposal, type VoiceSample,
} from "@/lib/voice/profile-proposal";

export const VOICE_LLM_REQUIRED = "LLM required to draft a voice profile. Configure ANTHROPIC_API_KEY (or CLAIMCHECK_LLM=ollama with a running local model).";

export interface VoiceProfileDraft { proposal: VoiceProfileProposal; markdown: string }

/** The only bridge from the LLM to the pure proposal logic. It never persists anything. */
export async function draftVoiceProfile(
  brand: Brand,
  samples: VoiceSample[],
  date = new Date().toISOString().slice(0, 10),
  propose: (brand: Brand, samples: VoiceSample[]) => Promise<LlmResult<VoiceProfileResponse>> = llmProposeVoiceProfile,
): Promise<LlmResult<VoiceProfileDraft>> {
  if (!llmProvider()) return { ok: false, error: VOICE_LLM_REQUIRED };
  if (!samples.length || samples.some((sample) => !sample.text.trim())) return { ok: false, error: "At least one nonempty sample is required." };
  const response = await propose(brand, samples);
  if (!response.ok) return response;
  const parsed = VoiceProfileResponse.safeParse(response.value);
  if (!parsed.success) return { ok: false, error: "LLM output failed voice profile validation" };
  const proposal = assembleVoiceProfileProposal(brand, samples, parsed.data, date);
  return { ok: true, value: { proposal, markdown: voiceProposalMarkdown(brand, proposal) } };
}
