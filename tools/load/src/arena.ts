/**
 * SKYHOOK smoke test: N headless clients join one arena, move and fire, and the run reports
 * kills, hot-roof scoring, the leader and overruns. Bots fill the rest of the lobby.
 *
 *   npx tsx tools/load/src/arena.ts --players 2 --seconds 90 --url ws://127.0.0.1:2567
 */
import { Client, type Room } from "@colyseus/sdk";
import { TICK_RATE, ROUND_SECONDS } from "@shearline/shared";

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i]!.replace(/^--/, ""), process.argv[i + 1] ?? "");
const players = Number(args.get("players") ?? 2);
const url = args.get("url") ?? "ws://127.0.0.1:2567";
const seconds = Number(args.get("seconds") ?? ROUND_SECONDS + 20);
const seed = args.get("seed") ?? `arena-${Date.now()}`;

interface Summary {
  seed: string;
  kills: number;
  pvp: number;
  hotChanges: number;
  shots: number;
  hits: number;
  results?: { board: { name: string; score: number; kills: number; deaths: number; bot: boolean }[]; t: number };
}

async function main(): Promise<void> {
  const client = new Client(url);
  const joined: Room[] = [];
  const summary: Summary = { seed, kills: 0, pvp: 0, hotChanges: 0, shots: 0, hits: 0 };
  for (let i = 0; i < players; i++) {
    const room = await client.joinOrCreate("arena", { name: `Smoke ${i}`, seed });
    joined.push(room);
    if (i === 0) {
      room.onMessage("kill", (m: { by: string }) => {
        summary.kills++;
        if (m.by !== "street") summary.pvp++;
      });
      room.onMessage("hot", () => summary.hotChanges++);
      room.onMessage("shot", () => summary.shots++);
      room.onMessage("results", (msg: NonNullable<Summary["results"]>) => {
        summary.results = msg;
      });
    }
    room.onMessage("hit", () => summary.hits++);
    room.onMessage("*", () => {});
  }
  const inputs = joined.map((room) => room.input({ mode: "reliable" }));
  const start = Date.now();
  let step = 0;
  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      const t = (Date.now() - start) / 1000;
      step++;
      inputs.forEach((input, i) => {
        const d = input.data as { moveX: number; moveZ: number; jump: boolean; yaw: number; pitch: number; fire: boolean; saw: boolean; line: boolean };
        // Walk in a slow circle, jump now and then, fire in bursts, and try the grapple every
        // few seconds: enough to exercise movement, walls, the rope and hitscan.
        d.moveX = Math.sin(t * 0.5 + i);
        d.moveZ = step % 120 < 80 ? 1 : 0;
        d.jump = step % 150 === i * 7;
        d.yaw = (t * 0.4 + i * 2) % (Math.PI * 2);
        d.pitch = step % 300 < 60 ? 0.35 : 0;
        d.fire = step % 20 < 6;
        d.saw = false;
        d.line = step % 300 < 90;
        input.send();
      });
      if (summary.results || t > seconds) {
        clearInterval(timer);
        resolve();
      }
    }, 1000 / TICK_RATE);
  });
  const state = joined[0]!.state as { t: number; hot: number; leader: string; players: Map<string, { name: string; score: number; kills: number; deaths: number; alive: boolean; y: number; roof: number }> };
  const board = [...state.players.values()].map((p) => ({ name: p.name, score: p.score, kills: p.kills, deaths: p.deaths, alive: p.alive, roof: p.roof })).sort((a, b) => b.score - a.score);
  console.info(JSON.stringify({ ...summary, t: Math.round(state.t), hot: state.hot, leader: state.leader, board: board.slice(0, 6) }));
  for (const room of joined) await room.leave();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
