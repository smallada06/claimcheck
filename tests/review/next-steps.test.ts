import { describe, expect, it } from "vitest";
import { scenarios } from "@/data/scenarios";
import { staticRegistry } from "@/lib/domain/registry";
import { checkEmail } from "@/lib/pipeline";
import { registeredLinks } from "@/lib/verify/links";
import { allCorpusItems } from "../helpers";

/** F7 / F10: every CLARIFY and ESCALATE says what to do next and whom to ask, with an approved FAQ link, helpline and SLA. */
describe("next steps on every non-PASS result", () => {
  const runs = [
    ...allCorpusItems().map((x) => checkEmail(x.email.email, x.email.campaign, staticRegistry)),
    ...scenarios.map((s) => checkEmail(s.draft, s.campaign, staticRegistry)),
  ];
  const verdicts = runs.flatMap((r) => r.verdicts);

  it("are present on 100% of CLARIFY/ESCALATE verdicts and absent on PASS", () => {
    const nonPass = verdicts.filter((v) => v.result !== "PASS");
    expect(nonPass.length).toBeGreaterThan(50);
    expect(nonPass.filter((v) => !v.nextSteps).map((v) => v.reasonCode)).toEqual([]);
    expect(verdicts.filter((v) => v.result === "PASS" && v.nextSteps)).toEqual([]);
  });

  it("name the routed owner, an approved FAQ link from the link repository, a sample helpline and a 24-business-hour SLA", () => {
    for (const v of verdicts.filter((x) => x.nextSteps)) {
      const n = v.nextSteps!;
      const owner = staticRegistry.owners.find((o) => o.id === v.ownerId)!;
      expect(n.ownerRole).toBe(owner.role);
      expect(n.action).toContain(owner.role);
      expect(registeredLinks(n.faqUrl, staticRegistry).some((s) => s.value.purpose === "faq" && s.status === "approved"), n.faqUrl).toBe(true);
      expect(n.helpline).toMatch(/555-01\d\d/);
      expect(n.slaHours).toBe(24);
      expect(n.escalatesTo.length).toBeGreaterThan(3);
    }
  });
});
