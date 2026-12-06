// SKYHOOK WebGPU capture: headless Chromium on the real GPU (Vulkan/D3D), so review frames show the
// post stack (AgX, bloom, AO, fog) instead of the SwiftShader WebGL2 fallback. Usage:
//   node tools/e2e/capture-gpu.mjs [url] [out.png]
// Env: CAP_WAIT (ms before the shot, default 12000), CAP_TURN (yaw degrees to turn first).
import { chromium } from "playwright";

const url = process.argv[2] ?? `http://127.0.0.1:5173/arena.html?auto=1&capture=1&diag=1&name=Review&seed=review-${Date.now()}`;
const out = process.argv[3] ?? "test-results/capture-gpu.png";
const wait = Number(process.env.CAP_WAIT ?? 12000);
const browser = await chromium.launch({
  headless: true,
  channel: process.env.CAP_CHANNEL || undefined, // "chrome" or "msedge": shipped WebGPU, not the bundled Chromium
  args: [
    "--enable-unsafe-webgpu",
    "--enable-features=Vulkan,WebGPU,UseSkiaRenderer",
    "--use-angle=d3d11",
    "--ignore-gpu-blocklist",
    "--enable-gpu-rasterization",
    "--autoplay-policy=no-user-gesture-required",
  ],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
page.on("pageerror", (e) => console.log("pageerror:", e.message));
await page.goto(url);
await page.waitForTimeout(wait);
if (process.env.CAP_EVAL) {
  console.log("eval:", JSON.stringify(await page.evaluate(process.env.CAP_EVAL)));
  await page.waitForTimeout(1500);
}
const info = await page.evaluate(() => {
  const d = window.__skyhook ?? {};
  return { backend: d.backend, diag: d.diag?.report?.() ?? null };
});
console.log(JSON.stringify({ backend: info.backend, gpu: info.diag?.context?.gpu, fps: info.diag?.frameMs?.p50 ? Math.round(1000 / info.diag.frameMs.p50) : null }));
await page.screenshot({ path: out });
console.log("saved", out);
await browser.close();
