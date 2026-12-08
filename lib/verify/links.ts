import { ALLOWED_QUERY_PARAMS, ENTERPRISE_DOMAINS } from "@/data/links";
import type { Registry } from "@/lib/domain/registry";
import type { Brand, Campaign, LinkPurpose, SourceOf } from "@/lib/domain/schemas";
import { normalizeUrl } from "@/lib/extract/families";
import { assessSource } from "@/lib/scope/assess";

/**
 * Link checks (sponsor feedback F5, R6.7). Domain policy first — a link to another brand's domain or to an unknown domain is
 * escalated — then the approved link repository: an approved domain whose exact page is not registered needs
 * clarification. Suggested replacements only ever come from the repository.
 */
export type DomainClass = "brand" | "enterprise" | "other_brand" | "unknown";

export interface DomainVerdict {
  cls: DomainClass;
  host: string;
  /** The brand that owns the domain, when it is a brand domain. */
  domainBrand?: Brand;
  /** Domains this campaign's brand may link to. */
  approved: string[];
}

const matchesDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** Pure: is this host approved for the campaign's brand, shared by every brand, another brand's, or unknown? */
export function classifyDomain(host: string, brandId: string, registry: Registry): DomainVerdict {
  const own = registry.brands.find((b) => b.id === brandId);
  const approved = [...(own?.domains ?? []), ...ENTERPRISE_DOMAINS];
  if (own?.domains.some((d) => matchesDomain(host, d))) return { cls: "brand", host, domainBrand: own, approved };
  if (ENTERPRISE_DOMAINS.some((d) => matchesDomain(host, d))) return { cls: "enterprise", host, approved };
  const other = registry.brands.find((b) => b.id !== brandId && b.domains.some((d) => matchesDomain(host, d)));
  if (other) return { cls: "other_brand", host, domainBrand: other, approved };
  return { cls: "unknown", host, approved };
}

export function linkSources(registry: Registry): Array<SourceOf<"link">> {
  return registry.sources.filter((s): s is SourceOf<"link"> => s.claimType === "link");
}

/** Format a tel: URL for guest-facing copy. */
export function formatPhoneNumber(telUrl: string): string {
  const digits = telUrl.replace(/^tel:\+?/, "");
  if (digits.startsWith("1") && digits.length === 11) {
    const area = digits.slice(1, 4);
    const prefix = digits.slice(4, 7);
    const line = digits.slice(7, 11);
    return `+1 (${area}) ${prefix}-${line}`;
  }
  if (digits.startsWith("351") && digits.length === 12) {
    return `+351 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
  }
  return `+${digits}`;
}

/** Repository entries for exactly this page or contact point (F5, R6.7). */
export function registeredLinks(url: string, registry: Registry): Array<SourceOf<"link">> {
  if (url.startsWith("tel:")) {
    const digits = url.replace(/^tel:\+?/, "");
    return linkSources(registry).filter(
      (s) => s.value.purpose === "contact" && s.value.url.replace(/^tel:\+?/, "") === digits,
    );
  }
  if (url.startsWith("mailto:")) {
    const addr = url.toLowerCase().replace(/^mailto:/, "");
    return linkSources(registry).filter(
      (s) => s.value.purpose === "contact" && s.value.url.toLowerCase().replace(/^mailto:/, "") === addr,
    );
  }
  const key = normalizeUrl(url)?.key;
  return key ? linkSources(registry).filter((s) => normalizeUrl(s.value.url)?.key === key) : [];
}

export interface WebLinkAssessment {
  escalateUnapproved: boolean;
  escalateReason?: string;
  hasPolicyViolation: boolean;
  policyViolations: string[];
  cleanUrl?: string;
}

/**
 * Web-link policy assessment (R6.7 item 4).
 * Enforces https only, default ports, and allow-listed query parameters (data/links.ts).
 * Escalate on unapproved redirect targets or dangerous schemes (javascript:, data:, file:).
 */
export function assessWebLinkPolicy(rawUrl: string, brandId: string, registry: Registry): WebLinkAssessment {
  if (/^(?:javascript:|data:|file:)/i.test(rawUrl)) {
    return {
      escalateUnapproved: true,
      escalateReason: "Dangerous protocol (javascript:, data:, or file:)",
      hasPolicyViolation: true,
      policyViolations: ["unapproved_protocol"],
    };
  }

  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
  } catch {
    return {
      escalateUnapproved: true,
      escalateReason: "Invalid URL syntax",
      hasPolicyViolation: true,
      policyViolations: ["invalid_url"],
    };
  }

  // Check query parameters for redirects or dangerous schemes
  for (const [key, val] of u.searchParams) {
    let dec = val;
    try {
      dec = decodeURIComponent(val);
    } catch {
      // Keep undecoded if decoding fails
    }
    if (/^(?:javascript:|data:|file:)/i.test(dec)) {
      return {
        escalateUnapproved: true,
        escalateReason: `Query parameter "${key}" contains dangerous protocol`,
        hasPolicyViolation: true,
        policyViolations: ["dangerous_param_protocol"],
      };
    }
    // Absolute or protocol-relative ("//evil.example") targets: browsers follow both.
    if (/^(?:https?:)?\/\//i.test(dec.trim())) {
      try {
        const t = dec.trim();
        const target = new URL(t.startsWith("//") ? `https:${t}` : t);
        const targetHost = target.hostname.toLowerCase().replace(/^www\./, "");
        const targetDomain = classifyDomain(targetHost, brandId, registry);
        if (targetDomain.cls !== "brand" && targetDomain.cls !== "enterprise") {
          return {
            escalateUnapproved: true,
            escalateReason: `Query parameter "${key}" redirects to unapproved host: ${targetHost}`,
            hasPolicyViolation: true,
            policyViolations: ["unapproved_redirect_target"],
          };
        }
      } catch {
        // Not a parseable URL
      }
    }
  }

  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const domain = classifyDomain(host, brandId, registry);
  if (domain.cls !== "brand" && domain.cls !== "enterprise") {
    return {
      escalateUnapproved: true,
      escalateReason: `Host ${host} is not an approved domain`,
      hasPolicyViolation: true,
      policyViolations: ["unapproved_domain"],
    };
  }

  const violations: string[] = [];
  if (u.protocol === "http:") violations.push("http_scheme");
  if (u.port && u.port !== "443" && u.port !== "80") violations.push(`non_default_port:${u.port}`);

  const allowedSet = new Set<string>(ALLOWED_QUERY_PARAMS);
  for (const key of u.searchParams.keys()) {
    if (!allowedSet.has(key.toLowerCase())) {
      violations.push(`unapproved_param:${key}`);
    }
  }

  const cleanPath = u.pathname.replace(/\/+$/, "");
  const cleanUrl = `https://${host}${cleanPath}`;

  return {
    escalateUnapproved: false,
    hasPolicyViolation: violations.length > 0,
    policyViolations: violations,
    cleanUrl,
  };
}

const GENERIC_TOKENS = new Set(["https", "http", "www", "com", "example", "offers", "offer", "html", "and", "the"]);
const tokens = (url: string) => {
  const n = normalizeUrl(url);
  const path = n ? n.key.slice(n.host.length) : url;
  return new Set(path.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !GENERIC_TOKENS.has(t)));
};
const PURPOSE_ORDER: LinkPurpose[] = ["booking", "property", "offer", "loyalty", "terms", "preferences", "faq", "contact"];

/**
 * The registered page to suggest instead: valid for this campaign, in scope for this hotel, never an internal FAQ page;
 * the one sharing the most path words with the bad link, then booking > property > offer pages.
 */
export function suggestLink(url: string, campaign: Campaign, registry: Registry): SourceOf<"link"> | undefined {
  if (url.startsWith("tel:")) {
    return linkSources(registry).find(
      (s) =>
        s.value.purpose === "contact" &&
        s.value.url.startsWith("tel:") &&
        assessSource(s, campaign, registry.participation).valid,
    );
  }
  if (url.startsWith("mailto:")) {
    return linkSources(registry).find(
      (s) =>
        s.value.purpose === "contact" &&
        s.value.url.startsWith("mailto:") &&
        assessSource(s, campaign, registry.participation).valid,
    );
  }

  const policy = assessWebLinkPolicy(url, campaign.brandId, registry);
  if (policy.cleanUrl) {
    const cleanCand = linkSources(registry).find(
      (s) =>
        normalizeUrl(s.value.url)?.key === normalizeUrl(policy.cleanUrl!)?.key &&
        assessSource(s, campaign, registry.participation).valid,
    );
    if (cleanCand) return cleanCand;
  }

  const want = tokens(url);
  const pool = linkSources(registry).filter(
    (s) =>
      s.value.purpose !== "faq" &&
      s.value.purpose !== "contact" &&
      assessSource(s, campaign, registry.participation).valid,
  );
  const score = (s: SourceOf<"link">) => [...tokens(s.value.url)].filter((t) => want.has(t)).length;
  return [...pool].sort((a, b) => score(b) - score(a) || PURPOSE_ORDER.indexOf(a.value.purpose) - PURPOSE_ORDER.indexOf(b.value.purpose))[0];
}
