import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** /voice: the same facts in two voices, by reader and by hotel. Every number on the page is computed when it loads. */

const SECTIONS = ["Two brands, one message", "One hotel, different readers", "One brand, three hotels, two regions", "What may change, and what may not"];

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
}

const brandSection = (page: Page) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: SECTIONS[0] }) });
const visibleEmails = (page: Page) => brandSection(page).locator("[data-panel]:visible article");

test("voice page: sections, swap the voices, change the reader, no accessibility violations", async ({ page }) => {
  await page.goto("/voice");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The voice can change. The facts cannot.");
  for (const name of SECTIONS) await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();

  // Default: each hotel in its own voice, both on brand.
  const own = visibleEmails(page);
  await expect(own).toHaveCount(2);
  await expect(own.nth(0)).toContainText("Winter WET Deck Sessions: you're on the list");
  await expect(own.nth(1)).toContainText("Work Week Ready at Courtyard");
  await expect(brandSection(page).locator("[data-panel]:visible").getByText(/· on brand$/)).toHaveCount(2);
  const ownText = await own.allInnerTexts();
  const ownClaims = await Promise.all([0, 1].map((i) => own.nth(i).locator("mark[data-claim]").count()));
  expect(ownClaims.every((n) => n > 0)).toBe(true);
  expect(await seriousViolations(page)).toEqual([]);

  // Swapped: different words, the same number of highlighted facts in each column, and below the floor.
  await brandSection(page).locator("label", { hasText: "Voices swapped" }).click();
  await expect(page.getByRole("radio", { name: "Voices swapped" })).toBeChecked();
  const swapped = visibleEmails(page);
  await expect(swapped).toHaveCount(2);
  expect(await swapped.allInnerTexts()).not.toEqual(ownText);
  const swappedClaims = await Promise.all([0, 1].map((i) => swapped.nth(i).locator("mark[data-claim]").count()));
  expect(swappedClaims).toEqual(ownClaims);
  await expect(brandSection(page).locator("[data-panel]:visible").getByText(/below the \d\.\d floor/)).toHaveCount(2);
  await expect(brandSection(page).locator("[data-panel]:visible").getByText(/facts, written in .+ voice/)).toHaveCount(2);
  expect(await seriousViolations(page)).toEqual([]);

  // Reader: the right-hand draft changes with the profile.
  const readers = page.locator("section", { has: page.getByRole("heading", { level: 2, name: SECTIONS[1] }) });
  const firstGroup = readers.getByRole("group").first();
  const radios = firstGroup.getByRole("radio");
  expect(await radios.count()).toBeGreaterThanOrEqual(2);
  const right = () => readers.locator("[data-panel]:visible [data-profile-draft] article").first();
  const before = await right().innerText();
  // Keyboard: the control is a native radio group, so arrow keys move the selection.
  await radios.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(radios.nth(1)).toBeChecked();
  await expect.poll(() => right().innerText()).not.toBe(before);
  await expect(readers.locator("[data-panel]:visible").getByText(/Claims identical: (\d+) of \1/).first()).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});
