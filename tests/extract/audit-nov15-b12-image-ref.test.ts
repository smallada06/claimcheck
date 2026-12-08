import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { approvalStatus } from "@/lib/api/v1";
import { canonicalizeHtmlEmail } from "@/lib/extract/html";
import { checkEmail } from "@/lib/pipeline";
import { buildAuditRecord } from "@/lib/review/audit";
import { GENESIS, sealAudit } from "@/lib/review/chain";
import { textHash } from "@/lib/review/hash";
import { sendIntent } from "../helpers";

/**
 * Audit Nov 15, B12: the approval hash covers the canonical text, and an image used to appear in it as its alt text only.
 * Swapping an approved banner for another image with the same alt text therefore kept the approval valid. The canonical
 * text now carries a fingerprint of each image's source.
 */
const scenario = scenarios[0];
const html = (src: string) => `<html><body><p>${scenario.draft.body}</p><img src="${src}" width="600" height="200" alt="Weekend offer banner" /></body></html>`;
const canon = (src: string) => canonicalizeHtmlEmail({ subject: scenario.draft.subject, html: html(src) });
const APPROVED = "https://images.example/banner-approved.png";
const SWAPPED = "https://images.example/banner-other.png";

describe("an image's source is part of the approved text", () => {
  it("gives the same text for the same HTML and a different text when only the image source changes", () => {
    expect(canon(APPROVED).body).toBe(canon(APPROVED).body);
    expect(canon(APPROVED).body).toContain("[image: Weekend offer banner] [image ref ");
    expect(textHash(canon(SWAPPED))).not.toBe(textHash(canon(APPROVED)));
  });

  it("writes the fingerprint in letters only, so it is never read as a number, a price or a link", () => {
    const ref = /\[image ref ([^\]]+)\]/.exec(canon(APPROVED).body)![1];
    expect(ref).toMatch(/^[a-p]{16}$/);
    const withImage = checkEmail(canon(APPROVED), scenario.campaign, staticRegistry);
    const without = checkEmail(canonicalizeHtmlEmail({ subject: scenario.draft.subject, html: `<html><body><p>${scenario.draft.body}</p></body></html>` }), scenario.campaign, staticRegistry);
    // The fingerprint is no claim, and it adds none: the only extra claims come from the alt text itself.
    expect(withImage.claims.some((c) => c.text.includes("image ref"))).toBe(false);
    expect(withImage.claims.filter((c) => !c.text.includes("Weekend offer banner")).length).toBe(without.claims.length);
  });

  it("leaves an email without images exactly as it was", () => {
    const plain = canonicalizeHtmlEmail({ subject: "Sale", html: "<p>Here is an offer.</p><p>Second line.</p>" });
    expect(plain.body).toBe("Here is an offer.\n\nSecond line.");
    expect(plain.body).not.toContain("image ref");
  });

  it("an approval of the email with one image does not cover the same email with another", () => {
    const draft = canon(APPROVED);
    const { claims, verdicts, emailChecks } = checkEmail(draft, scenario.campaign, staticRegistry);
    const sha = textHash(draft);
    const audit = sealAudit(
      buildAuditRecord({ id: "AUD-TEST-B12", reviewer: "Lead Reviewer", campaign: scenario.campaign, draft, claims, verdicts, emailChecks, overrideJustification: null, reviewDurationMs: 10, mode: "mock", registry: staticRegistry, textHash: sha }),
      GENESIS,
    );
    const intent = sendIntent(scenario.campaign);
    expect(approvalStatus(sha, [audit], staticRegistry, intent, intent.sendDate)).not.toBeNull();
    expect(approvalStatus(textHash(canon(SWAPPED)), [audit], staticRegistry, intent, intent.sendDate)).toBeNull();
  });
});
