import { rmSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { e2eRuntimeDir } from "./paths";

test.beforeEach(async ({ page }) => {
  rmSync(e2eRuntimeDir, { recursive: true, force: true });
  await page.goto("/review");
  await page.evaluate(() => localStorage.clear());
});

const summary = (page: Page) => page.getByLabel("Verdict summary");

test("review picker puts the four live-demo scenes first", async ({ page }) => {
  const demo = page.getByRole("group", { name: /Demo path · 4 scenes/ });
  await expect(demo.getByRole("button")).toHaveCount(4);
  expect(await demo.getByRole("button").allTextContents()).toEqual([
    expect.stringContaining("W elite perks: same email, two audiences"),
    expect.stringContaining("W November rooms — destination fee missing"),
    expect.stringContaining("Courtyard business promo — December rates not set"),
    expect.stringContaining("Edit after check: marketer adds 'free valet'"),
  ]);
  await expect(page.getByRole("group", { name: /More checks · 10 checks/ }).getByRole("button")).toHaveCount(10);
  await expect(page.getByText(/Edge cases · 5/)).toBeVisible();
});

for (const [title, headline] of [
  ["W elite perks: same email, two audiences", /[1-9]\d*\s*escalate/i],
  ["W November rooms — destination fee missing", /2\s*escalate/i],
  ["Courtyard business promo — December rates not set", /2\s*clarify/i],
  ["Edit after check: marketer adds 'free valet'", /0\s*clarify.*0\s*escalate/i],
] as const) {
  test(`live-demo scene: ${title} shows its expected headline`, async ({ page }) => {
    await page.getByRole("group", { name: /Demo path/ }).getByRole("button", { name: title }).click();
    if (title.includes("Courtyard")) {
      await page.getByRole("button", { name: /Act as Property marketer/i }).click();
    }
    await page.getByRole("button", { name: "Draft the email" }).click();
    if (title.startsWith("Edit after check")) {
      await expect(page.getByRole("region", { name: "Pre-flight" }).getByRole("status")).toContainText(/All \d+ claims pass so far/);
    }
    await page.getByRole("button", { name: "Check every claim" }).click();
    await expect(summary(page)).toContainText(headline);
  });
}

test("every page renders", async ({ page }) => {
  for (const [route, heading] of [
    ["/", "Making AI sound like the brand is easy"],
    ["/review", "Check a promotional email before it goes out"],
    ["/sources", "Every approved source a claim can rely on"],
    ["/inbox", "Clarifications and escalations"],
    ["/approved", "Approval is a point in time"],
    ["/evaluate", "How well does ClaimCheck catch planted mistakes?"],
    ["/evaluate/rubric", "Brand voice rubric"],
    ["/how-it-works", "An independent, deterministic verifier"],
    ["/why", "Companies answer for what their ads"],
    ["/impact", "What the measured numbers would mean for review time"],
    ["/brand", "Sounding like the brand is not the same as being on brand"],
    ["/voice", "The voice can change. The facts cannot."],
    ["/data-sources", "What ClaimCheck needs to know"],
    ["/research", "How strong is the evidence"],
    ["/api-docs", "ClaimCheck as a pre-send gate"],
  ] as const) {
    await page.goto(route);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(heading);
    await expect(page.getByText("Sample data for a university capstone")).toBeVisible();
  }
});

test("research page shows Holdout P's second run beside its frozen first run, labelled as not a first run", async ({ page }) => {
  await page.goto("/research");
  // The earlier first-run cards sit in one closed disclosure under the Holdout R card.
  await page.getByText(/^Earlier first runs and their provenance \(\d+\)$/).click();
  await expect(page.getByText("Separate first run: Blind Holdout P")).toBeVisible();
  const second = page.getByText("Holdout P: second run, after source linking; not a first run");
  await expect(second).toBeVisible();
  await expect(second.locator("xpath=..")).toContainText(/Scored once per mode at 86d7b7d, totals only/);
  await expect(page.getByText("Holdout P second run, rules only")).toBeVisible();
});

test("research page shows Holdout R's frozen first run, labelled blind, as the final checker's measurement", async ({ page }) => {
  await page.goto("/research");
  const r = page.getByText("Separate first run: Blind Holdout R, the final checker");
  await expect(r).toBeVisible();
  await expect(r.locator("xpath=..")).toContainText(/Committed at 147bd58 before scoring and scored once per mode at bfad94f/);
  await expect(r.locator("xpath=..")).toContainText(/The 85% target is still not shown to be met/);
  await expect(page.getByText("Holdout R (blind, rules only)")).toBeVisible();
});

test("check step shows mechanics and tone: a scale with cue words is a labeled heuristic estimate, one without reads not assessed", async ({ page }) => {
  // A draft with tone cue words: the rules place those scales and label them heuristic estimates.
  await page.getByRole("button", { name: /W elite perks: same email, two audiences/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await page.locator("summary").filter({ hasText: "Brand fidelity" }).click();
  let scorecard = page.getByTestId("voice-scorecard");
  await expect(scorecard.getByTestId("voice-mechanics")).toBeVisible();
  await expect(scorecard.getByTestId("voice-tone")).toBeVisible();
  await expect(scorecard.getByText("heuristic estimate").first()).toBeVisible();
  await expect(page.getByTestId("voice-floor-note")).toContainText(/needs \d\.\d\/5 or more\. Advisory only\./);

  // A draft with no tone cue words: no scale is placed, none is scored, and the screen says so.
  await page.getByRole("button", { name: "Start over" }).click();
  await page.getByRole("button", { name: /W holiday weekend — clean/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await page.locator("summary").filter({ hasText: "Brand fidelity" }).click();
  scorecard = page.getByTestId("voice-scorecard");
  await expect(scorecard.getByTestId("voice-mechanics")).toBeVisible();
  await expect(scorecard.getByTestId("voice-tone")).toContainText("Tone · not assessed");
  await expect(scorecard.getByTestId("voice-tone").getByText(/not assessed · brand target \d\/5/)).toHaveCount(4);
  await expect(scorecard.getByText("heuristic estimate")).toHaveCount(0);
});

test("December rates: clarify → owner approves → re-check passes → approve with audit", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /December rates not set/ }).click();
  await page.getByRole("button", { name: /Act as Property marketer/i }).click();
  await expect(page.getByText(/In-scope approved sources/)).toBeVisible();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(summary(page)).toContainText(/2\s*clarify/i);

  // The request form opens right under the button that opened it, in view and ready to type in: not below the card's
  // evidence, outside the claims list's scroll window.
  await page.getByRole("button", { name: "Request clarification" }).first().click();
  await expect(page.getByRole("button", { name: "Send to owner inbox" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("textbox", { name: /Request clarification from/ })).toBeFocused();
  await page.getByRole("button", { name: "Send to owner inbox" }).click();
  await expect(page.getByText("Clarification sent").first()).toBeVisible();
  await expect(page.getByTestId("ticket-sent").first()).toBeInViewport({ ratio: 1 });

  await page.goto("/inbox");
  await page.getByRole("button", { name: /Act as Owner.s Revenue Manager/i }).first().click();
  await page.getByRole("button", { name: "Approve draft source & resolve" }).click();
  // Once approved, the record is no longer called pending: not in the resolution, not on the claim that now passes.
  await expect(page.getByText(/Approved .*December 2026 — source approved/)).toBeVisible();
  await expect(page.getByText(/Approved .*\(pending\)/)).toHaveCount(0);
  await page.getByRole("link", { name: /Back to the review to re-check/ }).click();
  await page.getByRole("button", { name: "Re-check" }).click();
  await expect(summary(page)).toContainText(/0\s*clarify/i);
  await expect(summary(page)).toContainText(/0\s*escalate/i);
  await page.getByRole("tab", { name: /^Pass/ }).click();
  await expect(page.getByRole("list", { name: "Claims", exact: true })).toContainText("King, December 2026");
  await expect(page.getByRole("list", { name: "Claims", exact: true })).not.toContainText("(pending)");

  await page.getByRole("button", { name: "Continue to approval" }).click();
  await page.getByRole("button", { name: /Act as Property marketer/i }).click();
  await page.getByRole("button", { name: "Submit for brand review" }).click();
  // A successful submit reads as one: a confirmation, not the red separation-of-duties line.
  await expect(page.getByTestId("submitted-notice")).toContainText("Submitted for brand review.");
  await expect(page.getByText(/Approver cannot be the same persona/)).toHaveCount(0);
  await page.getByRole("button", { name: /Act as Brand marketing reviewer/i }).click();
  await page.getByRole("button", { name: "Approve for send" }).click();
  await expect(page.getByText(/Approved for send by/).first()).toBeVisible();
  await expect(page.getByText("ClaimCheck never sends email.").first()).toBeVisible();
});

test("missing destination fee: escalate → apply suggested fix → everything passes", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /destination fee missing/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(summary(page)).toContainText(/2\s*escalate/i);
  await page.getByRole("button", { name: "Apply suggested fix" }).first().click();
  await expect(summary(page)).toContainText(/0\s*escalate/i);
  await expect(summary(page)).toContainText(/0\s*clarify/i);
});

test("elite perks: audience eligibility changes the verdict and an approved qualifier fixes the member email", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /W elite perks: same email, two audiences/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  const claims = page.getByRole("list", { name: "Claims", exact: true });
  const upgrade = claims.locator(":scope > li").filter({ hasText: "room upgrade" });
  // The claim's own row, by its quoted heading (the "2 pm" detail row beside it names the claim in its explanation).
  const lateCheckout = claims.locator(":scope > li").filter({ hasText: "“late checkout”" });
  await expect(upgrade).toContainText("Perk promised to an audience that isn't eligible");
  await expect(lateCheckout.locator(":scope > button")).toContainText("Escalate");

  await page.getByRole("navigation", { name: "Review steps" }).getByRole("button", { name: /Campaign/ }).click();
  await expect(page.getByLabel("Audience segment")).toHaveValue("members");
  await page.getByLabel("Audience segment").selectOption("min_tier");
  await expect(page.getByLabel("Minimum elite tier")).toHaveValue("Gold");
  // Arriving at the check step from an earlier step checks the changed campaign without a second click.
  await page.getByRole("navigation", { name: "Review steps" }).getByRole("button", { name: /Verify claims/ }).click();
  await expect(upgrade.locator(":scope > button")).toContainText("Pass");
  await expect(lateCheckout.locator(":scope > button")).toContainText("Pass");

  await page.getByRole("navigation", { name: "Review steps" }).getByRole("button", { name: /Campaign/ }).click();
  await page.getByLabel("Audience segment").selectOption("members");
  // Arriving at the check step from an earlier step checks the changed campaign without a second click.
  await page.getByRole("navigation", { name: "Review steps" }).getByRole("button", { name: /Verify claims/ }).click();
  await expect(upgrade).toContainText("Perk promised to an audience that isn't eligible");
  await upgrade.getByRole("button", { name: "Apply suggested fix" }).click();
  await expect(upgrade.locator(":scope > button")).toContainText("Pass");
  await expect(lateCheckout.locator(":scope > button")).toContainText("Pass");
});

test("approval is locked while claims are unresolved", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /EU price guarantee/ }).click();
  await page.getByRole("button", { name: /Act as Property marketer/i }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  // The rules find one escalation; the LLM pass may find more (e.g. a price comparison in the subject line).
  await expect(summary(page)).toContainText(/[1-9]\s*escalate/i);
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await expect(page.getByRole("button", { name: "Approve for send" })).toBeDisabled();
});

test("edit after check: results go stale, approval locks, re-check escalates the added claim", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /Edit after check/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(summary(page)).toContainText(/0\s*escalate/i);
  await expect(summary(page)).toContainText(/0\s*clarify/i);

  await page.getByRole("button", { name: "Simulate the edit" }).click();
  await expect(page.getByText("Stale: re-check needed.").first()).toBeVisible();
  await expect(page.locator("mark").filter({ hasText: "Valet parking is free" })).toBeVisible();
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await expect(page.getByRole("button", { name: "Approve for send" })).toBeDisabled();
  // The last check no longer describes this text, so Step 5 must not show its green "all claims pass" beside the lock.
  await expect(page.getByText(/All \d+ claims pass\./)).toHaveCount(0);

  await page.getByRole("button", { name: "Back to check" }).click();
  await page.getByRole("button", { name: "Re-check now" }).click();
  await expect(summary(page)).toContainText(/1\s*escalate/i);
  await expect(page.getByText("What to do next").first()).toBeVisible();
});

test("Reset demo signs the presenter back in as the default persona", async ({ page }) => {
  await page.goto("/inbox");
  const acting = page.getByRole("button", { name: /Acting as:/ });
  const before = (await acting.textContent()) ?? "";
  await acting.click();
  await page.getByRole("button", { name: "Brand marketing lead" }).click();
  await expect(acting).toContainText("Brand marketing lead");
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("button", { name: "Yes, reset" }).click();
  await expect(acting).not.toContainText("Brand marketing lead");
  await expect(acting).toHaveText(before);
});

test("hand edit after a check: going back to the draft, changing the text and pressing Check verifies the new text", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /Edit after check/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(summary(page)).toContainText(/0\s*clarify.*0\s*escalate/i);

  await page.getByRole("button", { name: "Edit draft" }).click();
  const body = page.getByLabel("Body");
  await body.fill((await body.inputValue()).replace("save 10%", "save 25%"));
  await page.getByRole("button", { name: "Check every claim" }).click();
  // No stale notice and no second click: the result is for the edited text.
  await expect(summary(page)).toContainText(/1\s*escalate/i);
  await expect(page.getByText("Stale: re-check needed.")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Claims", exact: true })).toContainText("25%");
});

test("sample-data mode: after Generate the button resets to the template draft and says it gives the same draft", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /Edit after check/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Generate draft", exact: true }).click();
  const reset = page.getByRole("button", { name: "Reset to template draft" });
  await expect(reset).toBeVisible();
  await expect(page.getByText("The template gives the same draft every time. Resetting discards your edits.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Regenerate draft" })).toHaveCount(0);

  const body = page.getByLabel("Body");
  const generated = await body.inputValue();
  await body.fill(`${generated}\nA line typed by hand.`);
  await reset.click();
  await expect(body).toHaveValue(generated);

  // A campaign changed on Step 1 is a different request too, so the button offers to generate it, not to reset.
  const steps = page.getByRole("navigation", { name: "Review steps" });
  await steps.getByRole("button", { name: /Campaign/ }).click();
  const segment = page.getByLabel("Audience segment");
  const before = await segment.inputValue();
  await segment.selectOption(before === "members" ? "all_guests" : "members");
  await steps.getByRole("button", { name: /Write email/ }).click();
  await expect(page.getByRole("button", { name: "Generate draft", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reset to template draft" })).toHaveCount(0);
  await steps.getByRole("button", { name: /Campaign/ }).click();
  await segment.selectOption(before);
  await steps.getByRole("button", { name: /Write email/ }).click();
  await expect(reset).toBeVisible();

  // Choosing a planted mistake is a different request, so the button offers to generate it.
  await page.getByText("Try a review scenario: add a mistake").click();
  await page.getByLabel("Mistake to add").selectOption("wrong_price");
  await expect(page.getByRole("button", { name: "Generate draft", exact: true })).toBeVisible();
});

test("pre-flight while drafting: a new claim is flagged before the check, selected in the editor, and the full check agrees", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /Edit after check/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  const preflight = page.getByRole("region", { name: "Pre-flight" });
  await expect(preflight.getByRole("status")).toContainText(/All \d+ claims pass so far/);

  const body = page.getByLabel("Body");
  const text = await body.inputValue();
  await body.fill(text.replace("\n\n", "\n\nSelf-parking is complimentary for every guest.\n\n"));
  await expect(preflight.getByRole("status")).toContainText(/1 of \d+ claims needs attention/);
  await preflight.getByRole("button", { name: /Self-parking/ }).click();
  expect(await body.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe("Self-parking");

  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(summary(page)).toContainText(/1\s*escalate/i);
});

test("owner inbox: SLA countdown, then simulated time auto-escalates the unanswered ticket", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /December rates not set/ }).click();
  await page.getByRole("button", { name: /Act as Property marketer/i }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await page.getByRole("button", { name: "Request clarification" }).first().click();
  await page.getByRole("button", { name: "Send to owner inbox" }).click();
  await expect(page.getByText("Clarification sent").first()).toBeVisible();

  await page.goto("/inbox");
  await expect(page.getByText(/Due in \d+[dhm]/).first()).toBeVisible();
  await page.getByRole("button", { name: "Simulate 24 business hours passing" }).click();
  await expect(page.getByText("1 ticket auto-escalated.")).toBeVisible();
  await expect(page.getByText("Auto-escalated").first()).toBeVisible();
});

test("missing opt-out: every claim passes but CAN-SPAM locks approval until the footer line is added", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /without an opt-out/ }).click();
  await page.getByRole("button", { name: /Act as Property marketer/i }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(summary(page)).toContainText(/0\s*escalate/i);
  await expect(page.getByText("1 missing · blocks approval")).toBeVisible();
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await expect(page.getByText(/required elements? missing/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve for send" })).toBeDisabled();

  await page.getByRole("button", { name: "Back to check" }).click();
  await page.getByRole("button", { name: "Simulate the edit" }).click();
  await page.getByRole("button", { name: "Re-check now" }).click();
  await expect(page.getByText("All present")).toBeVisible();
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await page.getByRole("button", { name: "Submit for brand review" }).click();
  await page.getByRole("button", { name: /Act as Brand marketing reviewer/i }).click();
  await page.getByRole("button", { name: "Approve for send" }).click();
  await expect(page.getByText(/Approved for send by/).first()).toBeVisible();
});

test("send window: an email scheduled before its offer may be published → move the send date → every claim passes", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /scheduled too early/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(summary(page)).toContainText(/[1-9]\d*\s*clarify/i);
  await expect(page.getByText(/Not sendable on Nov 24/)).toBeVisible();
  await page.getByRole("button", { name: /Move send date to Nov 27 and re-check/ }).click();
  await expect(summary(page)).toContainText(/0\s*clarify/i);
  await expect(summary(page)).toContainText(/0\s*escalate/i);
  await expect(page.getByText(/Sendable Nov 27 – Dec 1, 2026/)).toBeVisible();
});

test("approved emails: a registry edit after approval is previewed, flagged as drift, and the audit chain catches tampering", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /W holiday weekend — clean/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await page.getByRole("button", { name: /Act as Brand marketing reviewer/i }).click();
  await page.getByRole("button", { name: "Approve for send" }).click();
  await expect(page.getByText(/Send window\s*Nov 1 – Dec 15, 2026/)).toBeVisible();

  await page.goto("/approved");
  await expect(page.getByText("Still valid").first()).toBeVisible();
  await expect(page.getByText("Chain intact")).toBeVisible();

  await page.goto("/sources?source=SRC-OFF-WRV-HOLIDAY");
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByText("Holidays, turned all the way up")).toBeVisible();
  await drawer.getByRole("button", { name: /^Act as /i }).click();
  await drawer.getByLabel("Status").selectOption("retired");
  await page.getByRole("button", { name: "Preview impact" }).click();
  await expect(page.getByText(/Saving would change 1 approved email/)).toBeVisible();
  await page.getByRole("button", { name: "Save override" }).click();
  // The saved override's note appears only once the server action has written it.
  await expect(drawer.getByText(/Override by Regional \/ Property Marketing/)).toBeVisible();

  await page.goto("/approved");
  await expect(page.getByText("Drifted · re-check before sending")).toBeVisible();
  await expect(page.getByText(/status approved → retired/)).toBeVisible();
  await page.getByRole("button", { name: /Act as Demo administrator/i }).click();
  await page.getByRole("button", { name: "Simulate tampering (demo)" }).click();
  await expect(page.getByText(/Audit trail broken at/)).toBeVisible();
  await expect(page.getByText(/stored text no longer matches its approved SHA-256/)).toBeVisible();

  await page.getByRole("button", { name: "Re-check in review" }).click();
  await expect(summary(page)).toContainText(/[1-9]\d*\s*clarify/i);
});

test("integration API: exact-text approval needs stale records re-verified before send", async ({ page, request }) => {
  await page.goto("/api-docs");
  await page.getByLabel("Example request").selectOption({ label: "W holiday weekend — clean" });
  await page.getByRole("button", { name: "Send POST /api/v1/check" }).click();
  // The pre-send button enables only once a check has returned 200 with the text's SHA-256.
  await expect(page.getByRole("button", { name: "Pre-send check for this text" })).toBeEnabled();
  await page.getByRole("button", { name: "Pre-send check for this text" }).click();
  await expect(page.getByText(/"error": "not_found"/)).toBeVisible();

  await page.goto("/review");
  await page.getByRole("button", { name: /Edit after check: marketer adds 'free valet'/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await page.getByRole("button", { name: /Act as Brand marketing reviewer/i }).click();
  await page.getByRole("button", { name: "Approve for send" }).click();
  await expect(page.getByText(/Approved for send by/)).toBeVisible();

  const reviewed = JSON.parse(await page.evaluate(() => JSON.stringify({ campaign: JSON.parse(localStorage.getItem("claimcheck.review.v3")!).campaign, draft: JSON.parse(localStorage.getItem("claimcheck.review.v3")!).draft })));
  const check = await (await request.post("/api/v1/check", { data: reviewed })).json();
  // The pre-send check names what is about to be sent: the hotel, the recipient segment and the send date.
  const presend = `/api/v1/approvals/${check.textSha256}?sendDate=2026-10-20&propertyId=${reviewed.campaign.propertyId}&segment=${reviewed.campaign.audienceSegment.kind}`;
  expect((await request.get(`/api/v1/approvals/${check.textSha256}?sendDate=2026-10-20`)).status()).toBe(400);
  const status = await (await request.get(presend)).json();
  expect(status).toMatchObject({ approved: true, sendable: false });
  expect(status.blockers).toEqual(expect.arrayContaining([expect.stringMatching(/must be re-verified/)]));

  await page.goto("/data-sources");
  await page.getByRole("button", { name: /Show all/ }).click();
  await page.getByRole("button", { name: /Act as Marriott Revenue Management/i }).first().click();
  await page.getByRole("button", { name: "Re-verify W Riverton — Wonderful King, November 2026" }).click();
  await page.getByRole("button", { name: "Re-verify W Riverton — mandatory destination fee" }).click();
  await page.getByRole("button", { name: /Act as Brand Digital/i }).first().click();
  await page.getByRole("button", { name: "Re-verify Link — W Riverton booking page" }).click();
  const refreshed = await (await request.get(presend)).json();
  expect(refreshed).toMatchObject({ approved: true, sendable: true, blockers: [] });
});

test("authority registry: groups expand, and a filter shows matching rows", async ({ page }) => {
  await page.goto("/sources");
  await expect(page.getByRole("button", { name: /Legal\s+\d+ sources/ })).toBeVisible();
  await page.getByRole("button", { name: /Legal\s+\d+ sources/ }).click();
  await expect(page.getByRole("button", { name: /US CAN-SPAM Act/ })).toBeVisible();
  await page.getByPlaceholder("Title, ID or value").fill("Park, Sleep");
  await expect(page.getByRole("button", { name: /Park, Sleep & Fly — one night/ })).toBeVisible();
});

test("data sources page: record inspector, record search, freshness, routing explorer, table view and SME pack preview", async ({ page }) => {
  await page.goto("/data-sources");
  await expect(page.getByRole("heading", { name: "Routing explorer" })).toBeVisible();
  await page.getByRole("button", { name: "Loyalty renovation exception" }).click();
  await expect(page.getByText("Replaced by an approved property exception")).toBeVisible();

  await page.getByRole("button", { name: /Approved link repository/ }).click();
  await expect(page.getByRole("columnheader", { name: "Source basis" })).toBeVisible();

  await page.getByLabel("Search data sources and records").fill("LEED");
  await expect(page.getByText(/records? matching/).first()).toBeVisible();
  await page.getByLabel("Search data sources and records").fill("");

  await expect(page.getByRole("heading", { name: /Rate coverage/ })).toBeVisible();
  await page.getByRole("button", { name: "+60 days" }).click();
  await expect(page.getByText(/hotel-months? without an approved rate/)).toBeVisible();

  await page.getByRole("tab", { name: "Table" }).click();
  await expect(page.getByRole("columnheader", { name: "Without it" })).toBeVisible();

  await page.getByRole("button", { name: "Preview pack" }).click();
  await expect(page.getByRole("heading", { name: "Data-owner briefing" })).toBeVisible();
  await page.getByRole("button", { name: "Close preview" }).click();
});

test("each visit to Review starts a clean run; the last review can be resumed from Step 1", async ({ page }) => {
  await page.getByRole("button", { name: /W November rooms/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  const subject = await page.getByLabel("Subject").inputValue();
  expect(subject.trim()).not.toBe("");

  // Coming back to Review (nav link, new tab, next day) is a new run: Step 1, and no draft from the last one.
  await page.goto("/review");
  const resume = page.getByRole("button", { name: "Resume last review" });
  await expect(resume).toBeVisible();
  await expect(page.getByText(subject.trim())).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Review steps" }).getByRole("button", { name: /Write email/ })).toBeDisabled();

  await resume.click();
  await expect(page.getByLabel("Subject")).toHaveValue(subject);
  await expect(resume).toHaveCount(0);

  // Start over discards it for good.
  await page.goto("/review");
  await page.getByRole("button", { name: "Resume last review" }).click();
  await page.getByRole("button", { name: "Start over" }).click();
  await page.goto("/review");
  await expect(page.getByRole("button", { name: "Resume last review" })).toHaveCount(0);
});
