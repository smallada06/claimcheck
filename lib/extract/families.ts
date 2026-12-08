import {
  PER_PERSON_CUES,
  PLACEHOLDER_TYPE_HINTS,
  REFERENCE_PRICE_BEFORE_CUES,
  restrictedPhrasePatterns,
  SAVINGS_AFTER_CUES,
  SAVINGS_BEFORE_CUES,
} from "@/data/lexicon";
import type { Brand, Currency, Feature, NormalizedValue, Source } from "@/lib/domain/schemas";
import { dateRole, findDates } from "./dates";
import { escapeRegExp, findPhrase, parseCount, parseNumberWords, type Sentence } from "./text";
import { PRIORITY } from "./priorities";

/**
 * Rule-based pattern families. Each family scans one email part and returns raw claims with offsets
 * relative to that part. Families are generic: they rely on regular expressions and on the lexicons and
 * registry names in /data, never on specific test emails.
 */

export interface RawClaim {
  start: number;
  end: number;
  claimType: import("@/lib/domain/schemas").ClaimType;
  value: NormalizedValue;
  /** Registry sources named by this claim itself (offer/program names). */
  refs?: string[];
  confidence: number;
  /** Higher wins when two claims overlap. */
  priority: number;
}

export { PRIORITY } from "./priorities";

export { extractPartnerMarks } from "./partner";

/* ------------------------------------------------------------------ */
/* Placeholders and links                                              */
/* ------------------------------------------------------------------ */

/** "[NEEDS SOURCE: what is missing]" — the drafter's marker for a fact it could not source (F6a). */
const PLACEHOLDER_RE = /\[\s*needs[\s_-]+source\b\s*:?\s*([^\]]*)\]/gi;

export function extractPlaceholders(text: string): RawClaim[] {
  const out: RawClaim[] = [];
  for (const m of text.matchAll(PLACEHOLDER_RE)) {
    const need = m[1].trim() || "unspecified fact";
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: PLACEHOLDER_TYPE_HINTS.find((h) => h.pattern.test(need))!.claimType,
      value: { kind: "placeholder", need },
      confidence: 1,
      priority: PRIORITY.placeholder,
    });
  }
  return out;
}

/** http(s) URLs, "www." addresses, and bare domains followed by a path (F5). */
const URL_RE =
  /\b(?:javascript:[^\s<>"'\]]+|data:[^\s<>"'\]]+|file:\/\/\/[^\s<>"'\]]+|(?:https?:\/\/|www\.)[^\s<>()"'\]]+)|\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|co|example|travel|hotel|hotels|eu|pt|uk|info|biz)\/[^\s<>()"'\]]*/gi;
const URL_TRAILING = /[.,;:!?'"\u2019\u201d]+$/;

/** Canonical form for matching against the link repository: https, lower-case host without "www.", no query, fragment or trailing slash. */
export function normalizeUrl(raw: string): { url: string; host: string; key: string } | null {
  const trimmed = raw.replace(URL_TRAILING, "");
  try {
    if (/^(?:javascript:|data:|file:)/i.test(trimmed)) {
      const u = new URL(trimmed);
      const host = u.protocol.replace(/:$/, "");
      return { url: trimmed, host, key: trimmed.toLowerCase() };
    }
    const u = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    return { url: trimmed, host, key: `${host}${path}`.toLowerCase() };
  } catch {
    return null;
  }
}

export function extractLinks(text: string): RawClaim[] {
  const out: RawClaim[] = [];
  for (const m of text.matchAll(URL_RE)) {
    const n = normalizeUrl(m[0]);
    if (!n) continue;
    const isSpecial = /^(?:javascript|data|file)$/i.test(n.host);
    if (!n.host.includes(".") && !isSpecial) continue;
    out.push({
      start: m.index!,
      end: m.index! + n.url.length,
      claimType: "link",
      value: { kind: "link", url: n.url, host: n.host },
      confidence: 0.99,
      priority: PRIORITY.link,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Restricted phrases (superlatives, guarantees, comparisons)          */
/* ------------------------------------------------------------------ */

/** The restricted-phrase patterns, compiled once (matchAll copies the regex, so sharing one is safe). */
const RESTRICTED_RES = restrictedPhrasePatterns.map(({ category, pattern }) => ({ category, re: new RegExp(`(?<![\\w])(?:${pattern})`, "gi") }));

export function extractRestricted(text: string, sentences: Sentence[]): RawClaim[] {
  const out: RawClaim[] = [];
  for (const s of sentences) {
    for (const { category, re } of RESTRICTED_RES) {
      for (const m of s.text.matchAll(re)) {
        const raw = m[0].replace(/[\s.,;:!?'-]+$/, "");
        const start = s.start + m.index!;
        out.push({
          start,
          end: start + raw.length,
          claimType: "legal_rule",
          value: { kind: "restricted_phrase", category, phrase: raw.toLowerCase() },
          confidence: 0.9,
          priority: PRIORITY.restricted,
        });
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Money                                                               */
/* ------------------------------------------------------------------ */

/**
 * A US dollar or euro amount. A "$" written after letters ("C$", "A$", "HK$") is another dollar the registry does not
 * model, so it is not read here (the safety net's ANY_PRICE_SOURCE sends it to a person); "US$" is read as US dollars.
 */
const MONEY_RE =
  /(?:((?<![A-Za-z])US\$|(?<![A-Za-z])\$|€|\bUSD\s?|\bEUR\s?)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?)|(?:\b(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s?(?:(dollars|euros|USD|EUR)\b|(€)))/gi;

const SUFFIX_RE =
  /^(?:\s*(?:\/\s?(?:night|nt)\b|(?:per|a|each)\s+(?:room\s+)?(?:per\s+)?night\b|nightly\b|for\s+(?:a\s+|the\s+)?(?:\w+)[- ]nights?(?:\s+stay)?\b|for\s+\w+\s+nights\b|per\s+stay\b|for\s+the\s+weekend\b))?(?:\s*(?:total|all-in|all in)\b)?/i;

/**
 * A period other than a night or a stay written right after a price ("$289 a week", "weekly", "per hour", "for the whole
 * week"): the price is not a nightly price, so no nightly record may back it.
 */
const PERIOD_AFTER =
  /^\s*(?:(?:per|a|an|each)\s+(week|month|hour|year)\b|\/\s?(wk|week|mo|month|hr|hour)\b|(weekly|monthly|hourly|yearly|annually)\b|for\s+(?:a|an|one|the|the\s+whole|the\s+entire|a\s+whole|a\s+full)\s+(week|month)\b(?![- ]?(?:end|long))|for\s+(?:a|an|one|the)\s+(week|month)[- ]long\b)/i;
const PERIOD_OF: Record<string, "week" | "month" | "hour" | "year"> = {
  week: "week", wk: "week", weekly: "week", month: "month", mo: "month", monthly: "month",
  hour: "hour", hr: "hour", hourly: "hour", year: "year", yearly: "year", annually: "year",
};

function currencyOf(symbol: string): Currency {
  const s = symbol.trim().toUpperCase();
  return s === "€" || s.startsWith("EUR") ? "EUR" : "USD";
}

const FEE_AFTER =
  /^\s*(?:in\s+)?(?:(?:per|a|each)[\s-]+night\s+|nightly\s+|daily\s+|per\s+stay\s+)?(?:(destination|resort|amenity|facility|urban|service|parking|valet|pet|cleaning|booking)\s+)?(?:parking\s+)?(?:fee|charge|surcharge)s?\b/i;
/** What an unnamed fee is for, named earlier in its sentence. */
const FEE_SUBJECT_IN_SENTENCE = /\b(pets?|dogs?|cats?|parking|valet|cleaning)\b(?![\s\S]*\b(?:pets?|dogs?|cats?|parking|valet|cleaning)\b)/i;
const FEE_BEFORE = /\b(destination|resort|amenity|facility|urban|service|parking|valet|pet|cleaning)?\s*(?:fee|charge|surcharge)s?\s*(?:of|is|are|:)?\s*$/i;
// "parking is $18", "valet: $55", "self-parking in our garage is $18", "underground parking costs €15".
const PARKING_BEFORE = /\b(valet(?:\s+parking)?|parking)(?:\s+(?:in|at|on)\s+(?:our|the)\s+[\w-]+)?\s*(?:is|are|costs?|runs?|:|\bat\b)?\s*(?:(?:just|only)\s+)?(?:(?:optional|available)\s+(?:at|for)?\s*)?$/i;
const CREDIT_AFTER =
  /^\s*(?:(?:daily|nightly|per night|per stay)\s+)?(?:(dining|food and beverage|f&b|bistro|restaurant|spa|resort|property|hotel|bar)\s+)?credit\b/i;
const TOTAL_BEFORE =
  /\b(?:total(?:\s+price|\s+cost)?|all[- ]in(?:\s+price)?|(?:total\s+)?with\s+(?:the\s+)?[a-z\s]*fee|includ(?:ing|es)\s+(?:the\s+|all\s+)?fees)\s*(?:(?:is|of|at|for|:)\s*)?(?:(?:just|only)\s*)?$/i;
const PRODUCT_AFTER =
  /^\s*(?:for\s+(?:a\s+|an\s+)?|for\s+)?(spa\s+treatment|dinner(?:\s+package)?|lunch|breakfast|parking|valet|massage|cabana|golf)\b/i;
const PRODUCT_BEFORE =
  /\b(spa\s+treatment|dinner(?:\s+package)?|lunch|breakfast|parking|valet|massage|cabana|golf)\s*(?:package\s+)?(?:total\s+)?(?:is|of|at|for|:)\s*$/i;
const FROM_BEFORE = /\b(?:from|starting at|starts at|start at|as low as|rates from|starting from)\s*(?:(?:just|only)\s*)?$/i;
const PACKAGE_WORDS = /\bpackage\b/i;

const NUMBER_WORDS_STR =
  "(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|a|an|and)";

const WORDS_MONEY_RE = new RegExp(
  `(?:((?<![A-Za-z])US\\$|(?<![A-Za-z])\\$|€|\\bUSD\\s?|\\bEUR\\s?)\\s*(${NUMBER_WORDS_STR}(?:[\\s-]+${NUMBER_WORDS_STR})*)(?![a-z]))|(?:\\b(${NUMBER_WORDS_STR}(?:[\\s-]+${NUMBER_WORDS_STR})*)\\s+(dollars|euros|USD|EUR)\\b)`,
  "gi",
);

const DIRECT_NEGATION_BEFORE = /\b(?:not|isn't|is not|aren't|are not|wasn't|was not|weren't|were not)\s*(?:(?:just|only)\s*)?$/i;
const UPPER_BOUND_BEFORE = /\b(under|less than|below|up to)\s*(?:(?:just|only)\s*)?$/i;
const RANGE_SEP = /^\s*(?:[–—-]|to)\s*$/i;

const PER_PERSON_AFTER = new RegExp(`^\\s*(?:${PER_PERSON_CUES.map(escapeRegExp).join("|")}|pp\\b|a\\s+head\\b)`, "i");
const REF_PRICE_BEFORE = new RegExp(`\\b(?:${REFERENCE_PRICE_BEFORE_CUES.map(escapeRegExp).join("|")})\\s*$`, "i");
const SAVINGS_BEFORE = new RegExp(
  `\\b(?:${SAVINGS_BEFORE_CUES.map(escapeRegExp).join("|")})\\s*(?:(?:up\\s+to|as\\s+much\\s+as)\\s*)?$`,
  "i",
);
const SAVINGS_AFTER = new RegExp(`^\\s*(?:(?:dollars|euros|usd|eur)\\s+)?(?:${SAVINGS_AFTER_CUES.map(escapeRegExp).join("|")})\\b(?!-)`, "i");
const TOTAL_CUE_AFTER =
  /^\s*(?:(?:per|a|each)\s+(?:room\s+)?night\b|nightly\b)?\s*[,(—–-]?\s*(?:total\b|all[- ]in\b|all in\b|inclusive\b|includ(?:ing|es)\s+(?:the\s+|all\s+)?(?:taxes|fees|mandatory|destination|resort)\b|with\s+(?:the\s+)?(?!(?:no|zero)\b)[a-z\s]*fee\b)\)?/i;

interface MoneyMatchToken {
  start: number;
  end: number;
  amount: number;
  currency: Currency;
  raw: string;
}

/** Nights a price is for: a count, or "both" ("€279 for both nights" is two nights). */
const nightCount = (w: string) => (/^both$/i.test(w) ? 2 : parseCount(w));

export function extractMoney(text: string, sentences: Sentence[]): RawClaim[] {
  const out: RawClaim[] = [];
  for (const s of sentences) {
    const tokens: MoneyMatchToken[] = [];
    for (const m of s.text.matchAll(MONEY_RE)) {
      const amountStr = (m[2] ?? m[4]).replace(/,/g, "");
      const cents = m[3] ?? m[5];
      const amount = Number(cents ? `${amountStr}.${cents}` : amountStr);
      const currency = currencyOf(m[1] ?? m[6] ?? m[7]);
      const start = m.index!;
      const end = start + m[0].replace(/\s+$/, "").length;
      tokens.push({ start, end, amount, currency, raw: m[0] });
    }
    for (const m of s.text.matchAll(WORDS_MONEY_RE)) {
      const words = (m[2] ?? m[3])?.trim();
      const amount = words ? parseNumberWords(words) : undefined;
      if (amount !== undefined) {
        const currency = currencyOf(m[1] ?? m[4]);
        const start = m.index!;
        const end = start + m[0].replace(/\s+$/, "").length;
        // "a USD 20 credit" contains a valid numeric price starting inside the
        // incidental "a USD" word match. Keep the numeric amount.
        if (!tokens.some((t) => start < t.end && t.start < end)) {
          tokens.push({ start, end, amount, currency, raw: m[0] });
        }
      }
    }
    tokens.sort((a, b) => a.start - b.start);
    const resolvedTokens = tokens.filter((t, idx) => {
      if (idx === 0) return true;
      return t.start >= tokens[idx - 1].end;
    });

    for (let i = 0; i < resolvedTokens.length; i++) {
      const token = resolvedTokens[i];
      const prevMoneyEnd = i > 0 ? resolvedTokens[i - 1].end : 0;
      const before = s.text.slice(Math.max(prevMoneyEnd, token.start - 40), token.start);

      // Directly negated price is not asserted as a price claim
      if (DIRECT_NEGATION_BEFORE.test(before)) {
        continue;
      }

      // Price ranges ("$159–$169", "$159 to $169", "between $159 and $169")
      const nextToken = resolvedTokens[i + 1];
      const between = nextToken ? s.text.slice(token.end, nextToken.start) : "";
      const isSpacedEmDash = /^\s+[—\u2014]\s+$/.test(between);
      const nextMoney = resolvedTokens[i + 2]?.start ?? s.text.length;
      const afterNext = nextToken ? s.text.slice(nextToken.end, nextMoney) : "";
      const nextHasTotal = TOTAL_CUE_AFTER.test(afterNext);
      const curHasTotal = TOTAL_CUE_AFTER.test(between);

      const isRange =
        Boolean(nextToken) &&
        !isSpacedEmDash &&
        !nextHasTotal &&
        !curHasTotal &&
        (RANGE_SEP.test(between) ||
          (/^\s*and\s*$/i.test(between) && /\b(?:between|range|from)\b/i.test(before)));

      const activeToken = isRange ? nextToken! : token;
      const nextMoneyStart = resolvedTokens[isRange ? i + 2 : i + 1]?.start ?? s.text.length;

      let localStart = token.start;
      let localEnd = activeToken.end;
      const after = s.text.slice(activeToken.end, nextMoneyStart);

      const fee = FEE_AFTER.exec(after);
      const credit = CREDIT_AFTER.exec(after);
      const feeBefore = FEE_BEFORE.exec(before);
      const parkingBefore = PARKING_BEFORE.exec(before);
      const prodAfter = PRODUCT_AFTER.exec(after);
      const prodBefore = PRODUCT_BEFORE.exec(before);
      const prodName = prodAfter ? prodAfter[1].toLowerCase() : prodBefore ? prodBefore[1].toLowerCase() : undefined;

      const perPersonMatch = PER_PERSON_AFTER.exec(after);
      const refBeforeMatch = REF_PRICE_BEFORE.exec(before);
      const isStruck = /~~$/.test(before) && /^~~/.test(after);
      const isAValue = /\ba\s*$/i.test(before) && /^\s*value\b/i.test(after);

      const saveBeforeMatch = SAVINGS_BEFORE.exec(before);
      const saveAfterMatch = SAVINGS_AFTER.exec(after);
      const isADiscount = /\ba\s*$/i.test(before) && /^\s*discount\b/i.test(after);
      const isUpToSavings = Boolean(
        UPPER_BOUND_BEFORE.test(before) ||
          /\b(?:up\s+to|as\s+much\s+as)\b/i.test(before) ||
          /\b(?:up\s+to|as\s+much\s+as)\b/i.test(s.text.slice(Math.max(0, token.start - 30), token.start)),
      );

      const totalAfterMatch = TOTAL_CUE_AFTER.exec(after);
      const suffix = SUFFIX_RE.exec(after)?.[0] ?? "";
      const suffixText = suffix.toLowerCase();
      const hasTotalSuffix = /\b(?:total|all[- ]in|all in)\b/i.test(suffixText);
      const hasTotalBefore = TOTAL_BEFORE.test(before);
      // "$324 a night including the $35 destination fee": the cue runs on past the next amount to the fee it names.
      // "$869 for both nights with the $70 in destination fees already counted": the same cue, with the stay's length between.
      const includesNextFee =
        (/^\s*(?:(?:per|a|each)\s+(?:room\s+)?night\b|nightly\b)?\s*,?\s*includ(?:ing|es)\s+(?:the\s+)?$/i.test(after) ||
          /^\s*(?:for\s+(?:the\s+|both\s+|all\s+)?(?:\w+\s+)?nights?\s+)?,?\s*(?:includ(?:ing|es)|with)\s+(?:the\s+|all\s+)?$/i.test(after)) &&
        /^[$€]?\s?\d+(?:[.,]\d{1,2})?\s*(?:in\s+)?(?:(?:per|a|each)[\s-]+night\s+|nightly\s+)?(?:destination|resort|amenity|facility|urban|service)\s+(?:fee|charge|surcharge)s?\b/i.test(s.text.slice(nextMoneyStart));
      const hasTotalAfter = Boolean(totalAfterMatch) || includesNextFee;
      const hasTotalWording = hasTotalSuffix || hasTotalBefore || hasTotalAfter;

      let per: "night" | "stay" | "unspecified" = "unspecified";
      let nights: number | undefined;
      const periodMatch = PERIOD_AFTER.exec(after);
      const period = periodMatch ? PERIOD_OF[(periodMatch.slice(1).find(Boolean) ?? "").toLowerCase()] : undefined;
      const scanText = totalAfterMatch ? totalAfterMatch[0].toLowerCase() : suffixText;
      if (/night\b|\/nt|nightly/.test(scanText) && !/nights/.test(scanText) && !/-night/.test(scanText)) per = "night";
      const nightsMatch = /(\w+)[- ]nights?/.exec(scanText) ?? /for\s+(\w+)\s+nights/.exec(scanText);
      if (nightsMatch && nightCount(nightsMatch[1])) {
        per = "stay";
        nights = nightCount(nightsMatch[1]);
      } else if (/per stay|weekend/.test(scanText)) per = "stay";

      if (!nights) {
        const sentenceNights = /(\w+)[- ]nights?(?:\s+stay)?\b|\bfor\s+(\w+)\s+nights\b/i.exec(s.text);
        if (sentenceNights) {
          const n = parseCount(sentenceNights[1] ?? sentenceNights[2]);
          if (n) {
            nights = n;
            if (per === "unspecified") per = "stay";
          }
        }
      }

      let role: "rate" | "package" | "fee" | "credit" | "savings" | "reference" | "per_person" = "rate";
      let feeName: string | undefined;
      let featureId: string | undefined;
      let isUpTo = false;

      if (prodName) {
        featureId = /spa/.test(prodName)
          ? "spa"
          : /dinner|lunch|breakfast/.test(prodName)
            ? "restaurant"
            : /parking|valet/.test(prodName)
              ? "parking"
              : prodName;
      }

      if (perPersonMatch) {
        role = "per_person";
        localEnd += perPersonMatch[0].length;
      } else if (refBeforeMatch) {
        role = "reference";
        localStart -= refBeforeMatch[0].length;
        if (suffix.length > 0) localEnd += suffix.replace(/\s+$/, "").length;
      } else if (isStruck) {
        role = "reference";
        localStart -= 2;
        localEnd += 2;
        if (suffix.length > 0) localEnd += suffix.replace(/\s+$/, "").length;
      } else if (isAValue) {
        role = "reference";
        const aMatch = /\ba\s*$/i.exec(before)!;
        const valMatch = /^\s*value\b/i.exec(after)!;
        localStart -= aMatch[0].length;
        localEnd += valMatch[0].length;
        if (suffix.length > 0) localEnd += suffix.replace(/\s+$/, "").length;
      } else if (saveBeforeMatch || saveAfterMatch || isADiscount) {
        role = "savings";
        isUpTo = isUpToSavings;
        if (saveBeforeMatch) localStart -= saveBeforeMatch[0].length;
        if (isADiscount) {
          const aMatch = /\ba\s*$/i.exec(before)!;
          localStart -= aMatch[0].length;
        }
        if (saveAfterMatch) {
          localEnd += saveAfterMatch[0].length;
          const afterSavings = after.slice(saveAfterMatch[0].length);
          const savingsSuffix = SUFFIX_RE.exec(afterSavings)?.[0] ?? "";
          if (savingsSuffix.length > 0) {
            localEnd += savingsSuffix.replace(/\s+$/, "").length;
            if (/night\b|\/nt|nightly/.test(savingsSuffix) && !/nights/.test(savingsSuffix) && !/-night/.test(savingsSuffix)) per = "night";
          }
        } else if (suffix.length > 0) {
          localEnd += suffix.replace(/\s+$/, "").length;
        }
      } else if (hasTotalWording) {
        role = "rate";
        if (totalAfterMatch) {
          localEnd += totalAfterMatch[0].replace(/\s+$/, "").length;
          if (/(?:per|a|each)\s+(?:room\s+)?night\b|nightly\b/i.test(totalAfterMatch[0])) per = "night";
        } else {
          localEnd += suffix.replace(/\s+$/, "").length;
        }
        if (per === "stay" || PACKAGE_WORDS.test(before) || PACKAGE_WORDS.test(after.slice(0, 30))) role = "package";
      } else if (fee) {
        role = "fee";
        // A bare "fee" takes what it is for from its sentence ("Pets are welcome for a one-time $150 fee").
        const subject = fee[1] ?? FEE_SUBJECT_IN_SENTENCE.exec(s.text.slice(0, token.start))?.[1];
        feeName = `${subject ? `${/^(?:pets?|dogs?|cats?)$/i.test(subject) ? "pet" : subject.toLowerCase()} ` : ""}fee`;
        localEnd += fee[0].length;
      } else if (credit) {
        role = "credit";
        const kind = (credit[1] ?? "").toLowerCase();
        featureId = /spa/.test(kind) ? "spa_credit" : kind ? "dining_credit" : undefined;
        localEnd += credit[0].length;
      } else if (feeBefore && feeBefore[0].trim()) {
        role = "fee";
        feeName = `${feeBefore[1] ? `${feeBefore[1].toLowerCase()} ` : ""}fee`;
        localEnd += suffix.length;
      } else if (parkingBefore) {
        role = "fee";
        feeName = `${parkingBefore[1].toLowerCase().startsWith("valet") ? "valet" : "parking"} fee`;
        localEnd += suffix.length;
      } else {
        localEnd += suffix.replace(/\s+$/, "").length;
        if (per === "stay" || PACKAGE_WORDS.test(before) || PACKAGE_WORDS.test(after.slice(0, 30))) role = "package";
      }

      let qualifier: "from" | "exact" | "total" | "upper_bound" = "exact";
      if (hasTotalWording && role !== "savings" && role !== "reference" && role !== "per_person") qualifier = "total";
      else if (isUpTo || UPPER_BOUND_BEFORE.test(before)) qualifier = "upper_bound";
      else if (FROM_BEFORE.test(before)) qualifier = "from";

      let claimType: import("@/lib/domain/schemas").ClaimType = "rate";
      if (role === "fee") claimType = "fee";
      else if (role === "rate" || role === "reference") claimType = "rate";
      else claimType = "offer";

      const start = s.start + localStart;
      const end = s.start + localEnd;
      // Preserve the written order so a descending range cannot verify as an ascending one.
      const range = isRange ? { min: token.amount, max: activeToken.amount } : undefined;
      const upperBound = qualifier === "upper_bound" ? UPPER_BOUND_BEFORE.exec(before) : null;

      out.push({
        start,
        end,
        claimType,
        value: {
          kind: "money",
          amount: range ? range.min : token.amount,
          currency: token.currency,
          per,
          role,
          qualifier,
          ...(upperBound ? { boundInclusive: upperBound[1].toLowerCase() === "up to" } : {}),
          ...(isUpTo ? { upTo: true } : {}),
          nights,
          feeName,
          featureId,
          ...(range ? { range } : {}),
          ...(period ? { period } : {}),
        },
        confidence: 0.95,
        priority: PRIORITY.money,
      });

      if (isRange) {
        i++;
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Percentages, multipliers, points, mechanics, "no fee"               */
/* ------------------------------------------------------------------ */

const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const UNITS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
/** "twenty-five" → 25; digits pass through. */
export function wordsToNumber(w: string): number | undefined {
  const t = w.toLowerCase().trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const [a, b] = t.split(/[\s-]+/);
  if (TENS[a] !== undefined) return TENS[a] + (b ? (UNITS[b] ?? NaN) : 0);
  return b ? undefined : UNITS[a];
}
const PERCENT_RE =
  /(?<![\d.,])\b(\d{1,3}(?:\.\d+)?|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-](?:one|two|three|four|five|six|seven|eight|nine))?|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|five)\s?(?:%|percent\b|per cent\b)(\s+off\b)?/gi;

// "N% bonus points", "N% more points", "a N% bonus on base points", "N% extra on your base points".
const BONUS_POINTS_AFTER = /^\s*(?:more|extra|bonus|additional)\s+(?:bonus\s+)?(?:(?:on|in)\s+(?:your\s+|the\s+)?)?(?:base\s+)?(?:marriott\s+bonvoy\s+|bonvoy\s+)?points\b/i;
const UP_TO_BEFORE = /\bup\s+to\s*$/i;
/** "Half off", "half price", "half-priced": 50% off. */
const HALF_RE = /\bhalf[-\s]?(?:off|price[ds]?)\b/gi;
/** A three-digit percentage is a discount only when the words around it say so ("100% off", "save 100%"). */
const DISCOUNT_AFTER = /^\s*(?:discount|savings?)\b/i;
const DISCOUNT_BEFORE = /\b(?:save|saving|savings\s+of)\s+(?:up\s+to\s+)?$/i;

export function extractPercent(text: string, sentences: Sentence[]): RawClaim[] {
  const out: RawClaim[] = [];
  for (const s of sentences) {
    const matches: Array<{ index: number; text: string; number: string; off: boolean }> = [
      ...[...s.text.matchAll(PERCENT_RE)].map((m) => ({ index: m.index!, text: m[0], number: m[1], off: Boolean(m[2]) })),
      ...[...s.text.matchAll(HALF_RE)].map((m) => ({ index: m.index!, text: m[0], number: "50", off: true })),
    ];
    for (const m of matches) {
      if (/^[a-z]/i.test(m.number) && !/percent|per cent/i.test(m.text)) continue;
      const after = s.text.slice(m.index + m.text.length, m.index + m.text.length + 30);
      if (/^\s*(?:cheaper|less|lower)\s+than\b/i.test(after)) continue; // comparison; handled as restricted phrase
      const before = s.text.slice(Math.max(0, m.index - 40), m.index);
      if (Number(m.number) >= 100 && !m.off && !DISCOUNT_AFTER.test(after) && !DISCOUNT_BEFORE.test(before)) continue;
      const member = /\bmembers?\b/i.test(before) || /^\s*(?:\w+\s+){0,3}member rates?\b/i.test(after);
      // "N% bonus points" / "N% more points": a bonus on earned points (elite benefit), not a price discount.
      const bonusPoints = !m.off && BONUS_POINTS_AFTER.test(after);
      const upToMatch = UP_TO_BEFORE.exec(before);
      const upTo = Boolean(upToMatch);
      const localStart = upToMatch ? m.index - upToMatch[0].length : m.index;
      const start = s.start + localStart;
      out.push({
        start,
        end: s.start + m.index + m.text.length + (bonusPoints ? BONUS_POINTS_AFTER.exec(after)![0].length : 0),
        claimType: member || bonusPoints ? "loyalty_perk" : "offer",
        value: {
          kind: "percent",
          value: wordsToNumber(m.number) ?? Number(m.number),
          member,
          ...(bonusPoints ? { bonusPoints } : {}),
          ...(upTo ? { upTo: true } : {}),
        },
        confidence: 0.9,
        priority: PRIORITY.percent,
      });
    }
  }
  return out;
}

const MULT_WORDS: Record<string, number> = { double: 2, twice: 2, triple: 3, quadruple: 4 };

export function extractMultipliers(text: string): RawClaim[] {
  const out: RawClaim[] = [];
  // "2x points", "double points", "twice the points", and the verb form: "doubles / triples your (base) points".
  const re =
    /\b(?:(\d)\s?[x×]|(double|triple|quadruple|twice)(?:\s+the)?|(doubles|triples|quadruples)\s+(?:your|the|all)?)\s+(?:the\s+)?(?:base\s+)?(?:marriott\s+bonvoy\s+|bonvoy\s+)?points\b/gi;
  for (const m of text.matchAll(re)) {
    const value = m[1] ? Number(m[1]) : MULT_WORDS[(m[2] ?? m[3].replace(/s$/, "")).toLowerCase()];
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "loyalty_perk",
      value: { kind: "multiplier", value },
      confidence: 0.95,
      priority: PRIORITY.multiplier,
    });
  }
  return out;
}

export function extractPoints(text: string): RawClaim[] {
  const out: RawClaim[] = [];
  const re = /\b(\d{1,3}(?:,\d{3})+|\d{3,7})\s+(?:bonus\s+)?(?:marriott\s+bonvoy\s+|bonvoy\s+)?points\b/gi;
  for (const m of text.matchAll(re)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "loyalty_perk",
      value: { kind: "points", value: Number(m[1].replace(/,/g, "")) },
      confidence: 0.9,
      priority: PRIORITY.points,
    });
  }
  return out;
}

const NUMBER_WORDS_SEQ = new RegExp(
  `\\b${NUMBER_WORDS_STR}(?:[\\s-]+${NUMBER_WORDS_STR})*\\b`,
  "gi",
);

/**
 * Cross-check helper for LLM claims: extracts every number written in the text span.
 * Reuses the rule extractor's number/money regexes, number-word parser, multiplier words and multiplier notation.
 */
export function numbersWrittenIn(text: string): number[] {
  const nums: number[] = [];
  // 1. Digits with optional thousands separators and decimals
  for (const m of text.matchAll(/(?:^|[^0-9a-zA-Z.])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?![0-9a-zA-Z.])/g)) {
    const raw = m[1].replace(/,/g, "");
    const val = Number(raw);
    if (!Number.isNaN(val)) nums.push(val);
  }
  // 2. Multipliers with x/X: e.g. 2X, 2x, 3x
  for (const m of text.matchAll(/\b(\d+(?:\.\d+)?)\s*[x\u00d7]\b/gi)) {
    const val = Number(m[1]);
    if (!Number.isNaN(val)) nums.push(val);
  }
  // 3. Multiplier words: double, twice, triple, quadruple
  for (const m of text.matchAll(/\b(double|twice|triple|quadruple)\b/gi)) {
    const val = MULT_WORDS[m[1].toLowerCase()];
    if (val !== undefined) nums.push(val);
  }
  // 4. Number words parsed via parseNumberWords and wordsToNumber
  for (const m of text.matchAll(NUMBER_WORDS_SEQ)) {
    const parsed = parseNumberWords(m[0]);
    if (parsed !== undefined) nums.push(parsed);
    const wVal = wordsToNumber(m[0]);
    if (wVal !== undefined && !Number.isNaN(wVal)) nums.push(wVal);
  }
  return [...new Set(nums)];
}

export function extractMechanics(text: string): RawClaim[] {
  const out: RawClaim[] = [];
  const families: Array<[RegExp, "third_night_free" | "two_for_one"]> = [
    [/\b(?:(?:third|3rd)\s+night\s+(?:is\s+)?(?:free|on\s+us|on\s+the\s+house|complimentary|costs\s+nothing|at\s+no\s+(?:extra\s+)?(?:cost|charge))|(?:your\s+)?(?:third|3rd)\s+night\s+(?:for\s+)?free|(?:free|complimentary)\s+(?:third|3rd)\s+night|(?:stay|book)\s+(?:three|3)(?:\s+nights)?(?:\s+in\s+a\s+row)?,?\s+(?:and\s+)?pay\s+(?:for\s+)?(?:two|2))\b/gi, "third_night_free"],
    [/\b(?:two[- ]for[- ]one|2[- ]for[- ]1|buy\s+one,?\s+get\s+one(?:\s+free)?|bogo|two\s+(?:[a-z]+\s+)?for\s+the\s+price\s+of\s+one)\b/gi, "two_for_one"],
  ];
  for (const [re, value] of families) {
    for (const m of text.matchAll(re)) {
      out.push({
        start: m.index!,
        end: m.index! + m[0].length,
        claimType: "offer",
        value: { kind: "mechanic", value },
        confidence: 0.9,
        priority: PRIORITY.mechanic,
      });
    }
  }
  return out;
}

export function extractNoFee(text: string): RawClaim[] {
  const out: RawClaim[] = [];
  const re =
    /\b(?:no\s+(?:(?:daily|nightly)\s+)?(?:(resort|destination|hidden|amenity|facility|booking|extra|surprise|mandatory)\s+)?fees?|no\s+(?:(?:daily|nightly)\s+)?(resort|destination|hidden|amenity|facility|mandatory)\s+(?:charges?|surcharges?)|(resort|destination)[- ]fee[- ]free|without\s+(?:any\s+)?(resort|destination|hidden|mandatory)\s+fees?)\b/gi;
  for (const m of text.matchAll(re)) {
    const word = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? "").toLowerCase();
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "fee",
      value: { kind: "no_fee", feeName: word ? `${word} fee` : "fee" },
      confidence: 0.9,
      priority: PRIORITY.noFee,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

export function extractDates(
  text: string,
  sentences: Sentence[],
  reference: string,
  options?: { region?: import("@/lib/domain/schemas").Region; sources?: Source[] },
): RawClaim[] {
  const out: RawClaim[] = [];
  for (const s of sentences) {
    for (const h of findDates(s.text, reference, options)) {
      const role = dateRole(s.text.slice(0, h.start + (h.startDate === null ? h.end - h.start : 0)), h.inlineRole);
      out.push({
        start: s.start + h.start,
        end: s.start + h.end,
        claimType: "offer",
        value: { kind: "date_range", start: h.startDate, end: h.endDate, role, ...(h.vague ? { vague: true } : {}), ...(h.invalid ? { invalid: true } : {}) },
        confidence: h.inlineRole || h.startDate === null ? 0.75 : 0.9,
        priority: PRIORITY.date,
      });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Registry names, brand terms, features                               */
/* ------------------------------------------------------------------ */

/** Offer and loyalty program names from the registry's matchTerms. */
export function extractOfferRefs(text: string, sources: Source[]): RawClaim[] {
  const bySpan = new Map<string, RawClaim>();
  for (const src of sources) {
    if (src.claimType !== "offer" && src.claimType !== "loyalty_perk") continue;
    for (const term of src.matchTerms) {
      for (const hit of findPhrase(text, term)) {
        const key = `${hit.start}:${hit.end}`;
        const existing = bySpan.get(key);
        if (existing) {
          existing.refs = [...new Set([...(existing.refs ?? []), src.id])];
          continue;
        }
        bySpan.set(key, {
          ...hit,
          claimType: src.claimType,
          value: { kind: "offer_ref", name: text.slice(hit.start, hit.end) },
          refs: [src.id],
          confidence: 0.95,
          priority: PRIORITY.offerRef,
        });
      }
    }
  }
  return [...bySpan.values()];
}

/** Names that are no longer in use (retired program names), from brand_rule sources in the registry. */
export function extractRetiredTerms(text: string, sources: Source[]): RawClaim[] {
  const out: RawClaim[] = [];
  for (const src of sources) {
    if (src.claimType !== "brand_rule" || src.value.ruleKind !== "retired_terms") continue;
    for (const { term, replacement } of src.value.terms) {
      for (const hit of findPhrase(text, term)) {
        out.push({
          ...hit,
          claimType: "brand_rule",
          value: { kind: "retired_term", term: text.slice(hit.start, hit.end), replacement },
          confidence: 0.95,
          priority: PRIORITY.retiredTerm,
        });
      }
    }
  }
  return out;
}

export function extractBrandTerms(text: string, brands: Brand[]): RawClaim[] {
  const out: RawClaim[] = [];
  for (const b of brands) {
    for (const term of b.exclusiveTerms) {
      for (const hit of findPhrase(text, term)) {
        out.push({
          ...hit,
          claimType: "brand_rule",
          value: { kind: "brand_term", term },
          confidence: 0.95,
          priority: PRIORITY.brandTerm,
        });
      }
    }
  }
  return out;
}

/**
 * The full name of another brand or another hotel in the registry (one brand's name, or a sister hotel's name, in an
 * email for a different hotel): copy reused from another hotel's template. A campaign covers one hotel, so such a
 * name is a claim the verifier judges against that brand's naming rule or that hotel's own records. The campaign's own
 * brand and hotel names produce nothing, so a correct email gains no claim. Names come from the registry, never from a
 * list in code, and only full names match (a brand's short name or a partial hotel name does not).
 */
export function extractOtherNames(
  text: string,
  brands: Pick<Brand, "id" | "name">[],
  properties: Array<{ id: string; brandId: string; name: string }>,
  campaign: { brandId: string; propertyId: string },
): RawClaim[] {
  const out: RawClaim[] = [];
  const add = (name: string, entity: { kind: "brand" | "property"; id: string }) => {
    for (const hit of findPhrase(text, name)) {
      if (out.some((o) => o.start < hit.end && hit.start < o.end)) continue;
      out.push({
        ...hit,
        claimType: "brand_rule",
        value: { kind: "brand_term", term: text.slice(hit.start, hit.end), entity },
        confidence: 0.95,
        priority: PRIORITY.otherName,
      });
    }
  };
  // Hotels first, longest name first, so a long hotel name is one claim rather than a shorter name inside it.
  for (const p of [...properties].sort((a, b) => b.name.length - a.name.length)) if (p.id !== campaign.propertyId) add(p.name, { kind: "property", id: p.id });
  for (const b of brands) if (b.id !== campaign.brandId) add(b.name, { kind: "brand", id: b.id });
  return out;
}

const COMP_ADJACENT = /\b(?:free|complimentary)\s+(?:[\w-]+\s+)?$/i;
const COMP_INCLUDES = /\binclud(?:es|ing|ed)\b/i;
/** "Your status covers breakfast", "the package covers your parking": something else pays for it. */
const COMP_COVERS = /\bcovers\s+(?:your\s+|the\s+)?(?:[\w-]+\s+)?$/i;
const COMP_AFTER = /^\s*(?:(?:is|are)\s+|['’]s\s+)?(?:included|free|complimentary|on\s+us|on\s+the\s+house|at\s+no\s+(?:extra\s+)?(?:charge|cost)|for\s+free|free\s+of\s+charge)\b/i;

/** "X [up to ~30 chars of modifiers] is/are included|free|…" later in the same clause ("a town car to the station is included"). */
const COMP_LATER = /^[^.;:!?,]{0,32}?\b(?:is|are)\s+(?:always\s+|also\s+)?(?:available\s+)?(?:included|free|complimentary|on\s+us|on\s+the\s+house|at\s+no\s+(?:extra\s+|additional\s+)?(?:charge|cost))\b/i;
/** "…for every guest", "for all W guests", "for everyone". */
export const UNIVERSAL_RE = /\bfor\s+(?:every|all|each)\s+(?:[A-Za-z]+\s+)?(?:guests?|stays?|bookings?|visitors?|members?)\b|\bfor\s+everyone\b|\b(?:every|each|all)\s+(?:[A-Za-z]+\s+)?guests?\s+(?:gets?|enjoys?|receives?)\b/i;

const HEAD_STOP = new Set(["shuttle", "transfer", "car", "ride", "service", "services", "credit", "access", "room", "rooms", "set", "sets", "deck", "for", "two", "time", "night", "nights", "stay", "stays", "upgrade"]);
/**
 * Head-noun matching: the last word of a phrase ("high-speed internet" → "internet", "drink on arrival" → "drink")
 * mapped to the one feature whose synonyms end in that word. Ambiguous or generic heads ("service") map to nothing.
 */
export function featureByHeadNoun(phrase: string, features: Feature[]): Feature | undefined {
  // Plural → singular: "-es" only after s/x/z/ch/sh ("passes", "boxes"), else a bare "-s" ("bikes", "lounges").
  const stem = (w: string) =>
    w
      .toLowerCase()
      .replace(/[^a-z-]/g, "")
      .replace(/(?<=[a-z]{2}(?:s|x|z|ch|sh))es$/, "")
      .replace(/(?<=[a-z]{3}[^s])s$/, "");
  const words = phrase.split(/\s+/).filter(Boolean);
  const head = stem(words.at(-1) ?? "");
  if (!head || HEAD_STOP.has(head)) return undefined;
  const hits = new Set<Feature>();
  for (const f of features) {
    for (const syn of f.synonyms) {
      const last = stem(syn.split(/\s+/).at(-1) ?? "");
      if (last === head) hits.add(f);
    }
  }
  return hits.size === 1 ? [...hits][0] : undefined;
}

/** "free shuttle to <City> Airport": a transport noun whose stated destination is an airport. */
function transportToAirport(phrase: string, after: string, features: Feature[]): Feature | undefined {
  if (!/(?:^|\s)(?:shuttle|transfer|car|ride|pick-?up)s?$/i.test(phrase)) return undefined;
  if (!/^\s*(?:service\s+)?(?:to|from|to and from)\s+(?:[\w'-]+\s+){0,3}?airport\b/i.test(after)) return undefined;
  return features.find((f) => f.id === "airport_shuttle");
}

const CLAUSE_DELIM_GLOBAL = /[,;:.!?—–]|\b(?:but|however|although|while)\b/gi;
const CLAUSE_DELIM_FIRST = /[,;:.!?—–]|\b(?:but|however|although|while)\b/i;
const NEG_BEFORE = /\b(?:no|without|lacks?|lacking)\s+(?:an?\s+|the\s+|our\s+|any\s+)?$/i;
const VERB_NEG_BEFORE = /\b(?:don't|doesn't|didn't|do\s+not|does\s+not|did\s+not)\s+(?:offer|have|provide|include|feature)\s+(?:an?\s+|the\s+|our\s+|any\s+)?$/i;
const THERE_IS_NO_BEFORE = /\bthere(?:'s|\s+is|\s+are)\s+no\s+(?:an?\s+|the\s+|our\s+|any\s+)?$/i;
const NEG_AFTER = /^\s*(?:is|are|was|were)?\s*(?:not|never)\s*(?:available|offered|provided|open)\b|^\s*(?:is|are|was|were)?\s*(?:unavailable|closed)\b/i;

function isNonAirportDestination(after: string): boolean {
  const m = /^\s*(?:service\s+)?(?:to(?:\s+and\s+from)?|from|between|for)\s+(?:the\s+)?([\w'-]+(?:\s+[\w'-]+){0,3})/i.exec(after);
  if (!m) return false;
  const dest = m[1].toLowerCase();
  return !dest.includes("airport") && !dest.includes("terminal") && !dest.includes("flight") && !dest.includes("international");
}

/** Amenities and perks from the feature lexicon, flagged complimentary when free/included cues are nearby. */
export function extractFeatures(text: string, sentences: Sentence[], features: Feature[]): RawClaim[] {
  const synonyms = features
    .flatMap((f) => f.synonyms.map((syn) => ({ f, syn })))
    .sort((a, b) => b.syn.length - a.syn.length);
  const out: RawClaim[] = [];
  const taken: Array<[number, number]> = [];
  for (const { f, syn } of synonyms) {
    // A plain plural names the same thing ("DJs" for "DJ"); synonyms that already end in "s" are left as written.
    const hits = [...findPhrase(text, syn), ...(/[a-rt-z]$/i.test(syn) ? findPhrase(text, `${syn}s`) : [])].sort((a, b) => a.start - b.start);
    for (const hit of hits) {
      if (taken.some(([a, b]) => hit.start < b && a < hit.end)) continue;
      if (f.id === "airport_shuttle" && (syn === "shuttle" || syn === "shuttle service" || syn === "our shuttle" || syn === "the hotel shuttle")) {
        if (isNonAirportDestination(text.slice(hit.end))) {
          continue;
        }
      }
      taken.push([hit.start, hit.end]);
      const s = sentences.find((x) => hit.start >= x.start && hit.start < x.end);
      const sStart = s?.start ?? 0;
      const sEnd = s?.end ?? text.length;
      const sText = s ? s.text : text.slice(sStart, sEnd);
      const localStart = hit.start - sStart;
      const localEnd = hit.end - sStart;

      // Find clause boundaries within sentence
      let clauseStart = 0;
      for (const m of sText.slice(0, localStart).matchAll(CLAUSE_DELIM_GLOBAL)) {
        clauseStart = m.index! + m[0].length;
      }
      let clauseEnd = sText.length;
      const afterSlice = sText.slice(localEnd);
      const nextDelim = CLAUSE_DELIM_FIRST.exec(afterSlice);
      if (nextDelim) {
        clauseEnd = localEnd + nextDelim.index;
      }
      const clauseBefore = sText.slice(clauseStart, localStart);
      const clauseAfter = sText.slice(localEnd, clauseEnd);

      const isNegated =
        NEG_BEFORE.test(clauseBefore) ||
        VERB_NEG_BEFORE.test(clauseBefore) ||
        THERE_IS_NO_BEFORE.test(clauseBefore) ||
        NEG_AFTER.test(clauseAfter);

      const pre = text.slice(Math.max(sStart, hit.start - 28), hit.start);
      const post = text.slice(hit.end, Math.min(sEnd, hit.end + 22));
      const adjacent = COMP_ADJACENT.exec(pre);
      const complimentary = Boolean(adjacent) || COMP_INCLUDES.test(pre) || COMP_COVERS.test(pre) || COMP_AFTER.test(post) || COMP_LATER.test(text.slice(hit.end, sEnd));
      // "…for every guest" / "for all guests" claims the perk applies to everyone, not just an offer's bookers.
      const tail = text.slice(hit.end, Math.min(sEnd, hit.end + 60));
      const universal = UNIVERSAL_RE.test(tail);
      const start = adjacent && adjacent[0].length <= 16 ? hit.start - adjacent[0].length : hit.start;
      const name = text.slice(hit.start, hit.end);
      out.push({
        start,
        end: hit.end,
        claimType: f.kind === "amenity" ? "property_fact" : "offer",
        value: {
          kind: "feature",
          featureId: f.id,
          name: name.toLowerCase(),
          complimentary,
          ...(universal ? { universal } : {}),
          ...(isNegated ? { negated: true } : {}),
        },
        confidence: 0.85,
        priority: PRIORITY.feature,
      });
    }
  }
  return out;
}

const STOP = new Set([
  "and", "or", "with", "when", "for", "on", "at", "in", "to", "every", "each", "per", "from", "during", "if", "as",
  "is", "are", "this", "that", "all", "your", "you", "our", "by", "waiting", "plus", "the",
  "throughout", "everywhere", "daily", "nightly", "today", "tonight", "now", "here", "too", "while", "until", "through",
  "across", "always", "of",
]);

/** "free X" / "complimentary X" for things not in the feature lexicon (these usually have no source). */
export function extractGenericFree(text: string, features: Feature[]): RawClaim[] {
  const out: RawClaim[] = [];
  const synonyms = features.flatMap((f) => f.synonyms.map((syn) => ({ f, syn: syn.toLowerCase() })));
  for (const m of text.matchAll(/\b(free|complimentary)\s+((?:[A-Za-z&'-]+\s*){1,4})/gi)) {
    const words: string[] = [];
    for (const w of m[2].trim().split(/\s+/)) {
      const clean = w.replace(/[^A-Za-z&'-]/g, "");
      if (!clean || STOP.has(clean.toLowerCase())) break;
      words.push(clean);
      if (words.length === 3 || /[.,;:!?]$/.test(w)) break;
    }
    if (words[0]?.toLowerCase() === "of" ) continue;
    while (words.length && ["of", "a", "an"].includes(words.at(-1)!.toLowerCase())) words.pop();
    if (!words.length) continue;
    const phrase = words.join(" ").toLowerCase();
    if (synonyms.some(({ syn }) => new RegExp(`(?<![\\w])${escapeRegExp(syn)}(?![\\w])`, "i").test(phrase))) continue;
    if (/\b(?:cancellation|cancellations|cancel)\b/i.test(phrase)) continue;
    const start = m.index!;
    const end = text.indexOf(words.at(-1)!, start + m[1].length) + words.at(-1)!.length;
    const head = featureByHeadNoun(phrase, features) ?? transportToAirport(phrase, text.slice(end, end + 60), features);
    const tail = text.slice(end, end + 60);
    out.push({
      start,
      end,
      claimType: head?.kind === "amenity" ? "property_fact" : "offer",
      value: { kind: "feature", featureId: head?.id ?? null, name: phrase, complimentary: true, ...(UNIVERSAL_RE.test(tail) ? { universal: true } : {}) },
      confidence: head ? 0.7 : 0.6,
      priority: head ? PRIORITY.feature : PRIORITY.genericFree,
    });
  }
  // "X is/are free / complimentary / included / on us" for things not in the lexicon.
  const IS_FREE = /\b((?:[A-Za-z][A-Za-z&'-]*\s+){0,3}[A-Za-z][A-Za-z&'-]*)\s+(?:is|are)\s+(?:always\s+|also\s+|totally\s+|completely\s+)?(free|complimentary|included|on\s+us|on\s+the\s+house)\b/gi;
  const LEAD_STOP = new Set([...STOP, "a", "an", "the", "our", "your", "their", "its", "my", "it", "everything", "this", "that", "which", "what", "there", "here", "price", "rate", "rates", "prices", "fee", "fees", "tax", "taxes", "nothing",
    // Pronouns name nothing to check ("an upgrade when one is free": free means available here).
    "one", "ones", "some", "any", "both", "they", "them", "none"]);
  for (const m of text.matchAll(IS_FREE)) {
    const words = m[1].split(/\s+/);
    // keep the trailing noun phrase: drop everything up to the last stop word
    let i = words.length - 1;
    while (i > 0 && !LEAD_STOP.has(words[i - 1].toLowerCase())) i--;
    const np = words.slice(i).filter((w) => !LEAD_STOP.has(w.toLowerCase()));
    if (!np.length) continue;
    const phrase = np.join(" ").toLowerCase();
    if (synonyms.some(({ syn }) => new RegExp(`(?<![\\w])${escapeRegExp(syn)}(?![\\w])`, "i").test(phrase))) continue; // handled by extractFeatures
    if (/\b(?:tax|taxes|fee|fees|gratuity|cancellation|booking|registration|enrollment|membership|sign-?up)\b/i.test(phrase)) continue;
    const start = m.index! + m[1].lastIndexOf(np[0]);
    const end = m.index! + m[0].length;
    const head = featureByHeadNoun(phrase, features);
    const tail = text.slice(end, end + 60);
    out.push({
      start,
      end,
      claimType: head?.kind === "amenity" ? "property_fact" : "offer",
      value: { kind: "feature", featureId: head?.id ?? null, name: phrase, complimentary: true, ...(UNIVERSAL_RE.test(tail) ? { universal: true } : {}) },
      confidence: head ? 0.7 : 0.6,
      priority: head ? PRIORITY.feature : PRIORITY.genericFree,
    });
  }
  // "<park> for free": a verb/noun whose stem matches a feature synonym.
  for (const m of text.matchAll(/\b([A-Za-z]{4,})\s+for\s+free\b/gi)) {
    const word = m[1].toLowerCase();
    const hit = synonyms.find(({ syn }) => syn.startsWith(word));
    if (!hit) continue;
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: hit.f.kind === "amenity" ? "property_fact" : "offer",
      value: { kind: "feature", featureId: hit.f.id, name: word, complimentary: true },
      confidence: 0.7,
      priority: PRIORITY.feature,
    });
  }
  return out;
}

export { extractOfferConditions } from "./offer-conditions";
