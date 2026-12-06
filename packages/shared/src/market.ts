/**
 * The Shear Market: dead players bet Wrath on who extracts. Pari-mutuel, integer units, no
 * house take. Rules from real pari-mutuel regulation, simplified for a game:
 *  - the pool is the sum of all stakes;
 *  - if nobody backed an extracted player, every stake is refunded;
 *  - winners split the pool pro-rata to their stake, unit price floored to whole Wrath;
 *  - the rounding residue ("breakage") is returned to the biggest winner so the pool sums.
 */
export interface MarketBet {
  bettor: string;
  /** Player id the bettor backs to extract. */
  on: string;
  stake: number;
}

export interface MarketSettlement {
  pool: number;
  refunded: boolean;
  /** bettor → Wrath returned (stake back on refund, winnings on a win, 0 on a loss). */
  payouts: Map<string, number>;
}

export function settleMarket(bets: readonly MarketBet[], extracted: ReadonlySet<string>): MarketSettlement {
  const payouts = new Map<string, number>();
  const valid = bets.filter((b) => Number.isInteger(b.stake) && b.stake > 0);
  const pool = valid.reduce((a, b) => a + b.stake, 0);
  if (pool === 0) return { pool: 0, refunded: false, payouts };

  const winners = valid.filter((b) => extracted.has(b.on));
  const winningStake = winners.reduce((a, b) => a + b.stake, 0);
  if (winningStake === 0) {
    for (const b of valid) payouts.set(b.bettor, (payouts.get(b.bettor) ?? 0) + b.stake);
    return { pool, refunded: true, payouts };
  }

  let distributed = 0;
  let top: { bettor: string; amount: number } | undefined;
  for (const b of winners) {
    const amount = Math.floor((pool * b.stake) / winningStake);
    distributed += amount;
    payouts.set(b.bettor, (payouts.get(b.bettor) ?? 0) + amount);
    if (!top || amount > top.amount) top = { bettor: b.bettor, amount };
  }
  const residue = pool - distributed;
  if (residue > 0 && top) payouts.set(top.bettor, (payouts.get(top.bettor) ?? 0) + residue);
  for (const b of valid) if (!payouts.has(b.bettor)) payouts.set(b.bettor, 0);
  return { pool, refunded: false, payouts };
}

/** Implied odds for the HUD: pool / stake on each outcome, or null when nothing is staked. */
export function impliedOdds(bets: readonly MarketBet[]): Map<string, number | null> {
  const by = new Map<string, number>();
  let pool = 0;
  for (const b of bets) {
    if (b.stake <= 0) continue;
    pool += b.stake;
    by.set(b.on, (by.get(b.on) ?? 0) + b.stake);
  }
  const out = new Map<string, number | null>();
  for (const [on, stake] of by) out.set(on, stake > 0 ? pool / stake : null);
  return out;
}
