import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Accounts and Depth Rating, in SQLite (Node's built-in driver, no native dependency).
 * An account is a random token the browser keeps in localStorage; no sign-up, no e-mail.
 * Every round pays rating (the ARC Raiders rule): depth reached, extraction, safe-pocket value.
 */
export interface Account {
  token: string;
  name: string;
  depth: number;
  matches: number;
  extractions: number;
}

export interface RoundRow {
  token: string;
  name: string;
  deepest: number; // floors below the roof reached (0 = never left the roof)
  extracted: boolean;
  safeValue: number;
  bagValue: number;
  kills: number;
}

export function ratingFor(row: Omit<RoundRow, "token" | "name">): number {
  return row.deepest + (row.extracted ? 8 : 0) + Math.floor(row.safeValue / 50) + Math.floor(row.bagValue / 100) + row.kills;
}

export class Store {
  private db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS accounts (
        token TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        depth INTEGER NOT NULL DEFAULT 0,
        matches INTEGER NOT NULL DEFAULT 0,
        extractions INTEGER NOT NULL DEFAULT 0,
        created INTEGER NOT NULL,
        seen INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rounds (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seed TEXT NOT NULL,
        at INTEGER NOT NULL,
        token TEXT NOT NULL,
        deepest INTEGER NOT NULL,
        extracted INTEGER NOT NULL,
        safe_value INTEGER NOT NULL,
        bag_value INTEGER NOT NULL,
        kills INTEGER NOT NULL,
        rating INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS rounds_token ON rounds(token, at);
    `);
    // Added after the first accounts existed: the season an account was last reset in.
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL,
        token TEXT,
        name TEXT NOT NULL,
        data TEXT
      );
      CREATE INDEX IF NOT EXISTS events_at ON events(at, name);
      CREATE TABLE IF NOT EXISTS contracts (
        token TEXT NOT NULL,
        day INTEGER NOT NULL,
        contract TEXT NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (token, day, contract)
      );
    `);
    const cols = this.db.prepare(`PRAGMA table_info(accounts)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === "season")) this.db.exec(`ALTER TABLE accounts ADD COLUMN season INTEGER NOT NULL DEFAULT 0`);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tower (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        seed TEXT NOT NULL,
        gone TEXT NOT NULL,
        rounds INTEGER NOT NULL DEFAULT 0,
        risen INTEGER NOT NULL
      );
    `);
  }

  /** Upsert on join; returns the account as it stands before this round. */
  touch(token: string, name: string, now = Date.now()): Account {
    this.db
      .prepare(
        `INSERT INTO accounts (token, name, created, seen, season) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(token) DO UPDATE SET name = excluded.name, seen = excluded.seen`,
      )
      .run(token, name, now, now, Store.season(now));
    // Seasonal soft reset: the first time an account is seen in a new 8-week season, half of its
    // Depth Rating carries over (League-style), so the top never becomes an aristocracy.
    const season = Store.season(now);
    const row = this.db.prepare(`SELECT season FROM accounts WHERE token = ?`).get(token) as { season: number } | undefined;
    if (row && row.season < season) {
      this.db.prepare(`UPDATE accounts SET depth = depth / 2, season = ? WHERE token = ?`).run(season, token);
    }
    return this.get(token)!;
  }

  /** Season index: 8-week blocks from Monday 2026-10-05 UTC. */
  static season(now: number): number {
    const epoch = Date.UTC(2026, 9, 5);
    return Math.max(0, Math.floor((now - epoch) / (56 * 86_400_000)));
  }

  get(token: string): Account | undefined {
    const row = this.db.prepare(`SELECT token, name, depth, matches, extractions FROM accounts WHERE token = ?`).get(token) as Account | undefined;
    return row;
  }

  /** Record a finished round for every human with a token; returns the rating each earned. */
  record(seed: string, rows: readonly RoundRow[]): Map<string, { earned: number; depth: number }> {
    const out = new Map<string, { earned: number; depth: number }>();
    const insert = this.db.prepare(
      `INSERT INTO rounds (seed, at, token, deepest, extracted, safe_value, bag_value, kills, rating) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const bump = this.db.prepare(`UPDATE accounts SET depth = depth + ?, matches = matches + 1, extractions = extractions + ? WHERE token = ?`);
    const now = Date.now();
    this.db.exec("BEGIN");
    try {
      for (const r of rows) {
        const earned = ratingFor(r);
        insert.run(seed, now, r.token, r.deepest, r.extracted ? 1 : 0, r.safeValue, r.bagValue, r.kills, earned);
        bump.run(earned, r.extracted ? 1 : 0, r.token);
        const acc = this.get(r.token);
        out.set(r.token, { earned, depth: acc?.depth ?? earned });
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    return out;
  }

  // ---- Tower Lifetime ------------------------------------------------------------------------
  // One tower persists across rooms until it is a skeleton (60% of real segments gone) or the
  // weekly force-rise (Monday 00:00 UTC), then a new seed rises. Rust's wipe cadence, scaled down.

  /** The standing tower: its seed and the segments earlier rounds already took. */
  currentTower(now = Date.now()): { seed: string; gone: number[]; rounds: number } {
    const row = this.db.prepare(`SELECT seed, gone, rounds, risen FROM tower WHERE id = 1`).get() as { seed: string; gone: string; rounds: number; risen: number } | undefined;
    if (row && row.risen >= Store.weekStart(now)) return { seed: row.seed, gone: JSON.parse(row.gone) as number[], rounds: row.rounds };
    return this.rise(now);
  }

  /** Record what a finished round took; returns the tower that stands for the next room. */
  recordTower(seed: string, gone: readonly number[], realSegments: number, now = Date.now()): { seed: string; gone: number[]; rose: boolean } {
    const current = this.currentTower(now);
    if (current.seed !== seed) return { seed: current.seed, gone: current.gone, rose: false }; // a seeded test room, not the lifetime tower
    const union = [...new Set([...current.gone, ...gone])].sort((a, b) => a - b);
    if (union.length >= Math.ceil(realSegments * 0.6)) {
      const next = this.rise(now);
      return { seed: next.seed, gone: next.gone, rose: true };
    }
    this.db.prepare(`UPDATE tower SET gone = ?, rounds = rounds + 1 WHERE id = 1`).run(JSON.stringify(union));
    return { seed, gone: union, rose: false };
  }

  private rise(now: number): { seed: string; gone: number[]; rounds: number } {
    const seed = `tower-${now.toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    this.db
      .prepare(`INSERT INTO tower (id, seed, gone, rounds, risen) VALUES (1, ?, '[]', 0, ?) ON CONFLICT(id) DO UPDATE SET seed = excluded.seed, gone = '[]', rounds = 0, risen = excluded.risen`)
      .run(seed, now);
    return { seed, gone: [], rounds: 0 };
  }

  /** Monday 00:00 UTC of the week containing `now`. */
  static weekStart(now: number): number {
    const d = new Date(now);
    const day = (d.getUTCDay() + 6) % 7; // Monday = 0
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
  }

  /** Deepest this week: the best single descent per account since Monday. Resets by itself. */
  weekly(limit = 5, now = Date.now()): { name: string; deepest: number; rating: number }[] {
    return this.db
      .prepare(
        `SELECT a.name AS name, MAX(r.deepest) AS deepest, SUM(r.rating) AS rating
         FROM rounds r JOIN accounts a ON a.token = r.token
         WHERE r.at >= ? GROUP BY r.token ORDER BY deepest DESC, rating DESC LIMIT ?`,
      )
      .all(Store.weekStart(now), limit) as unknown as { name: string; deepest: number; rating: number }[];
  }

  // ---- Retention instrumentation --------------------------------------------------------------
  // Self-hosted and anonymous: an event is a name, a time and the account token (never an IP,
  // never a name). Enough for the first-session funnel and D1 return, nothing to hand a third party.

  event(name: string, token: string | undefined, data?: Record<string, unknown>, now = Date.now()): void {
    this.db.prepare(`INSERT INTO events (at, token, name, data) VALUES (?, ?, ?, ?)`).run(now, token ?? null, name, data ? JSON.stringify(data) : null);
  }

  /** First-session funnel over the last `days`: accounts that reached each step on their first drop. */
  funnel(days = 7, now = Date.now()): Record<string, number> {
    const since = now - days * 86_400_000;
    const steps = ["join", "loot", "bid", "board", "extract", "results"];
    const out: Record<string, number> = {};
    for (const s of steps) {
      const row = this.db
        .prepare(`SELECT COUNT(DISTINCT token) AS n FROM events WHERE at >= ? AND name = ? AND token IS NOT NULL AND json_extract(data, '$.first') = 1`)
        .get(since, s) as { n: number };
      out[s] = row.n;
    }
    return out;
  }

  /** D1 return: of accounts whose first round was on day D (within `days`), the share with a round on D+1. */
  retentionD1(days = 7, now = Date.now()): { cohort: number; returned: number; rate: number } {
    const since = now - days * 86_400_000;
    const rows = this.db
      .prepare(
        `SELECT token, MIN(at) AS first FROM rounds GROUP BY token HAVING first >= ? AND first < ?`,
      )
      .all(since, now - 86_400_000) as { token: string; first: number }[];
    let returned = 0;
    const next = this.db.prepare(`SELECT 1 FROM rounds WHERE token = ? AND at >= ? AND at < ? LIMIT 1`);
    for (const r of rows) {
      const day = Math.floor(r.first / 86_400_000) * 86_400_000;
      if (next.get(r.token, day + 86_400_000, day + 2 * 86_400_000)) returned++;
    }
    return { cohort: rows.length, returned, rate: rows.length ? returned / rows.length : 0 };
  }

  // ---- Daily contracts ------------------------------------------------------------------------
  // Three per account per UTC day, one from each bucket, no streaks, no penalty, +5 Depth Rating
  // each, judged only on a finished round. The results line names the one still open.

  static readonly CONTRACTS: Record<string, { id: string; text: string; bucket: "depth" | "loot" | "people" }> = {
    deep3: { id: "deep3", text: "Reach three floors below the roof", bucket: "depth" },
    deep5: { id: "deep5", text: "Reach five floors below the roof", bucket: "depth" },
    vault: { id: "vault", text: "Open a vault crate", bucket: "loot" },
    safe: { id: "safe", text: "Bring home a safe pocket worth 70+", bucket: "loot" },
    bag150: { id: "bag150", text: "Carry a bag worth 150 at the results", bucket: "loot" },
    extract: { id: "extract", text: "Extract in a pod", bucket: "people" },
    kill: { id: "kill", text: "Shear someone yourself", bucket: "people" },
    stake: { id: "stake", text: "Stake Wrath on a winner as a Shear", bucket: "people" },
  };

  static dayOf(now: number): number {
    return Math.floor(now / 86_400_000);
  }

  /** Today's three for this token, drawn deterministically from (token, day) so they are stable. */
  contracts(token: string, now = Date.now()): { id: string; text: string; done: boolean }[] {
    const day = Store.dayOf(now);
    let seed = 0;
    for (const ch of `${token}:${day}`) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const pick = (bucket: string) => {
      const pool = Object.values(Store.CONTRACTS).filter((c) => c.bucket === bucket);
      seed = (seed * 1103515245 + 12345) >>> 0;
      return pool[seed % pool.length]!;
    };
    const chosen = [pick("depth"), pick("loot"), pick("people")];
    const done = new Set(
      (this.db.prepare(`SELECT contract FROM contracts WHERE token = ? AND day = ?`).all(token, day) as { contract: string }[]).map((r) => r.contract),
    );
    return chosen.map((c) => ({ id: c.id, text: c.text, done: done.has(c.id) }));
  }

  /** Judge a finished round against today's open contracts; returns the ids completed and the rating paid. */
  judge(token: string, round: { deepest: number; extracted: boolean; safeValue: number; bagValue: number; kills: number; staked: boolean; vault: boolean }, now = Date.now()): { done: string[]; earned: number } {
    const day = Store.dayOf(now);
    const met: Record<string, boolean> = {
      deep3: round.deepest >= 3,
      deep5: round.deepest >= 5,
      vault: round.vault,
      safe: round.safeValue >= 70,
      bag150: round.bagValue >= 150,
      extract: round.extracted,
      kill: round.kills >= 1,
      stake: round.staked,
    };
    const done: string[] = [];
    for (const c of this.contracts(token, now)) {
      if (c.done || !met[c.id]) continue;
      this.db.prepare(`INSERT OR IGNORE INTO contracts (token, day, contract, at) VALUES (?, ?, ?, ?)`).run(token, day, c.id, now);
      done.push(c.id);
    }
    if (done.length > 0) this.db.prepare(`UPDATE accounts SET depth = depth + ? WHERE token = ?`).run(done.length * 5, token);
    return { done, earned: done.length * 5 };
  }

  /** Top accounts by Depth Rating, for the lobby board. */
  leaderboard(limit = 10): Account[] {
    return this.db.prepare(`SELECT token, name, depth, matches, extractions FROM accounts ORDER BY depth DESC, extractions DESC LIMIT ?`).all(limit) as unknown as Account[];
  }

  close(): void {
    this.db.close();
  }
}

let shared: Store | undefined;

/** One store per process; path from SHEARLINE_DB, default data/shearline.sqlite. */
export function getStore(): Store {
  shared ??= new Store(process.env.SHEARLINE_DB ?? "data/shearline.sqlite");
  return shared;
}
