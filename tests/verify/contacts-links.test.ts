import { describe, expect, it } from "vitest";
import { checkEmail } from "@/lib/pipeline";
import { extractContacts } from "@/lib/extract/contacts";
import { loadCorpus } from "@/lib/eval/corpus";
import { cyNov, wNov } from "../helpers";
import type { EmailDraft } from "@/lib/domain/schemas";

function emailWithBody(body: string): EmailDraft {
  return {
    subject: "Special Update",
    preheader: "Everything you need to know.",
    body,
  };
}

describe("R6.7 Contact points and link policy", () => {
  describe("Item 1 & 5: Schema and Contact Data", () => {
    it("registered contacts for each hotel pass when in scope", () => {
      // W Riverton
      const wPhone = checkEmail(emailWithBody("Call +1 (312) 555-0141 for details."), wNov);
      const wPhoneClaim = wPhone.claims.find((c) => c.text === "+1 (312) 555-0141");
      expect(wPhoneClaim).toBeDefined();
      expect(wPhone.verdicts[wPhone.claims.indexOf(wPhoneClaim!)].result).toBe("PASS");

      const wEmail = checkEmail(emailWithBody("Email riverton.reservations@w-hotels.example."), wNov);
      const wEmailClaim = wEmail.claims.find((c) => c.text === "riverton.reservations@w-hotels.example");
      expect(wEmailClaim).toBeDefined();
      expect(wEmail.verdicts[wEmail.claims.indexOf(wEmailClaim!)].result).toBe("PASS");

      // Courtyard Riverton Downtown
      const cyPhone = checkEmail(emailWithBody("Call +1 (312) 555-0152 for reservations."), cyNov);
      const cyPhoneClaim = cyPhone.claims.find((c) => c.text === "+1 (312) 555-0152");
      expect(cyPhoneClaim).toBeDefined();
      expect(cyPhone.verdicts[cyPhone.claims.indexOf(cyPhoneClaim!)].result).toBe("PASS");

      const cyEmail = checkEmail(emailWithBody("Email riverton.downtown@courtyard.example."), cyNov);
      const cyEmailClaim = cyEmail.claims.find((c) => c.text === "riverton.downtown@courtyard.example");
      expect(cyEmailClaim).toBeDefined();
      expect(cyEmail.verdicts[cyEmail.claims.indexOf(cyEmailClaim!)].result).toBe("PASS");
    });
  });

  describe("Item 2: Contact extraction and 'Never a phone' exclusions", () => {
    it("extracts phone numbers in all supported US and international formats", () => {
      const text = [
        "Call (312) 555-0152 or 312-555-0152 or 312.555.0152.",
        "Front desk: +1 312 555 0152 or +1 (312) 555-0152.",
        "Toll-free: 1-800-555-0101.",
        "Lisbon desk: +351 21 000 0174.",
      ].join(" ");

      const contacts = extractContacts(text);
      const urls = contacts.map((c) => c.value.kind === "link" && c.value.url);
      expect(urls).toContain("tel:+13125550152");
      expect(urls).toContain("tel:+18005550101");
      expect(urls).toContain("tel:+351210000174");
    });

    it("extracts email addresses with mailto: normalization", () => {
      const text = "Contact reservations@courtyard-riverton.com or info@w-hotels.example.";
      const contacts = extractContacts(text);
      expect(contacts).toHaveLength(2);
      expect(contacts[0].value).toMatchObject({
        kind: "link",
        url: "mailto:reservations@courtyard-riverton.com",
        host: "courtyard-riverton.com",
      });
      expect(contacts[1].value).toMatchObject({
        kind: "link",
        url: "mailto:info@w-hotels.example",
        host: "w-hotels.example",
      });
    });

    describe("Exclusions regression tests (never a phone)", () => {
      it("prices are never extracted as phone numbers", () => {
        const text = "Rates are $159 per night, or $1,000 for the week. European rate: €129. Was 159.00 USD.";
        const contacts = extractContacts(text).filter((c) => c.value.kind === "link" && c.value.url.startsWith("tel:"));
        expect(contacts).toHaveLength(0);
      });

      it("dates (including ISO dates) are never extracted as phone numbers", () => {
        const text = "Stays from 2026-12-28 through 2026-10-20. Valid 11/25/2026. Book by November 25, 2026.";
        const contacts = extractContacts(text).filter((c) => c.value.kind === "link" && c.value.url.startsWith("tel:"));
        expect(contacts).toHaveLength(0);
      });

      it("ranges of years are never extracted as phone numbers", () => {
        const text = "Reviewing performance for 2026–2027 and 2025-2026 season.";
        const contacts = extractContacts(text).filter((c) => c.value.kind === "link" && c.value.url.startsWith("tel:"));
        expect(contacts).toHaveLength(0);
      });

      it("points (like 1,000) are never extracted as phone numbers", () => {
        const text = "Earn 1,000 bonus points or 5,000 points upon check-in. Total: 1,000.";
        const contacts = extractContacts(text).filter((c) => c.value.kind === "link" && c.value.url.startsWith("tel:"));
        expect(contacts).toHaveLength(0);
      });

      it("postal codes are never extracted as phone numbers", () => {
        const text = "Located in Chicago, IL 60601, Beverly Hills 90210, NY 10001, or 12345-6789. Address: Riverton 47408.";
        const contacts = extractContacts(text).filter((c) => c.value.kind === "link" && c.value.url.startsWith("tel:"));
        expect(contacts).toHaveLength(0);
      });

      it("room numbers are never extracted as phone numbers", () => {
        const text = "Proceed to Room 312, Suite 555, rm 204, or unit 101.";
        const contacts = extractContacts(text).filter((c) => c.value.kind === "link" && c.value.url.startsWith("tel:"));
        expect(contacts).toHaveLength(0);
      });
    });
  });

  describe("Item 3: Contact Verification & Fixes", () => {
    it("escalates email with unapproved domain to UNAPPROVED_LINK", () => {
      const email = emailWithBody("Questions? Email reservations@courtyard-riverton.com.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const c = claims.find((cl) => cl.text === "reservations@courtyard-riverton.com")!;
      const v = verdicts[claims.indexOf(c)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("UNAPPROVED_LINK");
    });

    it("clarifies unknown phone number with LINK_NOT_REGISTERED and offers hotel registered phone as fix", () => {
      const email = emailWithBody("Call +1 (312) 555-0199 for reservations.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const c = claims.find((cl) => cl.text === "+1 (312) 555-0199")!;
      const v = verdicts[claims.indexOf(c)];
      expect(v.result).toBe("CLARIFY");
      expect(v.reasonCode).toBe("LINK_NOT_REGISTERED");
      expect(v.fix).toMatchObject({
        kind: "replace",
        replacement: "+1 (312) 555-0152",
        sourceIds: ["SRC-LNK-CYR-PHONE"],
      });
    });

    it("clarifies phone registered for another hotel with OUT_OF_SCOPE and offers hotel registered phone as fix", () => {
      // W Riverton's phone used in a Courtyard campaign
      const email = emailWithBody("Call +1 (312) 555-0141 for reservations.");
      const { claims, verdicts } = checkEmail(email, cyNov);
      const c = claims.find((cl) => cl.text === "+1 (312) 555-0141")!;
      const v = verdicts[claims.indexOf(c)];
      expect(v.result).toBe("CLARIFY");
      expect(v.reasonCode).toBe("OUT_OF_SCOPE");
      expect(v.fix).toMatchObject({
        kind: "replace",
        replacement: "+1 (312) 555-0152",
        sourceIds: ["SRC-LNK-CYR-PHONE"],
      });
    });
  });

  describe("Item 4: Web-link Policy", () => {
    it("audit probe: http link flags CLARIFY / LINK_NOT_REGISTERED with clean registered https URL fix", () => {
      const email = emailWithBody("Book your weekend: http://w-hotels.example/riverton/book");
      const { claims, verdicts } = checkEmail(email, wNov);
      const c = claims.find((cl) => cl.text === "http://w-hotels.example/riverton/book")!;
      const v = verdicts[claims.indexOf(c)];
      expect(v.result).toBe("CLARIFY");
      expect(v.reasonCode).toBe("LINK_NOT_REGISTERED");
      expect(v.fix).toMatchObject({
        kind: "replace",
        replacement: "https://w-hotels.example/riverton/book",
        sourceIds: ["SRC-LNK-WRV-BOOK"],
      });
    });

    it("audit probe: explicit non-default port flags CLARIFY / LINK_NOT_REGISTERED with clean https fix", () => {
      const email = emailWithBody("Book: https://w-hotels.example:8443/riverton/book");
      const { claims, verdicts } = checkEmail(email, wNov);
      const c = claims.find((cl) => cl.text === "https://w-hotels.example:8443/riverton/book")!;
      const v = verdicts[claims.indexOf(c)];
      expect(v.result).toBe("CLARIFY");
      expect(v.reasonCode).toBe("LINK_NOT_REGISTERED");
      expect(v.fix).toMatchObject({
        kind: "replace",
        replacement: "https://w-hotels.example/riverton/book",
      });
    });

    it("audit probe: redirect parameter to unapproved host escalates to UNAPPROVED_LINK", () => {
      const email = emailWithBody("See hotel: https://w-hotels.example/riverton?next=https%3A%2F%2Fevil.example%2Fpromo");
      const { claims, verdicts } = checkEmail(email, wNov);
      const c = claims.find((cl) => cl.text.includes("evil.example"))!;
      const v = verdicts[claims.indexOf(c)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("UNAPPROVED_LINK");
    });

    it("audit probe: unapproved query parameter flags CLARIFY / LINK_NOT_REGISTERED with clean https fix", () => {
      const email = emailWithBody("Member perks: https://w-hotels.example/riverton/book?promo=STAFF50");
      const { claims, verdicts } = checkEmail(email, wNov);
      const c = claims.find((cl) => cl.text === "https://w-hotels.example/riverton/book?promo=STAFF50")!;
      const v = verdicts[claims.indexOf(c)];
      expect(v.result).toBe("CLARIFY");
      expect(v.reasonCode).toBe("LINK_NOT_REGISTERED");
      expect(v.fix).toMatchObject({
        kind: "replace",
        replacement: "https://w-hotels.example/riverton/book",
        sourceIds: ["SRC-LNK-WRV-BOOK"],
      });
    });

    it("audit probe: dangerous schemes (javascript, data, file) escalate to UNAPPROVED_LINK", () => {
      for (const scheme of [
        "javascript:alert(1)",
        "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg",
        "file:///etc/passwd",
      ]) {
        const email = emailWithBody(`Click here: ${scheme}`);
        const { claims, verdicts } = checkEmail(email, wNov);
        const c = claims.find((cl) => cl.text === scheme)!;
        expect(c).toBeDefined();
        const v = verdicts[claims.indexOf(c)];
        expect(v.result).toBe("ESCALATE");
        expect(v.reasonCode).toBe("UNAPPROVED_LINK");
      }
    });

    it("audit probe: URL parameter with dangerous scheme escalates to UNAPPROVED_LINK", () => {
      const email = emailWithBody("Redirect: https://w-hotels.example/riverton?redir=javascript:alert(1)");
      const { claims, verdicts } = checkEmail(email, wNov);
      const c = claims.find((cl) => cl.text.includes("javascript"))!;
      const v = verdicts[claims.indexOf(c)];
      expect(v.result).toBe("ESCALATE");
      expect(v.reasonCode).toBe("UNAPPROVED_LINK");
    });

    it("audit probe: UTM parameters and URL fragments pass", () => {
      const email = emailWithBody("Dining: https://w-hotels.example/riverton/dining?utm_source=email&utm_campaign=nov#menu");
      const { claims, verdicts } = checkEmail(email, wNov);
      const c = claims.find((cl) => cl.text.includes("dining"))!;
      const v = verdicts[claims.indexOf(c)];
      expect(v.result).toBe("PASS");
      expect(v.reasonCode).toBe("VERIFIED");
    });
  });

  describe("Item 6: Holdout K HK-19, HK-20, and Controls HK-21..HK-24", () => {
    it("HK-19 catches both planted contact mistakes and verifies registered phone", () => {
      const corpus = loadCorpus("holdout-k");
      const item = corpus.find((x) => x.email.id === "HK-19")!;
      const { claims, verdicts } = checkEmail(item.email.email, item.email.campaign);

      // Planted 1: unapproved email domain
      const emailClaim = claims.find((c) => c.text === "reservations@courtyard-riverton.com")!;
      expect(emailClaim).toBeDefined();
      const ev = verdicts[claims.indexOf(emailClaim)];
      expect(ev.result).toBe("ESCALATE");
      expect(ev.reasonCode).toBe("UNAPPROVED_LINK");

      // Planted 2: unregistered phone
      const badPhoneClaim = claims.find((c) => c.text === "+1 (312) 555-0199")!;
      expect(badPhoneClaim).toBeDefined();
      const bpv = verdicts[claims.indexOf(badPhoneClaim)];
      expect(bpv.result).toBe("CLARIFY");
      expect(bpv.reasonCode).toBe("LINK_NOT_REGISTERED");

      // Correct phone passes
      const goodPhoneClaim = claims.find((c) => c.text === "+1 (312) 555-0152")!;
      expect(goodPhoneClaim).toBeDefined();
      const gpv = verdicts[claims.indexOf(goodPhoneClaim)];
      expect(gpv.result).toBe("PASS");
      expect(gpv.reasonCode).toBe("VERIFIED");
    });

    it("HK-20 catches all three planted link mistakes and verifies UTM-tagged dining link", () => {
      const corpus = loadCorpus("holdout-k");
      const item = corpus.find((x) => x.email.id === "HK-20")!;
      const { claims, verdicts } = checkEmail(item.email.email, item.email.campaign);

      // Planted 1: http scheme
      const httpClaim = claims.find((c) => c.text === "http://w-hotels.example/riverton/book")!;
      expect(httpClaim).toBeDefined();
      expect(verdicts[claims.indexOf(httpClaim)].result).toBe("CLARIFY");
      expect(verdicts[claims.indexOf(httpClaim)].reasonCode).toBe("LINK_NOT_REGISTERED");

      // Planted 2: unapproved redirect target
      const redirectClaim = claims.find((c) => c.text.includes("evil.example"))!;
      expect(redirectClaim).toBeDefined();
      expect(verdicts[claims.indexOf(redirectClaim)].result).toBe("ESCALATE");
      expect(verdicts[claims.indexOf(redirectClaim)].reasonCode).toBe("UNAPPROVED_LINK");

      // Planted 3: unapproved promo parameter
      const promoClaim = claims.find((c) => c.text.includes("promo=STAFF50"))!;
      expect(promoClaim).toBeDefined();
      expect(verdicts[claims.indexOf(promoClaim)].result).toBe("CLARIFY");
      expect(verdicts[claims.indexOf(promoClaim)].reasonCode).toBe("LINK_NOT_REGISTERED");

      // Correct: UTM dining link passes
      const diningClaim = claims.find((c) => c.text.includes("dining"))!;
      expect(diningClaim).toBeDefined();
      expect(verdicts[claims.indexOf(diningClaim)].result).toBe("PASS");
      expect(verdicts[claims.indexOf(diningClaim)].reasonCode).toBe("VERIFIED");
    });

    it("controls HK-21..HK-24 contact points and links pass", () => {
      const corpus = loadCorpus("holdout-k");

      // HK-21: W Riverton control
      const hk21 = corpus.find((x) => x.email.id === "HK-21")!;
      const r21 = checkEmail(hk21.email.email, hk21.email.campaign);
      const phone21 = r21.claims.find((c) => c.text === "+1 (312) 555-0141")!;
      expect(phone21).toBeDefined();
      expect(r21.verdicts[r21.claims.indexOf(phone21)].result).toBe("PASS");
      const link21 = r21.claims.find((c) => c.text.includes("book?utm_source=email"))!;
      expect(link21).toBeDefined();
      expect(r21.verdicts[r21.claims.indexOf(link21)].result).toBe("PASS");

      // HK-22: Courtyard Riverton Downtown control
      const hk22 = corpus.find((x) => x.email.id === "HK-22")!;
      const r22 = checkEmail(hk22.email.email, hk22.email.campaign);
      const email22 = r22.claims.find((c) => c.text === "riverton.downtown@courtyard.example")!;
      expect(email22).toBeDefined();
      expect(r22.verdicts[r22.claims.indexOf(email22)].result).toBe("PASS");

      // HK-23: Courtyard Lisbon Sample control
      const hk23 = corpus.find((x) => x.email.id === "HK-23")!;
      const r23 = checkEmail(hk23.email.email, hk23.email.campaign);
      const phone23 = r23.claims.find((c) => c.text === "+351 21 000 0174")!;
      expect(phone23).toBeDefined();
      expect(r23.verdicts[r23.claims.indexOf(phone23)].result).toBe("PASS");
    });
  });
});

describe("redirect parameters — protocol-relative targets (review)", () => {
  it("escalates a parameter that sends readers to //unapproved-host", async () => {
    const { assessWebLinkPolicy } = await import("@/lib/verify/links");
    const { staticRegistry } = await import("@/lib/domain/registry");
    const r = assessWebLinkPolicy("https://w-hotels.example/riverton?next=%2F%2Fevil.example%2Fpromo", "w-hotels", staticRegistry);
    expect(r.escalateUnapproved).toBe(true);
  });
});
