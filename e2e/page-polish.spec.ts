import { expect, test } from "@playwright/test";

test("main nav fits on one row at 1280 px with every primary link visible", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/sources");
  const nav = page.getByRole("navigation", { name: "Main" });
  const fits = await nav.evaluate((el) => el.scrollWidth <= el.clientWidth);
  expect(fits).toBe(true);
  const navBox = (await nav.boundingBox())!;
  for (const link of await nav.getByRole("link").all()) {
    const box = (await link.boundingBox())!;
    expect(Math.round(box.y)).toBe(Math.round(navBox.y + (navBox.height - box.height) / 2));
    expect(box.x + box.width).toBeLessThanOrEqual(navBox.x + navBox.width + 1);
  }
  await expect(page.getByRole("button", { name: /^Acting as:/ })).toBeVisible();
});

test("on a phone the active primary link is scrolled into view", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/sources");
  const nav = page.getByRole("navigation", { name: "Main" });
  const active = nav.locator('[aria-current="page"]');
  await expect(active).toHaveText("Registry");
  await expect
    .poll(async () => {
      const [n, a] = await Promise.all([nav.boundingBox(), active.boundingBox()]);
      return Boolean(n && a && a.x >= n.x - 1 && a.x + a.width <= n.x + n.width + 1);
    })
    .toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("registry content-type tiles act as a Type quick filter", async ({ page }) => {
  await page.goto("/sources");
  const tiles = page.getByRole("group", { name: "Sources by content type" });
  const legal = tiles.getByRole("button", { name: /^Legal/ });
  // The label wraps its select, so its text also contains every option; match the label by how it starts.
  const typeSelect = page.locator("label").filter({ hasText: /^Type/ }).locator("select");
  await expect(legal).toHaveAttribute("aria-pressed", "false");
  await legal.click();
  await expect(legal).toHaveAttribute("aria-pressed", "true");
  await expect(typeSelect).toHaveValue("legal_rule");
  await expect(page.getByRole("button", { name: /US CAN-SPAM Act/ })).toBeVisible();
  await legal.click();
  await expect(legal).toHaveAttribute("aria-pressed", "false");
  await expect(typeSelect).toHaveValue("");
});

test("404 page has its own document title", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page).toHaveTitle("Page not found · ClaimCheck");
});
