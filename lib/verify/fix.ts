import { formatApprovedDate, formatApprovedWindow, formatWindow } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { defaultOwnerFor, findBrand, findProperty, getOwner } from "@/lib/domain/registry";
import type { BrandFallbacks, Claim, ReasonCode, Source, SourceOf, SuggestedFix } from "@/lib/domain/schemas";
import { ofType, type Candidate, type VerifyContext } from "./candidates";
import { assessWebLinkPolicy, formatPhoneNumber, linkSources, suggestLink } from "./links";
import { normalizeUrl } from "@/lib/extract/families";
import type { Analysis } from "./verify";
import { splitSentences } from "@/lib/extract/text";
import { LLM_SENTENCE_VALUE } from "@/lib/extract/rules";
import { applyFix } from "./apply-fix";
import { assessSource } from "@/lib/scope/assess";
import { claimsInSentence } from "./claim-index";

/**
 * Suggested fixes only ever use values taken from approved, in-scope, date-valid sources.
 * When no such value exists, the fix is to remove the claim (or ask the owner) — never to invent one.
 */

const MONEY_TOKEN =
  /(?:US\$|\$|€|＄|\bUSD\s?|\bEUR\s?)\s*[\d\uFF10-\uFF19\u200B-\u200D\u2060\uFEFF,]+(?:\.[\d\uFF10-\uFF19\u200B-\u200D\u2060\uFEFF]+)?|[\d\uFF10-\uFF19\u200B-\u200D\u2060\uFEFF,]+(?:\.[\d\uFF10-\uFF19\u200B-\u200D\u2060\uFEFF]+)?\s*(?:(?:dollars|euros|USD|EUR)\b|€|＄)|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|a|an|and|[\s-])+\s+(?:dollars|euros|USD|EUR)\b|(?:US\$|\$|€|＄|\bUSD\s?|\bEUR\s?)\s*(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|a|an|and|[\s-])+/i;

const RANGE_TOKEN = new RegExp(
  `(?:${MONEY_TOKEN.source})\\s*(?:[–—-]|to|and)\\s*(?:${MONEY_TOKEN.source})`,
  "i",
);

const NUMBER_TOKEN = /\d[\d,]*(?:\.\d+)?/;
const MULTIPLIER_WORDS: Record<number, string> = { 2: "double", 3: "triple", 4: "quadruple" };
const UNIVERSAL_QUANTIFIERS = /\b(every\s+guest|all\s+guests|everyone|anyone|each\s+guest)\b/i;

function getSentenceText(claim: Claim, ctx: VerifyContext): string | undefined {
  if (ctx.draft) {
    const sentences = splitSentences(ctx.draft[claim.part]);
    return sentences.find((s) => claim.start >= s.start && claim.start < s.end)?.text;
  }
  return undefined;
}

function amountOf(c: Candidate): number | undefined {
  if (c.computedApprovedValue !== undefined) return c.computedApprovedValue;
  const s = c.source;
  if (s.claimType === "rate") return s.value.amount;
  if (s.claimType === "offer") return s.value.packagePrice?.amount ?? s.value.discountPercent;
  if (s.claimType === "fee") return s.value.amount;
  if (s.claimType === "loyalty_perk") return s.value.multiplier ?? s.value.percent ?? s.value.points;
  return undefined;
}

/** The valid candidate whose value is closest to the claimed one. */
function closestValid(analysis: Analysis, claimed: number): Candidate | undefined {
  const valid = analysis.matched.filter((m) => m.assessment.valid && amountOf(m) !== undefined);
  return valid.sort((a, b) => Math.abs(amountOf(a)! - claimed) - Math.abs(amountOf(b)! - claimed))[0];
}

function replaceMoney(text: string, replacement: string): string {
  return MONEY_TOKEN.test(text) ? text.replace(MONEY_TOKEN, replacement) : replacement;
}

function replaceRange(text: string, replacement: string): string {
  return RANGE_TOKEN.test(text) ? text.replace(RANGE_TOKEN, replacement) : replacement;
}

function removal(claim: Claim, why: string): SuggestedFix {
  return { kind: "remove_sentence", description: `${why} Remove the sentence containing "${claim.text}".` };
}

function rawSuggestFix(claim: Claim, analysis: Analysis, reason: ReasonCode, ctx: VerifyContext): SuggestedFix {
  const v = claim.value;
  // Another hotel's or brand's name: nothing in this campaign's records can back it, so the sentence goes (Nov 18 audit).
  if (v.kind === "brand_term" && v.entity && reason !== "VERIFIED") {
    return removal(claim, v.entity.kind === "property" ? "This campaign covers one hotel, and this names another." : "This is another brand's name.");
  }
  // A date reaching past the campaign's own window: no record supplies the right date, so the reviewer decides (Nov 18 audit).
  if (analysis.beyondCampaign && reason === "PARTIAL_COVERAGE") {
    const b = analysis.beyondCampaign;
    return {
      kind: "none",
      description: `Widen the campaign's ${b.role} window in Step 1 to cover these dates and re-check every claim, or change the date to fall within ${formatWindow(b.window)}.`,
    };
  }
  const model = findProperty(ctx.campaign.propertyId, ctx.registry)?.operatingModel;
  const ownerRole = getOwner(analysis.focus?.source.ownerId ?? defaultOwnerFor(claim.claimType, model), ctx.registry).role;

  // Links: the only replacement ever offered is a registered page or contact that is valid for this hotel and these dates.
  if (v.kind === "link" && reason !== "VERIFIED") {
    if (v.url.startsWith("tel:")) {
      const hotelPhone = ctx.registry.sources.find(
        (s): s is SourceOf<"link"> =>
          s.claimType === "link" &&
          s.value.purpose === "contact" &&
          s.value.url.startsWith("tel:") &&
          assessSource(s, ctx.campaign, ctx.registry.participation).inScope,
      );
      if (hotelPhone) {
        const formatted = formatPhoneNumber(hotelPhone.value.url);
        return {
          kind: "replace",
          replacement: formatted,
          sourceIds: [hotelPhone.id],
          description: `Use the hotel's registered phone number (${formatted}) instead.`,
        };
      }
      return removal(claim, "No registered phone number fits here.");
    }

    if (v.url.startsWith("mailto:")) {
      const hotelEmail = ctx.registry.sources.find(
        (s): s is SourceOf<"link"> =>
          s.claimType === "link" &&
          s.value.purpose === "contact" &&
          s.value.url.startsWith("mailto:") &&
          assessSource(s, ctx.campaign, ctx.registry.participation).inScope,
      );
      if (hotelEmail) {
        const emailAddr = hotelEmail.value.url.replace(/^mailto:/, "");
        return {
          kind: "replace",
          replacement: emailAddr,
          sourceIds: [hotelEmail.id],
          description: `Use the hotel's registered email address (${emailAddr}) instead.`,
        };
      }
      return removal(claim, "No registered email address fits here.");
    }

    const policy = assessWebLinkPolicy(v.url, ctx.campaign.brandId, ctx.registry);
    if (policy.cleanUrl) {
      const cleanRegistered = linkSources(ctx.registry).find(
        (s) =>
          normalizeUrl(s.value.url)?.key === normalizeUrl(policy.cleanUrl!)?.key &&
          assessSource(s, ctx.campaign, ctx.registry.participation).valid,
      );
      if (cleanRegistered && cleanRegistered.value.url !== v.url) {
        return {
          kind: "replace",
          replacement: cleanRegistered.value.url,
          sourceIds: [cleanRegistered.id],
          description: `Use the registered ${cleanRegistered.value.label} instead.`,
        };
      }
    }

    const alt = suggestLink(v.url, ctx.campaign, ctx.registry);
    if (alt && alt.value.url !== v.url) {
      return { kind: "replace", replacement: alt.value.url, sourceIds: [alt.id], description: `Use the registered ${alt.value.label} instead.` };
    }
    return removal(claim, "No registered page fits here.");
  }

  switch (reason) {
    case "VERIFIED":
      return { kind: "none", description: "No change needed." };
    case "SOURCE_CONFLICT":
      return {
        kind: "none",
        description: `No automatic fix: approved sources disagree. Escalate so ${ownerRole} can reconcile them, then re-check.`,
      };
    case "LEGAL_RULE": {
      if (v.kind === "partner_mark") {
        if (v.markKind === "protected_mark") {
          const mark = ctx.registry.sources.find(
            (s): s is SourceOf<"partner_mark"> =>
              s.claimType === "partner_mark" &&
              s.value.kind === "protected_mark" &&
              (claim.subjectRefs.includes(s.id) ||
                s.value.mark.toLowerCase() === v.name.toLowerCase() ||
                s.matchTerms.some((t) => t.toLowerCase() === v.name.toLowerCase())),
          );
          const alt = mark && mark.value.kind === "protected_mark" ? mark.value.approvedAlternative : undefined;
          if (mark && alt) {
            return {
              kind: "replace",
              replacement: alt,
              sourceIds: [mark.id],
              description: `Replace the protected mark with the generic alternative "${alt}".`,
            };
          }
          return {
            kind: "none",
            description: "Protected mark requires review by Legal & Compliance.",
          };
        }
        return {
          kind: "none",
          description: "Relationship phrasing requires an executed agreement with affiliation rights.",
        };
      }
      if (v.kind === "money" && v.role === "reference") {
        return removal(claim, "Former price without approved substantiation.");
      }
      if (v.kind === "urgency" && v.scarcity) {
        return removal(claim, "Scarcity claim without approved inventory substantiation.");
      }
      const fp = analysis.fromPrice;
      if (!fp || v.kind !== "money") return removal(claim, "Restricted language without clearance in this region.");
      // The lowest approved price valid for the whole stay; where a mandatory fee applies, as the all-in total.
      const s = fp.lowest.source;
      const fee = analysis.feeSource;
      // A total stated in the same sentence is a claim of its own with its own fix; correct only the base price here.
      const totalNearby = claimsInSentence(ctx.claims, claim.sentenceId).some((c) => c.id !== claim.id && c.extractor !== "llm" && c.sentenceId === claim.sentenceId && c.value.kind === "money" && c.value.qualifier === "total");
      const roomTypeStr = s.claimType === "rate" && s.value.roomType ? `${s.value.roomType} ` : "";
      if (!fee || totalNearby) {
        return { kind: "replace", replacement: replaceMoney(claim.text, formatMoney(fp.amount, v.currency)), sourceIds: fee ? [s.id, fee.id] : [s.id], description: `Use the lowest approved price valid for the whole stay (${roomTypeStr}from "${s.title}").` };
      }
      const f = fee.value;
      const total = fp.amount + f.amount * fp.nights;
      const unit = s.claimType === "offer" ? `total for ${fp.nights === 1 ? "one night" : `${fp.nights} nights`}` : "per night total";
      return {
        kind: "replace",
        replacement: `${formatMoney(total, v.currency)} ${unit}, including the ${formatMoney(f.amount, f.currency)} nightly ${f.feeName}`,
        sourceIds: [s.id, fee.id],
        description: `Use the lowest approved price valid for the whole stay (${roomTypeStr}from "${s.title}"), shown as the all-in total with the mandatory fee.`,
      };
    }
    case "FEE_DISCLOSURE": {
      const fee = analysis.feeSource!.value;
      if (v.kind !== "money") return { kind: "none", description: "Show the total price including mandatory fees." };
      if (v.role === "savings" || v.role === "reference" || v.role === "per_person") {
        return { kind: "none", description: "Show the total price including mandatory fees." };
      }
      const base = analysis.matched.find((m) => m.assessment.valid && m.relation === "match") ?? closestValid(analysis, v.amount);
      if (!base) {
        return {
          kind: "none",
          description: "No approved price exists for these dates, so ClaimCheck cannot suggest a total. Request clarification from Revenue Management.",
        };
      }
      const s = base.source;
      if (s.claimType === "offer" && s.value.packagePrice) {
        const pp = s.value.packagePrice;
        const total = pp.amount + fee.amount * pp.nights;
        return {
          kind: "replace",
          replacement: `${formatMoney(total, pp.currency)} total for ${pp.nights === 1 ? "one night" : `${pp.nights} nights`}, including the ${formatMoney(fee.amount, fee.currency)} nightly ${fee.feeName}`,
          sourceIds: [s.id, analysis.feeSource!.id],
          description: `Show the all-in total (approved package price from "${s.title}" + mandatory fee).`,
        };
      }
      if (s.claimType === "rate") {
        const total = s.value.amount + fee.amount;
        return {
          kind: "replace",
          replacement: `${formatMoney(total, s.value.currency)} per night total, including the ${formatMoney(fee.amount, fee.currency)} nightly ${fee.feeName}`,
          sourceIds: [s.id, analysis.feeSource!.id],
          description: `Show the all-in nightly total (${s.value.roomType} rate from "${s.title}" + mandatory fee).`,
        };
      }
      return { kind: "none", description: "Show the total price including mandatory fees." };
    }
    case "CONTRADICTS_SOURCE": {
      switch (v.kind) {
        case "money": {
          if (v.role === "reference") {
            return removal(claim, "Former price without approved substantiation.");
          }
          if (v.role === "per_person") {
            return removal(claim, "No approved per-person rate on file.");
          }
          if (v.role === "savings") {
            const best = analysis.matched.find((m) => m.computedApprovedValue !== undefined) ?? analysis.matched[0];
            if (best && best.computedApprovedValue !== undefined) {
              const cur = v.currency;
              const ids = [...(best.inputSources?.map((x) => x.id) ?? [best.source.id])];
              const savingAmt = best.computedApprovedValue;
              return {
                kind: "replace",
                replacement: replaceMoney(claim.text, formatMoney(savingAmt, cur)),
                sourceIds: ids,
                description: `Use the approved savings from "${best.source.title}".`,
              };
            }
            return removal(claim, "No approved savings amount to substitute.");
          }
          if (v.qualifier === "upper_bound") {
            const best = analysis.matched[0] ?? closestValid(analysis, v.amount);
            const targetRate = best?.source;
            const rateStr = targetRate && targetRate.claimType === "rate" ? formatMoney(targetRate.value.amount, targetRate.value.currency) : "the approved rate";
            return {
              kind: "none",
              description: `The approved rate is ${rateStr}. Upper-bound comparison claims cannot be auto-fixed by substituting exact rates.`,
            };
          }
          if (v.range) {
            const allRates = analysis.matched.map((m) => m.source).filter((s): s is SourceOf<"rate"> => s.claimType === "rate");
            const appAmounts = allRates.map((s) => s.value.amount);
            const appMin = appAmounts.length ? Math.min(...appAmounts) : undefined;
            const appMax = appAmounts.length ? Math.max(...appAmounts) : undefined;
            if (appMin !== undefined && appMax !== undefined && appMin < appMax) {
              const cur = v.currency;
              const rep = `${formatMoney(appMin, cur)}–${formatMoney(appMax, cur)}`;
              return {
                kind: "replace",
                replacement: replaceRange(claim.text, rep),
                sourceIds: allRates.map((s) => s.id),
                description: `Use the approved price range ${rep}.`,
              };
            }
            const rateDesc = appMin !== undefined ? formatMoney(appMin, v.currency) : "the approved rate";
            return {
              kind: "none",
              description: `The approved rate is ${rateDesc}. Offer no auto-fix for degenerate or reversed range.`,
            };
          }

          // Discounted second price check
          if (v.role === "rate") {
            const sentenceClaims = claimsInSentence(ctx.claims, claim.sentenceId).filter((c) => c.id !== claim.id && c.extractor !== "llm" && c.sentenceId === claim.sentenceId);
            const sentenceRefs = [...new Set([...claim.subjectRefs, ...sentenceClaims.flatMap((c) => c.subjectRefs)])];
            const validOffers = ofType(ctx, "offer").filter(
              (s) =>
                Boolean(s.value.discountPercent) &&
                sentenceRefs.includes(s.id) &&
                assessSource(s, ctx.campaign, ctx.registry.participation).valid,
            );
            const otherRateClaims = sentenceClaims.filter(
              (c): c is Claim & { value: Extract<Claim["value"], { kind: "money" }> } =>
                c.value.kind === "money" && c.value.role === "rate",
            );
            const allRates = ofType(ctx, "rate").filter(
              (r) => r.value.currency === v.currency && assessSource(r, ctx.campaign, ctx.registry.participation).valid,
            );

            let discountedFix: SuggestedFix | undefined;
            for (const offer of validOffers) {
              const pct = offer.value.discountPercent!;
              for (const otherClaim of otherRateClaims) {
                if (otherClaim.value.kind !== "money") continue;
                const matchedRate = allRates.find((r) => Math.abs(r.value.amount - otherClaim.value.amount) < 0.005);
                if (matchedRate) {
                  const baseRate = matchedRate.value.amount;
                  const rawDiscounted = baseRate * (1 - pct / 100);
                  const hasCents = v.amount % 1 !== 0 || /\.\d{2}/.test(claim.text);
                  const discountedPrice = hasCents ? Math.round(rawDiscounted * 100) / 100 : Math.round(rawDiscounted);
                  const roomTypeStr = matchedRate.value.roomType ? `${matchedRate.value.roomType} ` : "";
                  discountedFix = {
                    kind: "replace",
                    replacement: replaceMoney(claim.text, formatMoney(discountedPrice, v.currency)),
                    sourceIds: [matchedRate.id, offer.id],
                    description: `Use the discounted ${roomTypeStr}rate with ${offer.value.offerName} ("${matchedRate.title}").`,
                  };
                  break;
                }
              }
              if (discountedFix) break;
            }
            if (discountedFix) return discountedFix;
          }

          const best = closestValid(analysis, v.amount);
          if (!best) return removal(claim, "No approved value to substitute.");
          const s = best.source;
          if (s.claimType === "fee") {
            if (s.value.kind === "none") return removal(claim, `${s.title}.`);
            return {
              kind: "replace",
              replacement: replaceMoney(claim.text, formatMoney(s.value.amount, s.value.currency)),
              sourceIds: [s.id],
              description: `Use the approved ${s.value.feeName} amount.`,
            };
          }
          let amount = amountOf(best)!;
          const currency = s.claimType === "rate" ? s.value.currency : s.claimType === "offer" ? s.value.packagePrice!.currency : v.currency;
          const fee = analysis.feeSource;
          const ids = [...(best.inputSources?.map((x) => x.id) ?? [s.id])];
          if (best.computedApprovedValue !== undefined) {
            amount = best.computedApprovedValue;
            if (fee && v.qualifier === "total" && !ids.includes(fee.id)) ids.push(fee.id);
          } else if (fee && v.qualifier === "total") {
            const nights = s.claimType === "offer" && s.value.packagePrice ? s.value.packagePrice.nights : 1;
            amount += fee.value.amount * nights;
            if (!ids.includes(fee.id)) ids.push(fee.id);
          }
          const desc =
            s.claimType === "rate"
              ? `Use the approved ${s.value.roomType} rate from "${s.title}".`
              : `Use the approved value from "${s.title}".`;
          return {
            kind: "replace",
            replacement: replaceMoney(claim.text, formatMoney(amount, currency)),
            sourceIds: ids,
            description: desc,
          };
        }
        case "percent":
        case "points": {
          const best = closestValid(analysis, v.value);
          if (!best) return removal(claim, "No approved value to substitute.");
          const n = amountOf(best)!;
          const formatted = v.kind === "points" ? n.toLocaleString("en-US") : String(n);
          return {
            kind: "replace",
            replacement: claim.text.replace(NUMBER_TOKEN, formatted),
            sourceIds: [best.source.id],
            description: `Use the approved value from "${best.source.title}".`,
          };
        }
        case "multiplier": {
          const best = closestValid(analysis, v.value);
          if (!best) return removal(claim, "No approved multiplier to substitute.");
          const n = amountOf(best)!;
          const word = MULTIPLIER_WORDS[n];
          const wordRe = /\b(double|triple|quadruple|twice)\b/i;
          let replacement: string;
          if (NUMBER_TOKEN.test(claim.text)) replacement = claim.text.replace(NUMBER_TOKEN, String(n));
          else if (wordRe.test(claim.text) && word) replacement = claim.text.replace(wordRe, (m) => (m[0] === m[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word));
          else replacement = `${n}X points`;
          return {
            kind: "replace",
            replacement,
            sourceIds: [best.source.id],
            description: `Use the approved multiplier from "${best.source.title}".`,
          };
        }
        case "date_range": {
          const best = analysis.matched.find((m) => m.assessment.valid);
          if (!best) return removal(claim, "No approved dates to substitute.");
          if (best.blackoutOverlap && best.source.claimType === "offer" && best.source.value.conditions?.blackout?.length) {
            const bo = best.source.value.conditions.blackout;
            const boText = bo.map((bw) => formatApprovedWindow(bw)).join(", ");
            const replacement = `blackout ${boText}`;
            return {
              kind: "replace",
              replacement,
              sourceIds: [best.source.id],
              description: `State the approved blackout dates from "${best.source.title}".`,
            };
          }
          const w = best && (v.role === "booking" ? best.source.bookingWindow : best.source.stayWindow);
          if (!w) return removal(claim, "No approved dates to substitute.");
          const formattedEnd = formatApprovedDate(w.end);
          const cueMatch = claim.text.match(/^(\s*(?:valid\s+(?:until|through|thru|till|by|to)|by|before|through|thru|until|till|ends?|ending)\s+)/i);
          const prefix = cueMatch ? cueMatch[1] : "";
          const replacement = v.start === null ? `${prefix}${formattedEnd}` : formatWindow(w);
          return {
            kind: "replace",
            replacement,
            sourceIds: [best.source.id],
            description: `Use the approved ${v.role === "booking" ? "booking" : "stay"} dates from "${best.source.title}".`,
          };
        }
        case "no_fee":
          return removal(claim, "A mandatory fee applies at this property.");
        case "brand_term":
          return removal(claim, "This term belongs to another brand.");
        case "retired_term": {
          const rule = analysis.matched[0]?.source;
          return {
            kind: "replace",
            replacement: v.replacement,
            sourceIds: rule ? [rule.id] : [],
            description: `"${v.term}" is a retired name; use the approved name from "${rule?.title ?? "the brand naming rules"}".`,
          };
        }
        case "partner_mark": {
          const validCand = analysis.matched.find(
            (m) => m.assessment.valid && m.source.claimType === "partner_mark" && m.source.value.kind === "partner_agreement",
          );
          if (validCand && validCand.source.claimType === "partner_mark" && validCand.source.value.kind === "partner_agreement") {
            return {
              kind: "replace",
              replacement: validCand.source.value.approvedCopy,
              sourceIds: [validCand.source.id],
              description: `Use the approved copy from "${validCand.source.title}".`,
            };
          }
          return removal(claim, "No valid partner agreement copy to substitute.");
        }
        case "stay_days": {
          const s = analysis.matched[0]?.source;
          if (!s || s.claimType !== "offer") return removal(claim, "No approved offer to substitute stay days.");
          let replacement = "Sunday–Thursday night stays";
          if (s.value.conditions?.stayNights) {
            const sn = s.value.conditions.stayNights;
            if (sn.length === 5 && sn.includes("sun") && sn.includes("thu")) {
              replacement = "Sunday–Thursday night stays";
            } else {
              const dayNames = { sun: "Sunday", mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" };
              replacement = sn.map((d) => dayNames[d] || d).join(" and ") + " night stays";
            }
          } else if (s.value.conditions?.arrivalDays) {
            const ad = s.value.conditions.arrivalDays;
            if (ad.length === 2 && ad.includes("fri") && ad.includes("sat")) {
              replacement = "Friday or Saturday arrivals";
            }
          }
          return {
            kind: "replace",
            replacement,
            sourceIds: [s.id],
            description: `Use the approved stay days from "${s.title}".`,
          };
        }
        case "min_stay": {
          const s = analysis.matched[0]?.source;
          if (!s || s.claimType !== "offer") return removal(claim, "No approved offer to substitute minimum stay.");
          const minNights = s.value.minNights ?? 1;
          const replacement = minNights === 1 ? "no minimum stay" : `${minNights}-night minimum`;
          return {
            kind: "replace",
            replacement,
            sourceIds: [s.id],
            description: `Use the approved minimum stay from "${s.title}".`,
          };
        }
        case "blackout": {
          const s = analysis.matched[0]?.source;
          if (!s || s.claimType !== "offer") return removal(claim, "No approved offer to substitute blackout terms.");
          const bo = s.value.conditions?.blackout ?? [];
          const boText = bo.map((w) => formatApprovedWindow(w)).join(", ");
          const replacement = bo.length ? `blackout ${boText}` : ["no", "blackout", "dates"].join(" ");
          return {
            kind: "replace",
            replacement,
            sourceIds: [s.id],
            description: `State the approved blackout dates from "${s.title}".`,
          };
        }
        case "refund": {
          const s = analysis.matched[0]?.source;
          if (!s || s.claimType !== "offer") return removal(claim, "No approved offer to substitute refund terms.");
          const ref = s.value.conditions?.refundable;
          const replacement = ref ? ["free", "cancellation"].join(" ") : "prepaid and non-refundable";
          return {
            kind: "replace",
            replacement,
            sourceIds: [s.id],
            description: `Use the approved cancellation terms from "${s.title}".`,
          };
        }
        case "advance_purchase": {
          const s = analysis.matched[0]?.source;
          if (!s || s.claimType !== "offer") return removal(claim, "No approved offer to substitute advance purchase terms.");
          const adv = s.value.conditions?.advancePurchaseDays ?? 0;
          let replacement = `at least ${adv} days ahead`;
          if (claim.text.toLowerCase().includes("advance purchase")) {
            replacement = `${adv}-day advance purchase`;
          } else if (claim.text.toLowerCase().includes("in advance")) {
            replacement = `at least ${adv} days in advance`;
          } else if (claim.text.toLowerCase().includes("before arrival")) {
            replacement = `at least ${adv} days before arrival`;
          } else if (claim.text.toLowerCase().includes("before check-in")) {
            replacement = `at least ${adv} days before check-in`;
          } else if (claim.text.toLowerCase().includes("before your stay")) {
            replacement = `at least ${adv} days before your stay`;
          }
          return {
            kind: "replace",
            replacement,
            sourceIds: [s.id],
            description: `Use the approved advance-purchase requirement from "${s.title}".`,
          };
        }
        case "tax_statement": {
          const propertyId = ctx.campaign.propertyId;
          const factSheets = ofType(ctx, "property_fact").filter(
            (s) => s.scope.propertyIds.length === 0 || s.scope.propertyIds.includes(propertyId),
          );
          const factSheet = factSheets.find((s) => s.value.pricing !== undefined);
          if (!factSheet || !factSheet.value.pricing) return removal(claim, "No approved tax policy on file.");
          const p = factSheet.value.pricing;
          return {
            kind: "replace",
            replacement: p.approvedPhrase,
            sourceIds: [factSheet.id],
            description: `Use the approved tax phrase "${p.approvedPhrase}".`,
          };
        }
        case "location": {
          const best = analysis.matched[0];
          if (!best) return removal(claim, "No approved location record on file.");
          const recMin = best.compareKey ? parseInt(best.compareKey, 10) : NaN;
          if (Number.isNaN(recMin)) return removal(claim, "No approved travel time on file.");
          const numWordRe = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)\b(?=[- ]minutes?)/i;
          const replacement = numWordRe.test(claim.text)
            ? claim.text.replace(numWordRe, String(recMin))
            : `${recMin} minutes from ${v.place}`;
          return {
            kind: "replace",
            replacement,
            sourceIds: [best.source.id],
            description: `State the approved travel time from "${best.source.title}".`,
          };
        }
        case "renovation":
          return removal(claim, "Renovation is older than brand policy allows.");
        case "urgency": {
          const best = analysis.matched[0];
          if (!best) return removal(claim, "No approved offer or rate on file.");
          const deal = best.source;
          const dealWindow = deal.claimType === "offer" || deal.claimType === "rate" ? (deal.bookingWindow ?? deal.publishWindow) : undefined;
          if (!dealWindow) return removal(claim, "No approved deal booking window to substitute.");
          const replacement = `Book by ${formatApprovedDate(dealWindow.end)}`;
          return {
            kind: "replace",
            replacement,
            sourceIds: [deal.id],
            description: `State the approved booking deadline from "${deal.title}".`,
          };
        }
        default:
          return removal(claim, "An approved source contradicts this claim.");
      }
    }
    case "EXCEPTION_ACTIVE": {
      const e = analysis.exception!;
      const x = e.value.exception!;
      return {
        kind: "replace_sentence",
        replacement: x.substitute.approvedCopy,
        sourceIds: [e.id],
        description: `Use the guest-facing wording approved with the exception (${x.substitute.description}).`,
      };
    }
    case "AUDIENCE_NOT_ELIGIBLE": {
      // The qualifier is the source's approved audienceCopy, inserted after the claim; never composed here (E10).
      const a = analysis.audience!;
      const copy = a.source.claimType === "loyalty_perk" ? a.source.value.audienceCopy : undefined;
      if (!copy) return { kind: "none", description: `No approved qualifier wording is on file: send to an eligible segment, remove the promise, or ask ${ownerRole}.` };

      // Universal audience quantifier check (Bug 5):
      const sent = getSentenceText(claim, ctx);
      if ((sent && UNIVERSAL_QUANTIFIERS.test(sent)) || UNIVERSAL_QUANTIFIERS.test(claim.text)) {
        return {
          kind: "none",
          description: `Needs a manual rewrite: rewrite for the eligible audience using the approved qualifier copy "${copy}".`,
        };
      }

      return {
        kind: "replace",
        replacement: `${claim.text} ${copy}`,
        sourceIds: [a.source.id],
        description: `Limit the promise with the qualifier approved for "${a.source.title}".`,
      };
    }
    case "UNRESOLVED_PLACEHOLDER":
      return { kind: "remove_sentence", description: `Ask ${ownerRole} for an approved value and replace the placeholder, then re-check — or remove the sentence containing "${claim.text}".` };
    case "NOT_PARTICIPATING":
      return { kind: "remove_sentence", description: `This hotel did not opt into the campaign: ask ${ownerRole} whether it can still join, or remove the sentence containing "${claim.text}".` };
    case "UNAPPROVED_LINK":
    case "LINK_NOT_REGISTERED":
    case "EXPIRED":
    case "NOT_YET_VALID":
    case "OUT_OF_SCOPE":
    case "STALE_SOURCE":
      return { kind: "none", description: `The value matches; ask ${ownerRole} to re-verify the record before send, then re-check.` };
    case "PARTIAL_COVERAGE":
    case "NO_SOURCE":
      if (v.kind === "partner_mark" || claim.claimType === "partner_mark") {
        if (reason === "NO_SOURCE") {
          return { kind: "none", description: "Third-party brand mentions require an approved partnership agreement." };
        }
        return removal(claim, "The partner agreement does not cover all campaign stay dates.");
      }
      if (v.kind === "merge_field") {
        return { kind: "none", description: "Content inserted at send time can't be checked; replace it with approved copy or ask Brand Standards to add it to the safe list." };
      }
      if (v.kind === "feature" && v.unreviewed && v.name === LLM_SENTENCE_VALUE) {
        return { kind: "remove_sentence", description: `No approved source was matched to this sentence. Confirm it against a source, reword it, or ask ${ownerRole}; otherwise remove it.` };
      }
      return removal(claim, `No current approved source for these dates — or request clarification from ${ownerRole}.`);
  }
}

const DIGIT = /^\p{Nd}$/u;

export function verifyCandidateFix(
  claim: Claim,
  cand: SuggestedFix,
  ctx: VerifyContext,
): SuggestedFix {
  if (cand.kind === "none" || ctx.skipFixVerification || !ctx.draft || !ctx.recheck) {
    return cand;
  }

  // Post-condition (R5.5, R6.3): apply the candidate fix, re-check the edited email (no fixes computed in the re-check), and
  // keep the fix only if (1) the text actually changes, (2) every claim touching the edited words passes, (3) no
  // claim that passed before stops passing anywhere in the email, and (4) for replacements, a claim overlapping the
  // edited text must have the same claimType, value kind and (for money) role; the only allowed qualifier change is
  // exact/from -> total for fee-disclosure fixes.
  const approvedCopy = "replacement" in cand ? cand.replacement : cand.description;
  const manual: SuggestedFix = {
    kind: "none",
    description: `Needs a manual rewrite using the approved value/copy "${approvedCopy}".`,
  };

  // A replacement whose target touches a digit in the original text ("1$289", or a number split by a character the
  // extractor stops at) would land inside a number and leave the rest of that number behind: never safe.
  if (cand.kind === "replace") {
    const text = ctx.draft[claim.part];
    if (DIGIT.test(text[claim.start - 1] ?? "") || DIGIT.test(text[claim.end] ?? "")) return manual;
  }

  const editedDraft = applyFix(ctx.draft, claim, cand);
  const before = ctx.draft[claim.part];
  const after = editedDraft[claim.part];
  if (after === before) return manual;

  // The edited region of this part: everything between the common prefix and the common suffix.
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  )
    suffix++;
  const regionStart = prefix;
  const regionEnd = after.length - suffix;

  // Verdicts of the edited email are computed only as the checks below ask for them (each `some` stops at its first hit).
  // For replacement fixes, always include the full replacement span [claim.start, claim.start + replacement.length] —
  // when a replacement starts with the original claim text (e.g. an audience qualifier appended after "4 pm"), trimming
  // the common prefix skips past the original claim and would miss that it still fails.
  const { claims: editedClaims, verdictAt } = ctx.recheck(editedDraft);
  const checkStart = cand.kind === "replace" ? Math.min(regionStart, claim.start) : regionStart;
  const checkEnd = cand.kind === "replace" ? Math.max(regionEnd, claim.start + cand.replacement.length) : regionEnd;
  const touched = editedClaims.flatMap((c, i) => (c.part === claim.part && c.start <= checkEnd && c.end >= checkStart ? [i] : []));
  if (touched.some((i) => verdictAt(i).result !== "PASS")) return manual;

  // Invariant check on replacement fixes (R6.3 item 6):
  // After applying a replacement, a claim overlapping the edited text must have the same claimType and value kind
  // and, for money, the same role. The only allowed qualifier change is exact/from -> total for fee-disclosure fixes.
  if (cand.kind === "replace") {
    const editStart = claim.start;
    const editEnd = claim.start + cand.replacement.length;
    const overlapping = editedClaims.filter(
      (c) => c.part === claim.part && c.start < editEnd && c.end > editStart,
    );

    const isNonValueClaim =
      claim.value.kind === "partner_mark" ||
      claim.value.kind === "retired_term" ||
      claim.value.kind === "restricted_phrase" ||
      claim.value.kind === "blackout" ||
      claim.value.kind === "urgency";

    if (!isNonValueClaim || overlapping.length > 0) {
      const matchingClaim = overlapping.find((c) => {
        if (c.claimType !== claim.claimType) return false;
        if (claim.value.kind === "urgency" && c.value.kind === "date_range") return true;
        if (c.value.kind !== claim.value.kind) return false;
        if (c.value.kind === "money" && claim.value.kind === "money") {
          if (c.value.role !== claim.value.role) return false;
          if (c.value.qualifier !== claim.value.qualifier) {
            const allowed =
              (claim.value.qualifier === "exact" || claim.value.qualifier === "from" || !claim.value.qualifier) &&
              c.value.qualifier === "total";
            if (!allowed) return false;
          }
        }
        return true;
      });
      if (!matchingClaim) return manual;
    }
  }

  // Claims that were already non-PASS (keyed by part and text) may stay non-PASS; anything else must still pass.
  const alreadyFlagged = new Set(
    ctx.claims.flatMap((c, i) => (ctx.verdicts?.[i] && ctx.verdicts[i].result !== "PASS" ? [`${c.part}:${c.text}`] : [])),
  );
  const newProblem = editedClaims.some((c, i) => !alreadyFlagged.has(`${c.part}:${c.text}`) && verdictAt(i).result !== "PASS");
  if (newProblem) return manual;
  return cand;
}

const CLARIFY_FALLBACK_GAPS: readonly ReasonCode[] = [
  "NOT_YET_VALID",
  "EXPIRED",
  "PARTIAL_COVERAGE",
  "OUT_OF_SCOPE",
  "NOT_PARTICIPATING",
  "NO_SOURCE",
  "UNRESOLVED_PLACEHOLDER",
];

function findBrandStandardSource(ctx: VerifyContext): Source | undefined {
  const brand = findBrand(ctx.campaign.brandId, ctx.registry);
  const brandId = brand?.id ?? ctx.campaign.brandId;
  const standard = ctx.registry.sources.find(
    (s) =>
      s.claimType === "brand_rule" &&
      s.value.ruleKind === "voice_and_assets" &&
      s.scope.brandIds.includes(brandId) &&
      assessSource(s, ctx.campaign, ctx.registry.participation).valid,
  );
  if (standard) return standard;
  return ctx.registry.sources.find(
    (s) =>
      s.claimType === "brand_rule" &&
      s.scope.brandIds.includes(brandId) &&
      assessSource(s, ctx.campaign, ctx.registry.participation).valid,
  );
}

type FallbackKey = keyof BrandFallbacks;
function fallbackKeyFor(claim: Claim): FallbackKey {
  if (claim.claimType === "rate") return "rate";
  if (claim.claimType === "offer") return "offer";
  if (claim.claimType === "loyalty_perk") return "loyalty_perk";
  if (claim.claimType === "property_fact") return "property_fact";
  if (claim.claimType === "link") return "link";
  return "default";
}

export function suggestFix(claim: Claim, analysis: Analysis, reason: ReasonCode, ctx: VerifyContext): SuggestedFix {
  const cand = rawSuggestFix(claim, analysis, reason, ctx);
  const verified = verifyCandidateFix(claim, cand, ctx);

  if (
    claim.claimType === "partner_mark" ||
    claim.value.kind === "partner_mark" ||
    claim.claimType === "brand_rule" ||
    claim.value.kind === "merge_field" ||
    claim.claimType === "legal_rule" ||
    // Unverified detail: only a removal the re-check accepts, never fallback copy over a sentence whose claims pass.
    (claim.value.kind === "feature" && Boolean(claim.value.detail))
  ) {
    return verified;
  }

  if (CLARIFY_FALLBACK_GAPS.includes(reason) && (verified.kind === "remove_sentence" || verified.kind === "none")) {
    const brand = findBrand(ctx.campaign.brandId, ctx.registry);
    const standardSource = findBrandStandardSource(ctx);
    const key = fallbackKeyFor(claim);
    const fallbackText = brand?.fallbacks?.[key] ?? brand?.fallbacks?.default;
    if (fallbackText && standardSource) {
      const model = findProperty(ctx.campaign.propertyId, ctx.registry)?.operatingModel;
      const ownerRole = getOwner(analysis.focus?.source.ownerId ?? defaultOwnerFor(claim.claimType, model), ctx.registry).role;
      const fallbackFix: SuggestedFix = {
        kind: "replace_sentence",
        replacement: fallbackText,
        sourceIds: [standardSource.id],
        fallback: true,
        description: `Use approved fallback copy: "${fallbackText}". ${ownerRole} can still be asked for an approved value.`,
      };
      const verifiedFallback = verifyCandidateFix(claim, fallbackFix, ctx);
      if (verifiedFallback.kind === "replace_sentence") {
        return verifiedFallback;
      }
    }
  }

  return verified;
}
