/**
 * Backfill check: one client starts a tower, a second arrives 15 s into the match and must take a
 * bot's seat in the same room (the room stays open for the first minute).
 *
 *   npx tsx tools/load/src/backfill.ts [ws://127.0.0.1:2567]
 */
import { Client } from "@colyseus/sdk";

const url = process.argv[2] ?? "ws://127.0.0.1:2567";
const seed = `backfill-${Date.now()}`;
const client = new Client(url);
const a = await client.joinOrCreate("match", { name: "Early", seed });
a.onMessage("*", () => {});
await new Promise((r) => setTimeout(r, 15_000));
const state = () => a.state as { phase: number; t: number; players: Map<string, { name: string; bot: boolean }> };
console.info(JSON.stringify({ early: { room: a.roomId, phase: state().phase, t: Number(state().t.toFixed(1)), players: state().players.size } }));
let late;
try {
  late = await client.joinOrCreate("match", { name: "Late", seed });
  late.onMessage("*", () => {});
} catch (err) {
  console.info(JSON.stringify({ late: "rejected", reason: String(err) }));
  await a.leave();
  process.exit(1);
}
await new Promise((r) => setTimeout(r, 2000));
const sameRoom = late.roomId === a.roomId;
const humans = [...state().players.values()].filter((p) => !p.bot).map((p) => p.name);
console.info(JSON.stringify({ late: { room: late.roomId, sameRoom, players: state().players.size, humans } }));
await late.leave();
await a.leave();
process.exit(sameRoom && humans.includes("Late") && state().players.size === 12 ? 0 : 1);
