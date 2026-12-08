import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("impact model: measured block, assumptions drive the result, mode switch, reset, accessible", async ({ page }) => {
  await page.goto("/impact");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("What the measured numbers would mean for review time");

  const measured = page.getByTestId("impact-measured");
  await expect(page.getByRole("heading", { name: "Measured on Holdout R" })).toBeVisible();
  await expect(measured.getByText("Share of claims sent to a person")).toBeVisible();
  await expect(measured.getByText("Planted mistakes caught")).toBeVisible();

  const result = page.getByTestId("impact-result");
  await expect(result.getByRole("rowheader", { name: "With ClaimCheck, passed claims still checked by hand" })).toBeVisible();
  const assisted = page.getByTestId("impact-assisted-minutes");
  const before = await result.innerText();
  const flagged = page.getByLabel("Minutes to resolve one flagged claim with its source shown");
  await expect(flagged).toHaveValue("1.5");
  const assistedBefore = await assisted.innerText();
  await flagged.fill("4");
  await expect(assisted).not.toHaveText(assistedBefore);
  expect(await result.innerText()).not.toBe(before);

  const rulesOnly = page.getByRole("button", { name: "Rules only" });
  const withModel = page.getByRole("button", { name: "Rules + local model" });
  await expect(rulesOnly).toHaveAttribute("aria-pressed", "true");
  const measuredBefore = await measured.innerText();
  await withModel.click();
  await expect(withModel).toHaveAttribute("aria-pressed", "true");
  await expect(rulesOnly).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => measured.innerText()).not.toBe(measuredBefore);

  await page.getByRole("button", { name: "Reset to defaults" }).click();
  await expect(flagged).toHaveValue("1.5");
  await expect(page.getByLabel("Emails reviewed per month")).toHaveValue("200");

  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
});

test("impact model has no sideways scroll on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/impact");
  await expect(page.getByTestId("impact-result")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
