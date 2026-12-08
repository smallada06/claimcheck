import { rmSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { e2eRuntimeDir } from "./paths";

test.beforeEach(async ({ page }) => {
  rmSync(e2eRuntimeDir, { recursive: true, force: true });
  await page.goto("/review");
  await page.evaluate(() => localStorage.clear());
});

const summary = (page: Page) => page.getByLabel("Verdict summary");

test.describe("R6.9 Workflow features: Apply all safe fixes & Batch owner requests", () => {
  test("destination-fee scene: click 'Apply all safe fixes' and see 0 ESCALATE", async ({ page }) => {
    await page.goto("/review");
    await page.getByRole("button", { name: /destination fee missing/i }).click();
    await page.getByRole("button", { name: "Draft the email" }).click();
    await page.getByRole("button", { name: "Check every claim" }).click();

    await expect(summary(page)).toContainText(/2\s*escalate/i);

    const applyAllBtn = page.getByRole("button", { name: /Apply all safe fixes/i });
    await expect(applyAllBtn).toBeVisible();
    await applyAllBtn.click();

    await expect(summary(page)).toContainText(/0\s*escalate/i);
    await expect(page.getByText(/Applied safe fixes/i)).toBeVisible();
  });

  test("December-rates scene: click 'Request all from owners' and see one Revenue owner ticket with its items in /inbox", async ({ page }) => {
    await page.goto("/review");
    await page.getByRole("button", { name: /December rates not set/i }).click();
    await page.getByRole("button", { name: /Act as Property marketer/i }).click();
    await page.getByRole("button", { name: "Draft the email" }).click();
    await page.getByRole("button", { name: "Check every claim" }).click();

    await expect(summary(page)).toContainText(/2\s*clarify/i);

    const requestAllBtn = page.getByRole("button", { name: "Request all from owners" });
    await expect(requestAllBtn).toBeVisible();
    await requestAllBtn.click();

    // Modal opens showing the breakdown
    await expect(page.getByRole("dialog", { name: "Request all from owners" })).toBeVisible();
    await expect(page.getByText(/Revenue Manager/i).first()).toBeVisible();

    // Confirm creation and open inbox
    await page.getByRole("button", { name: /Send to owners & open inbox/i }).click();

    await page.waitForURL("/inbox");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Clarifications and escalations/i);

    // Revenue owner section has the ticket with its items
    const revenueSection = page.getByRole("region", { name: /Revenue Manager/i });
    await expect(revenueSection).toBeVisible();
    await expect(revenueSection.getByText(/Items \(2\)/i)).toBeVisible();
    await expect(revenueSection.getByText(/“\$149 per night”/).first()).toBeVisible();
  });
});
