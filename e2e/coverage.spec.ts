import { rmSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { e2eRuntimeDir } from "./paths";

const SHOTS = process.env.COVERAGE_SHOTS_DIR;

test.beforeEach(async ({ page }) => {
  rmSync(e2eRuntimeDir, { recursive: true, force: true });
  await page.goto("/review");
  await page.evaluate(() => localStorage.clear());
});

test("check step shows what was not examined; the toggle works; approval shows the notice", async ({ page }) => {
  await page.getByRole("group", { name: /Demo path/ }).getByRole("button", { name: "W November rooms — destination fee missing" }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();

  const summary = page.getByLabel("Verdict summary");
  await expect(summary).toContainText(/2\s*escalate/i);
  const count = page.getByTestId("not-examined-count");
  await expect(count).toContainText(/^\s*[1-9]\d*\s*not examined\s*$/);
  const n = Number((await count.textContent())!.match(/\d+/)![0]);

  const line = page.getByTestId("coverage-line");
  await expect(line).toContainText(new RegExp(`${n} of \\d+ sentences? (were|was) not examined — no claim was found in (them|it)\\. Read (these|it) yourself\\.`));

  const preview = page.getByRole("article", { name: "Email preview with highlighted claims" });
  const marked = preview.locator('[data-coverage="not-examined"]');
  await expect(marked).toHaveCount(n);
  await expect(marked.first()).toHaveAttribute("title", "Not examined: no claim was found in this sentence");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/check-1440.png`, fullPage: false });

  const toggle = page.getByRole("button", { name: "Highlight unexamined text" });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(marked).toHaveCount(0);
  await toggle.click();
  await expect(marked).toHaveCount(n);

  // A PASS card says what its pass covers.
  await page.getByRole("tab", { name: /Pass \(/ }).click();
  await expect(page.getByTestId("pass-scope").first()).toContainText(/^Confirms “.+”/);

  await page.getByRole("button", { name: "Continue to approval" }).click();
  await expect(page.getByTestId("not-examined-notice")).toHaveText(
    n === 1
      ? "1 sentence was not examined by ClaimCheck. Approving confirms you have read it."
      : `${n} sentences were not examined by ClaimCheck. Approving confirms you have read them.`,
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/approve-1440.png`, fullPage: false });
});

for (const width of [1280, 390]) test(`the coverage line and count fit ${width} px with no sideways scroll`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.getByRole("group", { name: /Demo path/ }).getByRole("button", { name: "W November rooms — destination fee missing" }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(page.getByTestId("coverage-line")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (SHOTS) {
    await page.getByTestId("coverage-line").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/check-${width}.png`, fullPage: false });
  }
});
