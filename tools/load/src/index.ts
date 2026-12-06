/**
 * Headless load test: N clients join one match, send inputs at the server tick rate, and
 * the run reports the results message (extractions, overruns, segments gone).
 *
 *   npm run load -- --players 12 --rooms 1 --url ws://127.0.0.1:2567
 */
import { Client, type Room } from "@colyseus/sdk";
import { TICK_RATE, MATCH_SECONDS } from "@shearline/shared";

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i]!.replace(/^--/, ""), process.argv[i + 1] ?? "");
const players = Number(args.get("players") ?? 12);
const rooms = Number(args.get("rooms") ?? 1);
const url = args.get("url") ?? "ws://127.0.0.1:2567";
const seconds = Number(args.get("seconds") ?? MATCH_SECONDS + 20);

interface Summary {
  room: string;
  results?: unknown;
  overruns?: number;
  gone?: number;
  kills: number;
}

async function runRoom(index: number): Promise<Summary> {
  const client = new Client(url);
  const seed = `load-${index}-${Date.now()}`;
  const joined: Room[] = [];
  const summary: Summary = { room: seed, kills: 0 };
  for (let i = 0; i < players; i++) {
    const room = await client.joinOrCreate("match", { name: `Load ${index}-${i}`, seed });
    joined.push(room);
    room.onMessage("kill", () => summary.kills++);
    room.onMessage("results", (msg: { overruns: number; gone: number[]; results: unknown }) => {
      summary.results = msg.results;
      summary.overruns = msg.overruns;
      summary.gone = msg.gone.length;
    });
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
        const d = input.data as { moveX: number; moveZ: number; jump: boolean; yaw: number; pitch: number; fire: boolean; saw: boolean };
        // Walk and spin for ten seconds (exercises prediction and hits), then hold the roof so
        // the clients survive to the auction and launch.
        const active = t < 10;
        d.moveX = 0;
        d.moveZ = active && step % 90 < 60 ? 1 : 0;
        d.jump = active && step % 200 === i;
        d.yaw = active ? (t * 0.3 + i) % (Math.PI * 2) : i;
        d.pitch = 0;
        d.fire = active && step % 15 === 0;
        d.saw = active && i === 0 && step % 40 === 0; // one cutter: four sawing the roof brought it down by 300 s
        input.send();
      });
      if (summary.results || t > seconds) {
        clearInterval(timer);
        resolve();
      }
    }, 1000 / TICK_RATE);
  });
  for (const room of joined) await room.leave();
  return summary;
}

interface ResultRow {
  name: string;
  extracted: boolean;
  seat: number;
  alive: boolean;
  floor: number;
  carried: number;
  safeValue: number;
  kills: number;
  wrath: number;
}

const summaries = await Promise.all(Array.from({ length: rooms }, (_, i) => runRoom(i)));
for (const s of summaries) {
  const rows = Array.isArray(s.results) ? (s.results as ResultRow[]) : [];
  const extracted = rows.filter((r) => r.extracted).length;
  console.info(JSON.stringify({ room: s.room, finished: !!s.results, overruns: s.overruns, segmentsGone: s.gone, kills: s.kills, extracted }));
  for (const r of rows) {
    console.info(`  ${r.extracted ? "✔" : "✘"} ${r.name.padEnd(14)} seat=${r.seat} alive=${r.alive} floor=${r.floor + 1} bag=${r.carried} safe=${r.safeValue} kills=${r.kills} wrath=${r.wrath}`);
  }
}
process.exit(summaries.every((s) => s.results) ? 0 : 1);
