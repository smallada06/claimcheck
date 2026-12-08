import { createHash } from "node:crypto";
import type { EmailDraft } from "@/lib/domain/schemas";

/**
 * Summary counts extracted during HTML canonicalization for UI display.
 */
export interface HtmlSummary {
  links: number;
  imageAltTexts: number;
  /** Images (not tracking pixels) with no alt text: their content can't be checked, so a person must look at them. */
  imagesWithoutAlt: number;
  hiddenBlocks: number;
  mergeFields: number;
}

const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

/** Never rendered to readers. `noscript` is kept: email clients don't run scripts, so its content can be visible. */
const DISCARDED_TAGS = new Set(["head", "script", "style", "template"]);

const PARAGRAPH_TAGS = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "table",
  "blockquote",
]);

const LINE_TAGS = new Set([
  "div",
  "tr",
  "section",
  "article",
  "header",
  "footer",
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  bull: "•",
  ndash: "–",
  mdash: "—",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  pound: "£",
  yen: "¥",
  cent: "¢",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  times: "×",
  divide: "÷",
  deg: "°",
  plusmn: "±",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
  percnt: "%",
  num: "#",
};

/**
 * Decode named and numeric entities (hex and decimal). Non-breaking spaces become regular spaces.
 */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z0-9]+);/g, (match, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = parseInt(entity.slice(2), 16);
      if (!isNaN(code)) {
        try {
          const char = String.fromCodePoint(code);
          return char === "\u00A0" ? " " : char;
        } catch {
          return match;
        }
      }
    } else if (entity.startsWith("#")) {
      const code = parseInt(entity.slice(1), 10);
      if (!isNaN(code)) {
        try {
          const char = String.fromCodePoint(code);
          return char === "\u00A0" ? " " : char;
        } catch {
          return match;
        }
      }
    } else {
      const lower = entity.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)) {
        return NAMED_ENTITIES[lower];
      }
    }
    return match;
  });
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (const m of raw.matchAll(attrRe)) {
    const key = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? "";
    attrs[key] = decodeEntities(val);
  }
  return attrs;
}

function isTrackingPixel(attrs: Record<string, string>): boolean {
  if (attrs.width !== undefined) {
    const w = parseFloat(attrs.width);
    if (!isNaN(w) && w <= 1) return true;
  }
  if (attrs.height !== undefined) {
    const h = parseFloat(attrs.height);
    if (!isNaN(h) && h <= 1) return true;
  }
  const style = attrs.style;
  if (style) {
    const wMatch = style.match(/\bwidth\s*:\s*(\d+(?:\.\d+)?)\s*(?:px|pt|%)?/i);
    if (wMatch && parseFloat(wMatch[1]) <= 1) return true;
    const hMatch = style.match(/\bheight\s*:\s*(\d+(?:\.\d+)?)\s*(?:px|pt|%)?/i);
    if (hMatch && parseFloat(hMatch[1]) <= 1) return true;
  }
  return false;
}

function isHiddenElement(attrs: Record<string, string>): boolean {
  if (attrs.hidden !== undefined) return true;
  const style = attrs.style;
  if (!style) return false;
  return (
    /\bdisplay\s*:\s*none\b/i.test(style) ||
    /\bmax-height\s*:\s*0(?:px|pt|%)?\b/i.test(style) ||
    /\bopacity\s*:\s*0(?:\.0*)?\b/i.test(style) ||
    /\bfont-size\s*:\s*0(?:px|pt|%)?\b/i.test(style) ||
    /\bmso-hide\s*:\s*all\b/i.test(style)
  );
}

/**
 * Normalizes text: NBSP -> space, whitespace runs collapsed, lines trimmed, at most one blank line between paragraphs.
 */
export function normalizeDraftText(text: string): string {
  const decodedNBSP = text.replace(/\u00A0/g, " ");
  const rawLines = decodedNBSP.split("\n");
  const cleanedLines: string[] = [];
  for (const line of rawLines) {
    const collapsed = line.replace(/[ \t\f\r]+/g, " ").trim();
    cleanedLines.push(collapsed);
  }

  const resultLines: string[] = [];
  let inBlank = false;
  for (const line of cleanedLines) {
    if (line.length === 0) {
      if (!inBlank && resultLines.length > 0) {
        resultLines.push("");
        inBlank = true;
      }
    } else {
      resultLines.push(line);
      inBlank = false;
    }
  }

  while (resultLines.length > 0 && resultLines[resultLines.length - 1] === "") {
    resultLines.pop();
  }
  return resultLines.join("\n");
}

interface LinkContext {
  href: string;
  text: string;
}

const MERGE_FIELD_RE = /\{\{[^{}]+\}\}|\*\|[^|*]+\|\*|%%[^%]+%%/g;

/**
 * A short fingerprint of an image's source, in letters only so that no extractor reads it as a number, price or link.
 * Two different sources give different fingerprints; the same source always gives the same one.
 */
function imageRef(src: string): string {
  const hex = createHash("sha256").update(src).digest("hex").slice(0, 16);
  return [...hex].map((h) => String.fromCharCode(97 + parseInt(h, 16))).join("");
}

/**
 * Canonicalizes an HTML email to an EmailDraft with summary counts.
 * Deterministic and dependency-free.
 */
export function canonicalizeHtmlEmailWithSummary(input: {
  subject: string;
  preheader?: string;
  html: string;
}): { draft: EmailDraft; summary: HtmlSummary } {
  const summary: HtmlSummary = {
    links: 0,
    imageAltTexts: 0,
    imagesWithoutAlt: 0,
    hiddenBlocks: 0,
    mergeFields: 0,
  };

  const initialPreheaderGiven =
    typeof input.preheader === "string" && input.preheader.trim().length > 0;
  let resolvedPreheader = initialPreheaderGiven ? input.preheader!.trim() : "";

  let bodyBuffer = "";
  let hasSeenVisibleText = false;

  let discardTag: string | null = null;
  let discardDepth = 0;

  let hiddenDepth = 0;
  let hiddenTag: string | null = null;
  let hiddenBuffer = "";

  const linkStack: LinkContext[] = [];

  function getActiveBuffer(): string {
    if (linkStack.length > 0) return linkStack[linkStack.length - 1].text;
    if (hiddenDepth > 0) return hiddenBuffer;
    return bodyBuffer;
  }

  function appendToActive(str: string, isVisible = true) {
    if (linkStack.length > 0) {
      linkStack[linkStack.length - 1].text += str;
    } else if (hiddenDepth > 0) {
      hiddenBuffer += str;
    } else {
      bodyBuffer += str;
      if (isVisible && str.trim().length > 0) {
        hasSeenVisibleText = true;
      }
    }
  }

  // Tokenize comments, doctype, tags, text, and bare '<'
  const tokenRe =
    /<!--[\s\S]*?-->|<!DOCTYPE[\s\S]*?>|<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[^>\s/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*\s*\/?>|[^<]+|<+/gi;

  // Outlook-only conditional blocks are one HTML comment but are shown to Outlook readers: unwrap them so their content
  // is checked. The "revealed" form (<!--[if !mso]><!-->…<!--<![endif]-->) is already outside comments.
  const html = input.html.replace(/<!--\[if\s[^\]]*\]>(?!<!-->)/gi, "").replace(/(?<!<!--)<!\[endif\]-->/gi, "");

  for (const m of html.matchAll(tokenRe)) {
    const raw = m[0];

    // Comments and DOCTYPE are discarded
    if (raw.startsWith("<!--") || /^<!doctype/i.test(raw)) {
      continue;
    }

    // Bare '<' or text chunk
    if (!raw.startsWith("<") || raw === "<") {
      if (discardTag) continue;
      const decoded = decodeEntities(raw);
      if (decoded.trim().length === 0) {
        const cur = getActiveBuffer();
        if (cur.length > 0 && !cur.endsWith("\n") && !cur.endsWith(" ")) {
          appendToActive(" ", false);
        }
      } else {
        appendToActive(decoded);
      }
      continue;
    }

    // Tag token
    const isClosing = raw.startsWith("</");
    const tagMatch = raw.match(/<\/?([a-zA-Z][a-zA-Z0-9:-]*)/);
    if (!tagMatch) {
      if (!discardTag) appendToActive(decodeEntities(raw));
      continue;
    }

    const tag = tagMatch[1].toLowerCase();

    // Check discarded container tags (head, script, style, template, noscript)
    if (DISCARDED_TAGS.has(tag)) {
      if (isClosing) {
        if (discardTag === tag) {
          discardDepth--;
          if (discardDepth <= 0) {
            discardTag = null;
            discardDepth = 0;
          }
        }
      } else {
        if (!discardTag) {
          discardTag = tag;
          discardDepth = 1;
        } else if (discardTag === tag) {
          discardDepth++;
        }
      }
      continue;
    }

    if (discardTag) {
      continue;
    }

    const isSelfClosing =
      raw.endsWith("/>") || VOID_ELEMENTS.has(tag);
    const rawAttrs = raw.slice(tagMatch[0].length, raw.length - (raw.endsWith("/>") ? 2 : 1));
    const attrs = parseAttributes(rawAttrs);

    if (isClosing) {
      // Closing tag
      if (tag === "a" && linkStack.length > 0) {
        const link = linkStack.pop()!;
        summary.links++;
        const visibleText = normalizeDraftText(link.text);
        const hrefText = normalizeDraftText(link.href);
        const sameUrl =
          visibleText === hrefText ||
          (visibleText.replace(/\/+$/, "") === hrefText.replace(/\/+$/, "") &&
            /^https?:\/\//i.test(visibleText));

        let rendered: string;
        if (sameUrl) {
          rendered = hrefText;
        } else if (!visibleText) {
          rendered = `<${hrefText}>`;
        } else {
          rendered = `${visibleText} <${hrefText}>`;
        }
        appendToActive(rendered);
      }

      if (hiddenDepth > 0 && tag === hiddenTag) {
        hiddenDepth--;
        if (hiddenDepth === 0) {
          const content = normalizeDraftText(hiddenBuffer);
          hiddenBuffer = "";
          hiddenTag = null;
          if (content.length > 0) {
            summary.hiddenBlocks++;
            if (!initialPreheaderGiven && !resolvedPreheader && !hasSeenVisibleText) {
              resolvedPreheader = content;
            } else {
              appendToActive(`[hidden text: ${content}]`);
            }
          }
        }
      }

      if (PARAGRAPH_TAGS.has(tag)) {
        appendToActive("\n\n", false);
      } else if (LINE_TAGS.has(tag)) {
        appendToActive("\n", false);
      } else if (tag === "td" || tag === "th") {
        appendToActive(" ", false);
      }
    } else {
      // Opening or self-closing tag
      const hidden = isHiddenElement(attrs);
      if (hidden && !isSelfClosing) {
        if (hiddenDepth === 0) {
          hiddenDepth = 1;
          hiddenTag = tag;
          hiddenBuffer = "";
        } else {
          hiddenDepth++;
        }
      }

      if (tag === "img") {
        if (!isTrackingPixel(attrs)) {
          const alt = attrs.alt !== undefined ? attrs.alt.trim() : "";
          if (alt.length > 0) {
            summary.imageAltTexts++;
            appendToActive(`[image: ${decodeEntities(alt)}]`);
          } else {
            summary.imagesWithoutAlt++;
            appendToActive("[image without alt text]");
          }
          // The approval hash covers this text, so the image file must be part of it: otherwise an approved banner could
          // be swapped for another with the same alt text and the approval would still match (audit Nov 15, B12).
          const src = attrs.src !== undefined ? decodeEntities(attrs.src).trim() : "";
          if (src.length > 0) appendToActive(` [image ref ${imageRef(src)}]`);
        }
      } else if (tag === "br") {
        appendToActive("\n", false);
      } else if (tag === "li") {
        if (bodyBuffer.length > 0 && !bodyBuffer.endsWith("\n")) {
          appendToActive("\n", false);
        }
        appendToActive("• ");
      } else if (tag === "a" && attrs.href !== undefined) {
        linkStack.push({ href: attrs.href.trim(), text: "" });
      }

      if (isSelfClosing && hidden) {
        // self-closing hidden element (has no text)
      }
    }
  }

  // Handle unclosed hidden block if any
  if (hiddenDepth > 0 && hiddenBuffer.trim().length > 0) {
    const content = normalizeDraftText(hiddenBuffer);
    summary.hiddenBlocks++;
    if (!initialPreheaderGiven && !resolvedPreheader && !hasSeenVisibleText) {
      resolvedPreheader = content;
    } else {
      appendToActive(`[hidden text: ${content}]`);
    }
  }

  // Handle unclosed link if any
  while (linkStack.length > 0) {
    const link = linkStack.pop()!;
    summary.links++;
    const visibleText = normalizeDraftText(link.text);
    const hrefText = normalizeDraftText(link.href);
    const rendered =
      visibleText === hrefText || !visibleText
        ? `<${hrefText}>`
        : `${visibleText} <${hrefText}>`;
    appendToActive(rendered);
  }

  const canonicalDraft: EmailDraft = {
    subject: decodeEntities(input.subject.trim()),
    preheader: resolvedPreheader,
    body: normalizeDraftText(bodyBuffer),
  };

  // Count merge fields in subject, preheader and body
  const fullDraftText = `${canonicalDraft.subject}\n${canonicalDraft.preheader}\n${canonicalDraft.body}`;
  const mergeFieldMatches = fullDraftText.match(MERGE_FIELD_RE);
  summary.mergeFields = mergeFieldMatches ? mergeFieldMatches.length : 0;

  return { draft: canonicalDraft, summary };
}

/**
 * Canonicalizes an HTML email to an EmailDraft.
 * Conforms to R6.8.1.
 */
export function canonicalizeHtmlEmail(input: {
  subject: string;
  preheader?: string;
  html: string;
}): EmailDraft {
  return canonicalizeHtmlEmailWithSummary(input).draft;
}
