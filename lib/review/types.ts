import type { Campaign, Claim, EmailDraft, EmailPart, Owner, Source, VerdictRecord } from "@/lib/domain/schemas";
import type { SourceAssessment, ExclusionReason } from "@/lib/scope/assess";
import type { VoiceScore } from "@/lib/voice/heuristic";
import type { EmailCheck } from "@/lib/verify/email-checks";
import type { SendWindowReport } from "@/lib/temporal/send-window";
import type { AudienceSweepResult } from "@/lib/review/audiences";

/** Shapes passed from server actions to the review UI (plain, serializable objects). */

export interface CheckResponse {
  claims: Claim[];
  verdicts: VerdictRecord[];
  /** Email-level requirements (opt-out, sender address, terms); a failing one blocks approval. */
  emailChecks: EmailCheck[];
  /** Every source referenced by a verdict, with runtime overrides applied. */
  sources: Record<string, Source>;
  owners: Record<string, Owner>;
  voice: VoiceScore;
  mode: "mock" | "llm";
  /** Shown when an LLM pass was requested but fell back to mock. */
  modeNote?: string;
  llmClaims: number;
  /**
   * The AI sentence pass (LLM mode only). On success, the sentence ranges judged to carry no checkable fact (the model
   * marked them not checkable, or they are questions with no figure); the coverage line then says so instead of "not examined". Absent in rules-only mode and on older checks.
   */
  sentencePass?: { ok: true; notCheckable: Array<{ part: EmailPart; start: number; end: number }> } | { ok: false };
  checkedAt: string;
  /** Exactly what was checked; the UI compares it with the text on screen to detect edits after the check (F14). */
  draft: EmailDraft;
  campaign: Campaign;
  /** SHA-256 of the checked text; approval must present it and the server re-verifies it. */
  textHash: string;
  /** Fingerprint of these results (lib/review/hash.ts); approval sends it back so it binds to this check. */
  resultDigest: string;
  /** Verdicts across send dates (booking and stay held fixed); absent on checks saved before it existed. */
  sendWindow?: SendWindowReport;
  /** Audience sweep across segments (R6.11). */
  audiences?: AudienceSweepResult;
}

export interface ScopeResponse {
  included: Array<{ source: Source; assessment: SourceAssessment }>;
  excluded: Array<{ source: Source; assessment: SourceAssessment; reasons: ExclusionReason[] }>;
  overriddenIds: string[];
}
