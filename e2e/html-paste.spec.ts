import { rmSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { e2eRuntimeDir } from "./paths";

test.beforeEach(async ({ page }) => {
  rmSync(e2eRuntimeDir, { recursive: true, force: true });
  await page.goto("/review");
  await page.evaluate(() => localStorage.clear());
});

test("Review Step 3: Paste HTML converts email to canonical text and shows summary", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: /Courtyard business promo/i }).click();
  await page.getByRole("button", { name: /Act as Property marketer/i }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();

  // Open Paste HTML control
  const pasteHtmlBtn = page.getByRole("button", { name: "Paste HTML" }).first();
  await expect(pasteHtmlBtn).toBeVisible();
  await pasteHtmlBtn.click();

  // Enter HTML with hidden preheader, link, image with alt text, tracking pixel, and merge field
  const htmlInput = page.getByLabel("Paste HTML email");
  await expect(htmlInput).toBeVisible();

  const sampleHtml = `
    <div style="display:none; max-height:0px;">Save 15% on business stays this winter</div>
    <p>Hello {{first_name}}, welcome to our hotel in {{city}}!</p>
    <p>Visit our <a href="https://courtyard.example/deals">promotions page</a> for details.</p>
    <img src="https://courtyard.example/lobby.jpg" alt="Modern hotel lobby" width="600" height="400" />
    <img src="https://track.example/open.gif" width="1" height="1" alt="tracker" />
  `.trim();

  await htmlInput.fill(sampleHtml);

  // Click Convert to checkable text
  const convertBtn = page.getByRole("button", { name: "Convert to checkable text" });
  await expect(convertBtn).toBeVisible();
  await convertBtn.click();

  // Verify the summary status note appears
  const statusNote = page.getByRole("status", { name: "HTML conversion summary" });
  await expect(statusNote).toBeVisible();
  await expect(statusNote).toContainText(/HTML converted to checkable text:/i);
  await expect(statusNote).toContainText(/1 link/i);
  await expect(statusNote).toContainText(/1 image alt text/i);
  await expect(statusNote).toContainText(/1 hidden text block/i);
  await expect(statusNote).toContainText(/2 merge fields/i);

  // Verify draft fields were filled with canonical text
  const preheaderField = page.getByLabel("Preheader");
  await expect(preheaderField).toHaveValue("Save 15% on business stays this winter");

  const bodyField = page.getByLabel("Body");
  const bodyText = await bodyField.inputValue();
  expect(bodyText).toContain("Hello {{first_name}}, welcome to our hotel in {{city}}!");
  expect(bodyText).toContain("promotions page <https://courtyard.example/deals>");
  expect(bodyText).toContain("[image: Modern hotel lobby]");
  expect(bodyText).not.toContain("tracker");

  // Proceed to Check step
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(page.getByLabel("Verdict summary")).toBeVisible();
});
