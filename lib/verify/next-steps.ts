import type { Registry } from "@/lib/domain/registry";
import type { NextSteps, ReasonCode, SuggestedFix } from "@/lib/domain/schemas";

/** Plain-language next step per result (F7, F10). `{owner}` is replaced with the routed owner's role. */
const ACTION: Record<Exclude<ReasonCode, "VERIFIED">, string> = {
  LEGAL_RULE: "Remove or reword the restricted language, or escalate to {owner} for a legal decision.",
  FEE_DISCLOSURE: "Show the all-in total including the mandatory fee next to the price, then re-check; ask {owner} if you believe the rule should not apply.",
  UNAPPROVED_LINK: "Replace the link with the registered page; escalate to {owner} only if this exact link must stay.",
  SOURCE_CONFLICT: "Escalate to {owner}: the approved sources must be reconciled before this claim can be sent.",
  EXCEPTION_ACTIVE: "Use the wording approved with the exception, or escalate to {owner} if the exception should not apply.",
  AUDIENCE_NOT_ELIGIBLE: "Add the approved qualifier so only eligible members are promised it, send to an eligible segment, or remove it; ask {owner} if you believe this audience qualifies.",
  CONTRADICTS_SOURCE: "Correct the claim to the approved value, or escalate to {owner} if you believe the source is wrong.",
  EXPIRED: "Ask {owner} whether a current source replaces the expired one; otherwise remove the claim.",
  NOT_YET_VALID: "Ask {owner} to approve the source for these dates (for example, set the rates), then re-check.",
  NOT_PARTICIPATING: "Ask {owner} whether the hotel can still opt in; otherwise remove the offer.",
  OUT_OF_SCOPE: "Ask {owner} whether this hotel offers it; otherwise remove the claim.",
  PARTIAL_COVERAGE: "Narrow the campaign dates to the source's window, or ask {owner} to extend the source.",
  STALE_SOURCE: "Ask {owner} to re-verify this record before send, or move the send date earlier.",
  LINK_NOT_REGISTERED: "Use the registered page, or ask {owner} to register this page if it is real.",
  UNRESOLVED_PLACEHOLDER: "Ask {owner} for the approved value, replace the placeholder, then re-check.",
  NO_SOURCE: "Ask {owner} to confirm it and record a source, or remove the claim.",
};

/** Pure: next steps for a non-PASS result — routed owner, approved FAQ link, sample helpline and response SLA. */
export function nextStepsFor(reason: ReasonCode, ownerId: string, fix: SuggestedFix, registry: Registry): NextSteps | undefined {
  if (reason === "VERIFIED") return undefined;
  const owner = registry.owners.find((o) => o.id === ownerId);
  if (!owner) return undefined;
  const faq = registry.sources.find((s) => s.id === owner.faqLinkId);
  const fixHint = fix.kind === "replace" || fix.kind === "replace_sentence" ? " A suggested fix that uses only approved values is ready to apply." : "";
  let action = ACTION[reason].replace("{owner}", owner.role) + fixHint;
  if (fix.kind === "none" && fix.description.startsWith("Needs a manual rewrite")) {
    action = `${fix.description} ${ACTION[reason].replace("{owner}", owner.role)}`;
  }
  return {
    action,
    ownerRole: owner.role,
    faqUrl: faq?.claimType === "link" ? faq.value.url : "",
    faqLabel: faq?.claimType === "link" ? faq.value.label : "",
    helpline: owner.helpline,
    slaHours: owner.slaHours,
    escalatesTo: owner.escalatesTo,
  };
}
