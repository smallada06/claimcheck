import { describe, expect, it } from "vitest";
import { canonicalizeHtmlEmail, canonicalizeHtmlEmailWithSummary } from "@/lib/extract/html";
import { checkEmail } from "@/lib/pipeline";
import { textHash } from "@/lib/review/hash";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";

describe("canonicalizeHtmlEmail (R6.8.1)", () => {
  it("removes head, script, style, template and comments, and keeps noscript content (email clients run no scripts)", () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Special Title</title>
          <style>body { color: red; }</style>
        </head>
        <body>
          <!-- This is a comment that must be removed -->
          <script>console.log("malicious");</script>
          <template><p>Invisible template</p></template>
          <noscript><p>Noscript fallback</p></noscript>
          <p>Visible promotional text.</p>
        </body>
      </html>
    `;
    const draft = canonicalizeHtmlEmail({ subject: "Summer Sale", html });
    expect(draft.subject).toBe("Summer Sale");
    expect(draft.body).toBe("Noscript fallback\n\nVisible promotional text.");
    expect(draft.body).not.toContain("Special Title");
    expect(draft.body).not.toContain("color: red");
    expect(draft.body).not.toContain("Invisible template");
    expect(draft.body).not.toContain("malicious");
    expect(draft.body).not.toContain("comment");
  });

  it("removes tracking pixels (width or height <= 1)", () => {
    const html = `
      <p>Here is an offer.</p>
      <img src="https://track.example/pixel.gif" width="1" height="1" alt="pixel" />
      <img src="https://track.example/pixel2.gif" width="0" height="0" />
      <img src="https://track.example/pixel3.gif" style="width: 1px; height: 1px;" alt="tracker" />
      <img src="https://images.example/hotel.jpg" width="600" height="400" alt="Courtyard Riverton King Room" />
    `;
    const { draft, summary } = canonicalizeHtmlEmailWithSummary({ subject: "Sale", html });
    expect(draft.body).toContain("[image: Courtyard Riverton King Room]");
    expect(draft.body).not.toContain("pixel");
    expect(draft.body).not.toContain("tracker");
    expect(summary.imageAltTexts).toBe(1);
  });

  it("extracts the first hidden element before visible text as preheader when none is given", () => {
    const html = `
      <div>
        <div style="display:none; max-height:0px; overflow:hidden;">
          Exclusive 20% savings this weekend only.
        </div>
        <p>Book your stay at Courtyard Riverton.</p>
      </div>
    `;
    const draft = canonicalizeHtmlEmail({ subject: "Weekend Promo", html });
    expect(draft.preheader).toBe("Exclusive 20% savings this weekend only.");
    expect(draft.body).toBe("Book your stay at Courtyard Riverton.");
  });

  it("keeps other hidden text in the body as [hidden text: …]", () => {
    const html = `
      <span style="font-size:0px; opacity:0;">Hidden preheader teaser</span>
      <p>Main visible copy.</p>
      <div style="display:none">Terms: non-refundable rates apply.</div>
      <p>More visible copy.</p>
    `;
    const { draft, summary } = canonicalizeHtmlEmailWithSummary({ subject: "Promo", html });
    expect(draft.preheader).toBe("Hidden preheader teaser");
    expect(draft.body).toContain("[hidden text: Terms: non-refundable rates apply.]");
    expect(summary.hiddenBlocks).toBe(2);
  });

  it("keeps all hidden text in body when preheader is already supplied", () => {
    const html = `
      <div style="mso-hide:all; display:none;">First hidden block</div>
      <p>Visible content.</p>
    `;
    const draft = canonicalizeHtmlEmail({
      subject: "Promo",
      preheader: "Explicit preheader",
      html,
    });
    expect(draft.preheader).toBe("Explicit preheader");
    expect(draft.body).toContain("[hidden text: First hidden block]");
  });

  it("handles blocks and paragraphs: p, headings, li, table, blockquote end paragraph; div, tr, br end line; li starts with '• '", () => {
    const html = `
      <h1>Special Announcement</h1>
      <p>Line one in paragraph one.<br>Line two in paragraph one.</p>
      <div>Div line one</div>
      <div>Div line two</div>
      <ul>
        <li>First perk</li>
        <li>Second perk</li>
      </ul>
      <table>
        <tr><td>Room type</td><td>Price</td></tr>
        <tr><td>King</td><td>$159</td></tr>
      </table>
      <blockquote>Quoted customer review</blockquote>
      <p>Final paragraph.</p>
    `;
    const draft = canonicalizeHtmlEmail({ subject: "Announcement", html });
    expect(draft.body).toContain("Special Announcement\n\n");
    expect(draft.body).toContain("Line one in paragraph one.\nLine two in paragraph one.");
    expect(draft.body).toContain("Div line one\nDiv line two");
    expect(draft.body).toContain("• First perk");
    expect(draft.body).toContain("• Second perk");
    expect(draft.body).toContain("Room type Price\nKing $159");
    expect(draft.body).toContain("Quoted customer review\n\nFinal paragraph.");
  });

  it("renders links as text <href>, or just the URL when visible text is the same URL", () => {
    const html = `
      <p>Check out our <a href="https://w-hotels.example/deals">exclusive deals</a>.</p>
      <p>Visit <a href="https://w-hotels.example/home">https://w-hotels.example/home</a> for details.</p>
      <p>Also <a href="https://w-hotels.example/about/">https://w-hotels.example/about</a> is available.</p>
    `;
    const { draft, summary } = canonicalizeHtmlEmailWithSummary({ subject: "Links", html });
    expect(draft.body).toContain("Check out our exclusive deals <https://w-hotels.example/deals>.");
    expect(draft.body).toContain("Visit https://w-hotels.example/home for details.");
    expect(draft.body).toContain("Also https://w-hotels.example/about/ is available.");
    expect(summary.links).toBe(3);
  });

  it("flags href when visible text is an approved URL but href is another domain", () => {
    const html = `
      <p>Visit our booking portal at <a href="https://phishing.example.com/steal">https://w-hotels.example/reservations</a> now.</p>
    `;
    const draft = canonicalizeHtmlEmail({ subject: "Security Check", html });
    expect(draft.body).toBe(
      "Visit our booking portal at https://w-hotels.example/reservations <https://phishing.example.com/steal> now."
    );

    const scenario = scenarios.find((s) => s.id === "w-holiday-clean")!;
    const { claims, verdicts } = checkEmail(draft, scenario.campaign, staticRegistry);
    const linkClaims = claims.filter((c) => c.claimType === "link");
    expect(linkClaims.length).toBeGreaterThanOrEqual(2);

    const phishingClaimIndex = claims.findIndex((c) => c.text.includes("phishing.example.com"));
    expect(phishingClaimIndex).toBeGreaterThanOrEqual(0);
    const verdict = verdicts[phishingClaimIndex];
    expect(verdict.result).toBe("ESCALATE");
    expect(verdict.reasonCode).toBe("UNAPPROVED_LINK");
  });

  it("decodes named and numeric entities, transforms NBSP to regular space, collapses whitespace runs and trims lines", () => {
    const html = `
      <p>Save &amp; relax with 20&percnt; off &bull; &euro;159 &ndash; &mdash; &copy; 2026.</p>
      <p>Single&#39;s rate: &#36;129 &nbsp; per &nbsp;&nbsp; night.</p>
      <p>   Lots of   spaces     here.   </p>
    `;
    const draft = canonicalizeHtmlEmail({ subject: "Entities &amp; Spacing", html });
    expect(draft.subject).toBe("Entities & Spacing");
    expect(draft.body).toContain("Save & relax with 20% off • €159 – — © 2026.");
    expect(draft.body).toContain("Single's rate: $129 per night.");
    expect(draft.body).toContain("Lots of spaces here.");
    expect(draft.body).not.toContain("\u00A0");
  });

  it("preserves merge fields verbatim", () => {
    const html = `
      <p>Hello {{first_name}}, welcome to {{hotel_name}} in {{city}}!</p>
      <p>Your member number is *|MEMBER_NUMBER|*.</p>
      <p>Unsubscribe here: <a href="%%unsubscribe_url%%">Unsubscribe</a>.</p>
      <p>Custom code: {{custom_promo_code}}.</p>
    `;
    const { draft, summary } = canonicalizeHtmlEmailWithSummary({ subject: "Welcome {{first_name}}", html });
    expect(draft.subject).toBe("Welcome {{first_name}}");
    expect(draft.body).toContain("Hello {{first_name}}, welcome to {{hotel_name}} in {{city}}!");
    expect(draft.body).toContain("Your member number is *|MEMBER_NUMBER|*.");
    expect(draft.body).toContain("Unsubscribe <%%unsubscribe_url%%>.");
    expect(draft.body).toContain("Custom code: {{custom_promo_code}}.");
    // 7 merge fields total: subject (1) + body (6)
    expect(summary.mergeFields).toBe(7);
  });

  it("produces identical SHA-256 for identical HTML input deterministically", () => {
    const html = `
      <div style="display:none">Preheader text</div>
      <h1>Special Rate</h1>
      <p>King rooms from $159 per night. Visit <a href="https://w-hotels.example/deal">our deal</a>.</p>
    `;
    const draft1 = canonicalizeHtmlEmail({ subject: "Promo", html });
    const draft2 = canonicalizeHtmlEmail({ subject: "Promo", html });
    expect(draft1).toEqual(draft2);
    expect(textHash(draft1)).toBe(textHash(draft2));
  });
});


describe("canonicalizeHtmlEmail — review hardening (R6.8)", () => {
  it("parses an unclosed tag with many attributes in linear time (no catastrophic backtracking)", () => {
    const html = "<a" + " b=1".repeat(5000) + " c";
    const t0 = Date.now();
    canonicalizeHtmlEmail({ subject: "x", html });
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("unwraps Outlook-only conditional blocks so their text is checked, and keeps the revealed form", () => {
    const html = `<!--[if mso]><p>Outlook readers: $99 per night</p><![endif]--><!--[if !mso]><!--><p>Everyone else: $159 per night</p><!--<![endif]-->`;
    const { body } = canonicalizeHtmlEmail({ subject: "x", html });
    expect(body).toContain("Outlook readers: $99 per night");
    expect(body).toContain("Everyone else: $159 per night");
  });

  it("marks images without alt text so a person checks them, and never decodes inherited object keys", () => {
    const { draft, summary } = canonicalizeHtmlEmailWithSummary({ subject: "x", html: `<p>Hi &constructor; there</p><img src="https://images.example/banner.jpg" width="600" height="200">` });
    expect(draft.body).toContain("[image without alt text]");
    expect(summary.imagesWithoutAlt).toBe(1);
    expect(draft.body).toContain("&constructor;");
  });

  it("drops a mixed-case doctype", () => {
    expect(canonicalizeHtmlEmail({ subject: "x", html: "<!DocType html><p>Hello</p>" }).body).toBe("Hello");
  });
});
