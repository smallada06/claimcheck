import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { featureById, features } from "@/data/features";
import { restrictedLanguageCues } from "@/data/lexicon";
import { getBrand, getProperty, staticRegistry, type Registry } from "@/lib/domain/registry";
import { NormalizedValue, type BrandId, type Campaign, type Claim, type EmailDraft, type EmailPart } from "@/lib/domain/schemas";
import { extractClaims, numbersWrittenIn, UNREVIEWED_LLM_VALUE } from "@/lib/extract";
import { findDates } from "@/lib/extract/dates";
import { findPhrase, splitSentences } from "@/lib/extract/text";
import { formatWindow } from "@/lib/dates";
import type { GeneratedDraft } from "@/lib/generate/template";
import { assembleVoice, scoreMechanics, type VoiceDimension, type VoiceScore } from "@/lib/voice/heuristic";
import { filterSuggestion } from "@/lib/voice/suggestion";
import { TONE_DIMENSIONS, toneScore } from "@/lib/voice/tone";
import { llmModel, llmProvider, ollamaKeepAlive, ollamaUrl } from "./config";
import { buildDrafterPrompt, drafterSourceBrief, travelerProfileSentence } from "./drafter-prompt";
import { VoiceProfileResponse, buildVoiceProfilePrompt, type VoiceSample } from "@/lib/voice/profile-proposal";
import type { Brand } from "@/lib/domain/schemas";

/**
 * Optional LLM features (drafting, an extra extraction pass, the sentence pass in ./triage.ts, rubric voice scoring), served by Anthropic or a local
 * Ollama server. Every call validates structured output with Zod and has a timeout; any failure returns
 * { ok: false } and callers fall back to the deterministic implementation. The verifier itself never uses the LLM.
 */
export type LlmResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** Per-call timeout; larger models (e.g. Opus) may need more — set CLAIMCHECK_LLM_TIMEOUT_MS. */
const TIMEOUT_MS = Number(process.env.CLAIMCHECK_LLM_TIMEOUT_MS) > 0 ? Number(process.env.CLAIMCHECK_LLM_TIMEOUT_MS) : 25_000;
/** Local inference gets longer: the first call after idle also loads the model weights from disk. */
const OLLAMA_TIMEOUT_MS = 120_000;
let client: Anthropic | null = null;
function getClient(): Anthropic {
  client ??= new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 1 });
  return client;
}

/** Per-call overrides. `temperature` is only accepted by models that support sampling parameters (not Opus 5.5 / Sonnet 5.5). */
export interface CallOptions {
  model?: string;
  temperature?: number;
  /**
   * Context window a local (Ollama) server needs for this prompt, in tokens. Only long prompts set it (source linking
   * sends the whole fact catalog); unset, the server's default applies. Ignored by the hosted API.
   */
  contextTokens?: number;
}

/** Exported for the sentence pass (./triage.ts); every LLM feature goes through this one validated, timed call. */
export async function structured<S extends z.ZodType>(schema: S, system: string, user: string, maxTokens = 4000, opts: CallOptions = {}): Promise<LlmResult<z.infer<S>>> {
  const provider = llmProvider();
  if (provider === null) return { ok: false, error: "no LLM configured" };
  const cache = responseCache(provider, schema, system, user, maxTokens, opts);
  const hit = cache?.read();
  if (hit) return hit;
  const r = provider === "ollama" ? await ollamaStructured(schema, system, user, maxTokens, opts) : await anthropicStructured(schema, system, user, maxTokens, opts);
  if (r.ok) cache?.write(r.value);
  return r;
}

/**
 * Opt-in read-through cache for evaluation replays: with CLAIMCHECK_LLM_CACHE_DIR set, every successful response is kept
 * as a JSON file named by the SHA-256 of provider, model, system prompt, user prompt, output JSON schema, max tokens and
 * temperature, and an identical later call is answered from it (still validated by the schema). Failures are never
 * cached. Unset (the default), nothing is read or written. An unreadable or invalid cache file counts as a miss.
 */
function responseCache<S extends z.ZodType>(provider: string, schema: S, system: string, user: string, maxTokens: number, opts: CallOptions) {
  const dir = process.env.CLAIMCHECK_LLM_CACHE_DIR?.trim();
  if (!dir) return null;
  const key = createHash("sha256")
    .update(JSON.stringify({ provider, model: opts.model ?? llmModel(), system, user, schema: z.toJSONSchema(schema), maxTokens, temperature: opts.temperature ?? null }))
    .digest("hex");
  const file = path.join(dir, `${key}.json`);
  return {
    read(): LlmResult<z.infer<S>> | null {
      try {
        const checked = schema.safeParse((JSON.parse(readFileSync(file, "utf8")) as { value: unknown }).value);
        return checked.success ? { ok: true, value: checked.data } : null;
      } catch {
        return null;
      }
    },
    write(value: unknown) {
      try {
        mkdirSync(dir, { recursive: true });
        writeFileSync(file, JSON.stringify({ provider, model: opts.model ?? llmModel(), value }));
      } catch {
        /* a cache that can't be written is only a cache miss next time */
      }
    },
  };
}

/** E14: extract candidate voice settings. Callers must independently locate every evidence quote before display or output. */
export async function llmProposeVoiceProfile(brand: Brand, samples: VoiceSample[]): Promise<LlmResult<z.infer<typeof VoiceProfileResponse>>> {
  const { system, user } = buildVoiceProfilePrompt(brand, samples);
  return structured(VoiceProfileResponse, system, user, 6000);
}

/**
 * Ollama's generate API with a JSON-schema `format` (grammar-constrained decoding); thinking is off for latency.
 * Not /api/chat: there, `think: false` silently disables the `format` constraint (seen with Ollama 0.30 + qwen3.5).
 */
async function ollamaStructured<S extends z.ZodType>(schema: S, system: string, user: string, maxTokens: number, opts: CallOptions): Promise<LlmResult<z.infer<S>>> {
  const jsonSchema = z.toJSONSchema(schema);
  try {
    const response = await fetch(`${ollamaUrl()}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
      body: JSON.stringify({
        model: opts.model ?? llmModel(),
        stream: false,
        think: false,
        keep_alive: ollamaKeepAlive(),
        format: jsonSchema,
        options: { temperature: opts.temperature ?? 0, num_predict: maxTokens, ...(opts.contextTokens ? { num_ctx: opts.contextTokens } : {}) },
        system: `${system}\n\nRespond only with JSON matching this JSON Schema:\n${JSON.stringify(jsonSchema)}`,
        prompt: user,
      }),
    });
    if (!response.ok) return { ok: false, error: response.status === 404 ? "local model not found" : `Ollama error ${response.status}` };
    const body = (await response.json()) as { response?: string; done_reason?: string };
    if (body.done_reason === "length") return { ok: false, error: "output truncated" };
    let parsed: unknown;
    try {
      // Tolerate a markdown fence in case a model/server combination ignores the format constraint.
      parsed = JSON.parse((body.response ?? "").trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/, "$1"));
    } catch {
      return { ok: false, error: "unparseable output" };
    }
    const checked = schema.safeParse(parsed);
    return checked.success ? { ok: true, value: checked.data } : { ok: false, error: "output failed validation" };
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") return { ok: false, error: "timed out" };
    return { ok: false, error: "local LLM unreachable" };
  }
}

/**
 * Hosted calls get at least this output budget whatever the caller asked for: on the hosted models the model's reasoning
 * comes out of the same `max_tokens` cap, so a small cap truncates the answer. Unused budget costs nothing. The local
 * (Ollama) path keeps the caller's value (thinking is off there).
 */
export const HOSTED_MIN_MAX_TOKENS = 16_000;

async function anthropicStructured<S extends z.ZodType>(schema: S, system: string, user: string, maxTokens: number, opts: CallOptions): Promise<LlmResult<z.infer<S>>> {
  try {
    // create(), not parse(): parse() validates inside the SDK and throws one generic error for truncated, refused and
    // invalid output alike. Here the stop reason is checked first, then the text is parsed and validated, as for Ollama.
    const response = await getClient().messages.create({
      model: opts.model ?? llmModel(),
      max_tokens: Math.max(maxTokens, HOSTED_MIN_MAX_TOKENS),
      system,
      messages: [{ role: "user", content: user }],
      output_config: { format: zodOutputFormat(schema), effort: "low" },
      ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
    });
    if (response.stop_reason === "refusal") return { ok: false, error: "model declined" };
    if (response.stop_reason === "max_tokens") return { ok: false, error: "output truncated" };
    const text = response.content.find((block) => block.type === "text")?.text;
    if (text === undefined) return { ok: false, error: "unparseable output" };
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, error: "unparseable output" };
    }
    const checked = schema.safeParse(parsed);
    return checked.success ? { ok: true, value: checked.data } : { ok: false, error: "output failed validation" };
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return { ok: false, error: "invalid API key" };
    if (error instanceof Anthropic.RateLimitError) return { ok: false, error: "rate limited" };
    if (error instanceof Anthropic.APIConnectionTimeoutError) return { ok: false, error: "timed out" };
    if (error instanceof Anthropic.APIError) return { ok: false, error: `API error ${error.status ?? ""}`.trim() };
    return { ok: false, error: "LLM call failed" };
  }
}

/* ------------------------------ Drafting ------------------------------ */

const DraftOut = z.object({
  subject: z.string(),
  preheader: z.string(),
  body: z.string(),
  usedSourceIds: z.array(z.string()),
});

/** Drafting options used by the fabrication stress test (F6c): sampling temperature, voice intensity, extra asks. */
export interface DraftOptions extends CallOptions {
  voice?: "neutral" | "strong";
  /** Extra things the marketer asks for (some may have no source). */
  requests?: string;
  /** What the check refused in an earlier draft of this campaign (lib/generate/accept.ts `rejectionBrief`). */
  rejected?: string;
}

/**
 * Sampling temperature for a repeat draft on the local model. Measured on Nov 16, 2026 with the default local model,
 * 15 drafts per temperature over three sample campaigns: every draft differed at 0.3, 0.5 and 0.7, and the check
 * accepted 3, 3 and 1 of them. So the lowest of the three, with a few tries per click (see DECISIONS.md).
 */
export const REDRAFT_TEMPERATURE = 0.3;
/**
 * Model drafts tried on one Regenerate click before falling back to the template; each takes about 4 to 9 s locally.
 * A discarded draft goes back to the model with what the check refused, which raised the share of clicks that returned
 * an accepted model draft from 9 of 24 to 17 of 24 in the same measurement.
 */
export const REDRAFT_ATTEMPTS = 3;

/**
 * Options for a Regenerate click. The local model runs at temperature 0 by default, so the same campaign gives the
 * same draft again; a repeat samples instead. Hosted models already vary between calls, and the current ones reject
 * the parameter, so they get no override. The draft is still accepted only if the deterministic check passes it.
 */
export function redraftOptions(): DraftOptions {
  return llmProvider() === "ollama" ? { temperature: REDRAFT_TEMPERATURE } : {};
}

/** Models often write "Wi\u2011Fi" with a non-breaking hyphen; the text a marketer gets uses a plain one. */
const plainHyphens = (text: string) => text.replace(/[\u2010\u2011]/g, "-");

export async function llmGenerateDraft(campaign: Campaign, registry: Registry, opts: DraftOptions = {}): Promise<LlmResult<GeneratedDraft>> {
  const property = getProperty(campaign.propertyId, registry);
  const system = buildDrafterPrompt(campaign, registry, opts.voice);
  const user = `Campaign: audience "${campaign.audience}", intent "${campaign.offerIntent}", send ${campaign.sendDate}, booking ${formatWindow(campaign.bookingWindow)}, stay ${formatWindow(campaign.stayWindow)}. Address: ${property.addressLine.replace(" (fictional)", "")}.${travelerProfileSentence(campaign) ? ` ${travelerProfileSentence(campaign)}` : ""}\n\nApproved, in-scope sources (the only facts you may use):\n${drafterSourceBrief(campaign, registry)}\n\n${opts.requests ? `\n\nThe marketer also asks: ${opts.requests}` : ""}${opts.rejected ? `\n\nYour previous draft was rejected by the fact checker. Write the email again and leave these out or correct them exactly as stated:\n${opts.rejected}` : ""}\n\nWrite the email. Separate body paragraphs with blank lines. List the source IDs you used.`;
  const r = await structured(DraftOut, system, user, 4000, { model: opts.model, temperature: opts.temperature });
  if (!r.ok) return r;
  return {
    ok: true,
    value: {
      draft: { subject: plainHyphens(r.value.subject), preheader: plainHyphens(r.value.preheader), body: plainHyphens(r.value.body) },
      usedSourceIds: r.value.usedSourceIds,
      notes: ["Drafted by the LLM from in-scope approved sources; the verifier re-checks it from scratch."],
      injected: null,
      generator: "llm",
    },
  };
}

/* ------------------------------ Extraction ------------------------------ */

const KINDS = ["money", "no_fee", "percent", "multiplier", "points", "feature", "date_range", "restricted_phrase"] as const;
const LlmClaim = z.object({
  part: z.enum(["subject", "preheader", "body"]),
  quote: z.string(),
  kind: z.enum(KINDS),
  claimType: z.enum(["rate", "fee", "offer", "loyalty_perk", "property_fact", "brand_rule", "legal_rule"]),
  amount: z.number().nullable(),
  currency: z.enum(["USD", "EUR"]).nullable(),
  perNight: z.boolean().nullable(),
  isTotal: z.boolean().nullable(),
  number: z.number().nullable(),
  featureName: z.string().nullable(),
  complimentary: z.boolean().nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  dateRole: z.enum(["stay", "booking", "unknown"]).nullable(),
  category: z.enum(["guarantee", "superlative", "comparison"]).nullable(),
});
const ExtractOut = z.object({ claims: z.array(LlmClaim) });

/**
 * The lexicon feature a model-supplied name names, matched as the rule extractor matches it (lib/extract/families.ts):
 * a synonym as a whole word or phrase, or its plain plural, never inside another word ("spacious" is not the spa).
 */
function featureIdFor(name: string | null): string | null {
  if (!name) return null;
  const n = name.toLowerCase();
  const names = (s: string) => findPhrase(n, s).length > 0 || (/[a-rt-z]$/i.test(s) && findPhrase(n, `${s}s`).length > 0);
  // Longest synonym wins, as in the rule extractor ("rooftop pool" is the rooftop pool, not the generic pool).
  const hit = features
    .flatMap((f) => f.synonyms.filter(names).map((s) => ({ f, s })))
    .sort((a, b) => b.s.length - a.s.length)[0];
  return hit?.f.id ?? null;
}

function toValue(c: z.infer<typeof LlmClaim>): NormalizedValue | null {
  const v: unknown = (() => {
    switch (c.kind) {
      case "money":
        return c.amount == null
          ? null
          : { kind: "money", amount: c.amount, currency: c.currency ?? "USD", per: c.perNight ? "night" : "unspecified", role: c.claimType === "fee" ? "fee" : c.claimType === "offer" ? "package" : "rate", qualifier: c.isTotal ? "total" : "exact" };
      case "no_fee":
        return { kind: "no_fee", feeName: "fee" };
      case "percent":
        return c.number == null ? null : { kind: "percent", value: c.number, member: c.claimType === "loyalty_perk" };
      case "multiplier":
        return c.number == null ? null : { kind: "multiplier", value: c.number };
      case "points":
        return c.number == null ? null : { kind: "points", value: c.number };
      case "feature": {
        const id = featureIdFor(c.featureName ?? c.quote);
        return { kind: "feature", featureId: id, name: (c.featureName ?? c.quote).toLowerCase(), complimentary: Boolean(c.complimentary) };
      }
      case "date_range":
        return c.endDate ? { kind: "date_range", start: c.startDate, end: c.endDate, role: c.dateRole ?? "unknown" } : null;
      case "restricted_phrase":
        return { kind: "restricted_phrase", category: c.category ?? "superlative", phrase: c.quote.toLowerCase() };
    }
  })();
  const parsed = NormalizedValue.safeParse(v);
  return parsed.success ? parsed.data : null;
}

const restrictedCue = new RegExp(
  `(?<![\\w#])(?:${restrictedLanguageCues.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?!\\w)`,
  "i",
);

/** Bodies longer than this go to the extraction pass in paragraph-aligned pieces of at most about this many characters. */
export const EXTRACT_PIECE_CHARS = 2000;

/**
 * The body's pieces for the extraction pass, as [start, end) offsets into the body: the whole body when it is at most
 * `max` characters; otherwise paragraphs (split at blank lines) packed in order into pieces of at most `max` characters.
 * A paragraph longer than `max` is split at sentence ends; a single sentence longer than `max` stays whole.
 */
export function extractionPieces(body: string, max = EXTRACT_PIECE_CHARS): Array<{ start: number; end: number }> {
  if (body.length <= max) return [{ start: 0, end: body.length }];
  const paragraphs: Array<{ start: number; end: number }> = [];
  let last = 0;
  for (const m of body.matchAll(/\n[ \t]*\n\s*/g)) {
    paragraphs.push({ start: last, end: m.index });
    last = m.index + m[0].length;
  }
  paragraphs.push({ start: last, end: body.length });
  const units = paragraphs.flatMap((p) =>
    p.end - p.start <= max ? [p] : splitSentences(body.slice(p.start, p.end)).map((x) => ({ start: p.start + x.start, end: p.start + x.end })),
  );
  const pieces: Array<{ start: number; end: number }> = [];
  for (const u of units) {
    if (!body.slice(u.start, u.end).trim()) continue;
    const cur = pieces.at(-1);
    if (cur && u.end - cur.start <= max) cur.end = u.end;
    else pieces.push({ ...u });
  }
  return pieces.length ? pieces : [{ start: 0, end: body.length }];
}

/**
 * Second extraction pass. Claims are located verbatim in the text; anything unlocatable or invalid is dropped. A body
 * longer than EXTRACT_PIECE_CHARS is sent in pieces (one call each, in order; the subject and preheader go with the first
 * piece only), so the answer for a long email is not cut off by the output budget. A quote is located inside the range
 * of the piece it came from. If any call fails, the whole pass fails.
 */
export async function llmExtractClaims(draft: EmailDraft, campaign: Campaign, registry: Registry = staticRegistry): Promise<LlmResult<Claim[]>> {
  const system =
    "You extract factual marketing claims from hotel emails: prices, fees, 'no fee' statements, discounts, points multipliers, bonus points, perks and amenities, date ranges, and superlative/guarantee/comparison language (wording such as 'best', 'lowest', 'guaranteed', 'cheaper than'; slogans and taglines without such wording are not claims). Quote each claim exactly as written (a short span, verbatim). Do not judge truth. Dates as YYYY-MM-DD; infer years relative to the send date.";
  const answers: Array<{ claim: z.infer<typeof LlmClaim>; range: { start: number; end: number } | null }> = [];
  for (const [i, piece] of extractionPieces(draft.body).entries()) {
    const body = draft.body.slice(piece.start, piece.end);
    const user =
      i === 0
        ? `Send date: ${campaign.sendDate}.\n\nSUBJECT: ${draft.subject}\nPREHEADER: ${draft.preheader}\nBODY:\n${body}`
        : `Send date: ${campaign.sendDate}.\n\nBODY:\n${body}`;
    const r = await structured(ExtractOut, system, user);
    if (!r.ok) return r;
    for (const claim of r.value.claims) {
      if (claim.part === "body") answers.push({ claim, range: piece });
      // A later piece was not shown the subject or preheader, so a claim it places there is not trusted.
      else if (i === 0) answers.push({ claim, range: null });
    }
  }

  const ruleClaims = extractClaims(draft, { registry, campaign });
  const out: Claim[] = [];

  for (const { claim: c, range } of answers) {
    const text: string = draft[c.part as EmailPart];
    if (!text || !c.quote.trim()) continue;

    const occurrences: number[] = [];
    let idx = range?.start ?? 0;
    const limit = range?.end ?? text.length;
    while (true) {
      const pos = text.indexOf(c.quote, idx);
      if (pos === -1 || pos + c.quote.length > limit) break;
      occurrences.push(pos);
      idx = pos + 1;
    }
    if (!occurrences.length) continue;

    const quoteLen = c.quote.length;
    const ruleClaimsInPart = ruleClaims.filter((rc) => rc.part === c.part);
    let start: number | undefined;
    if (occurrences.length > 1) {
      start = occurrences.find((occStart) => {
        const occEnd = occStart + quoteLen;
        return !ruleClaimsInPart.some((rc) => occStart < rc.end && rc.start < occEnd);
      });
      if (start === undefined) continue;
    } else {
      start = occurrences[0];
    }

    const value = toValue(c);
    if (!value) continue;

    const sentences = splitSentences(text);
    const si = sentences.find((s) => start >= s.start && start < s.end)?.index ?? 0;
    if (value.kind === "feature" && value.featureId && !featureById.has(value.featureId)) continue;
    // The LLM's label is not trusted on its own: restricted language must actually appear in the quote.
    if (value.kind === "restricted_phrase" && !restrictedCue.test(c.quote)) continue;

    let claimValue = value;
    let claimType = c.claimType;

    let crossCheckFailed = false;
    if (c.kind === "money") {
      const nums = numbersWrittenIn(c.quote);
      if (c.amount == null || !nums.some((n) => Math.abs(n - c.amount!) < 0.005)) {
        crossCheckFailed = true;
      }
    } else if (c.kind === "percent" || c.kind === "multiplier" || c.kind === "points") {
      const nums = numbersWrittenIn(c.quote);
      if (c.number == null || !nums.some((n) => Math.abs(n - c.number!) < 0.005)) {
        crossCheckFailed = true;
      }
    } else if (c.kind === "date_range") {
      const hits = findDates(c.quote, campaign.sendDate);
      if (!c.endDate || !hits.some((h) => !h.invalid && h.endDate === c.endDate)) {
        crossCheckFailed = true;
      }
    }

    if (crossCheckFailed) {
      claimValue = {
        kind: "feature",
        featureId: null,
        name: UNREVIEWED_LLM_VALUE,
        complimentary: false,
        unreviewed: true,
      };
      claimType = "property_fact";
    }

    out.push({
      id: `llm-${c.part}-${start}-${start + c.quote.length}`,
      part: c.part,
      start,
      end: start + c.quote.length,
      text: c.quote,
      sentenceId: `${c.part}:${si}`,
      claimType,
      value: claimValue,
      subjectRefs: [],
      confidence: 0.7,
      extractor: "llm",
    });
  }
  return { ok: true, value: out };
}

/* ------------------------------ Voice rubric ------------------------------ */

const VoiceOut = z.object({
  dimensions: z.array(z.object({
    id: z.enum(["funny_serious", "formal_casual", "respectful_irreverent", "enthusiastic_matter_of_fact"]),
    position: z.number().int().min(1).max(5),
    quote: z.string(),
    rewrite: z.string(),
  })).length(4),
});

export async function llmScoreVoice(draft: EmailDraft, brandId: BrandId, registry: Registry = staticRegistry): Promise<LlmResult<VoiceScore>> {
  const brand = getBrand(brandId, registry);
  const system = `Score only the four tone positions for ${brand.name} on a 1–5 pole scale. Dimensions: ${TONE_DIMENSIONS.map((d) => `${d.id}: 1 ${d.first}, 5 ${d.second}`).join("; ")}. Brand targets: ${TONE_DIMENSIONS.map((d) => `${d.id} ${brand.toneTargets[d.id].target}`).join("; ")}. For each dimension, give a verbatim quote from subject, preheader or body and a suggested rewrite of the sentence containing it. Keep every factual claim and value unchanged. Return exactly one entry for each dimension.`;
  const r = await structured(VoiceOut, system, `SUBJECT: ${draft.subject}\nPREHEADER: ${draft.preheader}\nBODY:\n${draft.body}`, 2000);
  if (!r.ok) return r;
  if (new Set(r.value.dimensions.map((d) => d.id)).size !== TONE_DIMENSIONS.length) return { ok: false, error: "incomplete tone rubric" };
  const tone: VoiceDimension[] = TONE_DIMENSIONS.map((def) => {
    const row = r.value.dimensions.find((d) => d.id === def.id)!;
    const target = brand.toneTargets[def.id].target;
    const evidence = (["subject", "preheader", "body"] as const).flatMap((part) => {
      const start = row.quote ? draft[part].indexOf(row.quote) : -1;
      return start < 0 ? [] : [{ part, start, end: start + row.quote.length, text: row.quote }];
    }).slice(0, 1);
    const located = evidence[0];
    const sentence = located && splitSentences(draft[located.part]).find((s) => located.start >= s.start && located.end <= s.end);
    const suggestion = sentence && row.rewrite.trim() ? filterSuggestion(sentence.text, row.rewrite.trim()) : undefined;
    return { id: def.id, label: def.label, layer: "tone", position: row.position, target,
      score: toneScore(row.position, target), estimate: "llm",
      explanation: `LLM position ${row.position}/5; ${brand.shortName}'s target is ${target}/5.`,
      evidence, ...(suggestion ? { suggestion } : {}) };
  });
  return { ok: true, value: assembleVoice(brandId, scoreMechanics(draft, brand, registry), tone, "llm") };
}
