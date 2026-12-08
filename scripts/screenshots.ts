/** Dev aid: full-page screenshots of the main pages (needs a running server; BASE_URL defaults to :3210). */
import { chromium } from "@playwright/test";

const base = process.env.BASE_URL ?? "http://localhost:3210";
const out = process.argv[2] ?? "/tmp/claimcheck-shots";
const routes = process.argv.slice(3);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  for (const r of routes) {
    await page.goto(base + r);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${out}/${r.replace(/[^a-z0-9]+/gi, "_") || "home"}.png`, fullPage: true });
  }
  await browser.close();
})();
