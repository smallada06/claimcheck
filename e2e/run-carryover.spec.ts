import { rmSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { e2eRuntimeDir } from "./paths";

// Nothing from one run, or from an earlier version of the email, may show up on the next one.

test.beforeEach(async ({ page }) => {
  rmSync(e2eRuntimeDir, { recursive: true, force: true });
  await page.goto("/review");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto("/review");
});

const summary = (page: Page) => page.getByLabel("Verdict summary");
const steps = (page: Page) => page.getByRole("navigation", { name: "Review steps" });

async function draftAndCheck(page: Page, scenario: RegExp) {
  await page.getByRole("button", { name: scenario }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(summary(page)).toBeVisible();
}

async function actAsBrandReviewer(page: Page) {
  const act = page.getByRole("button", { name: /Act as Brand marketing reviewer/i });
  if (await act.isVisible()) await act.click();
  await expect(page.getByRole("button", { name: /Acting as:.*Brand marketing reviewer/ })).toBeVisible();
}

test("an override sent for co-sign does not lock approval in the next run", async ({ page }) => {
  await draftAndCheck(page, /W elite perks: same email, two audiences/);
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await actAsBrandReviewer(page);
  await page.getByLabel("Override with written justification").check();
  await page.locator("#justification").fill("Approved by Brand VP exception for local marketing pilot.");
  await page.getByRole("button", { name: "Approve with override" }).click();
  await expect(page.getByText("Sent for co-sign: a second reviewer must confirm the override in the review queue")).toBeVisible();

  await page.getByRole("button", { name: "Start over" }).click();
  await draftAndCheck(page, /W holiday weekend — clean/);
  await expect(summary(page)).toContainText(/0\s*escalate/i);
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await expect(page.getByText(/Sent for co-sign/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve for send" })).toBeEnabled();
});

test("an approval stops showing once the email is edited, and the new text can be approved again", async ({ page }) => {
  await draftAndCheck(page, /W holiday weekend — clean/);
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await actAsBrandReviewer(page);
  await page.getByRole("button", { name: "Approve for send" }).click();
  await expect(page.getByText(/Approved for send by/).first()).toBeVisible();

  await steps(page).getByRole("button", { name: /Draft/ }).click();
  const body = page.getByLabel("Body");
  await body.fill(`${await body.inputValue()}\nEnjoy free valet parking for every guest.`);
  await steps(page).getByRole("button", { name: /Approve/ }).click();
  await expect(page.getByText(/Approved for send by/)).toHaveCount(0);
  await expect(page.getByText(/Changed after approval\./)).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve for send" })).toBeDisabled(); // stale until re-checked

  // Undo the edit: the approval covers this exact text again.
  await steps(page).getByRole("button", { name: /Draft/ }).click();
  await body.fill((await body.inputValue()).replace("\nEnjoy free valet parking for every guest.", ""));
  await steps(page).getByRole("button", { name: /Approve/ }).click();
  await expect(page.getByText(/Approved for send by/).first()).toBeVisible();
});

test("the 'applied safe fixes' summary does not carry into the next run", async ({ page }) => {
  await draftAndCheck(page, /W November rooms — destination fee missing/);
  await page.getByRole("button", { name: /Apply all safe fixes/ }).click();
  await expect(page.getByText(/Applied safe fix/).first()).toBeVisible();

  await page.getByRole("button", { name: "Start over" }).click();
  await draftAndCheck(page, /W holiday weekend — clean/);
  await expect(page.getByText(/Applied safe fix/)).toHaveCount(0);
});

test("a franchise submission banner does not follow the reviewer to another scenario", async ({ page }) => {
  await page.getByRole("button", { name: /December rates not set/ }).click();
  await page.getByRole("button", { name: /Act as Property marketer/i }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(summary(page)).toBeVisible();
  await page.getByRole("button", { name: "Continue to approval" }).click();
  await page.getByRole("button", { name: "Submit for brand review" }).click();
  await expect(page.getByText("Franchise submission Rev 1 (Pending)")).toBeVisible();

  await steps(page).getByRole("button", { name: /Campaign/ }).click();
  await expect(page.getByRole("button", { name: "Start over" })).toHaveCount(0); // Step 1
  await page.getByRole("button", { name: /Courtyard Airport: Park, Sleep & Fly/ }).click();
  await expect(page.getByRole("button", { name: "Start over" })).toBeVisible(); // Step 2 of the new scenario
  await expect(page.getByText("Franchise submission Rev 1 (Pending)")).toHaveCount(0);
});

test("back from the owner inbox, the results and the sources reflect the owner's approval", async ({ page }) => {
  await page.getByRole("button", { name: /December rates not set/ }).click();
  await page.getByRole("button", { name: /Act as Property marketer/i }).click();
  const heading = page.getByText(/In-scope approved sources \(\d+\)/);
  await expect(heading).toBeVisible();
  const before = Number((await heading.textContent())!.match(/\((\d+)\)/)![1]);
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(summary(page)).toContainText(/2\s*clarify/i);
  await page.getByRole("button", { name: "Request clarification" }).first().click();
  await page.getByRole("button", { name: "Send to owner inbox" }).click();
  await expect(page.getByText("Clarification sent").first()).toBeVisible();

  await page.goto("/inbox");
  await page.getByRole("button", { name: /Act as Owner.s Revenue Manager/i }).first().click();
  await page.getByRole("button", { name: "Approve draft source & resolve" }).click();
  await page.getByRole("link", { name: /Back to the review to re-check/ }).click();

  // No Re-check click: the unchanged text is checked again against the registry as it is now.
  await expect(summary(page)).toContainText(/0\s*clarify/i);
  await expect(summary(page)).toContainText(/0\s*escalate/i);
  await steps(page).getByRole("button", { name: /Sources/ }).click();
  await expect(page.getByText(`In-scope approved sources (${before + 1})`)).toBeVisible();
});

test("a draft still being generated when a new run starts never replaces the new run's email", async ({ page }) => {
  // Hold the Generate request (the only action that sends `useLlm`) until the next run has begun.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/review", async (route) => {
    const req = route.request();
    if (req.method() === "POST" && req.headers()["next-action"] && (req.postData() ?? "").includes('"useLlm"')) await held;
    await route.continue();
  });

  await page.getByRole("button", { name: /W elite perks: same email, two audiences/ }).click();
  await page.getByRole("button", { name: "Draft the email" }).click();
  await page.getByRole("button", { name: "Generate draft" }).click();
  // While the draft is on its way the step is locked: no check of the old text, no typing that would be overwritten.
  await expect(page.getByRole("button", { name: "Generating…" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Check every claim" })).toBeDisabled();
  await expect(page.getByLabel("Subject")).toHaveAttribute("readonly", "");

  await page.getByRole("button", { name: "Start over" }).click();
  await page.getByRole("button", { name: /W November rooms — destination fee missing/ }).click();
  release();
  await page.getByRole("button", { name: "Draft the email" }).click();
  const subject = await page.getByLabel("Subject").inputValue();
  // The held draft for the first run has arrived by now; give it every chance to land, then check it did not.
  await page.waitForTimeout(1000);
  await expect(page.getByLabel("Subject")).toHaveValue(subject);
  await page.getByRole("button", { name: "Check every claim" }).click();
  await expect(summary(page)).toContainText(/2\s*escalate/i);
});
