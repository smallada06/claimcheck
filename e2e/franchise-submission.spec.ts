import { rmSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { e2eRuntimeDir } from "./paths";

test.beforeEach(async ({ page }) => {
  rmSync(e2eRuntimeDir, { recursive: true, force: true });
  await page.goto("/review");
  await page.evaluate(() => localStorage.clear());
});

test("franchise submission lifecycle: submit → reviewer return → marketer revise/resubmit → reviewer approve", async ({ page }) => {
  // 1. Marketer for Courtyard Downtown selects a scenario and checks claims
  await page.goto("/review");
  await page.getByRole("button", { name: /Courtyard business promo/i }).click();
  await page.getByRole("button", { name: /Act as Property marketer/i }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();

  // Resolve rates with owner inbox so claims pass clean
  await page.getByRole("button", { name: "Request clarification" }).first().click();
  await page.getByRole("button", { name: "Send to owner inbox" }).click();
  await expect(page.getByText("Clarification sent").first()).toBeVisible();

  await page.goto("/inbox");
  await page.getByRole("button", { name: /Act as Owner.s Revenue Manager/i }).first().click();
  await page.getByRole("button", { name: "Approve draft source & resolve" }).click();

  await page.getByRole("link", { name: /Back to the review to re-check/ }).click();
  await page.getByRole("button", { name: "Re-check" }).click();
  await expect(page.getByLabel("Verdict summary")).toContainText(/0\s*clarify.*0\s*escalate/i);

  // Marketer navigates to Approval step and switches back to marketer persona
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await page.getByRole("button", { name: /Act as Property marketer/i }).click();

  // Explain submission gate is shown
  await expect(page.getByText("Franchise submission required")).toBeVisible();
  await expect(page.getByText(/must be checked and submitted by the property marketer/i)).toBeVisible();
  // Every notice renders on its own condition: an all-pass franchised email shows the pass sentence too.
  await expect(page.getByText(/All \d+ claims pass\./)).toBeVisible();

  // Marketer submits for brand review (Rev 1)
  const submitButton = page.getByRole("button", { name: "Submit for brand review" });
  await expect(submitButton).toBeVisible();
  await submitButton.click();

  // Confirm pending submission badge
  await expect(page.getByText(/Franchise submission Rev 1/i).first()).toBeVisible();
  await expect(page.getByText(/Awaiting Brand Approval/i)).toBeVisible();

  // 2. View the queue
  await page.goto("/queue");
  await expect(page.getByRole("heading", { level: 1, name: "Franchise promotional email submissions" })).toBeVisible();
  await expect(page.getByText("Courtyard Riverton Downtown").first()).toBeVisible();
  await expect(page.getByText("Rev 1").first()).toBeVisible();

  // A marketer for another hotel cannot see the queue item or open its exact draft by guessing the URL.
  const reviewHref = await page.getByRole("link", { name: "Open in Review" }).first().getAttribute("href");
  expect(reviewHref).toMatch(/^\/review\?submission=/);
  const origin = new URL(page.url()).origin;
  await page.context().addCookies([{ name: "cc_persona", value: "mkt-w-riverton", url: origin }]);
  await page.goto("/queue");
  await expect(page.getByText("Courtyard Riverton Downtown")).toHaveCount(0);
  const denied = await page.goto(reviewHref!);
  expect(denied?.status()).toBe(404);
  await page.context().addCookies([{ name: "cc_persona", value: "mkt-courtyard-riverton-downtown", url: origin }]);
  await page.goto("/queue");

  // Switch to Brand reviewer persona via the card prompt
  await page.getByRole("button", { name: /Act as Brand marketing reviewer/i }).click();

  // Reviewer opens the submission in review workspace
  await page.getByRole("link", { name: /Open in Review/i }).first().click();
  await expect(page).toHaveURL(/\/review\?submission=/);
  await expect(page.getByText(/Franchise submission Rev 1/i).first()).toBeVisible();
  await expect(page.getByLabel("Verdict summary")).toBeVisible();

  // Reviewer goes to step 5 to return submission with feedback
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await page.getByRole("button", { name: "Return with comments" }).click();
  await page.getByPlaceholder(/Explain what needs to be changed/i).fill("Please refine the opening greeting for Riverton travelers.");
  await page.getByRole("button", { name: "Return to marketer" }).click();

  // Verify status is now Returned
  await expect(page.getByText(/Returned for revision/i).first()).toBeVisible();

  // 3. Marketer sees returned status and feedback
  await page.getByRole("button", { name: /Act as Property marketer/i }).click();
  await expect(page.getByText(/Revision requested by/i).first()).toBeVisible();
  await expect(page.getByText("Please refine the opening greeting for Riverton travelers.").first()).toBeVisible();

  // Marketer makes a minor text revision in Step 3
  await page.getByRole("navigation", { name: "Review steps" }).getByRole("button", { name: /Draft/ }).click();
  const bodyTextarea = page.getByLabel("Body");
  const currentBody = await bodyTextarea.inputValue();
  await bodyTextarea.fill(currentBody.replace("Wrapping up the year", "Finishing up the year"));

  // While the edited draft is stale, the approval step still shows the reviewer's return comment next to the stale notice.
  await page.getByRole("navigation", { name: "Review steps" }).getByRole("button", { name: /Approve/ }).click();
  await expect(page.getByText(/Stale: re-check needed\./)).toBeVisible();
  await expect(page.getByText(/Returned for revision by/i).first()).toBeVisible();
  await expect(page.getByText("Please refine the opening greeting for Riverton travelers.").first()).toBeVisible();
  await page.getByRole("navigation", { name: "Review steps" }).getByRole("button", { name: /Draft/ }).click();

  // Marketer re-checks
  // "Check every claim" checks the edited text; no second click on a stale result.
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(page.getByLabel("Verdict summary")).toContainText(/0\s*clarify.*0\s*escalate/i);

  // Marketer goes to Approval step to resubmit
  await page.getByRole("button", { name: "Continue to approval" }).click();
  const resubmitButton = page.getByRole("button", { name: /Resubmit revision \(Rev 2\)/i }).first();
  await expect(resubmitButton).toBeVisible();
  await resubmitButton.click();

  // Confirm Rev 2 is pending
  await expect(page.getByText(/Franchise submission Rev 2/i).first()).toBeVisible();

  // 4. Brand reviewer views Rev 2 and approves
  await page.getByRole("button", { name: /Act as Brand marketing reviewer/i }).first().click();

  // Check that revision history/diff can be inspected
  const diffToggle = page.getByRole("button", { name: /View changes from Rev 1/i });
  await expect(diffToggle).toBeVisible();
  await diffToggle.click();
  await expect(page.getByText("Diff summary:").first()).toBeVisible();

  // Reviewer approves the exact text
  const approveButton = page.getByRole("button", { name: "Approve for send" });
  await expect(approveButton).toBeEnabled();
  await approveButton.click();

  // Approval complete with audit record
  await expect(page.getByText(/Approved for send by/i).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "View in queue" })).toBeVisible();
  await expect(page.getByText("ClaimCheck never sends email.").first()).toBeVisible();

  // 5. Check Queue reflects the approved state
  await page.goto("/queue");
  await page.getByRole("button", { name: "Approved" }).click();
  await expect(page.getByText("Courtyard Riverton Downtown").first()).toBeVisible();
  await expect(page.getByText("Rev 2").first()).toBeVisible();
});
