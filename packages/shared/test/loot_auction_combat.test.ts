import { describe, expect, it } from "vitest";
import {
  Rng,
  rollLoot,
  rollVault,
  lootTable,
  rarityRank,
  bagValue,
  resolveAuction,
  burnLoot,
  rayCapsule,
  damageFor,
  WEAPONS,
  SEATS,
  AUCTION_RESERVE,
  PLAYER_HEIGHT,
  type Bid,
  type LootItem,
} from "../src/index.js";

describe("loot", () => {
  it("deeper floors are richer on average", () => {
    const mean = (depth: number) => {
      const rng = new Rng(1);
      const pity = { dry: 0 };
      let total = 0;
      for (let i = 0; i < 4000; i++) total += rollLoot(rng, depth, pity, i).value;
      return total / 4000;
    };
    expect(mean(8)).toBeGreaterThan(mean(4));
    expect(mean(4)).toBeGreaterThan(mean(0));
  });

  it("keeps top rarities rare per roll and never drops relics on the roof", () => {
    const rows = lootTable(0);
    const total = rows.reduce((a, r) => a + r.weight, 0);
    const epicShare = rows.find((r) => r.rarity === "epic")!.weight / total;
    expect(epicShare).toBeLessThan(0.03);
    expect(rows.find((r) => r.rarity === "relic")!.weight).toBe(0);
  });

  it("soft pity ends dry streaks", () => {
    const rng = new Rng(5);
    const pity = { dry: 0 };
    let longest = 0;
    let run = 0;
    for (let i = 0; i < 5000; i++) {
      const item = rollLoot(rng, 0, pity, i);
      if (rarityRank(item.rarity) >= 3) run = 0;
      else run++;
      longest = Math.max(longest, run);
    }
    expect(longest).toBeLessThan(40);
  });

  it("vaults always pay an epic or better", () => {
    const rng = new Rng(9);
    for (let i = 0; i < 50; i++) {
      const items = rollVault(rng, 8, i * 2);
      expect(rarityRank(items[0]!.rarity)).toBeGreaterThanOrEqual(4);
    }
  });
});

describe("auction", () => {
  const bid = (bidder: string, amount: number, order: number, members = [bidder]): Bid => ({ bidder, members, amount, order });

  it("fills seats with the highest bids and charges the highest losing bid", () => {
    const bids = [bid("a", 400, 0), bid("b", 300, 1), bid("c", 200, 2), bid("d", 150, 3), bid("e", 140, 4), bid("f", 130, 5), bid("g", 120, 6), bid("h", 110, 7), bid("i", 100, 8), bid("j", 90, 9)];
    const r = resolveAuction(bids);
    expect(r.winners.map((b) => b.bidder)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
    expect(r.price).toBe(100);
    expect(SEATS).toBe(8);
  });

  it("charges the reserve when seats are not contested and ignores bids under it", () => {
    const r = resolveAuction([bid("a", 500, 0), bid("b", AUCTION_RESERVE - 1, 1)]);
    expect(r.winners.map((b) => b.bidder)).toEqual(["a"]);
    expect(r.price).toBe(AUCTION_RESERVE);
  });

  it("seats duos together or not at all, and breaks ties by submission order", () => {
    const bids = [bid("solo1", 200, 1), bid("duo", 200, 0, ["p", "q"]), ...Array.from({ length: 6 }, (_, i) => bid(`s${i}`, 180, 2 + i))];
    const r = resolveAuction(bids);
    expect(r.winners[0]!.bidder).toBe("duo");
    expect(r.winners.reduce((a, b) => a + b.members.length, 0)).toBe(8);
    expect(r.losers.map((b) => b.bidder)).toContain("s5");
    expect(r.price).toBe(180);
  });

  it("burns the cheapest loot first and keeps the big find", () => {
    const bag: LootItem[] = [
      { id: "1", name: "x", rarity: "epic", value: 200 },
      { id: "2", name: "y", rarity: "common", value: 15 },
      { id: "3", name: "z", rarity: "uncommon", value: 40 },
    ];
    const { kept, burned } = burnLoot(bag, 50);
    expect(burned.map((i) => i.id)).toEqual(["2", "3"]);
    expect(kept.map((i) => i.id)).toEqual(["1"]);
    expect(bagValue(kept)).toBe(200);
  });
});

describe("combat", () => {
  it("hits a capsule in front of the ray and misses one beside it", () => {
    const ray = { ox: 0, oy: 1.5, oz: 0, dx: 0, dy: 0, dz: 1 };
    expect(rayCapsule(ray, { x: 0, y: 0, z: 10 }, 45)).not.toBeNull();
    expect(rayCapsule(ray, { x: 3, y: 0, z: 10 }, 45)).toBeNull();
    expect(rayCapsule(ray, { x: 0, y: 0, z: 60 }, 45)).toBeNull();
    expect(rayCapsule(ray, { x: 0, y: 0, z: -10 }, 45)).toBeNull();
  });

  it("reports head hits near the top of the capsule", () => {
    const head = rayCapsule({ ox: 0, oy: PLAYER_HEIGHT - 0.1, oz: 0, dx: 0, dy: 0, dz: 1 }, { x: 0, y: 0, z: 5 }, 45)!;
    const body = rayCapsule({ ox: 0, oy: 0.9, oz: 0, dx: 0, dy: 0, dz: 1 }, { x: 0, y: 0, z: 5 }, 45)!;
    expect(head.head).toBe(true);
    expect(body.head).toBe(false);
    expect(damageFor(WEAPONS.bolt, head)).toBeGreaterThan(damageFor(WEAPONS.bolt, body));
  });

  it("misses a ray that passes over the head", () => {
    expect(rayCapsule({ ox: 0, oy: 3, oz: 0, dx: 0, dy: 0, dz: 1 }, { x: 0, y: 0, z: 5 }, 45)).toBeNull();
  });
});
