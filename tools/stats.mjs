// Retention report from the local store: first-session funnel and D1 return, last 7 days.
// Usage: node tools/stats.mjs [path-to-sqlite]   (read-only; nothing leaves the machine)
import { DatabaseSync } from "node:sqlite";

const path = process.argv[2] ?? "data/shearline.sqlite";
const db = new DatabaseSync(path, { readOnly: true });
const now = Date.now();
const since = now - 7 * 86_400_000;
const steps = ["join", "loot", "bid", "board", "extract", "results"];
const funnel = {};
for (const s of steps) {
  funnel[s] = db.prepare(`SELECT COUNT(DISTINCT token) AS n FROM events WHERE at >= ? AND name = ? AND token IS NOT NULL AND json_extract(data, '$.first') = 1`).get(since, s).n;
}
const firsts = db.prepare(`SELECT token, MIN(at) AS first FROM rounds GROUP BY token HAVING first >= ? AND first < ?`).all(since, now - 86_400_000);
const next = db.prepare(`SELECT 1 FROM rounds WHERE token = ? AND at >= ? AND at < ? LIMIT 1`);
let returned = 0;
for (const r of firsts) {
  const day = Math.floor(r.first / 86_400_000) * 86_400_000;
  if (next.get(r.token, day + 86_400_000, day + 2 * 86_400_000)) returned++;
}
const accounts = db.prepare(`SELECT COUNT(*) AS n FROM accounts`).get().n;
const rounds = db.prepare(`SELECT COUNT(*) AS n FROM rounds WHERE at >= ?`).get(since).n;
console.log(JSON.stringify({ accounts, roundsLast7d: rounds, firstSessionFunnel: funnel, d1: { cohort: firsts.length, returned, rate: firsts.length ? Number((returned / firsts.length).toFixed(3)) : null } }, null, 2));
