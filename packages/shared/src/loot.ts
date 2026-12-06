import type { Rng } from "./rng.js";

export type Rarity = "scrap" | "common" | "uncommon" | "rare" | "epic" | "relic";

export interface LootItem {
  id: string;
  name: string;
  rarity: Rarity;
  value: number;
}

interface TableRow {
  rarity: Rarity;
  weight: number;
  min: number;
  max: number;
}

/** Depth 0 = roof. Deeper floors shift weight toward rare rows and raise values. */
export function lootTable(depth: number): TableRow[] {
  const d = Math.max(0, Math.min(8, depth));
  return [
    { rarity: "scrap", weight: Math.max(5, 40 - d * 4), min: 4, max: 10 },
    { rarity: "common", weight: 35, min: 12, max: 24 },
    { rarity: "uncommon", weight: 12 + d * 2, min: 30, max: 55 },
    { rarity: "rare", weight: 4 + d * 1.5, min: 70, max: 120 },
    { rarity: "epic", weight: 1 + d * 0.6, min: 160, max: 260 },
    { rarity: "relic", weight: d >= 6 ? 0.4 + (d - 6) * 0.3 : 0, min: 400, max: 700 },
  ];
}

const NAMES: Record<Rarity, string[]> = {
  scrap: ["Bent Strut", "Fused Wire", "Grey Slurry"],
  common: ["Coolant Cell", "Shear Pin", "Lattice Scrap"],
  uncommon: ["Tension Core", "Null Gasket", "Floor Memory"],
  rare: ["Keel Shard", "Anchor Lens", "Silent Bolt"],
  epic: ["Gravity Ledger", "Spine Segment", "Last Tenant's Key"],
  relic: ["The Tower's Heart", "Founding Beam", "First Floor"],
};

const ORDER: Rarity[] = ["scrap", "common", "uncommon", "rare", "epic", "relic"];

export interface PityState {
  /** Consecutive opens without rare-or-better. */
  dry: number;
}

/** Soft pity: each dry open adds 4 % to the rare-or-better share, until a rare+ resets it. */
export function pityBonus(pity: PityState): number {
  return Math.min(0.4, pity.dry * 0.04);
}

/** Roll one container. Deterministic given the rng and pity state. Mutates pity. */
export function rollLoot(rng: Rng, depth: number, pity: PityState, seq: number): LootItem {
  const rows = lootTable(depth);
  const bonus = pityBonus(pity);
  const total = rows.reduce((a, r) => a + r.weight, 0);
  const rareShare = rows.filter((r) => ORDER.indexOf(r.rarity) >= 3).reduce((a, r) => a + r.weight, 0) / total;
  // Lift rare+ rows so their share becomes rareShare + bonus.
  const target = Math.min(0.95, rareShare + bonus);
  const lift = rareShare > 0 ? target / rareShare : 1;
  const weighted = rows.map((r) => ({ ...r, weight: ORDER.indexOf(r.rarity) >= 3 ? r.weight * lift : r.weight }));
  const wTotal = weighted.reduce((a, r) => a + r.weight, 0);
  let roll = rng.next() * wTotal;
  let row = weighted[weighted.length - 1]!;
  for (const r of weighted) {
    if (roll < r.weight) {
      row = r;
      break;
    }
    roll -= r.weight;
  }
  const isRare = ORDER.indexOf(row.rarity) >= 3;
  pity.dry = isRare ? 0 : pity.dry + 1;
  const value = Math.round(rng.range(row.min, row.max));
  return { id: `${seq}`, name: rng.pick(NAMES[row.rarity]), rarity: row.rarity, value };
}

/** Vaults always pay: one epic-or-better plus a filler, revealed with the ticking counter. */
export function rollVault(rng: Rng, depth: number, seq: number): LootItem[] {
  const big: Rarity = depth >= 6 && rng.next() < 0.35 ? "relic" : "epic";
  const row = lootTable(depth).find((r) => r.rarity === big)!;
  const main: LootItem = { id: `${seq}`, name: rng.pick(NAMES[big]), rarity: big, value: Math.round(rng.range(row.min, row.max)) };
  const pity: PityState = { dry: 0 };
  return [main, rollLoot(rng, depth, pity, seq + 1)];
}

export function bagValue(items: readonly LootItem[]): number {
  return items.reduce((a, i) => a + i.value, 0);
}

export function rarityRank(r: Rarity): number {
  return ORDER.indexOf(r);
}
