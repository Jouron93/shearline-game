// Headless render probe: loads the client, waits, and reports backend, draw calls, console
// output and camera position. Usage: node tools/e2e/probe.mjs [url]
import { chromium } from "@playwright/test";

const url = process.argv[2] ?? `http://127.0.0.1:5173/?auto=1&capture=1&name=Probe&seed=probe-${Date.now()}`;
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--headless=new"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => logs.push(`pageerror: ${e}`));
await page.goto(url);
await page.waitForTimeout(12_000);
const report = await page.evaluate(() => {
  const s = window.__shearline ?? {};
  const r = s.renderer;
  const info = r?.info?.render ?? r?.info ?? null;
  return {
    backend: s.backend,
    drawCalls: info?.drawCalls ?? info?.calls ?? null,
    triangles: info?.triangles ?? null,
    frame: r?.info?.frame ?? null,
    gpu: !!navigator.gpu,
    sample: s.sample ? s.sample() : null,
    left: document.getElementById("left")?.innerText,
    feed: document.getElementById("feed")?.innerText,
  };
});
await page.screenshot({ path: "test-results/probe.png" });
// Render synchronously and read the canvas in the same task, so the WebGL buffer is intact.
const dataUrl = await page.evaluate(() => {
  const s = window.__shearline;
  s.render();
  return s.canvas.toDataURL("image/png");
});
const { writeFileSync } = await import("node:fs");
writeFileSync("test-results/probe-canvas.png", Buffer.from(dataUrl.split(",")[1], "base64"));
console.log(JSON.stringify(report, null, 2));
console.log(logs.slice(0, 30).join("\n"));
await browser.close();
