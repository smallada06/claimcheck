import { staticRegistry, type Registry } from "@/lib/domain/registry";
import type {
  AudienceSegment,
  Campaign,
  ClaimType,
  DateWindow,
  EmailDraft,
  EmailPart,
  Property,
  ReasonCode,
  Verdict,
} from "@/lib/domain/schemas";
import { checkEmail, type CheckResult } from "@/lib/pipeline";
import type { EmailCheck } from "@/lib/verify/email-checks";

export interface RolloutInputBase {
  sendDate: string;
  bookingWindow: DateWindow;
  stayWindow: DateWindow;
  audience: string;
  audienceSegment?: AudienceSegment;
  offerIntent: string;
}

export interface RolloutCheckParams {
  template: EmailDraft;
  base: RolloutInputBase;
  propertyIds: string[];
  registry?: Registry;
}

export interface RolloutHotelSummary {
  property: Property;
  campaign: Campaign;
  mergedDraft: EmailDraft;
  unknownTokens: string[];
  readyToSend: boolean;
  counts: {
    pass: number;
    clarify: number;
    escalate: number;
  };
  emailChecksPass: boolean;
  issuesCount: number;
}

export interface RolloutClaimCell {
  found: true;
  claimId: string;
  verdict: Verdict;
  reasonCode: ReasonCode;
  explanation: string;
  ownerRole: string;
  sourceTitles: string[];
}

export interface RolloutNotFoundCell {
  found: false;
}

export type RolloutCell = RolloutClaimCell | RolloutNotFoundCell;

export interface RolloutClaimRow {
  kind: "claim";
  key: string;
  part: EmailPart;
  claimText: string;
  claimType: ClaimType;
  firstOffset: number;
  passesCount: number;
  totalHotels: number;
  cells: Record<string, RolloutCell>;
}

export interface RolloutEmailCheckCell {
  found: true;
  status: "pass" | "fail";
  verdict: Verdict;
  detail: string;
  ownerRole: string;
  sourceTitles: string[];
}

export type RolloutEmailCell = RolloutEmailCheckCell | RolloutNotFoundCell;

export interface RolloutEmailCheckRow {
  kind: "email_check";
  key: string;
  checkId: string;
  label: string;
  basis: "legal" | "brand";
  passesCount: number;
  totalHotels: number;
  cells: Record<string, RolloutEmailCell>;
}

export type RolloutRow = RolloutClaimRow | RolloutEmailCheckRow;

export interface RolloutCheckResult {
  hotels: RolloutHotelSummary[];
  claimRows: RolloutClaimRow[];
  emailCheckRows: RolloutEmailCheckRow[];
  allRows: RolloutRow[];
  summary: {
    readyHotelsCount: number;
    totalHotelsCount: number;
  };
  unknownTokens: string[];
}

/**
 * Merge template tokens {{hotel_name}} and {{city}} using property data.
 * Unknown tokens are preserved untouched in the text and reported in unknownTokens.
 */
export function mergeTemplateTokens(
  template: EmailDraft,
  property: Property,
): { draft: EmailDraft; unknownTokens: string[] } {
  const unknownTokens = new Set<string>();

  function replaceInText(text: string): string {
    return text.replace(/\{\{([^{}]+)\}\}/g, (match, rawKey: string) => {
      const key = rawKey.trim();
      if (key === "hotel_name") return property.name;
      if (key === "city") return property.city;
      unknownTokens.add(key);
      return match;
    });
  }

  return {
    draft: {
      subject: replaceInText(template.subject),
      preheader: replaceInText(template.preheader),
      body: replaceInText(template.body),
    },
    unknownTokens: Array.from(unknownTokens).sort(),
  };
}

function normalizeClaimText(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

/**
 * Rollout check: pure, deterministic check of one email template across multiple hotels.
 * Evaluates temporal authority, region legal checks, and amenity facts per hotel,
 * aligning claims across hotels into deterministic rows.
 */
export function rolloutCheck({
  template,
  base,
  propertyIds,
  registry = staticRegistry,
}: RolloutCheckParams): RolloutCheckResult {
  const properties: Property[] = propertyIds.map((id) => {
    const p = registry.properties.find((prop) => prop.id === id);
    if (!p) throw new Error(`Unknown property id: ${id}`);
    return p;
  });

  interface PerHotelRun {
    property: Property;
    campaign: Campaign;
    mergedDraft: EmailDraft;
    unknownTokens: string[];
    checkResult: CheckResult;
    summary: RolloutHotelSummary;
  }

  const hotelRuns: PerHotelRun[] = properties.map((property) => {
    const { draft: mergedDraft, unknownTokens } = mergeTemplateTokens(template, property);

    const campaign: Campaign = {
      brandId: property.brandId,
      propertyId: property.id,
      region: property.region,
      audience: base.audience,
      audienceSegment: base.audienceSegment,
      offerIntent: base.offerIntent,
      sendDate: base.sendDate,
      bookingWindow: base.bookingWindow,
      stayWindow: base.stayWindow,
    };

    const checkResult = checkEmail(mergedDraft, campaign, registry);

    const passCount = checkResult.verdicts.filter((v) => v.result === "PASS").length;
    const clarifyCount = checkResult.verdicts.filter((v) => v.result === "CLARIFY").length;
    const escalateCount = checkResult.verdicts.filter((v) => v.result === "ESCALATE").length;
    const failingEmailChecks = checkResult.emailChecks.filter((c) => c.status !== "pass");
    const emailChecksPass = failingEmailChecks.length === 0;
    const readyToSend = clarifyCount === 0 && escalateCount === 0 && emailChecksPass;
    const issuesCount = clarifyCount + escalateCount + failingEmailChecks.length;

    const summary: RolloutHotelSummary = {
      property,
      campaign,
      mergedDraft,
      unknownTokens,
      readyToSend,
      counts: {
        pass: passCount,
        clarify: clarifyCount,
        escalate: escalateCount,
      },
      emailChecksPass,
      issuesCount,
    };

    return {
      property,
      campaign,
      mergedDraft,
      unknownTokens,
      checkResult,
      summary,
    };
  });

  // Align claims across hotels
  interface IntermediateClaimRow {
    key: string;
    part: EmailPart;
    claimText: string;
    claimType: ClaimType;
    firstOffset: number;
    offsets: number[];
    cells: Record<string, RolloutCell>;
  }

  const claimRowsMap = new Map<string, IntermediateClaimRow>();

  for (const run of hotelRuns) {
    const propertyId = run.property.id;
    const occurrences = new Map<string, number>();

    for (let i = 0; i < run.checkResult.claims.length; i++) {
      const claim = run.checkResult.claims[i];
      const verdict = run.checkResult.verdicts[i];
      const norm = normalizeClaimText(claim.text);
      const baseKey = `${claim.part}::${norm.toLowerCase()}`;
      const occ = occurrences.get(baseKey) ?? 0;
      occurrences.set(baseKey, occ + 1);
      const rowKey = occ === 0 ? baseKey : `${baseKey}#${occ}`;

      let row = claimRowsMap.get(rowKey);
      if (!row) {
        row = {
          key: rowKey,
          part: claim.part,
          claimText: claim.text,
          claimType: claim.claimType,
          firstOffset: claim.start,
          offsets: [claim.start],
          cells: {},
        };
        claimRowsMap.set(rowKey, row);
      } else {
        row.offsets.push(claim.start);
        row.firstOffset = Math.min(...row.offsets);
      }

      const owner = registry.owners.find((o) => o.id === verdict.ownerId);
      const sourceTitles = verdict.matchedSourceIds.map((sid) => {
        const s = registry.sources.find((src) => src.id === sid);
        return s?.title ?? sid;
      });

      row.cells[propertyId] = {
        found: true,
        claimId: claim.id,
        verdict: verdict.result,
        reasonCode: verdict.reasonCode,
        explanation: verdict.explanation,
        ownerRole: owner?.role ?? verdict.ownerId,
        sourceTitles,
      };
    }
  }

  // Populate "not found at this hotel" and calculate passes count
  const claimRows: RolloutClaimRow[] = Array.from(claimRowsMap.values()).map((row) => {
    let passesCount = 0;
    const completeCells: Record<string, RolloutCell> = {};

    for (const pid of propertyIds) {
      const existing = row.cells[pid];
      if (existing && existing.found) {
        completeCells[pid] = existing;
        if (existing.verdict === "PASS") {
          passesCount++;
        }
      } else {
        completeCells[pid] = { found: false };
      }
    }

    return {
      kind: "claim",
      key: row.key,
      part: row.part,
      claimText: row.claimText,
      claimType: row.claimType,
      firstOffset: row.firstOffset,
      passesCount,
      totalHotels: propertyIds.length,
      cells: completeCells,
    };
  });

  // Deterministic ordering: subject (0) -> preheader (1) -> body (2), then first offset
  const partOrder: Record<EmailPart, number> = { subject: 0, preheader: 1, body: 2 };
  claimRows.sort((a, b) => {
    if (partOrder[a.part] !== partOrder[b.part]) {
      return partOrder[a.part] - partOrder[b.part];
    }
    if (a.firstOffset !== b.firstOffset) {
      return a.firstOffset - b.firstOffset;
    }
    return a.claimText.localeCompare(b.claimText);
  });

  // Email-level checks as a row group
  const emailCheckIds: string[] = [];
  const emailCheckTemplateMap = new Map<string, EmailCheck>();

  for (const run of hotelRuns) {
    for (const ec of run.checkResult.emailChecks) {
      if (!emailCheckTemplateMap.has(ec.id)) {
        emailCheckTemplateMap.set(ec.id, ec);
        emailCheckIds.push(ec.id);
      }
    }
  }

  const emailCheckRows: RolloutEmailCheckRow[] = emailCheckIds.map((checkId) => {
    const templateCheck = emailCheckTemplateMap.get(checkId)!;
    const cells: Record<string, RolloutEmailCell> = {};
    let passesCount = 0;

    for (const pid of propertyIds) {
      const run = hotelRuns.find((r) => r.property.id === pid);
      const ec = run?.checkResult.emailChecks.find((c) => c.id === checkId);
      if (ec) {
        const owner = registry.owners.find((o) => o.id === ec.ownerId);
        const sourceTitles = ec.sourceIds.map((sid) => {
          const s = registry.sources.find((src) => src.id === sid);
          return s?.title ?? sid;
        });
        const isPass = ec.status === "pass";
        if (isPass) passesCount++;
        cells[pid] = {
          found: true,
          status: ec.status,
          verdict: isPass ? "PASS" : "ESCALATE",
          detail: ec.detail,
          ownerRole: owner?.role ?? ec.ownerId,
          sourceTitles,
        };
      } else {
        cells[pid] = { found: false };
      }
    }

    return {
      kind: "email_check",
      key: `email_check::${checkId}`,
      checkId,
      label: templateCheck.label,
      basis: templateCheck.basis,
      passesCount,
      totalHotels: propertyIds.length,
      cells,
    };
  });

  const allUnknownTokens = Array.from(
    new Set(hotelRuns.flatMap((r) => r.unknownTokens)),
  ).sort();

  const hotels = hotelRuns.map((r) => r.summary);
  const readyHotelsCount = hotels.filter((h) => h.readyToSend).length;

  return {
    hotels,
    claimRows,
    emailCheckRows,
    allRows: [...claimRows, ...emailCheckRows],
    summary: {
      readyHotelsCount,
      totalHotelsCount: propertyIds.length,
    },
    unknownTokens: allUnknownTokens,
  };
}
