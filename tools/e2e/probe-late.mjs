// Late render probe: like probe.mjs but waits PROBE_WAIT ms (default 70 s) so the frame shows cracked and sheared segments.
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
await page.waitForTimeout(Number(process.env.PROBE_WAIT ?? 70_000));
// PROBE_FORCE=1: mark the roof slabs around the player as cracking and shear one, so the frame
// shows the emissive glow and the debris without waiting for the real collapse front.
if (process.env.PROBE_FORCE) {
  await page.evaluate(() => {
    const { view, tower } = window.__shearline.tower();
    const roof = tower.segments.filter((s) => s.floor === 8 && s.kind !== "void");
    roof.forEach((s, i) => view.setStatus(s.id, i % 3 === 0 ? 3 : 1, 15));
    view.setStatus(roof[1].id, 2, 0);
  });
  await page.waitForTimeout(400);
}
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
await page.screenshot({ path: "test-results/probe-late.png" });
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
