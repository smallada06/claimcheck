import { z } from "zod";
import { MEMBER_TIERS } from "@/data/lexicon";
import { HIGH_VALUE_TIERS, RECALL_SEVERITIES, type RecallSeverity } from "@/lib/review/severity";
import { STAY_TIMINGS, type StayTiming } from "@/lib/review/timing";

const Tier = z.enum(MEMBER_TIERS);
export type MemberTier = z.infer<typeof Tier>;
export const RemediationEntry = z.object({
  severity: z.enum(RECALL_SEVERITIES),
  tier: Tier,
  timing: z.enum(STAY_TIMINGS),
  recommendedResponse: z.string().min(1),
  whoActs: z.array(z.enum(["customer care", "property staff", "loyalty team"])).min(1),
});
export const RemediationPolicy = z.object({
  policyKind: z.literal("SAMPLE"),
  groundedIn: z.string().min(1),
  disclaimer: z.string().min(1),
  matrix: z.array(RemediationEntry),
});

/** SAMPLE response guidance from a strategy interview, not an approved Marriott compensation policy. */
function responseFor(severity: RecallSeverity, tier: MemberTier, timing: StayTiming) {
  const highTier = HIGH_VALUE_TIERS.includes(tier as (typeof HIGH_VALUE_TIERS)[number]);
  const response = ["apology"];
  const whoActs: Array<"customer care" | "property staff" | "loyalty team"> = ["customer care"];
  if (severity === "medium" || severity === "high" || severity === "critical") {
    response.push("bonus points (amount set by Loyalty)");
    whoActs.push("loyalty team");
  }
  if (timing === "during_stay" && (severity === "high" || severity === "critical")) {
    response.push("on-property credit (amount approved by property staff)");
    whoActs.push("property staff");
  }
  if (severity === "critical" || (highTier && severity === "high")) response.push("call from guest services");
  if (timing === "before_stay") response.push("clarify the promise before arrival");
  if (timing === "during_stay") response.push("coordinate during the stay");
  if (timing === "after_stay") response.push("follow up after the stay");
  return { recommendedResponse: response.join("; "), whoActs };
}

export const remediationPolicy = RemediationPolicy.parse({
  policyKind: "SAMPLE",
  groundedIn: "Oct 29, 2026 SME interview with Brianna (Accenture loyalty and brand strategy): tiered remediation by severity, member tier, and timing; recognition mechanisms are illustrative.",
  disclaimer: "Sample policy for this POC; this is not Marriott policy. A person must approve any guest response and compensation.",
  matrix: RECALL_SEVERITIES.flatMap((severity) => MEMBER_TIERS.flatMap((tier) => STAY_TIMINGS.map((timing) => ({ severity, tier, timing, ...responseFor(severity, tier, timing) })))),
});

export function remediationFor(severity: RecallSeverity, tier: MemberTier, timing: StayTiming) {
  const entry = remediationPolicy.matrix.find((row) => row.severity === severity && row.tier === tier && row.timing === timing);
  if (!entry) throw new Error(`Missing remediation guidance for ${severity}/${tier}/${timing}`);
  return entry;
}
