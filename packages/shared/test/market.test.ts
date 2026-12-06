import { describe, expect, it } from "vitest";
import { settleMarket, impliedOdds, type MarketBet } from "../src/index.js";

const bet = (bettor: string, on: string, stake: number): MarketBet => ({ bettor, on, stake });

describe("the Shear Market", () => {
  it("pays winners pro-rata and the pool always sums", () => {
    const bets = [bet("g1", "A", 30), bet("g2", "A", 10), bet("g3", "B", 60)];
    const s = settleMarket(bets, new Set(["A"]));
    expect(s.refunded).toBe(false);
    expect(s.pool).toBe(100);
    expect(s.payouts.get("g1")).toBe(75);
    expect(s.payouts.get("g2")).toBe(25);
    expect(s.payouts.get("g3")).toBe(0);
    expect([...s.payouts.values()].reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("refunds every stake when nobody backed an extracted player", () => {
    const bets = [bet("g1", "A", 30), bet("g2", "B", 10)];
    const s = settleMarket(bets, new Set(["C"]));
    expect(s.refunded).toBe(true);
    expect(s.payouts.get("g1")).toBe(30);
    expect(s.payouts.get("g2")).toBe(10);
  });

  it("handles an empty pool and ignores bad stakes without dividing by zero", () => {
    expect(settleMarket([], new Set(["A"])).pool).toBe(0);
    const s = settleMarket([bet("g1", "A", 0), bet("g2", "A", -5), bet("g3", "A", 2.5)], new Set(["A"]));
    expect(s.pool).toBe(0);
  });

  it("gives the rounding residue to the biggest winner", () => {
    const bets = [bet("g1", "A", 1), bet("g2", "A", 1), bet("g3", "A", 1), bet("g4", "B", 7)];
    const s = settleMarket(bets, new Set(["A"]));
    // pool 10, each winner floor(10/3) = 3, residue 1 goes to the first biggest winner
    const total = [...s.payouts.values()].reduce((a, b) => a + b, 0);
    expect(total).toBe(10);
    expect(Math.max(...s.payouts.values())).toBe(4);
  });

  it("several extracted players share one pool and a bettor can back more than one", () => {
    const bets = [bet("g1", "A", 10), bet("g1", "B", 10), bet("g2", "C", 20)];
    const s = settleMarket(bets, new Set(["A", "B"]));
    expect(s.payouts.get("g1")).toBe(40);
    expect(s.payouts.get("g2")).toBe(0);
  });

  it("implied odds read as pool over stake", () => {
    const odds = impliedOdds([bet("g1", "A", 25), bet("g2", "B", 75)]);
    expect(odds.get("A")).toBe(4);
    expect(odds.get("B")).toBeCloseTo(4 / 3);
  });
});
