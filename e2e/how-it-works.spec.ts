import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("architecture, control matrix, and review roadmap are visible and accessible", async ({ page }) => {
  await page.goto("/how-it-works");
  await expect(page.getByRole("img", { name: "ClaimCheck architecture and proposed email platform handoff" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Control matrix" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Connection method" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Proposed review roadmap" })).toBeVisible();
  await expect(page.getByText("agreement with human reviewers: not measured")).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
});
