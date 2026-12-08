import { rmSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { e2eRuntimeDir } from "./paths";

test.beforeEach(async ({ page }) => {
  rmSync(e2eRuntimeDir, { recursive: true, force: true });
  await page.goto("/review");
  await page.evaluate(() => localStorage.clear());
});

const summary = (page: Page) => page.getByLabel("Verdict summary");

test.describe("R6.9 Approved claim library & Approved fallback copy", () => {
  test("insert a library block in Step 3 and see pre-flight stay clear", async ({ page }) => {
    await page.goto("/review");
    // Pick clean demo scenario
    await page.getByRole("group", { name: /Demo path/ }).getByRole("button", { name: /Edit after check/i }).click();
    await page.getByRole("button", { name: "Draft the email" }).click();

    // The Approved claim library card is visible
    const libraryCard = page.getByLabel("Approved claim library");
    await expect(libraryCard).toBeVisible();

    // Look for an insert button in the library (e.g. Wi-Fi)
    const insertButtons = libraryCard.getByRole("button", { name: "Insert" });
    await expect(insertButtons.first()).toBeVisible();

    // Insert the first block
    await insertButtons.first().click();

    // Verify pre-flight stays clear
    const preflight = page.getByRole("region", { name: "Pre-flight" });
    await expect(preflight).toBeVisible();
    await expect(preflight.getByRole("status")).toContainText(/All \d+ claims pass so far/i);
    await expect(preflight).not.toContainText(/needs attention/i);
  });

  test("on the December-rates scene apply the fallback fix and see 0 CLARIFY", async ({ page }) => {
    await page.goto("/review");
    await page.getByRole("group", { name: /Demo path/ }).getByRole("button", { name: /December rates not set/i }).click();
    await page.getByRole("button", { name: /Act as Property marketer/i }).click();
    await page.getByRole("button", { name: "Draft the email" }).click();
    await page.getByRole("button", { name: "Check every claim" }).click();

    await expect(summary(page)).toContainText(/2\s*clarify/i);

    // Apply the fallback fix on the draft-rate claims
    const fixBtn = page.getByRole("button", { name: "Apply suggested fix" });
    await expect(fixBtn.first()).toBeVisible();
    await fixBtn.first().click();

    await expect(summary(page)).toContainText(/1\s*clarify/i);
    await page.getByRole("button", { name: "Apply suggested fix" }).click();

    await expect(summary(page)).toContainText(/0\s*clarify/i);
  });
});
