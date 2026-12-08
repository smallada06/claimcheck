import type { DayOfWeek, Source } from "@/lib/domain/schemas";
import type { RawClaim } from "./families";
import type { Sentence } from "./text";

const DAY_MAP: Record<string, DayOfWeek> = {
  sunday: "sun",
  sun: "sun",
  monday: "mon",
  mon: "mon",
  tuesday: "tue",
  tue: "tue",
  tues: "tue",
  wednesday: "wed",
  wed: "wed",
  thursday: "thu",
  thu: "thu",
  thur: "thu",
  thurs: "thu",
  friday: "fri",
  fri: "fri",
  saturday: "sat",
  sat: "sat",
};

const ALL_DAYS: DayOfWeek[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  twenty: 20,
  "twenty-one": 21,
  thirty: 30,
};

function parseNum(raw: string): number {
  const lower = raw.toLowerCase().trim();
  if (WORD_NUMBERS[lower] !== undefined) return WORD_NUMBERS[lower];
  const n = parseInt(lower, 10);
  return Number.isNaN(n) ? 0 : n;
}

const CUE_WORDS = new Set([
  "stay", "stays", "night", "nights", "nightly",
  "rate", "rates", "room", "rooms", "getaway", "getaways",
  "arrival", "arrivals",
]);

function buildDayRange(startDay: DayOfWeek, endDay: DayOfWeek): DayOfWeek[] {
  const si = ALL_DAYS.indexOf(startDay);
  const ei = ALL_DAYS.indexOf(endDay);
  if (si === -1 || ei === -1) return [];
  const res: DayOfWeek[] = [];
  let curr = si;
  while (true) {
    res.push(ALL_DAYS[curr]);
    if (curr === ei) break;
    curr = (curr + 1) % 7;
  }
  return res;
}

export function extractOfferConditions(
  text: string,
  _sentences: Sentence[],
  sources: Source[],
): RawClaim[] {
  const out: RawClaim[] = [];
  const priority = 65;

  // Collect offer match terms to prevent extracting day phrases inside offer names
  const offerTerms = sources
    .filter((s) => s.claimType === "offer")
    .flatMap((s) => s.matchTerms.map((t) => t.toLowerCase()));

  function overlapsOfferName(start: number, end: number): boolean {
    const sub = text.slice(start, end).toLowerCase();
    for (const ot of offerTerms) {
      if (ot.includes(sub) && ot.length > sub.length) {
        // Check if this occurrence is actually part of that offer term in text
        const windowStart = Math.max(0, start - ot.length);
        const windowEnd = Math.min(text.length, end + ot.length);
        const window = text.slice(windowStart, windowEnd).toLowerCase();
        if (window.includes(ot)) return true;
      }
    }
    return false;
  }

  // 1. stay_days
  // Recognized day phrases:
  // - "Sunday–Thursday", "Sun–Thu", "Sunday to Thursday"
  // - "Friday and Saturday", "Friday & Saturday", "Friday or Saturday", "Fri & Sat", "Fri and Sat"
  // - "weeknight(s)", "weekday(s)" (= Sun-Thu nights)
  // - "weekend(s)", "weekend stays", "weekend nights" (= Fri, Sat)
  // - "any night", "every night", "seven nights a week", "7 nights a week"
  // - single days: "Friday", "Saturday", etc.

  const DAY_NAME_RE = "Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sun|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat";
  const DAY_PHRASE_PATTERNS: Array<{
    re: RegExp;
    getDays: (m: RegExpMatchArray) => DayOfWeek[];
  }> = [
    {
      re: new RegExp(`\\b(${DAY_NAME_RE})\\s*(?:[–\\-]|to)\\s*(${DAY_NAME_RE})\\b`, "gi"),
      getDays: (m) => {
        const s = DAY_MAP[m[1].toLowerCase()];
        const e = DAY_MAP[m[2].toLowerCase()];
        return s && e ? buildDayRange(s, e) : [];
      },
    },
    {
      re: new RegExp(`\\b(${DAY_NAME_RE})\\s*(?:and|&|or|\\/)\\s*(${DAY_NAME_RE})\\b`, "gi"),
      getDays: (m) => {
        const d1 = DAY_MAP[m[1].toLowerCase()];
        const d2 = DAY_MAP[m[2].toLowerCase()];
        return d1 && d2 ? [d1, d2] : [];
      },
    },
    {
      re: /\bweeknights?\b/gi,
      getDays: () => ["sun", "mon", "tue", "wed", "thu"],
    },
    {
      re: /\bweekdays?\b/gi,
      getDays: () => ["sun", "mon", "tue", "wed", "thu"],
    },
    {
      re: /\bweekends?\b/gi,
      getDays: () => ["fri", "sat"],
    },
    {
      // "any night" is every night, unless it is bounded: "any night from Sunday through Thursday".
      re: new RegExp(`\\b(?:any|every)\\s+night(?:\\s+(?:from|between)\\s+(${DAY_NAME_RE})\\s*(?:[–\\-]|to|through|thru|and)\\s*(${DAY_NAME_RE}))?\\b`, "gi"),
      getDays: (m) => {
        if (!m[1]) return [...ALL_DAYS];
        const s = DAY_MAP[m[1].toLowerCase()];
        const e = DAY_MAP[m[2].toLowerCase()];
        return s && e ? buildDayRange(s, e) : [];
      },
    },
    {
      re: /\b(?:seven|7)\s+nights\s+a\s+week\b/gi,
      getDays: () => [...ALL_DAYS],
    },
    {
      re: new RegExp(`\\b(${DAY_NAME_RE})\\b`, "gi"),
      getDays: (m) => {
        const d = DAY_MAP[m[1].toLowerCase()];
        return d ? [d] : [];
      },
    },
  ];

  for (const { re, getDays } of DAY_PHRASE_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const matchStart = m.index!;
      const matchEnd = matchStart + m[0].length;

      // Never inside an offer name or event phrase (e.g. possessive "Saturday's")
      if (text.slice(matchStart, matchEnd + 2).endsWith("'s")) continue;
      if (overlapsOfferName(matchStart, matchEnd)) continue;

      const days = getDays(m);
      if (!days.length) continue;

      // Check whether followed within two words by a cue word
      // Or if the phrase itself already ends in a cue word (e.g. "any night", "every night")
      const phraseLower = m[0].toLowerCase();

      const after = text.slice(matchEnd);
      // Look at the tokens immediately following
      const tokenMatch = /^[^\S\r\n]+([A-Za-z]+)(?:[^\S\r\n]+([A-Za-z]+))?/i.exec(after);

      let spanEnd = matchEnd;
      let hasCue = false;

      if (tokenMatch) {
        const w1 = tokenMatch[1].toLowerCase();
        const w2 = tokenMatch[2]?.toLowerCase();
        if (CUE_WORDS.has(w1)) {
          hasCue = true;
          spanEnd = matchEnd + tokenMatch[0].indexOf(tokenMatch[1]) + tokenMatch[1].length;
          if (w2 && CUE_WORDS.has(w2)) {
            // Include consecutive cue words, e.g. "night stays"
            spanEnd = matchEnd + tokenMatch[0].length;
          }
        } else if (w2 && CUE_WORDS.has(w2)) {
          // One filler word, then cue word: e.g. "on stays"
          hasCue = true;
          spanEnd = matchEnd + tokenMatch[0].length;
        }
      }

      if (!hasCue && (/^(?:any|every) night\b/.test(phraseLower) || phraseLower.includes("nights a week"))) {
        hasCue = true;
        spanEnd = matchEnd;
      }

      // If neither cue words follow nor phrase is self-contained night phrase, skip
      if (!hasCue) continue;

      // Check if inside event phrase: e.g., "Saturday's ... Sessions" or followed by capitalized title words
      const rest = text.slice(spanEnd, spanEnd + 30);
      if (/\s+[A-Z][a-z]+\s+(?:Sessions|Series|Party|Event|Takeover)\b/.test(rest)) continue;

      out.push({
        start: matchStart,
        end: spanEnd,
        claimType: "offer",
        value: { kind: "stay_days", days },
        confidence: 0.9,
        priority,
      });
    }
  }

  // 2. min_stay
  const MIN_STAY_PATTERNS: Array<{
    re: RegExp;
    getNights: (m: RegExpMatchArray) => number;
  }> = [
    {
      re: /\bno\s+minimum\s+(?:night\s+)?stay(?:\s+required)?\b/gi,
      getNights: () => 1,
    },
    {
      re: /\b(?:a\s+)?(\d+|one|two|three|four|five|seven)-night\s+minimum\b/gi,
      getNights: (m) => parseNum(m[1]),
    },
    {
      re: /\bminimum\s+(?:stay\s+of\s+)?(\d+|one|two|three|four|five|seven)\s+nights?\b/gi,
      getNights: (m) => parseNum(m[1]),
    },
    {
      re: /\bminimum\s+(\d+|one|two|three|four|five|seven)-night\s+stay\b/gi,
      getNights: (m) => parseNum(m[1]),
    },
    {
      re: /\bstays\s+of\s+(\d+|one|two|three|four|five|seven)\s+nights?\s+or\s+more\b/gi,
      getNights: (m) => parseNum(m[1]),
    },
    {
      re: /\bstays\s+of\s+(\d+)\+\s*nights?\b/gi,
      getNights: (m) => parseNum(m[1]),
    },
    {
      re: /\b(\d+)\+\s*nights?\b/gi,
      getNights: (m) => parseNum(m[1]),
    },
    {
      re: /\b(?:(?:a\s+)?(?:one|1)-night\s+stays?\s+(?:receive|receives|get|gets|qualify\s+for|qualifies\s+for|earn|earns|are\s+eligible\s+for|is\s+eligible\s+for))\b/gi,
      getNights: () => 1,
    },
    {
      re: /\b(?:a\s+)?single\s+night\s+(?:qualifies|qualify|is\s+eligible|are\s+eligible)\b/gi,
      getNights: () => 1,
    },
    {
      re: /\b(?:book|reserve)\s+just\s+(?:one|1)\s+night\b/gi,
      getNights: () => 1,
    },
  ];

  for (const { re, getNights } of MIN_STAY_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const start = m.index!;
      const end = start + m[0].length;
      const nights = getNights(m);
      if (nights > 0) {
        out.push({
          start,
          end,
          claimType: "offer",
          value: { kind: "min_stay", nights },
          confidence: 0.9,
          priority,
        });
      }
    }
  }

  // 3. blackout
  for (const m of text.matchAll(new RegExp("\\bno\\s+" + "blackout\\s+dates?\\b", "gi"))) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "blackout", none: true },
      confidence: 0.9,
      priority,
    });
  }

  // Positive blackout for fix re-checks
  for (const m of text.matchAll(/\bblackout(?:\s+dates(?::|(?:\\s+apply:?))?)?\s+([A-Za-z]+\s+\d{1,2}(?:,\s+\d{4})?\s*[–\-]\s*[A-Za-z]+\s+\d{1,2}(?:,\s+\d{4})?)\b/gi)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "blackout", none: false },
      confidence: 0.9,
      priority,
    });
  }

  // 4. refund
  // Cancellation terms (e.g. flexible, refundable, non-refundable)
  const REFUND_PATTERNS: Array<{
    re: RegExp;
    refundable: boolean;
  }> = [
    { re: new RegExp("\\bfree\\s+" + "cancellation\\b", "gi"), refundable: true },
    { re: /\bfully\s+refundable\b/gi, refundable: true },
    { re: /\bcancel\s+anytime\b/gi, refundable: true },
    { re: /\bcancel\s+for\s+free\b/gi, refundable: true },
    { re: /\bflexible\s+cancellation\b/gi, refundable: true },
    { re: /\bprepaid\s+(?:and|&)\s+non-?refundable\b/gi, refundable: false },
    { re: /\bnon-?refundable\b/gi, refundable: false },
    { re: /\bprepaid\b/gi, refundable: false },
  ];

  for (const { re, refundable } of REFUND_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const start = m.index!;
      const end = start + m[0].length;
      out.push({
        start,
        end,
        claimType: "offer",
        value: { kind: "refund", refundable },
        confidence: 0.9,
        priority,
      });
    }
  }

  // 5. advance_purchase
  // "book (at least) N days ahead / in advance", "N-day advance purchase", "no advance purchase required"
  const NUM_WORDS = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|twenty-one|thirty";
  const ADV_AHEAD = new RegExp(
    `(?:(?:(?:even\\s+when|when|if)\\s+(?:you\\s+)?)?(?:book|booking|booked|reserve|reserving|reserved)\\s+)?((?:at\\s+least\\s+)?(?:(?:\\d+|${NUM_WORDS})\\s+days?|(?:a|one|two|three|four|\\d+)\\s+weeks?)\\s+(?:ahead|in\\s+advance|before\\s+(?:arrival|check-in|your\\s+stay)))`,
    "gi",
  );
  for (const m of text.matchAll(ADV_AHEAD)) {
    const full = m[0];
    const inner = m[1];
    const offset = full.indexOf(inner);
    const start = m.index! + offset;
    const end = start + inner.length;

    // "a week ahead" is seven days.
    const numMatch = /(\d+|[a-z-]+)\s+(day|week)/i.exec(inner);
    const n = numMatch ? (/^an?$/i.test(numMatch[1]) ? 1 : parseNum(numMatch[1])) : 0;
    const days = numMatch && /week/i.test(numMatch[2]) ? n * 7 : n;
    out.push({
      start,
      end,
      claimType: "offer",
      value: { kind: "advance_purchase", days },
      confidence: 0.9,
      priority,
    });
  }

  const ADV_DAY = new RegExp(`\\b(\\d+|${NUM_WORDS})-day\\s+advance\\s+purchase\\b`, "gi");
  for (const m of text.matchAll(ADV_DAY)) {
    const days = parseNum(m[1]);
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "advance_purchase", days },
      confidence: 0.9,
      priority,
    });
  }

  for (const m of text.matchAll(/\bno\s+advance\s+purchase(?:\s+required)?\b/gi)) {
    out.push({
      start: m.index!,
      end: m.index! + m[0].length,
      claimType: "offer",
      value: { kind: "advance_purchase", days: 0 },
      confidence: 0.9,
      priority,
    });
  }

  return out;
}
