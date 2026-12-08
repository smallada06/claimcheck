import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { sources } from "@/data/sources";
import { generateDraft } from "@/lib/generate/template";
import { checkEmail } from "@/lib/pipeline";
import type { AudienceSegment, Claim, SourceOf } from "@/lib/domain/schemas";
import { describeAudience, eligibleVia, promisesBenefit, requiredAudience } from "@/lib/verify/audience";

const base = scenarios.find((s) => s.id === "w-upgrade-wrong-audience")!;
const upgrade = sources.find((s) => s.id === "SRC-LOY-ELITE-UPGRADE") as SourceOf<"loyalty_perk">;
const late = sources.find((s) => s.id === "SRC-LOY-LATE-CO") as SourceOf<"loyalty_perk">;
const gold: AudienceSegment = { kind: "min_tier", minTier: "Gold" };
const members: AudienceSegment = { kind: "members" };
const all: AudienceSegment = { kind: "all_guests" };
const claim = (mention?: Claim["audienceMention"]): Claim => ({
  id: "test-perk", part: "body", start: 0, end: 12, text: "room upgrade",
  sentenceId: "body:0", claimType: "loyalty_perk", value: { kind: "feature", featureId: "room_upgrade", name: "room upgrade", complimentary: true },
  subjectRefs: [], audienceMention: mention, confidence: 1, extractor: "rules",
});
const check = (segment: AudienceSegment | undefined, body = base.draft.body) =>
  checkEmail({ ...base.draft, body }, { ...base.campaign, audienceSegment: segment });
const perkVerdicts = (result: ReturnType<typeof check>) => result.verdicts.filter((v) =>
  result.claims.some((c) => c.id === v.claimId && c.part === "body" && /room upgrade|late checkout/i.test(c.text)),
);

describe("audience helpers", () => {
  it("requires an audience only for limited loyalty sources", () => {
    expect(requiredAudience(sources.find((s) => s.claimType === "rate")!)).toBeUndefined();
    expect(requiredAudience({ ...upgrade, value: { ...upgrade.value, eligibility: all } })).toBeUndefined();
    expect(requiredAudience({ ...upgrade, value: { ...upgrade.value, eligibility: members } })).toEqual(members);
    expect(requiredAudience(upgrade)).toEqual(gold);
    expect(requiredAudience({ ...upgrade, value: { ...upgrade.value, eligibility: undefined } })).toEqual(gold);
    expect(requiredAudience(late)).toEqual(gold);
    expect(requiredAudience({ ...late, value: { ...late.value, eligibility: members } })).toEqual(members);
  });

  it("recognizes sentence tier and segment coverage", () => {
    expect(eligibleVia(claim({ tier: "Gold", members: true }), gold, all)).toBe("sentence");
    expect(eligibleVia(claim({ tier: "Silver", members: true }), gold, all)).toBeNull();
    expect(eligibleVia(claim({ tier: "Ambassador", members: true }), gold, all)).toBe("sentence");
    expect(eligibleVia(claim(), gold, gold)).toBe("segment");
    expect(eligibleVia(claim(), gold, { kind: "min_tier", minTier: "Silver" })).toBeNull();
    expect(eligibleVia(claim(), gold, { kind: "min_tier", minTier: "Platinum" })).toBe("segment");
    expect(eligibleVia(claim({ members: true }), members, all)).toBe("sentence");
    expect(eligibleVia(claim(), members, members)).toBe("segment");
    expect(eligibleVia(claim(), members, all)).toBeNull();
  });

  it("describes audiences and recognizes benefit promises", () => {
    expect(describeAudience(all)).toBe("all guests");
    expect(describeAudience(members)).toBe("Marriott Bonvoy members");
    expect(describeAudience(gold)).toBe("Gold Elite members and above");
    expect(promisesBenefit(claim())).toBe(true);
    expect(promisesBenefit({ ...claim(), value: { kind: "money", amount: 25, currency: "USD", role: "credit" } } as Claim)).toBe(true);
  });
});

describe("pipeline audience eligibility", () => {
  it.each([
    ["members", members, "ESCALATE", "fail"],
    ["Gold", gold, "PASS", "pass"],
    ["all guests", all, "ESCALATE", "fail"],
  ] as const)("checks both perks for %s", (_label, segment, result, status) => {
    const actual = perkVerdicts(check(segment));
    expect(actual).toHaveLength(2);
    for (const verdict of actual) {
      expect(verdict.result).toBe(result);
      if (result === "ESCALATE") {
        expect(verdict.reasonCode).toBe("AUDIENCE_NOT_ELIGIBLE");
        expect(verdict.ownerId).toBe("own-loyalty");
      }
      expect(verdict.checks).toContainEqual(expect.objectContaining({ id: "audience_eligibility", status }));
    }
  });

  it("leaves eligibility unchecked without a segment", () => {
    const checked = check(undefined);
    const actual = perkVerdicts(checked);
    expect(actual).toHaveLength(2);
    for (const verdict of checked.verdicts) {
      expect(verdict.reasonCode).not.toBe("AUDIENCE_NOT_ELIGIBLE");
      for (const audienceCheck of verdict.checks.filter((c) => c.id === "audience_eligibility")) {
        expect(audienceCheck.status).toBe("na");
      }
    }
  });

  it("accepts a sentence that limits both perks to Gold Elite members", () => {
    const body = base.draft.body.replace(
      "As a Marriott Bonvoy member, you'll enjoy a room upgrade and 2 pm late checkout, subject to availability.",
      "Gold Elite members enjoy a room upgrade and 2 pm late checkout, subject to availability.",
    );
    const actual = perkVerdicts(check(members, body));
    expect(actual).toHaveLength(2);
    for (const verdict of actual) expect(verdict.result).toBe("PASS");
  });

  it("suggests approved copy after the room upgrade and rechecks both perks", () => {
    const initial = check(members);
    const index = initial.claims.findIndex((c) => c.part === "body" && c.text === "room upgrade");
    expect(index).toBeGreaterThanOrEqual(0);
    const verdict = initial.verdicts.find((v) => v.claimId === initial.claims[index].id)!;
    expect(verdict.reasonCode).toBe("AUDIENCE_NOT_ELIGIBLE");
    expect(verdict.fix).toMatchObject({
      kind: "replace", replacement: `room upgrade ${upgrade.value.audienceCopy}`,
      sourceIds: expect.arrayContaining([upgrade.id]),
    });
    if (verdict.fix.kind !== "replace") throw new Error("Expected a replace fix");
    const body = base.draft.body.replace(initial.claims[index].text, verdict.fix.replacement);
    const actual = perkVerdicts(check(members, body));
    expect(actual).toHaveLength(2);
    for (const next of actual) expect(next.result).toBe("PASS");
  });
});

describe("template drafter", () => {
  const courtyard = scenarios.find((s) => s.campaign.brandId === "courtyard" && s.group !== "edge")!;
  it.each([base, courtyard])("does not promise ineligible perks for $title", (scenario) => {
    for (const segment of [all, members, gold]) {
      const campaign = { ...scenario.campaign, audienceSegment: segment };
      const generated = generateDraft(campaign);
      const checked = checkEmail(generated.draft, campaign);
      expect(checked.verdicts.filter((v) => v.reasonCode === "AUDIENCE_NOT_ELIGIBLE"), `${scenario.id}: ${JSON.stringify(segment)}`).toEqual([]);
    }
  });
});
