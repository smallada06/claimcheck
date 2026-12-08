import { rmSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { e2eRuntimeDir } from "./paths";

test.beforeEach(async ({ page }) => {
  rmSync(e2eRuntimeDir, { recursive: true, force: true });
  await page.goto("/review");
  await page.evaluate(() => localStorage.clear());
});

test("escalation override co-signing flow: brand reviewer requests override -> pending -> brand lead co-signs in /queue -> appears on /approved", async ({ page }) => {
  // Navigate to review workspace
  await page.goto("/review");

  // Reset demo state if needed
  const resetBtn = page.getByRole("button", { name: "Reset demo state" });
  if (await resetBtn.isVisible()) {
    await resetBtn.click();
  }

  // 1. Select W elite-perks scene (w-upgrade-wrong-audience)
  await page.getByRole("button", { name: /W elite perks: same email, two audiences/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();

  // Step 4 verify claims - check room upgrade is flagged
  const claims = page.getByRole("list", { name: "Claims", exact: true });
  await expect(claims.filter({ hasText: "room upgrade" })).toBeVisible();

  // Advance to Step 5 Approval
  await page.getByRole("button", { name: "Continue to approval" }).click();

  // Ensure acting as Brand marketing reviewer
  const actAsReviewer = page.getByRole("button", { name: /Act as Brand marketing reviewer/i });
  if (await actAsReviewer.isVisible()) {
    await actAsReviewer.click();
  } else {
    const switcher = page.getByRole("button", { name: /Acting as:/ });
    if (await switcher.isVisible()) {
      await switcher.click();
      await page.getByRole("button", { name: "Brand marketing reviewer" }).click();
    }
  }

  // Check override and fill justification >= 20 chars
  await page.getByLabel("Override with written justification").check();
  await page.locator("#justification").fill("Approved by Brand VP exception for local marketing pilot.");

  // Click Approve with override
  await page.getByRole("button", { name: "Approve with override" }).click();

  // Verify pending message is visible
  await expect(page.getByText("Sent for co-sign: a second reviewer must confirm the override in the review queue")).toBeVisible();

  // 2. Switch to Brand marketing lead
  await page.getByRole("button", { name: /Acting as:/ }).click();
  await page.getByRole("button", { name: "Brand marketing lead" }).click();
  await expect(page.getByRole("button", { name: /Acting as:.*Brand marketing lead/ })).toBeVisible();

  // 3. Navigate to /queue
  await page.goto("/queue");

  // Verify Overrides awaiting co-sign section is visible
  await expect(page.getByRole("heading", { name: /Overrides awaiting co-sign/ })).toBeVisible();
  await expect(page.getByText("W Riverton").first()).toBeVisible();
  await expect(page.getByText("Brand marketing reviewer").first()).toBeVisible();
  await expect(page.getByText("Approved by Brand VP exception for local marketing pilot.").first()).toBeVisible();

  // Co-sign the override request
  await page.getByRole("button", { name: "Co-sign" }).click();
  await page.getByRole("button", { name: "Confirm Co-sign" }).click();
  // The request leaves the list, so the page says what happened and where the email went.
  await expect(page.getByTestId("override-outcome")).toContainText("Override co-signed.");

  // 4. Verify email appears on /approved
  await page.goto("/approved");
  await expect(page.getByText("W Riverton").first()).toBeVisible();
});
