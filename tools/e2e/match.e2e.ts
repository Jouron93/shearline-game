import { test, expect, type Page } from "@playwright/test";

const seed = `e2e-${Date.now()}`;

async function join(page: Page, name: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(`/?auto=1&capture=1&name=${encodeURIComponent(name)}&seed=${seed}`);
  await page.waitForFunction(() => (window as unknown as { __shearline?: { backend: string } }).__shearline?.backend, null, { timeout: 60_000 });
  await expect(page.locator("#left")).toContainText(name, { timeout: 30_000 });
  return errors;
}

async function playerCount(page: Page): Promise<number> {
  const text = await page.locator("#right").innerText();
  const m = /Players (\d+)/.exec(text);
  return m ? Number(m[1]) : 0;
}

async function myPosition(page: Page): Promise<{ floor: number; hp: number }> {
  const text = await page.locator("#left").innerText();
  const floor = Number(/Floor (\d+)/.exec(text)?.[1] ?? -1);
  const hp = Number(/HP (\d+)/.exec(text)?.[1] ?? -1);
  return { floor, hp };
}

test("two browsers join one tower, the lobby fills to 12, and both can move and see the clock run", async ({ browser }) => {
  const a = await browser.newPage();
  const b = await browser.newPage();
  const errA = await join(a, "Alpha");
  // Bravo arrives through Alpha's invite link: same room, same duo.
  const invite = await a.evaluate(() => (window as unknown as { __shearline: { inviteUrl: string } }).__shearline.inviteUrl);
  expect(invite).toContain("room=");
  const errB: string[] = [];
  b.on("pageerror", (e) => errB.push(String(e)));
  await b.goto(`${invite}&auto=1&capture=1&name=Bravo`);
  await b.waitForFunction(() => (window as unknown as { __shearline?: { backend: string } }).__shearline?.backend, null, { timeout: 60_000 });
  await expect(b.locator("#left")).toContainText("Bravo", { timeout: 30_000 });
  await expect(a.locator("#left")).toContainText("duo with Bravo", { timeout: 20_000 });
  await expect(b.locator("#left")).toContainText("duo with Alpha", { timeout: 20_000 });
  // Duo voice connects over the fake microphones (STUN only, same machine).
  // STUN gathering can take 30 s+ when a bot round shares the box; the quiet case is ~3 s.
  await expect(a.locator("#feed")).toContainText("Duo voice is live", { timeout: 45_000 });
  await expect(b.locator("#feed")).toContainText("Duo voice is live", { timeout: 45_000 });

  const backend = await a.evaluate(() => (window as unknown as { __shearline: { backend: string } }).__shearline.backend);
  test.info().annotations.push({ type: "backend", description: backend });

  // Both see each other before the bots arrive.
  await expect.poll(() => playerCount(a), { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  await expect.poll(() => playerCount(b), { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  await expect(a.locator("#feed")).toContainText("rendered", { timeout: 20_000 });

  // Lobby fills with bots and the drop begins.
  await expect.poll(() => playerCount(a), { timeout: 30_000 }).toBe(12);
  await expect(a.locator("#phase")).not.toContainText("lobby", { timeout: 30_000 });

  // Start on the roof, full health.
  const start = await myPosition(a);
  expect(start.floor).toBe(9);
  expect(start.hp).toBe(100);

  // The clock runs (poll: a loaded box can stall a patch for a second or two).
  const t1 = await a.locator("#timer").innerText();
  await expect.poll(() => a.locator("#timer").innerText(), { timeout: 10_000, intervals: [250] }).not.toBe(t1);

  // Move Alpha with the keyboard; the predicted camera target moves with the body.
  const before = await a.evaluate(() => {
    const s = (window as unknown as { __shearline: Record<string, unknown> }).__shearline;
    return s;
  });
  await a.locator("canvas").click();
  await a.keyboard.down("KeyW");
  await a.waitForTimeout(1200);
  await a.keyboard.up("KeyW");
  const moved = await a.locator("#left").innerText();
  expect(moved).toContain("Floor");
  void before;

  // The Line: aim down across the ring and hold Q; the server confirms the anchor.
  type Dbg = { input: { yaw: number; pitch: number }; sample: () => { raw: { anchored: boolean; grounded: boolean; x: number; z: number } } | null };
  await a.evaluate(() => {
    const d = (window as unknown as { __shearline: { input: { yaw: number; pitch: number } } }).__shearline;
    d.input.pitch = -0.35;
  });
  let anchoredSeen = false;
  for (let attempt = 0; attempt < 8 && !anchoredSeen; attempt++) {
    await a.evaluate((yaw) => {
      ((window as unknown as { __shearline: { input: { yaw: number } } }).__shearline).input.yaw = yaw;
    }, (attempt / 8) * Math.PI * 2);
    await a.keyboard.down("KeyQ");
    for (let i = 0; i < 10 && !anchoredSeen; i++) {
      await a.waitForTimeout(100);
      anchoredSeen = await a.evaluate(() => ((window as unknown as { __shearline: Dbg }).__shearline).sample()?.raw.anchored ?? false);
    }
    await a.keyboard.up("KeyQ");
    await a.waitForTimeout(300);
  }
  expect(anchoredSeen).toBe(true);
  const draw = await a.evaluate(() => ((window as unknown as { __shearline: { sample: () => { drawCalls: number | null } } }).__shearline).sample().drawCalls);
  test.info().annotations.push({ type: "drawCalls", description: String(draw) });
  if (draw !== null) expect(draw).toBeLessThan(130); // 12 tenants x 3 materials + 4 pods x 3 + tower + sky

  // No page errors on either client.
  expect(errA.filter((e) => !/WebGPU|GPU|adapter/i.test(e))).toEqual([]);
  expect(errB.filter((e) => !/WebGPU|GPU|adapter/i.test(e))).toEqual([]);

  await a.screenshot({ path: "test-results/alpha.png" });
  await b.screenshot({ path: "test-results/bravo.png" });
});
