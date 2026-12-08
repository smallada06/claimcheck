import { rmSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { e2eRuntimeDir } from "./paths";

test("a drifted approval shows severity and exports a recall CSV", async ({ page, request }) => {
  rmSync(e2eRuntimeDir, { recursive: true, force: true });
  await page.goto("/review");
  await page.getByRole("button", { name: /W holiday weekend — clean/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await page.getByRole("button", { name: /Act as Brand marketing reviewer/i }).click();
  await page.getByRole("button", { name: "Approve for send" }).click();

  await page.goto("/sources?source=SRC-OFF-WRV-HOLIDAY");
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: /^Act as /i }).click();
  await drawer.getByLabel("Status").selectOption("retired");
  await page.getByRole("button", { name: "Preview impact" }).click();
  await expect(drawer.getByText(/Severity: (low|medium|high|critical)/).first()).toBeVisible();
  await page.getByRole("button", { name: "Save override" }).click();
  await expect(drawer.getByText(/Override by Regional \/ Property Marketing/)).toBeVisible();

  await page.goto("/approved");
  await expect(page.getByText(/Severity: (low|medium|high|critical)/).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Export recall list (CSV)" })).toBeVisible();

  const response = await request.get("/api/recall");
  expect(response.ok()).toBe(true);
  expect(response.headers()["content-type"]).toContain("text/csv");
  expect(response.headers()["content-disposition"]).toMatch(/^attachment; filename="claimcheck-recall-/);
  const csv = await response.text();
  expect(csv).toContain("emailId,emailSubject,claim,change,severity,segment,timing,recommendedResponse,whoActs\n");
  expect(csv).toContain("AUD-");
  expect(csv).toContain("apology");
});
