import { rmSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { e2eRuntimeDir } from "./paths";

test.beforeEach(async ({ page }) => {
  rmSync(e2eRuntimeDir, { recursive: true, force: true });
  await page.goto("/review");
  await page.evaluate(() => localStorage.clear());
});

const summary = (page: Page) => page.getByLabel("Verdict summary");

/** The one-run demo (DEMO_SCRIPT): a generated draft, then the hotel's prepared marketer edit from data/live-edits.ts. */
test("live run: a generated draft passes, Simulate the edit adds four risky lines once, the re-check flags them", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: "Pull approved sources" }).click();
  await page.getByRole("button", { name: "Draft the email" }).first().click();
  await page.getByRole("button", { name: "Generate draft" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(summary(page)).toContainText(/0\s*clarify/i);
  await expect(summary(page)).toContainText(/0\s*escalate/i);

  await expect(page.getByText(/^Demo: the marketer adds four lines/)).toBeVisible();
  await page.getByRole("button", { name: "Simulate the edit" }).click();
  await expect(page.getByText("Stale: re-check needed.").first()).toBeVisible();
  await expect(page.locator("mark").filter({ hasText: "Valet parking is free all weekend." })).toBeVisible();
  await page.getByRole("button", { name: "Re-check now" }).click();
  await expect(summary(page)).toContainText(/3\s*escalate/i);
  await expect(summary(page)).toContainText(/2\s*clarify/i);
  // Offered once per run: not again for the edited draft, nor after the edit is fixed.
  await expect(page.getByRole("button", { name: "Simulate the edit" })).toHaveCount(0);
  await page.getByRole("button", { name: /Apply all safe fixes/ }).click();
  await expect(summary(page)).toContainText(/1\s*escalate/i);
  await expect(page.getByRole("button", { name: "Simulate the edit" })).toHaveCount(0);
});
