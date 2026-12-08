import { PRIORITY } from "./priorities";
import type { RawClaim } from "./families";

/**
 * Contact points extraction (R6.7 item 2).
 * Emails normalize to mailto:<address> (lowercased).
 * Phone numbers normalize to tel:+<E.164 digits> (US numbers without country code get +1).
 * Contact claims are link claims (kind "link", claimType "link") so the link pipeline and owners apply.
 */

// Email regex: standard address with domain, optional mailto: prefix
const EMAIL_RE = /(?:mailto:)?\b([a-zA-Z0-9._%+-]+@((?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}))\b/gi;

// Phone number formats:
// US: (NXX) NXX-XXXX, NXX-NXX-XXXX, NXX.NXX.XXXX, +1 NXX NXX XXXX, +1 (NXX) NXX-XXXX, 1-800-NXX-XXXX
// International: +CC … with 8–15 digits (e.g. a +351 number written in groups)
const PHONE_RE =
  /(?:\+(?:1[\s.-]?(?:\(\d{3}\)|\d{3})|[2-9]\d{0,2})(?:[\s.-]?\d+){2,6}|(?<!\w)1[\s.-](?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b|(?<!\w)(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b)/g;

// Exclusions:
const PRECEDING_PRICE = /\p{Sc}\s*$/u;
const FOLLOWING_PRICE = /^\s*(?:USD|EUR|dollars|euros)\b/i;
const PRECEDING_ROOM = /\b(?:rooms?|suites?|ste|rm|unit|apt|#)\s*$/i;
const FOLLOWING_POINTS = /^\s*(?:bonus\s+)?(?:points|pts)\b/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const YEAR_RANGE = /^\d{4}\s*[-–—]\s*\d{4}$/;
const NUMERIC_DATE = /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/;
const POSTAL_CODE = /^(?:\d{5}(?:-\d{4})?|\d{4}-\d{3})$/;

export function extractContacts(text: string): RawClaim[] {
  const out: RawClaim[] = [];

  // 1. Email addresses
  for (const m of text.matchAll(EMAIL_RE)) {
    const raw = m[1];
    const host = m[2].toLowerCase();
    const start = m.index!;
    const end = start + m[0].length;
    out.push({
      start,
      end,
      claimType: "link",
      value: { kind: "link", url: `mailto:${raw.toLowerCase()}`, host },
      confidence: 0.99,
      priority: PRIORITY.link,
    });
  }

  // 2. Phone numbers
  for (const m of text.matchAll(PHONE_RE)) {
    const raw = m[0];
    const start = m.index!;
    const end = start + raw.length;

    // Check context exclusions
    const before = text.slice(Math.max(0, start - 20), start);
    const after = text.slice(end, Math.min(text.length, end + 20));

    if (PRECEDING_PRICE.test(before) || FOLLOWING_PRICE.test(after)) continue;
    if (PRECEDING_ROOM.test(before)) continue;
    if (FOLLOWING_POINTS.test(after)) continue;

    // Check pattern exclusions
    const trimmed = raw.trim();
    if (ISO_DATE.test(trimmed) || YEAR_RANGE.test(trimmed) || NUMERIC_DATE.test(trimmed) || POSTAL_CODE.test(trimmed)) {
      continue;
    }
    if (trimmed.includes(",")) continue; // numbers like "1,000"

    const digits = raw.replace(/\D/g, "");

    let normalizedE164: string | null = null;
    if (raw.startsWith("+")) {
      if (digits.length >= 8 && digits.length <= 15) {
        normalizedE164 = `+${digits}`;
      }
    } else if (raw.startsWith("1") && digits.length === 11) {
      normalizedE164 = `+${digits}`;
    } else if (digits.length === 10) {
      normalizedE164 = `+1${digits}`;
    }

    if (!normalizedE164) continue;

    out.push({
      start,
      end,
      claimType: "link",
      value: { kind: "link", url: `tel:${normalizedE164}`, host: "" },
      confidence: 0.99,
      priority: PRIORITY.link,
    });
  }

  return out;
}
