// Clip probe: joins a tower, waits for the ring buffer to fill, replays and records the last six
// seconds through the debug hook, and prints the clip size. Usage: node tools/e2e/probe-clip.mjs
import { chromium } from "@playwright/test";

const url = `http://127.0.0.1:5173/?auto=1&capture=1&name=Clip&seed=clip-${Date.now()}`;
const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--headless=new"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on("pageerror", (e) => logs.push(`pageerror: ${e}`));
page.on("console", (m) => {
  if (m.type() === "warning" || m.type() === "error") logs.push(`${m.type()}: ${m.text()}`);
});
await page.goto(url);
await page.waitForTimeout(16_000);
const started = Date.now();
const size = await page.evaluate(() => window.__shearline.clip());
const report = { clipBytes: size, replayMs: Date.now() - started, mime: await page.evaluate(() => (window.MediaRecorder ? ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m)) : null)), logs };
console.log(JSON.stringify(report, null, 2));
await browser.close();
process.exit(size > 0 ? 0 : 1);
