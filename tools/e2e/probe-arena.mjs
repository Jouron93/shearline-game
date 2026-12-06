// SKYHOOK render probe: loads arena.html headless, waits, moves and fires a little, and reports
// backend, draw calls, the player sample, console errors and a frame PNG.
//   node tools/e2e/probe-arena.mjs [url]   (PROBE_WAIT ms, default 14 s)
import { chromium } from "@playwright/test";

const url = process.argv[2] ?? `http://127.0.0.1:5173/arena.html?auto=1&capture=1&name=Probe&seed=probe-${Date.now()}`;
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
await page.goto(url);
await page.waitForTimeout(Number(process.env.PROBE_WAIT ?? 14_000));
// A little play: look around, walk, hook, fire.
await page.mouse.click(640, 360);
await page.keyboard.down("KeyW");
await page.waitForTimeout(600);
await page.keyboard.up("KeyW");
// Turn around (pointer lock reports movement deltas) so the frame looks into the skyline.
await page.mouse.move(640 + Number(process.env.PROBE_TURN ?? 0), 360, { steps: 12 });
await page.mouse.down({ button: "right" });
await page.waitForTimeout(800);
await page.mouse.up({ button: "right" });
await page.mouse.down();
await page.waitForTimeout(200);
await page.mouse.up();
await page.waitForTimeout(1500);
const report = await page.evaluate(() => {
  const s = window.__skyhook ?? {};
  const r = s.renderer;
  const info = r?.info?.render ?? r?.info ?? null;
  return {
    backend: s.backend,
    drawCalls: info?.drawCalls ?? info?.calls ?? null,
    triangles: info?.triangles ?? null,
    frame: r?.info?.frame ?? null,
    sample: s.sample ? s.sample() : null,
    grapple: s.grapple ? s.grapple() : null,
    diag: s.diag?.report?.() ?? null,
    top: document.getElementById("top")?.innerText,
    bars: document.getElementById("bars")?.innerText,
    feed: document.getElementById("feed")?.innerText,
  };
});
await page.screenshot({ path: "test-results/probe-arena.png" });
await browser.close();
console.log(JSON.stringify(report, null, 2));
console.log(logs.filter((l) => !l.startsWith("debug")).slice(0, 30).join("\n"));
