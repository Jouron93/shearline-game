import type { LootItem } from "./loot.js";
import { AUCTION_RESERVE, SEATS } from "./constants.js";

export interface Bid {
  /** Bidding unit: a player session id or a squad id. */
  bidder: string;
  /** Members that board if the bid wins (1 for solo, 2 for a duo). */
  members: string[];
  amount: number; // loot value offered
  /** Submission order, for deterministic tie-breaks (earlier wins). */
  order: number;
}

export interface AuctionResult {
  winners: Bid[];
  losers: Bid[];
  /** Uniform clearing price every winner pays (burned from their bag). */
  price: number;
}

/**
 * Uniform-price sealed-bid auction for `seats` seats. Bids below the reserve are ignored.
 * Winners are the highest bids whose members fit; everyone pays the highest losing bid
 * (or the reserve when there is no loser). Ties break by submission order.
 */
export function resolveAuction(bids: readonly Bid[], seats = SEATS, reserve = AUCTION_RESERVE): AuctionResult {
  const valid = bids.filter((b) => b.amount >= reserve && b.members.length > 0);
  const sorted = valid.slice().sort((a, b) => b.amount - a.amount || a.order - b.order);
  const winners: Bid[] = [];
  const losers: Bid[] = [];
  let used = 0;
  for (const b of sorted) {
    if (used + b.members.length <= seats) {
      winners.push(b);
      used += b.members.length;
    } else {
      losers.push(b);
    }
  }
  const price = losers.length > 0 ? Math.max(reserve, losers[0]!.amount) : reserve;
  return { winners, losers, price };
}

/**
 * Burn `price` of loot value from a bag, cheapest items first so the player keeps the big find.
 * Burns one item past the price if needed (no change given). Returns the remaining bag.
 */
export function burnLoot(bag: readonly LootItem[], price: number): { kept: LootItem[]; burned: LootItem[] } {
  const asc = bag.slice().sort((a, b) => a.value - b.value || a.id.localeCompare(b.id));
  const burned: LootItem[] = [];
  let paid = 0;
  for (const item of asc) {
    if (paid >= price) break;
    burned.push(item);
    paid += item.value;
  }
  const burnedIds = new Set(burned.map((i) => i.id));
  return { kept: bag.filter((i) => !burnedIds.has(i.id)), burned };
}
