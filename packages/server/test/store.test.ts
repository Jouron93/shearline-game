import { describe, it, expect } from "vitest";
import { Store, ratingFor } from "../src/store.js";

describe("Depth Rating store", () => {
  it("pays every round, more for depth, extraction, safe pocket and kills", () => {
    expect(ratingFor({ deepest: 0, extracted: false, safeValue: 0, bagValue: 0, kills: 0 })).toBe(0);
    expect(ratingFor({ deepest: 5, extracted: false, safeValue: 0, bagValue: 0, kills: 0 })).toBe(5);
    expect(ratingFor({ deepest: 5, extracted: true, safeValue: 120, bagValue: 250, kills: 2 })).toBe(5 + 8 + 2 + 2 + 2);
  });

  it("keeps one tower across rounds until 60% is gone, then a new one rises; Monday forces a rise", () => {
    const store = new Store(":memory:");
    const monday = Date.UTC(2026, 9, 5); // 2026-10-05 is a Monday
    const t0 = monday + 3600_000;
    const a = store.currentTower(t0);
    expect(a.gone).toEqual([]);
    expect(store.currentTower(t0).seed).toBe(a.seed);
    // 72 real segments: 20 gone keeps it standing, 44 cumulative brings it down.
    const r1 = store.recordTower(a.seed, Array.from({ length: 20 }, (_, i) => i), 72, t0 + 1);
    expect(r1.rose).toBe(false);
    expect(r1.gone).toHaveLength(20);
    const r2 = store.recordTower(a.seed, Array.from({ length: 30 }, (_, i) => 15 + i), 72, t0 + 2);
    expect(r2.rose).toBe(true);
    expect(r2.seed).not.toBe(a.seed);
    expect(r2.gone).toEqual([]);
    // A seeded test room never touches the lifetime tower.
    const r3 = store.recordTower("load-1", [1, 2, 3], 72, t0 + 3);
    expect(r3.seed).toBe(r2.seed);
    // Next Monday: a fresh tower whatever its state.
    const b = store.currentTower(monday + 7 * 86_400_000 + 1);
    expect(b.seed).not.toBe(r2.seed);
    store.close();
  });

  it("halves Depth Rating the first time an account is seen in a new 8-week season", () => {
    const store = new Store(":memory:");
    const t0 = Date.UTC(2026, 9, 6);
    const a = store.touch("token-cccccccccccccccc", "Cy", t0);
    store.record("seed", [{ token: a.token, name: "Cy", deepest: 8, extracted: true, safeValue: 200, bagValue: 0, kills: 0 }]);
    expect(store.get(a.token)!.depth).toBe(8 + 8 + 4);
    // Same season: nothing changes.
    expect(store.touch(a.token, "Cy", t0 + 7 * 86_400_000).depth).toBe(20);
    // Next season: half carries over, once.
    const t1 = t0 + 57 * 86_400_000;
    expect(store.touch(a.token, "Cy", t1).depth).toBe(10);
    expect(store.touch(a.token, "Cy", t1 + 1000).depth).toBe(10);
    store.close();
  });

  it("counts the first-session funnel and D1 return from anonymous events and rounds", () => {
    const store = new Store(":memory:");
    const day = 86_400_000;
    const t0 = Date.UTC(2026, 9, 6, 12);
    const now = t0 + 3 * day;
    for (const tok of ["token-aaaaaaaaaaaaaaaa", "token-bbbbbbbbbbbbbbbb"]) {
      store.touch(tok, "X", t0);
      store.event("join", tok, { first: 1 }, t0);
      store.event("loot", tok, { first: 1 }, t0 + 1000);
      store.record("s", [{ token: tok, name: "X", deepest: 1, extracted: false, safeValue: 0, bagValue: 0, kills: 0 }]);
    }
    store.event("bid", "token-aaaaaaaaaaaaaaaa", { first: 1 }, t0 + 2000);
    // Rounds are stamped with Date.now(); backdate them for the cohort maths.
    const rows = store["db"].prepare(`SELECT id, token FROM rounds`).all() as { id: number; token: string }[];
    for (const r of rows) store["db"].prepare(`UPDATE rounds SET at = ? WHERE id = ?`).run(t0, r.id);
    // Only A comes back the next day.
    store["db"].prepare(`INSERT INTO rounds (seed, at, token, deepest, extracted, safe_value, bag_value, kills, rating) VALUES ('s', ?, ?, 0, 0, 0, 0, 0, 0)`).run(t0 + day, "token-aaaaaaaaaaaaaaaa");
    expect(store.funnel(7, now)).toMatchObject({ join: 2, loot: 2, bid: 1, board: 0, extract: 0 });
    expect(store.retentionD1(7, now)).toEqual({ cohort: 2, returned: 1, rate: 0.5 });
    store.close();
  });

  it("draws three stable daily contracts, judges a round once, and pays +5 each", () => {
    const store = new Store(":memory:");
    const tok = "token-dddddddddddddddd";
    const t0 = Date.UTC(2026, 9, 7, 10);
    store.touch(tok, "Di", t0);
    const today = store.contracts(tok, t0);
    expect(today).toHaveLength(3);
    expect(store.contracts(tok, t0 + 3600_000).map((c) => c.id)).toEqual(today.map((c) => c.id));
    const buckets = today.map((c) => Store.CONTRACTS[c.id]!.bucket);
    expect(new Set(buckets).size).toBe(3);
    // A round that meets everything completes all three, once.
    const r = store.judge(tok, { deepest: 8, extracted: true, safeValue: 200, bagValue: 300, kills: 2, staked: true, vault: true }, t0);
    expect(r.done).toHaveLength(3);
    expect(r.earned).toBe(15);
    expect(store.get(tok)!.depth).toBe(15);
    expect(store.judge(tok, { deepest: 8, extracted: true, safeValue: 200, bagValue: 300, kills: 2, staked: true, vault: true }, t0 + 1).done).toHaveLength(0);
    // Tomorrow is a fresh set.
    expect(store.contracts(tok, t0 + 86_400_000).every((c) => !c.done)).toBe(true);
    store.close();
  });

  it("accrues rating to a token across rounds and keeps a leaderboard", () => {
    const store = new Store(":memory:");
    const a = store.touch("token-aaaaaaaaaaaaaaaa", "Ada");
    expect(a.depth).toBe(0);
    expect(a.matches).toBe(0);
    store.record("seed-1", [{ token: a.token, name: "Ada", deepest: 4, extracted: true, safeValue: 100, bagValue: 0, kills: 0 }]);
    store.record("seed-2", [{ token: a.token, name: "Ada", deepest: 2, extracted: false, safeValue: 0, bagValue: 0, kills: 1 }]);
    const after = store.get(a.token)!;
    expect(after.depth).toBe(4 + 8 + 2 + 2 + 1);
    expect(after.matches).toBe(2);
    expect(after.extractions).toBe(1);
    store.touch("token-bbbbbbbbbbbbbbbb", "Bo");
    const board = store.leaderboard(5);
    expect(board[0]!.name).toBe("Ada");
    expect(board).toHaveLength(2);
    const week = store.weekly(5);
    expect(week).toHaveLength(1);
    expect(week[0]).toMatchObject({ name: "Ada", deepest: 4 });
    expect(store.weekly(5, Date.now() + 8 * 86_400_000)).toHaveLength(0);
    store.close();
  });
});
