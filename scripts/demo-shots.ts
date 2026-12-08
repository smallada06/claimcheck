/** Dev aid: drive the demo flow in a browser and screenshot key states (needs `next start` on BASE_URL, default :3210). */
import { rmSync } from "node:fs";
import { chromium } from "@playwright/test";
import { runtimeDir } from "@/lib/runtime/paths";

const base = process.env.BASE_URL ?? "http://localhost:3210";
const out = process.argv[2] ?? "/tmp/claimcheck-shots";

(async () => {
  // Resets the folder the app on BASE_URL uses: run this with the same CLAIMCHECK_RUNTIME_DIR as that server.
  rmSync(runtimeDir(), { recursive: true, force: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.goto(`${base}/review`);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${base}/review`);

  // Courtyard December: clarify, with next steps on the card.
  await page.getByRole("button", { name: /December rates not set/ }).click();
  await page.getByRole("button", { name: "Draft the email →" }).click();
  await page.getByRole("button", { name: "Check every claim →" }).click();
  await page.getByText("What to do next").first().waitFor();
  await page.screenshot({ path: `${out}/flow-1-check-clarify.png`, fullPage: true });
  await page.getByRole("button", { name: "Request clarification" }).first().click();
  await page.getByRole("button", { name: "Send to owner inbox" }).click();
  await page.getByText("Clarification sent").first().waitFor();

  // Inbox: SLA countdown, then simulated time.
  await page.goto(`${base}/inbox`);
  await page.screenshot({ path: `${out}/flow-2-inbox.png`, fullPage: true });
  await page.getByRole("button", { name: "Simulate 24 business hours passing" }).click();
  await page.getByText("Auto-escalated").first().waitFor();
  await page.screenshot({ path: `${out}/flow-3-inbox-escalated.png`, fullPage: true });

  // Edit after check: stale diff view.
  await page.goto(`${base}/review`);
  await page.getByRole("button", { name: "Start over" }).click();
  await page.getByRole("button", { name: /Edit after check/ }).click();
  await page.getByRole("button", { name: "Draft the email →" }).click();
  await page.getByRole("button", { name: "Check every claim →" }).click();
  await page.getByRole("button", { name: "Simulate the edit" }).click();
  await page.getByText("Stale: re-check needed.").first().waitFor();
  await page.screenshot({ path: `${out}/flow-4-stale.png`, fullPage: true });
  await browser.close();
})();
