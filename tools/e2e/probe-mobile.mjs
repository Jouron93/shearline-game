// Phone-shaped headless probe: coarse pointer + touch, portrait 390x844, screenshot of the HUD and
// the canvas composited. Usage: node tools/e2e/probe-mobile.mjs [url]
import { chromium, devices } from "@playwright/test";

const url = process.argv[2] ?? `http://127.0.0.1:5173/?auto=1&capture=1&name=Phone&seed=phone-${Date.now()}`;
const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--headless=new"] });
const context = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const logs = [];
page.on("pageerror", (e) => logs.push(`pageerror: ${e}`));
await page.goto(url);
await page.waitForTimeout(10_000);
const report = await page.evaluate(() => ({
  touch: !!document.getElementById("stickZone"),
  cluster: document.querySelectorAll("#cluster button").length,
  hint: document.getElementById("hint")?.innerText ?? "",
  backend: window.__shearline?.backend,
}));
await page.screenshot({ path: "test-results/probe-mobile.png" });
console.log(JSON.stringify({ ...report, logs }, null, 2));
await browser.close();
