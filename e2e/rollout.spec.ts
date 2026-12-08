import { expect, test } from "@playwright/test";

test("rollout check runs the default preset across hotels and displays aligned claim verdicts", async ({
  page,
}) => {
  await page.goto("/rollout");

  // Title and subtitle verification
  await expect(page.getByRole("heading", { name: "Rollout check", level: 1 })).toBeVisible();
  await expect(
    page.getByText("One email, every hotel: see where the same words pass and where they don't"),
  ).toBeVisible();

  // The simulation notice is present
  await expect(
    page.getByText("Checks the email against each hotel you pick"),
  ).toBeVisible();

  // Run the rollout check with the default preset
  const runButton = page.getByRole("button", { name: /Run rollout check/i }).first();
  await expect(runButton).toBeVisible();
  await runButton.click();

  // Results table appears
  const table = page.getByRole("region", { name: "Rollout check results table" });
  await expect(table).toBeVisible();

  // Summary line is visible
  await expect(
    page.getByRole("heading", { name: /Ready to send as-is at \d+ of \d+ hotels/i }),
  ).toBeVisible();

  // Expect at least two hotel columns in the header
  const headers = table.locator("thead th[scope='col']");
  const headerCount = await headers.count();
  // Index 0 is the row label column, indices 1+ are hotels
  expect(headerCount).toBeGreaterThanOrEqual(3);

  // Expect at least one row whose verdicts differ across hotels
  const rows = table.locator("tbody tr");
  const rowCount = await rows.count();
  expect(rowCount).toBeGreaterThan(0);

  let foundDifferingRow = false;
  for (let i = 0; i < rowCount; i++) {
    const row = rows.nth(i);
    // Each cell is a disclosure whose summary starts with the verdict chip.
    const passChips = row.locator("summary", { hasText: /^\W*Pass/ });
    const nonPassChips = row.locator("summary", { hasText: /^\W*(Clarify|Escalate)/ });

    const passCount = await passChips.count();
    const nonPassCount = await nonPassChips.count();

    if (passCount > 0 && nonPassCount > 0) {
      foundDifferingRow = true;
      break;
    }
  }

  expect(foundDifferingRow).toBe(true);

  // "Open in Review" link is present for each hotel column
  const openInReviewLinks = table.locator("thead a", { hasText: /Open in Review/i });
  expect(await openInReviewLinks.count()).toBeGreaterThanOrEqual(2);

  // "Export CSV" button is visible
  await expect(page.getByRole("button", { name: "Export CSV" })).toBeVisible();
});
