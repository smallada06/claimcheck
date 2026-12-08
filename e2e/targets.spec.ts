import { expect, test } from "@playwright/test";

/** /evaluate judges the headline catch rate by the interval rule in lib/eval/targets.ts, so blind Holdout R is never shown as met. */
test("evaluate's headline badge never shows blind Holdout R as met, in both modes", async ({ page }) => {
  for (const url of ["/evaluate?set=holdout-r", "/evaluate?mode=hosted&set=holdout-r"]) {
    await page.goto(url);
    const label = page.locator("dt", { hasText: "Planted mistakes caught — primary measure" });
    await expect(label).toContainText("Not shown to be met");
    await expect(label).not.toContainText("Meets target");
    await expect(label).not.toContainText("Below target");
  }
});
