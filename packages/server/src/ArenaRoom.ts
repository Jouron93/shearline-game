import { Room, type Client } from "colyseus";
import {
  generateArena,
  stepArenaBody,
  createArenaBody,
  rayRoof,
  rayCapsule,
  damageFor,
  WEAPONS,
  Rng,
  hashSeed,
  EYE_HEIGHT,
  ROUND_SECONDS,
  HOT_ROOF_SECONDS,
  HOT_WARNING_SECONDS,
  HOT_MIN_DISTANCE,
  SHIELD_MAX,
  HEALTH_MAX,
  SHIELD_DELAY,
  SHIELD_RATE,
  RESPAWN_SECONDS,
  SPAWN_PROTECT_SECONDS,
  WIN_SCORE,
  KILL_POINTS,
  HOT_KILL_POINTS,
  OVERSHIELD_STREAK,
  GRAPPLE_RANGE,
  type Arena,
  type Body,
  type Roof,
} from "@shearline/shared";
import { ArenaState, ArenaPlayer, MoveInput, type MoveInputT } from "./schema.js";
import { grappleTarget, moveDirection, roofAt, solidProps, type Roof as RoofT } from "@shearline/shared";

/**
 * SKYHOOK: hook, hold, hunt. A first-person rooftop arena (docs/SKYHOOK.md). The server owns
 * the simulation at 30 Hz; clients predict with the same `stepArenaBody`; hitscan rewinds to
 * what the shooter saw. Bots fill the lobby and hunt the Hot Roof.
 */
const MAX_PLAYERS = 12;
const LOBBY_SECONDS = 20;
const LOBBY_MIN = 4;
const RESULTS_SECONDS = 15;
const BOT_AIM_ERROR = 0.03;
const BOT_NOTICE = 32;
const BOT_FIRE_COOLDOWN = 0.32;

interface Brain {
  rng: Rng;
  target: number;
  nextThink: number;
  strafe: number;
  lineUntil: number;
  burstUntil: number;
  pauseUntil: number;
}

interface Sim {
  body: Body;
  brain?: Brain;
  nextFire: number;
  lastHit: number;
  respawnAt: number;
  protectedUntil: number;
  yaw: number;
  pitch: number;
  /** Fall trace: last roof stood on and when, last anchor, whether the rope was held at death. */
  trace: { roof: number; left: number; anchorY: number; anchorRoofH: number; attachedAt: number; goal: number; mode: string };
  /** Bots only: the last four seconds of body state, one line per tick, dumped on a street death. */
  history: string[];
}

const PHASE = { lobby: 0, play: 1, results: 2 } as const;
type RoomShape = { state: InstanceType<typeof ArenaState>; input: InstanceType<typeof MoveInput> };

export class ArenaRoom extends Room<RoomShape> {
  override maxClients = MAX_PLAYERS;
  override state = new ArenaState();
  private readonly moves = this.defineInput(MoveInput, { bufferMaxSize: 64, idle: ({ latest }) => latest ?? true });
  rewind = this.allowRewindState({ maxRewindMs: 500 });

  arena!: Arena;
  rng!: Rng;
  sims = new Map<string, Sim>();
  lobbyUntil = 0;
  resultsUntil = 0;
  lastSecond = -1;
  lastLog = -1;
  botHits = 0;
  overruns = 0;

  override onCreate(options: { seed?: string }) {
    const seed = typeof options.seed === "string" && options.seed ? options.seed.slice(0, 40) : `sky-${Date.now().toString(36)}`;
    this.state.seed = seed;
    this.arena = generateArena(seed);
    this.rng = new Rng(hashSeed(seed) ^ 0x5bd1e995);
    this.state.phase = PHASE.lobby;
    // Schema numbers start undefined until assigned; an unassigned t makes every sum NaN.
    this.state.t = 0;
    this.state.hotUntil = 0;
    this.state.leader = "";
    this.state.holder = "";
    this.state.hot = 255;
    this.state.nextHot = -1;
    this.rewind.attachAll(this.state.players, { fields: ["x", "y", "z"] });
    this.setFixedTimestep((ctx) => {
      const started = performance.now();
      this.step(ctx.dt);
      if (performance.now() - started > 1000 / 30) this.overruns++;
    }, 30);
    this.onMessage("ping", (client, t: number) => client.send("pong", t));
    console.info(`[arena] ${this.roomId} seed=${seed} roofs=${this.arena.roofs.length}`);
  }

  override onJoin(client: Client, options: { name?: string }) {
    const name = String(options.name ?? "").replace(/[^\p{L}\p{N} _'.-]/gu, "").trim().slice(0, 16) || `Raider ${this.state.players.size + 1}`;
    this.spawn(client.sessionId, name, false);
    if (this.state.phase === PHASE.lobby) {
      if (this.lobbyUntil === 0) this.lobbyUntil = this.state.t + LOBBY_SECONDS;
    } else {
      // Mid-round joins take over the bot with the lowest score, where it stands.
      let victim: string | null = null;
      let least = Infinity;
      for (const [pid, q] of this.state.players) {
        if (q.bot && q.score < least) {
          least = q.score;
          victim = pid;
        }
      }
      if (victim) {
        const vs = this.sims.get(victim)!;
        const s = this.sims.get(client.sessionId)!;
        s.body = vs.body;
        this.state.players.delete(victim);
        this.sims.delete(victim);
        this.sync(client.sessionId);
      }
    }
  }

  override onDrop(client: Client) {
    this.allowReconnection(client, 30).catch(() => undefined);
  }

  override onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
    this.sims.delete(client.sessionId);
  }

  private spawn(id: string, name: string, bot: boolean) {
    const roof = this.spawnRoof(id);
    const sp = this.spawnPoint(roof);
    const body = createArenaBody(sp.x, roof.h, sp.z);
    const p = new ArenaPlayer({ id, name, bot, x: body.x, y: body.y, z: body.z, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, grounded: true, anchored: false, anchorX: 0, anchorY: 0, anchorZ: 0, lineCooldown: 0, hp: HEALTH_MAX, shield: SHIELD_MAX, alive: true, score: 0, kills: 0, deaths: 0, streak: 0, respawnIn: 0, shielded: true, roof: roof.id });
    this.state.players.set(id, p);
    const sim: Sim = { body, nextFire: 0, lastHit: -10, respawnAt: 0, protectedUntil: this.state.t + SPAWN_PROTECT_SECONDS, yaw: this.rng.range(0, Math.PI * 2), pitch: 0, trace: { roof: roof.id, left: 0, anchorY: 0, anchorRoofH: 0, attachedAt: -1, goal: -1, mode: "" }, history: [] };
    if (bot) sim.brain = { rng: new Rng(hashSeed(id)), target: roof.id, nextThink: 0, strafe: 0, lineUntil: 0, burstUntil: 0, pauseUntil: 0 };
    this.sims.set(id, sim);
  }

  /** A point on the roof with the most room around it: twelve samples, the one farthest from every solid prop. */
  private spawnPoint(roof: RoofT): { x: number; z: number } {
    const solids = solidProps(this.arena, roof.id);
    let best = { x: roof.x, z: roof.z };
    let bestClear = -Infinity;
    for (let i = 0; i < 12; i++) {
      const x = roof.x + this.rng.range(-roof.hw * 0.6, roof.hw * 0.6);
      const z = roof.z + this.rng.range(-roof.hd * 0.6, roof.hd * 0.6);
      let clear = Infinity;
      for (const p of solids) clear = Math.min(clear, Math.max(Math.abs(p.x - x) - p.hw, Math.abs(p.z - z) - p.hd));
      if (clear > bestClear) {
        bestClear = clear;
        best = { x, z };
      }
    }
    return best;
  }

  /** The roof farthest from the nearest living enemy, never the hot roof. */
  private spawnRoof(forId: string): Roof {
    let best: Roof = this.arena.roofs[0]!;
    let bestD = -1;
    for (const r of this.arena.roofs) {
      if (r.id === this.state.hot) continue;
      let nearest = Infinity;
      for (const [pid, q] of this.state.players) {
        if (pid === forId || !q.alive) continue;
        nearest = Math.min(nearest, Math.hypot(q.x - r.x, q.y - r.h, q.z - r.z));
      }
      const d = nearest === Infinity ? this.rng.range(0, 1) : nearest;
      if (d > bestD) {
        bestD = d;
        best = r;
      }
    }
    return best;
  }

  private fillBots() {
    let n = 1;
    const names = ["Vex", "Juno", "Kade", "Mira", "Oren", "Tali", "Rook", "Sable", "Ivo", "Nyx", "Bram", "Lio"];
    while (this.state.players.size < MAX_PLAYERS) {
      this.spawn(`bot-${n}-${this.rng.int(1e6)}`, `${names[n % 12]!} ${n}`, true);
      n++;
    }
  }

  private pickHot() {
    const prev = this.arena.roofs[this.state.hot];
    const candidates = this.arena.roofs.filter((r) => r.id !== this.state.hot && (!prev || Math.hypot(r.x - prev.x, r.z - prev.z) >= HOT_MIN_DISTANCE));
    const next = candidates[this.rng.int(candidates.length)] ?? this.arena.roofs[0]!;
    this.state.hot = next.id;
    this.state.hotUntil = this.state.t + HOT_ROOF_SECONDS;
    this.state.nextHot = -1;
    this.state.holder = "";
    this.broadcast("hot", { roof: next.id, until: this.state.hotUntil });
  }

  private announceNext() {
    const prev = this.arena.roofs[this.state.hot];
    const candidates = this.arena.roofs.filter((r) => r.id !== this.state.hot && (!prev || Math.hypot(r.x - prev.x, r.z - prev.z) >= HOT_MIN_DISTANCE));
    const next = candidates[this.rng.int(candidates.length)] ?? this.arena.roofs[0]!;
    this.state.nextHot = next.id;
  }

  private step(dt: number) {
    const t = (this.state.t += dt);
    if (Math.floor(t) % 10 === 0 && Math.floor(t) !== this.lastLog) {
      this.lastLog = Math.floor(t);
      console.info(`[arena] ${this.roomId} t=${t.toFixed(1)} phase=${this.state.phase} players=${this.state.players.size} hot=${this.state.hot} botHits=${this.botHits}`);
    }
    if (this.state.phase === PHASE.lobby) {
      const humans = [...this.state.players.values()].filter((q) => !q.bot).length;
      if (humans > 0 && (t >= this.lobbyUntil || this.state.players.size >= LOBBY_MIN + 8)) {
        this.fillBots();
        this.state.phase = PHASE.play;
        this.state.t = 0;
        this.lastSecond = -1;
        this.pickHot();
        this.broadcast("start", { seed: this.state.seed });
        console.info(`[arena] ${this.roomId} start players=${this.state.players.size}`);
      }
      // Lobby bodies still move so the first seconds are not a frozen screen.
    }
    if (this.state.phase === PHASE.results) {
      if (t >= this.resultsUntil) this.reset();
      return;
    }
    const play = this.state.phase === PHASE.play;

    // Hot roof schedule.
    if (play) {
      if (this.state.nextHot < 0 && t >= this.state.hotUntil - HOT_WARNING_SECONDS) this.announceNext();
      if (t >= this.state.hotUntil) {
        const chosen = this.state.nextHot >= 0 ? this.arena.roofs[this.state.nextHot]! : null;
        if (chosen) {
          this.state.hot = chosen.id;
          this.state.hotUntil = t + HOT_ROOF_SECONDS;
          this.state.nextHot = -1;
          this.state.holder = "";
          this.broadcast("hot", { roof: chosen.id, until: this.state.hotUntil });
        } else this.pickHot();
      }
    }

    for (const [pid, sim] of this.sims) {
      const p = this.state.players.get(pid);
      if (!p) continue;
      if (!p.alive) {
        p.respawnIn = Math.max(0, sim.respawnAt - t);
        if (t >= sim.respawnAt) this.respawn(pid);
        continue;
      }
      let cmd: MoveInputT | undefined;
      if (sim.brain) {
        cmd = this.think(pid, sim, sim.brain, t);
        // A bot on the rope rides it out whatever it is looking at; letting go mid-air is a fall.
        if (sim.body.anchored) cmd.line = true;
      }
      else {
        cmd = this.moves.get(pid).next() as MoveInputT | undefined;
        if (cmd && (!Number.isFinite(cmd.yaw) || !Number.isFinite(cmd.pitch) || !Number.isFinite(cmd.moveX) || !Number.isFinite(cmd.moveZ))) cmd = undefined;
        if (cmd) {
          cmd.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, cmd.pitch));
          cmd.moveX = Math.max(-1, Math.min(1, cmd.moveX));
          cmd.moveZ = Math.max(-1, Math.min(1, cmd.moveZ));
        }
      }
      if (!cmd) continue;
      sim.yaw = cmd.yaw;
      sim.pitch = cmd.pitch;
      const wasGrounded = sim.body.grounded;
      const r = stepArenaBody(this.arena, sim.body, { moveX: cmd.moveX, moveZ: cmd.moveZ, jump: cmd.jump, yaw: cmd.yaw, pitch: cmd.pitch, line: cmd.line }, dt);
      if (sim.body.grounded) sim.trace.roof = sim.body.floor;
      else if (wasGrounded) sim.trace.left = t;
      if (r.attached) {
        sim.trace.attachedAt = t;
        sim.trace.anchorY = sim.body.anchorY;
        sim.trace.anchorRoofH = roofAt(this.arena, sim.body.anchorX, sim.body.anchorZ, 0.5)?.h ?? -1;
      }
      if (sim.brain && process.env.ARENA_TRACE) {
        const b = sim.body;
        const over = roofAt(this.arena, b.x, b.z, 0);
        sim.history.push(`t=${t.toFixed(2)} ${sim.trace.mode}->${sim.trace.goal} p=(${b.x.toFixed(1)},${b.y.toFixed(1)},${b.z.toFixed(1)}) v=(${b.vx.toFixed(1)},${b.vy.toFixed(1)},${b.vz.toFixed(1)}) in=(${cmd.moveX.toFixed(1)},${cmd.moveZ.toFixed(1)}${cmd.jump ? ",J" : ""}${cmd.line ? ",L" : ""}) ${b.grounded ? "G" + b.floor : "air"} over=${over ? over.id + "h" + over.h : "-"}${b.anchored ? ` anch=(${b.anchorX.toFixed(1)},${b.anchorY.toFixed(1)},${b.anchorZ.toFixed(1)})` : ""} cd=${b.lineCooldown.toFixed(1)}${r.attached ? " ATTACH" : ""}`);
        if (sim.history.length > 240) sim.history.shift();
      }
      this.sync(pid);
      if (r.died) {
        if (sim.brain) {
          const tr = sim.trace;
          console.info(`[fall] ${p.name} t=${t.toFixed(1)} fromRoof=${tr.roof} left=${(t - tr.left).toFixed(1)}s ago mode=${tr.mode} goal=${tr.goal} attached=${tr.attachedAt >= 0 ? (t - tr.attachedAt).toFixed(1) + "s ago" : "never"} anchorY=${tr.anchorY.toFixed(1)} anchorRoofH=${tr.anchorRoofH} cooldown=${sim.body.lineCooldown.toFixed(1)} vy=${sim.body.vy.toFixed(1)}`);
          if (sim.history.length) {
            // Every fourth tick of the last four seconds, oldest first: enough to see the hook,
            // the landing and the step that left the roof.
            for (let i = sim.history.length % 4; i < sim.history.length; i += 4) console.info(`[fall:${p.name}] ${sim.history[i]}`);
            sim.history.length = 0;
          }
        }
        this.kill(pid, "street");
        continue;
      }
      // Shields come back five seconds after the last hit.
      if (p.shield < SHIELD_MAX && t - sim.lastHit >= SHIELD_DELAY) p.shield = Math.min(SHIELD_MAX, p.shield + SHIELD_RATE * dt);
      if (p.shielded && t >= sim.protectedUntil) p.shielded = false;
      if (play && cmd.fire && t >= sim.nextFire) {
        if (p.shielded) {
          p.shielded = false; // the first shot drops the spawn shield, for humans and bots alike
          sim.protectedUntil = t;
        }
        this.fire(pid, sim, cmd, t);
      }
    }

    // Scoring once a second: one living player alone on the hot roof earns a point.
    const second = Math.floor(t);
    if (play && second !== this.lastSecond) {
      this.lastSecond = second;
      const hot = this.arena.roofs[this.state.hot];
      if (hot) {
        const on = [...this.state.players.values()].filter((q) => q.alive && q.grounded && q.roof === hot.id && !q.shielded);
        this.state.holder = on.length === 1 ? on[0]!.id : "";
        if (on.length === 1) on[0]!.score += 1;
      }
      let leader = "";
      let top = -1;
      for (const q of this.state.players.values()) {
        if (q.score > top) {
          top = q.score;
          leader = q.name;
        }
      }
      this.state.leader = leader;
      if (top >= WIN_SCORE || t >= ROUND_SECONDS) this.finish();
    }
  }

  private sync(pid: string) {
    const p = this.state.players.get(pid);
    const sim = this.sims.get(pid);
    if (!p || !sim) return;
    const b = sim.body;
    p.x = b.x;
    p.y = b.y;
    p.z = b.z;
    p.yaw = sim.yaw;
    p.pitch = sim.pitch;
    p.vx = b.vx;
    p.vy = b.vy;
    p.vz = b.vz;
    if (p.grounded !== b.grounded) p.grounded = b.grounded;
    if (p.anchored !== b.anchored) p.anchored = b.anchored;
    if (Math.abs(p.lineCooldown - b.lineCooldown) > 0.02) p.lineCooldown = b.lineCooldown;
    if (b.anchored) {
      p.anchorX = b.anchorX;
      p.anchorY = b.anchorY;
      p.anchorZ = b.anchorZ;
    }
    const roof = b.grounded ? b.floor : 255;
    if (p.roof !== roof) p.roof = roof;
  }

  private fire(pid: string, sim: Sim, cmd: MoveInputT, t: number) {
    const weapon = WEAPONS.bolt;
    sim.nextFire = t + weapon.cooldown;
    const seen = this.rewind.lastSeenBy(pid);
    const cy = Math.cos(cmd.pitch);
    const ray = { ox: sim.body.x, oy: sim.body.y + EYE_HEIGHT, oz: sim.body.z, dx: -Math.sin(cmd.yaw) * cy, dy: Math.sin(cmd.pitch), dz: Math.cos(cmd.yaw) * cy };
    const wall = rayRoof(this.arena, ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, weapon.range);
    const limit = wall ? wall.distance : weapon.range;
    let best: { id: string; dist: number; head: boolean } | undefined;
    for (const [tid, target] of this.state.players) {
      if (tid === pid || !target.alive || target.shielded) continue;
      const hit = rayCapsule(ray, { x: seen.value(target, "x"), y: seen.value(target, "y"), z: seen.value(target, "z") }, limit);
      if (hit && (!best || hit.distance < best.dist)) best = { id: tid, dist: hit.distance, head: hit.head };
    }
    if (best) this.damage(best.id, damageFor(weapon, { distance: best.dist, head: best.head }), pid, best.head);
    const shooter = this.clients.getById(pid);
    this.broadcast("shot", { by: pid, x: ray.ox, y: ray.oy, z: ray.oz, dx: ray.dx, dy: ray.dy, dz: ray.dz, d: best ? best.dist : limit }, shooter ? { except: shooter } : {});
  }

  private damage(pid: string, amount: number, by: string, head: boolean) {
    const p = this.state.players.get(pid);
    const sim = this.sims.get(pid);
    if (!p || !sim || !p.alive) return;
    sim.lastHit = this.state.t;
    let left = amount;
    if (p.shield > 0) {
      const absorbed = Math.min(p.shield, left);
      p.shield -= absorbed;
      left -= absorbed;
      if (p.shield === 0) this.clients.getById(pid)?.send("shieldbreak", {});
    }
    p.hp -= left;
    this.clients.getById(by)?.send("hit", { victim: pid, amount, head, hp: Math.max(0, p.hp), shield: p.shield });
    const shooter = this.state.players.get(by);
    if (shooter) this.clients.getById(pid)?.send("hurt", { by, amount, x: shooter.x, z: shooter.z });
    if (this.sims.get(by)?.brain) this.botHits++;
    if (p.hp <= 0) this.kill(pid, by);
  }

  private kill(pid: string, by: string) {
    const p = this.state.players.get(pid);
    const sim = this.sims.get(pid);
    if (!p || !sim || !p.alive) return;
    p.alive = false;
    p.hp = 0;
    p.shield = 0;
    p.deaths += 1;
    p.streak = 0;
    sim.respawnAt = this.state.t + RESPAWN_SECONDS;
    p.respawnIn = RESPAWN_SECONDS;
    if (sim.body.anchored) sim.body.anchored = false;
    const killer = this.state.players.get(by);
    const hot = this.arena.roofs[this.state.hot];
    const onHot = !!hot && p.roof === hot.id;
    if (killer && by !== pid) {
      killer.kills += 1;
      killer.streak += 1;
      killer.score += onHot ? HOT_KILL_POINTS : KILL_POINTS;
      if (killer.streak === OVERSHIELD_STREAK) killer.shield = SHIELD_MAX * 2;
    }
    this.broadcast("kill", { victim: pid, by, hot: onHot, streak: killer?.streak ?? 0 });
    console.info(`[arena] kill ${p.name} by ${by} t=${this.state.t.toFixed(1)} y=${sim.body.y.toFixed(1)} respawnAt=${sim.respawnAt}`);
  }

  private respawn(pid: string) {
    const p = this.state.players.get(pid);
    const sim = this.sims.get(pid);
    if (!p || !sim) return;
    const roof = this.spawnRoof(pid);
    const sp = this.spawnPoint(roof);
    sim.body = createArenaBody(sp.x, roof.h, sp.z);
    sim.lastHit = -10;
    sim.protectedUntil = this.state.t + SPAWN_PROTECT_SECONDS;
    p.alive = true;
    p.hp = HEALTH_MAX;
    p.shield = SHIELD_MAX;
    p.shielded = true;
    p.respawnIn = 0;
    this.sync(pid);
    this.clients.getById(pid)?.send("respawn", { roof: roof.id });
  }

  private finish() {
    this.state.phase = PHASE.results;
    this.resultsUntil = this.state.t + RESULTS_SECONDS;
    const board = [...this.state.players.values()].map((q) => ({ id: q.id, name: q.name, score: q.score, kills: q.kills, deaths: q.deaths, bot: q.bot })).sort((a, b) => b.score - a.score);
    this.broadcast("results", { board, seed: this.state.seed, t: Math.round(this.state.t) });
    console.info(`[arena] ${this.roomId} results ${board.slice(0, 3).map((b) => `${b.name}:${b.score}`).join(" ")} overruns=${this.overruns}`);
  }

  private reset() {
    // Same lobby, a new skyline: bots leave, humans stay, scores reset.
    for (const [pid, q] of [...this.state.players]) {
      if (!q.bot) continue;
      this.state.players.delete(pid);
      this.sims.delete(pid);
    }
    const seed = `sky-${Date.now().toString(36)}`;
    this.state.seed = seed;
    this.arena = generateArena(seed);
    this.state.t = 0;
    this.state.phase = PHASE.lobby;
    this.state.hot = 255;
    this.state.nextHot = -1;
    this.state.hotUntil = 0;
    this.state.holder = "";
    this.state.leader = "";
    this.lastSecond = -1;
    this.lobbyUntil = LOBBY_SECONDS * 0.5;
    for (const [pid, q] of this.state.players) {
      const roof = this.spawnRoof(pid);
      const sim = this.sims.get(pid)!;
      sim.body = createArenaBody(roof.x, roof.h, roof.z);
      q.score = 0;
      q.kills = 0;
      q.deaths = 0;
      q.streak = 0;
      q.alive = true;
      q.hp = HEALTH_MAX;
      q.shield = SHIELD_MAX;
      this.sync(pid);
    }
    this.broadcast("arena", { seed });
  }

  /** A grounded bot never walks off its roof: cancel any move that leaves the footprint. */
  private guardEdge(b: Body, cmd: MoveInputT) {
    if (!b.grounded || (cmd.moveX === 0 && cmd.moveZ === 0)) return;
    // The sim's own direction function: a local copy had the strafe sign flipped, so a bot
    // strafing right was checked for a roof on its left and walked off the edge while shooting.
    const { x: wx, z: wz } = moveDirection(cmd.yaw, cmd.moveX, cmd.moveZ);
    const ahead = roofAt(this.arena, b.x + wx * 1.2, b.z + wz * 1.2, -0.3);
    if (!ahead || ahead.id !== b.floor) {
      cmd.moveX = 0;
      cmd.moveZ = 0;
    }
  }

  /** Bot brain: hunt the hot roof by grapple, fight whoever is in sight, strafe while shooting. */
  private think(pid: string, sim: Sim, brain: Brain, t: number): MoveInputT {
    const b = sim.body;
    const cmd = { moveX: 0, moveZ: 0, jump: false, yaw: sim.yaw, pitch: 0, fire: false, saw: false, line: false } as MoveInputT;
    if (t >= brain.nextThink) {
      brain.nextThink = t + 0.4 + brain.rng.range(0, 0.4);
      const hot = this.state.hot < 255 ? this.state.hot : brain.rng.int(this.arena.roofs.length);
      brain.target = brain.rng.next() < 0.7 ? hot : brain.rng.int(this.arena.roofs.length);
      brain.strafe = brain.rng.range(-1, 1);
    }
    // Nearest living enemy in sight.
    let enemy: { x: number; y: number; z: number; d: number } | null = null;
    for (const [oid, o] of this.state.players) {
      if (oid === pid || !o.alive || o.shielded) continue;
      const d = Math.hypot(o.x - b.x, o.y - b.y, o.z - b.z);
      if (d > BOT_NOTICE || (enemy && d >= enemy.d)) continue;
      const dir = { x: (o.x - b.x) / d, y: (o.y + 1.2 - (b.y + EYE_HEIGHT)) / d, z: (o.z - b.z) / d };
      const wall = rayRoof(this.arena, b.x, b.y + EYE_HEIGHT, b.z, dir.x, dir.y, dir.z, d);
      if (wall && wall.distance < d - 0.5) continue;
      enemy = { x: o.x, y: o.y, z: o.z, d };
    }
    const target = this.arena.roofs[brain.target]!;
    const onTarget = b.grounded && b.floor === target.id;
    sim.trace.goal = brain.target;
    if (enemy && t >= brain.pauseUntil) {
      sim.trace.mode = "fight";
      // Face the enemy with a little error, fire in bursts, strafe.
      const dx = enemy.x - b.x;
      const dz = enemy.z - b.z;
      const dy = enemy.y + 1.1 - (b.y + EYE_HEIGHT);
      const err = BOT_AIM_ERROR + enemy.d * 0.0025;
      cmd.yaw = Math.atan2(-dx, dz) + brain.rng.range(-err, err);
      cmd.pitch = Math.atan2(dy, Math.hypot(dx, dz)) + brain.rng.range(-err, err);
      if (t >= brain.burstUntil) {
        brain.burstUntil = t + 0.6;
        brain.pauseUntil = t + 0.6 + brain.rng.range(0.7, 1.6);
      }
      cmd.fire = t < brain.burstUntil && t >= sim.nextFire - BOT_FIRE_COOLDOWN;
      cmd.moveX = brain.strafe;
      const sameRoof = b.grounded && roofAt(this.arena, enemy.x, enemy.z, 0.5)?.id === b.floor;
      cmd.moveZ = sameRoof ? (enemy.d > 12 ? 0.6 : enemy.d < 6 ? -0.5 : 0) : 0;
      sim.yaw = cmd.yaw;
      this.guardEdge(b, cmd);
      return cmd;
    }
    if (onTarget) {
      sim.trace.mode = "hold";
      // Hold the roof: wander inside it.
      const gx = target.x + brain.strafe * target.hw * 0.6;
      const gz = target.z + Math.sin(t * 0.3 + brain.strafe) * target.hd * 0.6;
      const dx = gx - b.x;
      const dz = gz - b.z;
      if (Math.hypot(dx, dz) > 1) {
        cmd.yaw = Math.atan2(-dx, dz);
        cmd.moveZ = 1;
      }
      sim.yaw = cmd.yaw;
      this.guardEdge(b, cmd);
      return cmd;
    }
    // Travel: aim at the target roof's top (or the nearest roof that gets us closer within
    // range), hold the line until it bites, and keep holding while it pulls.
    sim.trace.mode = "travel";
    let goal = target;
    const dist = (r: Roof) => Math.hypot(r.x - b.x, r.h - b.y, r.z - b.z);
    if (dist(target) > GRAPPLE_RANGE * 0.9) {
      let bestD = Infinity;
      for (const r of this.arena.roofs) {
        if (r.id === b.floor || dist(r) > GRAPPLE_RANGE * 0.9) continue;
        const toTarget = Math.hypot(r.x - target.x, r.z - target.z);
        if (toTarget < bestD) {
          bestD = toTarget;
          goal = r;
        }
      }
    }
    const ax = goal.x + brain.rng.range(-goal.hw * 0.4, goal.hw * 0.4);
    const az = goal.z + brain.rng.range(-goal.hd * 0.4, goal.hd * 0.4);
    const dx = ax - b.x;
    const dz = az - b.z;
    const dy = goal.h - 0.3 - (b.y + EYE_HEIGHT);
    cmd.yaw = Math.atan2(-dx, dz);
    cmd.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    if (b.anchored) {
      // Ride the rope, steering toward the anchor.
      cmd.line = true;
      cmd.moveZ = 1;
    } else if (b.lineCooldown === 0 && dist(goal) <= GRAPPLE_RANGE) {
      // Never hook the roof under your own feet: a line aimed down at a lower building clips
      // the near parapet and the ride is a seven-metre hop along the same roof. Raise the aim
      // in steps until the hook bites somewhere else; with nothing else in reach, hold fire.
      for (const lift of [0, 0.1, 0.2, 0.32, 0.45]) {
        const pitch = cmd.pitch + lift;
        const aim = grappleTarget(this.arena, b, cmd.yaw, pitch);
        if (!aim) continue;
        if (b.grounded && roofAt(this.arena, aim.x, aim.z, 0)?.id === b.floor) continue;
        cmd.pitch = pitch;
        cmd.line = true;
        cmd.jump = b.grounded && brain.rng.next() < 0.3;
        break;
      }
    } else if (b.grounded) {
      // Rope on cooldown: hold position on this roof (a step toward the centre, never the edge).
      const here = this.arena.roofs[b.floor];
      if (here && Math.hypot(here.x - b.x, here.z - b.z) > 1.5) {
        cmd.yaw = Math.atan2(-(here.x - b.x), here.z - b.z);
        cmd.moveZ = 0.6;
      }
    } else {
      // Airborne off the rope: steer in over the roof below (the goal is still metres past its
      // parapet, and air control toward it carried bots straight off the edge they had just
      // reached); with nothing underneath, keep steering toward the goal.
      const below = roofAt(this.arena, b.x, b.z, 0);
      if (below && b.y >= below.h) {
        cmd.yaw = Math.atan2(-(below.x - b.x), below.z - b.z);
        cmd.moveZ = Math.hypot(below.x - b.x, below.z - b.z) > 1 ? 1 : 0;
      } else {
        cmd.moveZ = 1;
      }
    }
    sim.yaw = cmd.yaw;
    return cmd;
  }
}
