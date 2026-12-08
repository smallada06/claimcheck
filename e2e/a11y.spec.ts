import { rmSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { e2eRuntimeDir } from "./paths";

/** Automated accessibility pass (WCAG 2.1 A/AA rules) on every page and on the review check step. */
const ROUTES = ["/", "/review", "/sources", "/inbox", "/approved", "/queue", "/evaluate", "/evaluate?set=holdout", "/evaluate?set=holdout-b", "/evaluate?set=v2", "/evaluate?set=holdout-v2", "/evaluate/rubric", "/how-it-works", "/why", "/impact", "/brand", "/voice", "/data-sources", "/research", "/api-docs"];

for (const route of ROUTES) {
  test(`no serious accessibility violations: ${route}`, async ({ page }) => {
    await page.goto(route);
    await page.waitForLoadState("networkidle");
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
  });
}

test("no serious accessibility violations: review check step", async ({ page }) => {
  await page.goto("/review");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/review");
  await page.getByRole("button", { name: /W pool party — perk not offered/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(page.getByLabel("Verdict summary")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Send window" })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
});

test("no serious accessibility violations: review draft step with pre-flight issues", async ({ page }) => {
  await page.goto("/review");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/review");
  await page.getByRole("button", { name: /W pool party — perk not offered/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await expect(page.getByRole("region", { name: "Pre-flight" }).getByRole("status")).toContainText(/needs? attention/);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
});

test("no serious accessibility violations: approved emails with a drifted approval", async ({ page }) => {
  rmSync(e2eRuntimeDir, { recursive: true, force: true });
  await page.goto("/review");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/review");
  await page.getByRole("button", { name: /W holiday weekend — clean/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await page.getByRole("button", { name: /Act as Brand marketing reviewer/i }).click();
  await page.getByRole("button", { name: "Approve for send" }).click();
  await expect(page.getByText(/Approved for send by/)).toBeVisible();
  await page.goto("/sources?source=SRC-OFF-WRV-HOLIDAY");
  await page.getByRole("dialog").getByRole("button", { name: /^Act as /i }).click();
  await page.getByRole("dialog").getByLabel("Status").selectOption("retired");
  await page.getByRole("button", { name: "Save override" }).click();
  await expect(page.getByRole("dialog").getByText(/Override by Regional \/ Property Marketing/)).toBeVisible();
  await page.goto("/approved");
  await expect(page.getByText(/Drifted/).first()).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
});
