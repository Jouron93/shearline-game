import { test, expect, type Page } from "@playwright/test";

/**
 * One human plays a whole round on the roof: loots a crate, bids for a seat, boards a pod, and
 * reads the results with a Depth Rating line. Six and a half minutes of wall clock; run it on
 * purpose: npx playwright test -c tools/e2e/playwright.config.ts full
 */
test.setTimeout(480_000);

async function left(page: Page): Promise<string> {
  return page.locator("#left").innerText();
}

async function timer(page: Page): Promise<number> {
  const m = /(\d+):(\d+)/.exec(await page.locator("#timer").innerText());
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

// SHEARLINE is being replaced by SKYHOOK (docs/SKYHOOK.md); the six-minute round walk is retired.
test.skip("a human loots, bids, boards and extracts; the results pay Depth Rating", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const warnings: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "warning" && /\[gl\]|\[voice\]|\[clips\]/.test(m.text())) warnings.push(m.text());
  });
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) warnings.push(`navigated: ${f.url()}`);
  });
  page.on("dialog", (d) => d.accept("20"));
  const seed = `full-${Date.now()}`;
  await page.goto(`/?auto=1&capture=1&name=Hatch&seed=${seed}`);
  await page.waitForFunction(() => (window as unknown as { __shearline?: { backend: string } }).__shearline?.backend, null, { timeout: 60_000 });
  await expect(page.locator("#phase")).not.toContainText("lobby", { timeout: 40_000 });

  // Loot: face the nearest crate on the roof, walk up to it, press E; repeat until the bag fills.
  let bag = 0;
  for (let i = 0; i < 12 && bag === 0; i++) {
    const step = await page.evaluate(() => {
      type Dbg = { crate: () => { x: number; z: number; d: number } | null; input: { yaw: number }; sample: () => { raw: { x: number; z: number } } | null };
      const d = (window as unknown as { __shearline: Dbg }).__shearline;
      const me = d.sample()?.raw;
      const c = d.crate();
      if (!me || !c) return null;
      d.input.yaw = Math.atan2(-(c.x - me.x), c.z - me.z);
      return c.d;
    });
    if (step === null) {
      await page.waitForTimeout(1000);
      continue;
    }
    const ms = Math.max(0, Math.min(3000, ((step - 1.2) / 6) * 1000));
    if (ms > 0) {
      await page.keyboard.down("KeyW");
      await page.waitForTimeout(ms);
      await page.keyboard.up("KeyW");
    }
    await page.waitForTimeout(300);
    await page.keyboard.press("KeyE");
    await page.waitForTimeout(500);
    bag = Number(/Bag (\d+)/.exec(await left(page))?.[1] ?? 0);
  }
  expect(bag).toBeGreaterThan(0);


  // Auction closes at 5:00 (remaining 1:00). Press G every two seconds until boarded or launched.
  await expect.poll(() => timer(page), { timeout: 260_000, intervals: [2000] }).toBeLessThanOrEqual(58);
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("KeyG");
    await page.waitForTimeout(2000);
    const text = await left(page);
    if (/BOARDED|EXTRACTED|CHUTE|PURGED/.test(text)) break;
  }
  const status = await left(page);
  test.info().annotations.push({ type: "status", description: status.replace(/\n/g, " | ") });
  test.info().annotations.push({ type: "warnings", description: warnings.join(" | ") });

  // Results arrive at 6:00 with the Depth Rating line for this account.
  await expect(page.locator("#center")).toContainText("RESULTS", { timeout: 120_000 });
  await expect(page.locator("#center")).toContainText("Depth Rating");
  expect(errors).toEqual([]);
});
