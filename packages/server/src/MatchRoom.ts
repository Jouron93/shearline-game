import { Room, type Client, type StepContext } from "colyseus";
import { StateView } from "@colyseus/schema";
import {
  type Tower,
  type Body,
  type CollapseState,
  type Structure,
  type LootItem,
  type Bid,
  type PityState,
  type MarketBet,
  settleMarket,
  generateTower,
  createCollapseState,
  advanceCollapse,
  crackingSegments,
  tallyVotes,
  createStructure,
  cutColumn,
  failingSegments,
  propagateLoss,
  createBody,
  stepBody,
  segmentAt,
  segmentCenter,
  rollLoot,
  rollVault,
  bagValue,
  resolveAuction,
  burnLoot,
  rayCapsule,
  damageFor,
  WEAPONS,
  Rng,
  hashSeed,
  MATCH_SECONDS,
  MAX_PLAYERS,
  SQUAD_MAX,
  TICK_RATE,
  PLAYER_HP,
  ROOF,
  AUCTION_CLOSE_SECONDS,
  PODS_LAUNCH_SECONDS,
  CRACK_WARNING_SECONDS,
  SHEAR_VOTE_SECONDS,
  SEATS,
  SEATS_PER_POD,
  PLAYER_HEIGHT,
  FLOOR_HEIGHT,
  SPAWN_GRACE_SECONDS,
} from "@shearline/shared";
import { MatchState, MoveInput, Player, SegmentState, Container, type MoveInputT } from "./schema.js";
import { createBrain, thinkBot, roofSpawn, type BotBrain } from "./bots.js";
import { getStore, type RoundRow } from "./store.js";
import { iceServers } from "./turn.js";

interface Sim {
  /** Five finished matches unlock the lever and the Shear Market (hidden from new accounts). */
  veteran?: boolean;
  body: Body;
  bag: LootItem[];
  safe: LootItem[];
  pity: PityState;
  weapon: keyof typeof WEAPONS;
  nextFire: number;
  nextSaw: number;
  brain?: BotBrain;
  haunts: number;
  ballot?: number;
  bid?: number;
  /** Last time another player hurt this one (bots shoot back even when not hunting). */
  hurtAt: number;
  /** Deepest floor reached, as floors below the roof; pays Depth Rating whatever else happens. */
  deepest: number;
  token?: string;
  /** First drop on this account: the first crate guarantees a safe-pocket find (a legible win). */
  firstDrop: boolean;
  /** A boarded bot decides about the lever once, in the last eight seconds. */
  leverDecided: boolean;
  /** Contract facts the results cannot read back from the state. */
  staked: boolean;
  vaultOpened: boolean;
  /** Bot trigger discipline: short bursts with a pause between them. */
  burstUntil: number;
  nextBurst: number;
}

export interface JoinOptions {
  name?: string;
  squad?: string;
  /** Account token the browser keeps in localStorage; absent for guests and headless clients. */
  token?: string;
}

const PHASE = { lobby: 0, drop: 1, play: 2, climb: 3, launched: 4, results: 5 } as const;
const SAW_RANGE = 3.5;
const SAW_COOLDOWN = 0.9;
const LOOT_RANGE = 2.2;
const BOT_FILL_DELAY = 8; // seconds in lobby before bots fill
const BACKFILL_SECONDS = 60; // humans may take a bot's seat this long into the match

type RoomShape = { state: InstanceType<typeof MatchState>; input: InstanceType<typeof MoveInput> };

export class MatchRoom extends Room<RoomShape> {
  override maxClients = MAX_PLAYERS;
  override state = new MatchState();
  private readonly moves = this.defineInput(MoveInput, { bufferMaxSize: 64, idle: ({ latest }) => latest ?? true });

  tower!: Tower;
  collapse!: CollapseState;
  structure!: Structure;
  rng!: Rng;
  sims = new Map<string, Sim>();
  lootSeq = 0;
  lobbyUntil = 0;
  nextVoteTally = 0;
  votes = new Map<number, number>();
  overruns = 0;
  /** True when this room plays the persistent tower rather than a seeded test tower. */
  lifetime = false;
  rewind = this.allowRewindState({ maxRewindMs: 500 });

  override onCreate(options: { seed?: string; pregone?: number[] }) {
    // No seed asked for: this room plays the lifetime tower, scarred by every round before it.
    let seed = options.seed;
    let pregone = options.pregone ?? [];
    if (!seed) {
      try {
        const lifetime = getStore().currentTower();
        seed = lifetime.seed;
        pregone = lifetime.gone;
      } catch (err) {
        console.warn(`[store] lifetime tower unavailable: ${(err as Error).message}`);
        seed = `tower-${Date.now().toString(36)}`;
      }
    }
    this.lifetime = !options.seed;
    this.state.seed = seed;
    this.rng = new Rng(hashSeed(seed) ^ 0x9e3779b9);
    this.tower = generateTower(seed, new Set(pregone));
    this.collapse = createCollapseState(this.tower);
    this.structure = createStructure(this.tower);
    for (const s of this.tower.segments) {
      this.state.segments.push(new SegmentState({ id: s.id, status: s.pregone || s.kind === "void" ? 2 : 0, columns: this.structure.columns[s.id] ?? 0 }));
    }
    let cid = 0;
    for (const s of this.tower.segments) {
      if (s.kind === "void" || s.pregone) continue;
      const c = segmentCenter(s);
      const n = s.kind === "vault" ? 1 : s.floor === ROOF ? 1 : 2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + this.rng.next();
        this.state.containers.push(new Container({ id: cid++, seg: s.id, x: c.x + Math.cos(a) * 3.5, z: c.z + Math.sin(a) * 3.5, vault: s.kind === "vault", opened: false }));
      }
    }
    this.rewind.attachAll(this.state.players, { fields: ["x", "y", "z"] });
    this.state.phase = PHASE.lobby;
    this.lobbyUntil = BOT_FILL_DELAY;

    // Every non-input message goes through a per-client token bucket (burst 10, 5/s). Over the
    // limit it is dropped, and a client that keeps flooding is kicked (OWASP WebSocket guidance).
    const guarded = <T>(handler: (id: string, payload: T) => void) => (client: Client, payload: T) => {
      if (!this.allow(client)) return;
      handler(client.sessionId, payload);
    };
    this.onMessage("vote", guarded<number>((id, seg) => this.vote(id, seg)));
    this.onMessage("loot", guarded<number>((id, cid) => this.openContainer(id, cid)));
    this.onMessage("board", guarded<void>((id) => this.board(id)));
    this.onMessage("purge", guarded<void>((id) => this.purge(id)));
    this.onMessage("bet", guarded<{ on: string; stake: number } | undefined>((id, m) => this.placeBet(id, m?.on, m?.stake)));
    // Duo voice signalling: relayed to the squad-mate only, never broadcast, never stored.
    this.onMessage("rtc", guarded<{ kind: string; sdp?: string; candidate?: unknown } | undefined>((id, m) => this.relayRtc(id, m)));

    this.setFixedTimestep((ctx) => this.step(ctx), TICK_RATE);
  }

  private relayRtc(id: string, m: { kind: string; sdp?: string; candidate?: unknown } | undefined) {
    const p = this.state.players.get(id);
    if (!p || !p.squad || !m || !["offer", "answer", "ice"].includes(m.kind)) return;
    if (typeof m.sdp === "string" && m.sdp.length > 20_000) return;
    for (const [oid, o] of this.state.players) {
      if (oid === id || o.squad !== p.squad || o.bot) continue;
      this.clients.getById(oid)?.send("rtc", { from: id, kind: m.kind, sdp: m.sdp, candidate: m.candidate });
    }
  }

  /** Retention event for a human with an account: name + token + whether this is their first drop. */
  private track(pid: string, name: string, data: Record<string, unknown> = {}) {
    const sim = this.sims.get(pid);
    if (!sim || sim.brain || !sim.token) return;
    try {
      getStore().event(name, sim.token, { ...data, first: sim.firstDrop ? 1 : 0 });
    } catch {
      /* analytics never break play */
    }
  }

  private buckets = new Map<string, { tokens: number; at: number; drops: number }>();

  private allow(client: Client): boolean {
    const now = Date.now();
    let b = this.buckets.get(client.sessionId);
    if (!b) {
      b = { tokens: 10, at: now, drops: 0 };
      this.buckets.set(client.sessionId, b);
    }
    b.tokens = Math.min(10, b.tokens + ((now - b.at) / 1000) * 5);
    b.at = now;
    if (b.tokens >= 1) {
      b.tokens -= 1;
      return true;
    }
    if (++b.drops >= 30) client.leave(4429);
    return false;
  }

  override onJoin(client: Client, options: JoinOptions) {
    let squad = String(options.squad ?? "").replace(/[^\w-]/g, "").slice(0, 32);
    // A duo is two. A third on the same code drops in solo.
    if (squad && [...this.state.players.values()].filter((q) => q.squad === squad).length >= SQUAD_MAX) squad = "";
    // Printable letters, digits and a little punctuation; nothing that can smuggle markup into a HUD.
    const name = String(options.name ?? "").replace(/[^\p{L}\p{N} _'.-]/gu, "").trim().slice(0, 16);
    // Joining a tower that already dropped: take over the seat of the bot with the least to lose,
    // standing where it stood. Past the backfill window the room is locked and this never runs.
    let takeover: { x: number; z: number; floor: number } | null = null;
    if (this.state.phase !== PHASE.lobby) {
      if (this.state.phase > PHASE.play || this.state.t >= BACKFILL_SECONDS) throw new Error("tower already dropped");
      let victim: string | null = null;
      let least = Infinity;
      for (const [pid, q] of this.state.players) {
        const s = this.sims.get(pid);
        if (!q.bot || !q.alive || !s) continue;
        const worth = bagValue(s.bag) + bagValue(s.safe) + q.kills * 50;
        if (worth < least) {
          least = worth;
          victim = pid;
        }
      }
      if (!victim) throw new Error("tower is full");
      const vs = this.sims.get(victim)!;
      takeover = { x: vs.body.x, z: vs.body.z, floor: vs.body.floor };
      this.state.players.delete(victim);
      this.sims.delete(victim);
      console.info(`[backfill] ${name || "Tenant"} takes ${victim}'s seat at t=${this.state.t.toFixed(1)}`);
    }
    this.spawn(client.sessionId, name || `Tenant ${this.state.players.size + 1}`, false, squad);
    if (takeover) {
      const s = this.sims.get(client.sessionId)!;
      const p = this.state.players.get(client.sessionId)!;
      s.body.x = takeover.x;
      s.body.z = takeover.z;
      s.body.y = takeover.floor * FLOOR_HEIGHT;
      s.body.floor = takeover.floor;
      p.x = s.body.x;
      p.y = s.body.y;
      p.z = s.body.z;
      p.floor = takeover.floor;
    }
    // ICE servers for duo voice (STUN always; TURN when the Cloudflare key is configured).
    if (squad) void iceServers().then((servers) => client.send("ice", servers)).catch(() => undefined);
    // Accounts: a token the browser made up. Every round pays Depth Rating, extraction or not.
    const token = typeof options.token === "string" && /^[A-Za-z0-9-]{16,64}$/.test(options.token) ? options.token : undefined;
    if (token) {
      const sim = this.sims.get(client.sessionId)!;
      sim.token = token;
      try {
        const acc = getStore().touch(token, this.state.players.get(client.sessionId)!.name);
        client.send("account", { depth: acc.depth, matches: acc.matches, extractions: acc.extractions });
        sim.firstDrop = acc.matches === 0;
        sim.veteran = acc.matches >= 5;
        this.track(client.sessionId, "join", { backfill: takeover ? 1 : 0 });
        client.send("contracts", getStore().contracts(token));
        // The lobby board: who has gone deepest, by name only — tokens never leave the server.
        client.send("board", {
          lifetime: getStore().leaderboard(5).map((a) => ({ name: a.name, depth: a.depth, extractions: a.extractions })),
          weekly: getStore().weekly(5),
        });
      } catch (err) {
        console.warn(`[store] touch failed: ${(err as Error).message}`);
      }
    }
    this.attachView(client, squad);
  }

  /** Your bag is yours to see, and your duo partner's. Nobody else reads your worth. */
  private attachView(client: Client, squad: string) {
    const view = new StateView();
    const me = this.state.players.get(client.sessionId)!;
    view.add(me);
    if (squad) {
      for (const [pid, p] of this.state.players) {
        if (pid === client.sessionId || p.squad !== squad) continue;
        view.add(p);
        this.clients.getById(pid)?.view?.add(me);
      }
    }
    client.view = view;
  }

  /** A dropped connection (not a consented leave) holds the spot for 30 s; the body stays put. */
  override onDrop(client: Client) {
    const p = this.state.players.get(client.sessionId);
    if (!p) return;
    console.info(`[drop] ${p.name} holding 30 s`);
    this.allowReconnection(client, 30).catch(() => undefined);
  }

  override onReconnect(client: Client) {
    const p = this.state.players.get(client.sessionId);
    if (!p) return;
    console.info(`[drop] ${p.name} is back`);
    this.attachView(client, p.squad);
    // The input buffer may hold stale frames from before the drop; the next step drains them.
  }

  override onLeave(client: Client) {
    this.track(client.sessionId, "leave", { t: Math.round(this.state.t), phase: this.state.phase });
    this.state.players.delete(client.sessionId);
    this.sims.delete(client.sessionId);
  }

  private spawn(id: string, name: string, bot: boolean, squad: string) {
    const index = this.state.players.size;
    const p = roofSpawn(this.tower, index);
    const player = new Player({ id, name, bot, x: p.x, y: ROOF * 4, z: p.z, yaw: 0, vx: 0, vy: 0, vz: 0, grounded: true, anchored: false, anchorX: 0, anchorY: 0, anchorZ: 0, lineCooldown: 0, pod: 0, floor: ROOF, hp: PLAYER_HP, alive: true, shear: false, bagValue: 0, bagCount: 0, safeValue: 0, kills: 0, wrath: 0, squad, seat: 0 });
    this.state.players.set(id, player);
    const sim: Sim = { body: createBody(p.x, p.z, ROOF), bag: [], safe: [], pity: { dry: 0 }, weapon: "bolt", nextFire: 0, nextSaw: 0, haunts: 1, hurtAt: -Infinity, burstUntil: 0, nextBurst: 0, deepest: 0, firstDrop: false, leverDecided: false, staked: false, vaultOpened: false };
    if (bot) sim.brain = createBrain(hashSeed(id));
    this.sims.set(id, sim);
  }

  private fillBots() {
    let n = 0;
    while (this.state.players.size < MAX_PLAYERS) this.spawn(`bot-${n++}-${this.rng.int(1e6)}`, `Drifter ${n}`, true, "");
  }

  // ---- messages -------------------------------------------------------------------------

  private vote(id: string, seg: number) {
    const p = this.state.players.get(id);
    const sim = this.sims.get(id);
    if (!p || !sim || !p.shear) return;
    if (!Number.isInteger(seg) || seg < 0 || seg >= this.tower.segments.length) return;
    sim.ballot = seg;
  }

  private openContainer(id: string, cid: number) {
    const p = this.state.players.get(id);
    const sim = this.sims.get(id);
    const c = this.state.containers.at(cid);
    if (!p || !sim || !c || c.opened || !p.alive) return;
    const seg = this.tower.segments[c.seg]!;
    if (seg.floor !== sim.body.floor) return;
    if (Math.hypot(c.x - sim.body.x, c.z - sim.body.z) > LOOT_RANGE) return;
    c.opened = true;
    this.track(id, "loot", { t: Math.round(this.state.t), vault: c.vault ? 1 : 0 });
    if (c.vault) sim.vaultOpened = true;
    const depth = ROOF - seg.floor;
    let items = c.vault ? rollVault(this.rng, depth, this.lootSeq) : [rollLoot(this.rng, depth, sim.pity, this.lootSeq)];
    // The first crate of a first drop is an engineered win: it holds something worth the safe
    // pocket, so the new player sees what "comes home even if you die" means in their first minute.
    if (sim.firstDrop && sim.safe.length === 0 && !items.some((it) => it.value >= 70)) {
      for (let tries = 0; tries < 24 && !items.some((it) => it.value >= 70); tries++) {
        items = [rollLoot(this.rng, Math.max(depth, 4), sim.pity, this.lootSeq + tries + 1)];
      }
    }
    this.lootSeq += items.length;
    for (const item of items) {
      if (sim.safe.length === 0 && item.value >= 70) sim.safe.push(item);
      else sim.bag.push(item);
    }
    this.syncBag(p, sim);
    this.clients.getById(id)?.send("loot", items);
  }

  private board(id: string) {
    const p = this.state.players.get(id);
    const sim = this.sims.get(id);
    if (!p || !sim || !p.alive || p.seat !== 1 || sim.body.floor !== ROOF) return;
    p.seat = 2;
    this.track(id, "board");
    // The Hatch: whisper the temptation to the pod-mate who is already aboard, privately.
    for (const [oid, other] of this.state.players) {
      if (oid === id || other.pod !== p.pod || other.seat !== 2) continue;
      this.clients.getById(oid)?.send("whisper", { text: `${p.name} just boarded your pod. Pull the lever (P) in the last eight seconds and their bag is yours. It costs your safe pocket.` });
      this.clients.getById(id)?.send("whisper", { text: `${other.name} is already aboard. They can pull the lever on you. So can you (P), in the last eight seconds.` });
    }
  }

  /** The Shear Market: a dead player stakes Wrath on a living one extracting. Totals stay hidden
   *  until the auction closes; the pool settles at launch. */
  private bets: MarketBet[] = [];

  private placeBet(id: string, on: string | undefined, stake: number | undefined) {
    const p = this.state.players.get(id);
    const sim = this.sims.get(id);
    if (!p || !p.shear || !on || typeof stake !== "number") return;
    if (sim && !sim.brain && !sim.veteran) return; // the market is a veteran's game
    if (this.state.phase !== PHASE.play && this.state.phase !== PHASE.climb) return;
    const target = this.state.players.get(on);
    if (!target || !target.alive) return;
    const amount = Math.floor(stake);
    if (amount <= 0 || amount > p.wrath) return;
    p.wrath -= amount;
    this.bets.push({ bettor: id, on, stake: amount });
    const bsim = this.sims.get(id);
    if (bsim) bsim.staked = true;
    this.clients.getById(id)?.send("bet", { on, stake: amount, pool: this.state.phase === PHASE.climb ? this.bets.reduce((a, b) => a + b.stake, 0) : null });
  }

  private settleShearMarket(extracted: ReadonlySet<string>) {
    if (this.bets.length === 0) return;
    const s = settleMarket(this.bets, extracted);
    for (const [bettor, amount] of s.payouts) {
      const p = this.state.players.get(bettor);
      if (p) p.wrath += amount;
    }
    console.info(`[market] pool=${s.pool} refunded=${s.refunded} payouts=${[...s.payouts.entries()].map(([b, a]) => `${b.slice(0, 8)}:${a}`).join(",")}`);
    this.broadcast("market", { pool: s.pool, refunded: s.refunded, payouts: [...s.payouts.entries()] });
  }

  /** Pull the lever: eject the pod-mate, take their bag, lose your own safe pocket. */
  private purge(id: string) {
    const p = this.state.players.get(id);
    const sim = this.sims.get(id);
    if (!p || !sim || !p.alive || p.seat !== 2) return;
    if (!sim.brain && !sim.veteran) return; // the lever is a veteran's game
    if (this.state.phase !== PHASE.climb || this.state.t < PODS_LAUNCH_SECONDS - 8) return;
    for (const [oid, other] of this.state.players) {
      if (oid === id || other.pod !== p.pod || other.seat !== 2) continue;
      const osim = this.sims.get(oid)!;
      other.seat = 5;
      sim.bag = sim.bag.concat(osim.bag);
      osim.bag = [];
      sim.safe = [];
      this.syncBag(p, sim);
      this.syncBag(other, osim);
      this.broadcast("purge", { by: id, victim: oid, pod: p.pod });
      console.info(`[hatch] t=${this.state.t.toFixed(1)} ${p.name} purged ${other.name} from pod ${p.pod}`);
      return;
    }
  }

  private lootOnFloor(floor: number): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    for (const c of this.state.containers) {
      if (c.opened) continue;
      const seg = this.tower.segments[c.seg]!;
      if (seg.floor === floor && !this.collapse.gone.has(seg.id)) out.push({ x: c.x, z: c.z });
    }
    return out;
  }

  private syncBag(p: InstanceType<typeof Player>, sim: Sim) {
    p.bagValue = bagValue(sim.bag);
    p.bagCount = sim.bag.length;
    p.safeValue = bagValue(sim.safe);
  }



  // ---- simulation -----------------------------------------------------------------------

  private step(ctx: StepContext) {
    const started = performance.now();
    const t = this.state.t;

    if (this.state.phase === PHASE.lobby) {
      // Inputs sent before the drop are consumed and ignored so the client's ack keeps moving.
      for (const client of this.clients) this.moves.get(client.sessionId).drain();
      this.lobbyUntil -= ctx.dt;
      if (this.lobbyUntil <= 0 || this.state.players.size >= MAX_PLAYERS) {
        this.fillBots();
        this.state.phase = PHASE.drop;
        this.state.t = 0;
      }
      return;
    }
    if (this.state.phase === PHASE.results) {
      for (const client of this.clients) this.moves.get(client.sessionId).drain();
      return;
    }
    // Dead players keep sending inputs (the client runs the same loop); consume them so acks flow.
    for (const client of this.clients) {
      const p = this.state.players.get(client.sessionId);
      if (p && !p.alive) this.moves.get(client.sessionId).drain();
    }

    this.state.t = t + ctx.dt;
    const now = this.state.t;

    // Shear votes every SHEAR_VOTE_SECONDS; the tally is what the schedule reads.
    if (now >= this.nextVoteTally) {
      this.nextVoteTally = now + SHEAR_VOTE_SECONDS;
      const ballots = new Map<string, number>();
      for (const [pid, s] of this.sims) if (s.ballot !== undefined && this.state.players.get(pid)?.shear) ballots.set(pid, s.ballot);
      this.votes = tallyVotes(ballots);
      this.state.votes.clear();
      for (const [seg, n] of this.votes) this.state.votes.set(String(seg), Math.min(255, n));
    }
    // The live SEAT PRICE, once a second while bags are still changing.
    if (this.state.phase === PHASE.play && Math.floor(now) !== Math.floor(now - ctx.dt)) this.updateSeatPrice();

    // Scheduled collapse, plus structural failures from cuts.
    const sheared = advanceCollapse(this.tower, this.collapse, now, this.votes);
    for (const id of sheared) {
      const above = propagateLoss(this.tower, this.structure, id);
      if (above !== undefined) this.state.segments.at(above)!.columns = this.structure.columns[above] ?? 0;
    }
    const unavailable = new Set<number>([...this.collapse.gone, ...this.collapse.pending.keys()]);
    for (const id of failingSegments(this.tower, this.structure, unavailable)) {
      this.collapse.pending.set(id, now + CRACK_WARNING_SECONDS);
    }
    const cracking = new Set(crackingSegments(this.collapse, now));
    for (const seg of this.state.segments) {
      const status = this.collapse.gone.has(seg.id) ? 2 : this.collapse.haunts.has(seg.id) ? 3 : cracking.has(seg.id) ? 1 : 0;
      if (seg.status !== status) seg.status = status;
    }

    // Dead bots act like Shears: a vote for the segment nearest a living player, one bet.
    if (Math.floor(now / 5) !== Math.floor(t / 5)) {
      const alive = [...this.state.players.values()].filter((q) => q.alive);
      for (const [pid, sim] of this.sims) {
        const p = this.state.players.get(pid);
        if (!p?.bot || !p.shear || !sim.brain || alive.length === 0) continue;
        const mark = alive[sim.brain.rng.int(alive.length)]!;
        const seg = segmentAt(this.tower, mark.x, mark.z, mark.floor);
        if (seg) sim.ballot = seg.id;
        if (p.wrath >= 10 && sim.bid === undefined && sim.brain.rng.next() < 0.3) {
          sim.bid = 0; // marks "has bet" for bots
          this.placeBet(pid, mark.id, Math.min(p.wrath, 10 + sim.brain.rng.int(11)));
        }
      }
    }

    // Players and bots.
    for (const [pid, sim] of this.sims) {
      const p = this.state.players.get(pid);
      if (!p || !p.alive) continue;
      // Aboard a pod (2) or launched (3): inside the hull the tower cannot reach them. Only the
      // lever can (purge sets seat 5 and the body is back on the roof for whatever is left of it).
      if (p.seat === 2 || p.seat === 3) {
        if (!sim.brain) this.moves.get(pid).next();
        continue;
      }
      let cmd: MoveInputT | undefined;
      if (sim.brain) {
        const loot = this.lootOnFloor(sim.body.floor);
        const m = thinkBot(sim.brain, sim.body, this.tower, this.collapse, now, loot);
        // Bots open the container under their feet, like anyone would.
        for (const c of this.state.containers) {
          if (c.opened) continue;
          if (this.tower.segments[c.seg]!.floor !== sim.body.floor) continue;
          if (Math.hypot(c.x - sim.body.x, c.z - sim.body.z) <= LOOT_RANGE) {
            this.openContainer(pid, c.id);
            break;
          }
        }
        cmd = { moveX: m.moveX, moveZ: m.moveZ, jump: m.jump, yaw: m.yaw, pitch: m.pitch ?? 0, fire: false, saw: false, line: m.line ?? false } as MoveInputT;
        // Bots fight like an average player: hunters pick fights, the rest only shoot back; a burst
        // of half a second, then a pause; a few degrees of error per shot. Never a lock-on.
        const provoked = now - sim.hurtAt < 6;
        if (now < sim.burstUntil) {
          // keep firing
        } else if (now >= sim.nextBurst && (sim.brain.hunter || provoked)) {
          sim.burstUntil = now + 0.4;
          sim.nextBurst = now + 4 + sim.brain.rng.range(0, 4);
        }
        if (!cmd.line && now >= SPAWN_GRACE_SECONDS && now < sim.burstUntil && now >= sim.nextFire) {
          let mark: InstanceType<typeof Player> | undefined;
          let markD = 14;
          for (const [oid, o] of this.state.players) {
            if (oid === pid || !o.alive || o.seat === 2 || o.seat === 3 || o.floor !== sim.body.floor) continue;
            if (p.squad && o.squad === p.squad) continue;
            const d = Math.hypot(o.x - sim.body.x, o.z - sim.body.z);
            if (d < markD) {
              markD = d;
              mark = o;
            }
          }
          if (mark) {
            const dx = mark.x - sim.body.x;
            const dz = mark.z - sim.body.z;
            const dy = mark.y + PLAYER_HEIGHT * 0.5 - (sim.body.y + PLAYER_HEIGHT * 0.85);
            const err = 0.1 + markD * 0.012; // ~6° point blank, ~16° at range: a third of shots land up close
            cmd.yaw = Math.atan2(-dx, dz) + sim.brain.rng.range(-err, err);
            cmd.pitch = Math.atan2(dy, markD) + sim.brain.rng.range(-err, err);
            cmd.moveZ = 0;
            cmd.fire = true;
          }
        }
      } else {
        cmd = this.moves.get(pid).next() as MoveInputT | undefined;
        // A NaN yaw would poison the body's position for good; a pitch past vertical is a cheat.
        if (cmd && (!Number.isFinite(cmd.yaw) || !Number.isFinite(cmd.pitch))) cmd = undefined;
        if (cmd) cmd.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, cmd.pitch));
      }
      if (!cmd) continue;
      const wasGrounded = sim.body.grounded;
      const fromX = sim.body.x;
      const fromZ = sim.body.z;
      const r = stepBody(this.tower, sim.body, { moveX: cmd.moveX, moveZ: cmd.moveZ, jump: cmd.jump, yaw: cmd.yaw, pitch: cmd.pitch, line: cmd.line }, ctx.dt, this.collapse.gone);
      p.x = sim.body.x;
      p.y = sim.body.y;
      p.z = sim.body.z;
      p.yaw = cmd.yaw;
      p.vx = sim.body.vx;
      p.vy = sim.body.vy;
      p.vz = sim.body.vz;
      if (p.anchored !== sim.body.anchored) p.anchored = sim.body.anchored;
      if (Math.abs(p.lineCooldown - sim.body.lineCooldown) > 0.02) p.lineCooldown = sim.body.lineCooldown;
      if (sim.body.anchored) {
        p.anchorX = sim.body.anchorX;
        p.anchorY = sim.body.anchorY;
        p.anchorZ = sim.body.anchorZ;
      }
      p.grounded = sim.body.grounded;
      p.floor = sim.body.floor;
      if (sim.body.grounded && ROOF - sim.body.floor > sim.deepest) sim.deepest = ROOF - sim.body.floor;
      // Bot fall trace: where a bot stepped off ground without jumping, and what it was after.
      if (sim.brain && wasGrounded && !sim.body.grounded && !cmd.jump) {
        const under = segmentAt(this.tower, fromX, fromZ, Math.max(0, Math.min(ROOF, Math.round(sim.body.fallFrom / FLOOR_HEIGHT))));
        console.info(
          `[fall] t=${now.toFixed(1)} ${p.name} from=${fromX.toFixed(1)},${fromZ.toFixed(1)} y=${sim.body.fallFrom.toFixed(1)} to=${sim.body.x.toFixed(1)},${sim.body.z.toFixed(1)} seg=${under?.id ?? "shaft"}:${under?.kind ?? "-"}${under?.rampDir ? "/" + under.rampDir : ""} gone=${under ? this.collapse.gone.has(under.id) : "-"} goal=${sim.brain.goal ? `${sim.brain.goal.x.toFixed(0)},${sim.brain.goal.z.toFixed(0)}` : "none"} line=${sim.brain.lineGoal ? "yes" : "no"} anchored=${sim.body.anchored}`,
        );
      }
      if (r.fallDamage > 0) this.damage(pid, r.fallDamage, "fall");
      if (r.died) this.kill(pid, "shaft");
      if (!p.alive) continue;
      // Spawn grace: nobody is shot or sawn before the tower has even started to go.
      if (cmd.fire && now >= sim.nextFire && now >= SPAWN_GRACE_SECONDS) this.fire(pid, sim, cmd, now);
      if (cmd.saw && now >= sim.nextSaw && now >= SPAWN_GRACE_SECONDS) this.saw(pid, sim, cmd, now);
    }

    // Bot trace every 10 s: what each bot is doing and where, for the death log to make sense.
    if (Math.floor(now / 10) !== Math.floor(t / 10)) {
      for (const [pid, sim] of this.sims) {
        const p = this.state.players.get(pid);
        if (!p?.bot || !p.alive || !sim.brain) continue;
        const seg = segmentAt(this.tower, sim.body.x, sim.body.z, sim.body.floor);
        console.info(
          `[bot] t=${now.toFixed(0)} ${p.name} floor=${sim.body.floor + 1} target=${sim.brain.targetFloor + 1} seg=${seg?.id ?? "shaft"}:${seg?.kind ?? "-"} goal=${sim.brain.goal ? `${sim.brain.goal.x.toFixed(0)},${sim.brain.goal.z.toFixed(0)}` : "none"} at=${sim.body.x.toFixed(0)},${sim.body.z.toFixed(0)} grounded=${sim.body.grounded} bag=${bagValue(sim.bag)}`,
        );
      }
    }

    // Phases.
    if (this.state.phase === PHASE.drop && now >= 3) this.state.phase = PHASE.play;
    // Humans backfill bot seats live for the first minute (BF6 lesson: never wait on a count);
    // after that the room locks and invite links fall through to the next tower.
    if (this.state.phase === PHASE.play && now >= BACKFILL_SECONDS && !this.locked) void this.lock();
    if (this.state.phase === PHASE.play && now >= AUCTION_CLOSE_SECONDS) this.closeAuction();
    // The Hatch, bot side: a boarded bot with a pod-mate pulls the lever rarely (15%), only when
    // the mate's bag is worth more than its own safe pocket, and decides once. Betrayal that is
    // rare lands; betrayal that is routine just teaches paranoia (research, iteration 32).
    // Bots with a seat board the moment they stand on the roof (humans press G); without this the
    // lever below never saw a boarded bot and the Hatch had no bot side at all.
    if (this.state.phase === PHASE.climb) {
      for (const [pid, sim] of this.sims) {
        const p = this.state.players.get(pid);
        if (p && sim.brain && p.alive && p.seat === 1 && sim.body.floor === ROOF && sim.body.grounded) this.board(pid);
      }
    }
    if (this.state.phase === PHASE.climb && now >= PODS_LAUNCH_SECONDS - 8) {
      for (const [pid, sim] of this.sims) {
        const p = this.state.players.get(pid);
        if (!p || !sim.brain || sim.leverDecided || p.seat !== 2) continue;
        sim.leverDecided = true;
        for (const [oid, other] of this.state.players) {
          if (oid === pid || other.pod !== p.pod || other.seat !== 2) continue;
          const osim = this.sims.get(oid);
          if (!osim) break;
          // The lever pays the mate's bag and costs the bot's safe pocket; pull only when the gain
          // beats the loss, and rarely even then.
          const gain = bagValue(osim.bag);
          const loss = bagValue(sim.safe);
          const pull = gain > loss && sim.brain.rng.next() < 0.15;
          console.info(`[lever] t=${now.toFixed(1)} ${p.name} mateBag=${gain} ownSafe=${loss} ownBag=${bagValue(sim.bag)} pulled=${pull}`);
          if (pull) this.purge(pid);
          break;
        }
      }
    }
    if (this.state.phase === PHASE.climb && now >= PODS_LAUNCH_SECONDS) this.launch();
    if (this.state.phase === PHASE.launched && now >= MATCH_SECONDS) this.finish();

    if (performance.now() - started > ctx.dtMs) this.overruns++;
  }

  private fire(pid: string, sim: Sim, cmd: MoveInputT, now: number) {
    const weapon = WEAPONS[sim.weapon];
    sim.nextFire = now + weapon.cooldown;
    const seen = this.rewind.lastSeenBy(pid);
    const cy = Math.cos(cmd.pitch);
    // Humans aim down the crosshair line, which passes 0.8 m over the right shoulder at eye
    // height (the camera target in main.ts); a ray from the body centre missed it by a whole
    // capsule radius. Bots aim from the body, where their yaw is computed.
    const shoulder = sim.brain ? 0 : 0.8;
    const ray = { ox: sim.body.x + Math.cos(cmd.yaw) * shoulder, oy: sim.body.y + (sim.brain ? PLAYER_HEIGHT * 0.85 : 1.5), oz: sim.body.z + Math.sin(cmd.yaw) * shoulder, dx: -Math.sin(cmd.yaw) * cy, dy: Math.sin(cmd.pitch), dz: Math.cos(cmd.yaw) * cy };
    let best: { id: string; dist: number; head: boolean } | undefined;
    for (const [tid, target] of this.state.players) {
      if (tid === pid || !target.alive) continue;
      const hit = rayCapsule(ray, { x: seen.value(target, "x"), y: seen.value(target, "y"), z: seen.value(target, "z") }, weapon.range);
      if (hit && (!best || hit.distance < best.dist)) best = { id: tid, dist: hit.distance, head: hit.head };
    }
    if (best) {
      this.damage(best.id, damageFor(weapon, { distance: best.dist, head: best.head }), pid, best.head);
    }
  }

  private saw(pid: string, sim: Sim, cmd: MoveInputT, now: number) {
    sim.nextSaw = now + SAW_COOLDOWN;
    // Cut the nearest column of the segment in front of the player (columns sit at the corners).
    const ax = sim.body.x - Math.sin(cmd.yaw) * SAW_RANGE * 0.5;
    const az = sim.body.z + Math.cos(cmd.yaw) * SAW_RANGE * 0.5;
    const seg = segmentAt(this.tower, ax, az, sim.body.floor);
    if (!seg || seg.kind === "void" || this.collapse.gone.has(seg.id)) return;
    const c = segmentCenter(seg);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
    let bestIdx = -1;
    let bestD = Infinity;
    corners.forEach(([cx, cz], i) => {
      const d = Math.hypot(sim.body.x - (c.x + cx * 5.5), sim.body.z - (c.z + cz * 5.5));
      if (d < bestD && d <= SAW_RANGE) {
        bestD = d;
        bestIdx = i;
      }
    });
    if (bestIdx < 0) return;
    if (cutColumn(this.structure, seg.id, bestIdx)) {
      this.state.segments.at(seg.id)!.columns = this.structure.columns[seg.id] ?? 0;
      this.broadcast("cut", { seg: seg.id, column: bestIdx, by: pid });
    }
    // Melee: anyone within saw range in front takes a hit.
    for (const [tid, target] of this.state.players) {
      if (tid === pid || !target.alive) continue;
      if (Math.hypot(target.x - ax, target.z - az) <= 1.6 && Math.abs(target.y - sim.body.y) < 2) this.damage(tid, 34, pid);
    }
  }

  private damage(pid: string, amount: number, by: string, head = false) {
    const p = this.state.players.get(pid);
    if (!p || !p.alive) return;
    p.hp -= amount;
    const sim = this.sims.get(pid);
    if (sim && this.state.players.has(by)) sim.hurtAt = this.state.t;
    // The shooter hears it landed: marker, number and tick on the client.
    this.clients.getById(by)?.send("hit", { victim: pid, amount, head, hp: Math.max(0, p.hp) });
    if (p.hp <= 0) this.kill(pid, by);
  }

  private kill(pid: string, by: string) {
    const p = this.state.players.get(pid);
    const sim = this.sims.get(pid);
    if (!p || !sim || !p.alive) return;
    p.alive = false;
    p.shear = true;
    p.hp = 0;
    // A Shear's stipend: enough Wrath to vote with weight and to stake on the living.
    p.wrath += 20;
    const under = segmentAt(this.tower, sim.body.x, sim.body.z, Math.max(0, Math.min(ROOF, Math.round(sim.body.y / 4))));
    const cause = by === "shaft" ? (under && this.collapse.gone.has(under.id) ? "collapse" : "shaft") : by;
    console.info(
      `[death] t=${this.state.t.toFixed(1)} ${p.name} cause=${cause} fellFrom=${Math.round(sim.body.fallFrom / FLOOR_HEIGHT) + 1} floor=${sim.body.floor + 1} y=${sim.body.y.toFixed(1)} bag=${bagValue(sim.bag)} goal=${sim.brain?.goal ? "yes" : "no"} line=${sim.brain?.lineGoal ? "yes" : "no"} climbing=${sim.brain?.climbing ?? "-"}`,
    );
    // The bag drops where they stood; the safe pocket stays.
    if (sim.bag.length > 0) {
      const dropped = sim.bag;
      sim.bag = [];
      const seg = segmentAt(this.tower, sim.body.x, sim.body.z, sim.body.floor);
      if (seg && !this.collapse.gone.has(seg.id)) {
        this.state.containers.push(new Container({ id: this.state.containers.length, seg: seg.id, x: sim.body.x, z: sim.body.z, vault: false, opened: false }));
        this.dropped.set(this.state.containers.length - 1, dropped);
      }
    }
    this.syncBag(p, sim);
    const killer = this.state.players.get(by);
    if (killer) {
      killer.kills++;
      if (killer.shear) killer.wrath += 10;
      // A bot that just killed loots the drop and cools off for 20 s; after two kills it stops
      // hunting for the round. Round 20: one hunter took four bots in 35 s.
      const ksim = this.sims.get(by);
      if (ksim?.brain) {
        ksim.nextBurst = this.state.t + 20;
        if (killer.kills >= 2) ksim.brain.hunter = false;
      }
    }
    this.broadcast("kill", { victim: pid, by });
  }

  private dropped = new Map<number, LootItem[]>();

  /**
   * Every living player bids their whole bag (a duo bids both bags together). A sealed bid you
   * never see the outcome of cannot be learned, and carrying less than the price was never a
   * choice worth making; the choice is how deep you dive and whom you fight for it.
   */
  private collectBids(): Bid[] {
    const bids: Bid[] = [];
    const squads = new Map<string, string[]>();
    let order = 0;
    for (const [pid, sim] of this.sims) {
      const p = this.state.players.get(pid);
      if (!p?.alive) continue;
      if (p.squad) {
        const members = squads.get(p.squad) ?? [];
        members.push(pid);
        squads.set(p.squad, members);
        continue;
      }
      bids.push({ bidder: pid, members: [pid], amount: bagValue(sim.bag), order: order++ });
    }
    for (const [squad, members] of squads) {
      const amount = members.reduce((a, m) => a + bagValue(this.sims.get(m)?.bag ?? []), 0);
      bids.push({ bidder: squad, members, amount, order: order++ });
    }
    return bids;
  }

  /** The live SEAT PRICE: what the auction would clear at if seats locked now. */
  private updateSeatPrice() {
    const result = resolveAuction(this.collectBids());
    this.state.clearingPrice = result.price;
    this.state.pressure = Math.min(1, result.winners.length / SEATS);
  }

  private closeAuction() {
    this.state.phase = PHASE.climb;
    const bids = this.collectBids();
    const result = resolveAuction(bids);
    this.state.clearingPrice = result.price;
    for (const bid of result.winners) for (const m of bid.members) this.track(m, "seated", { price: result.price, bag: bagValue(this.sims.get(m)?.bag ?? []) });
    console.info(
      `[auction] ${this.roomId} bids=${bids.map((b) => `${b.bidder.slice(0, 8)}:${b.amount}`).join(",")} price=${result.price} winners=${result.winners.map((b) => b.bidder.slice(0, 8)).join(",")}`,
    );
    let seatIndex = 0;
    for (const bid of result.winners) {
      // Burn the price once per bidding unit, split across members by bag share.
      const bags = bid.members.map((m) => this.sims.get(m)!);
      const total = bags.reduce((a, s) => a + bagValue(s.bag), 0) || 1;
      bid.members.forEach((m, i) => {
        const sim = bags[i]!;
        const share = Math.ceil((result.price * bagValue(sim.bag)) / total);
        const { kept } = burnLoot(sim.bag, share);
        sim.bag = kept;
        const p = this.state.players.get(m)!;
        p.seat = 1;
        p.pod = Math.floor(seatIndex / SEATS_PER_POD) + 1;
        seatIndex++;
        this.syncBag(p, sim);
      });
    }
    this.broadcast("auction", { price: result.price, winners: result.winners.flatMap((b) => b.members) });
  }

  private launch() {
    this.state.phase = PHASE.launched;
    for (const [pid, p] of this.state.players) {
      if (!p.alive) continue;
      const sim = this.sims.get(pid)!;
      if (p.seat === 2 || (p.seat === 1 && sim.body.floor === ROOF)) p.seat = 3;
      else p.seat = 4;
    }
    const extracted = [...this.state.players.values()].filter((p) => p.seat === 3).map((p) => p.id);
    for (const id of extracted) this.track(id, "extract");
    this.broadcast("launch", { extracted });
    this.settleShearMarket(new Set(extracted));
  }

  private finish() {
    this.state.phase = PHASE.results;
    const results = [...this.state.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      extracted: p.seat === 3,
      seat: p.seat,
      pod: p.pod,
      alive: p.alive,
      floor: p.floor,
      bagValue: p.seat === 3 ? p.bagValue : 0,
      carried: p.bagValue,
      safeValue: p.safeValue,
      kills: p.kills,
      wrath: p.wrath,
      deepest: this.sims.get(p.id)?.deepest ?? 0,
      rating: 0,
      depth: 0,
      contractsDone: [] as string[],
      contracts: [] as { id: string; text: string; done: boolean }[],
    }));
    // Depth Rating for every account at the table, extracted or not.
    const rows: RoundRow[] = [];
    for (const r of results) {
      const token = this.sims.get(r.id)?.token;
      if (!token) continue;
      rows.push({ token, name: r.name, deepest: r.deepest, extracted: r.extracted, safeValue: r.safeValue, bagValue: r.bagValue, kills: r.kills });
    }
    if (rows.length > 0) {
      try {
        const earned = getStore().record(this.state.seed, rows);
        for (const r of results) this.track(r.id, "results", { extracted: r.extracted ? 1 : 0, deepest: r.deepest });
        for (const r of results) {
          const sim = this.sims.get(r.id);
          const token = sim?.token;
          const e = token ? earned.get(token) : undefined;
          if (e) {
            r.rating = e.earned;
            r.depth = e.depth;
          }
          // Daily contracts: judged once per finished round; +5 Depth Rating each.
          if (sim && token) {
            const c = getStore().judge(token, { deepest: r.deepest, extracted: r.extracted, safeValue: r.safeValue, bagValue: r.bagValue, kills: r.kills, staked: sim.staked, vault: sim.vaultOpened });
            r.contractsDone = c.done;
            r.rating += c.earned;
            r.depth += c.earned;
            r.contracts = getStore().contracts(token);
          }
        }
      } catch (err) {
        console.warn(`[store] record failed: ${(err as Error).message}`);
      }
    }
    // Tower Lifetime: what this round took stays gone for the next room, until the tower is a
    // skeleton and a new one rises.
    let tower: { seed: string; shorn: number; rose: boolean } | null = null;
    if (this.lifetime) {
      try {
        const real = this.tower.segments.filter((s) => s.kind !== "void").length;
        const next = getStore().recordTower(this.state.seed, [...this.collapse.gone], real);
        tower = { seed: next.seed, shorn: next.rose ? 0 : next.gone.length / real, rose: next.rose };
        console.info(`[tower] ${this.state.seed} shorn=${[...this.collapse.gone].length}/${real} next=${next.seed} rose=${next.rose}`);
      } catch (err) {
        console.warn(`[store] tower record failed: ${(err as Error).message}`);
      }
    }
    this.broadcast("results", { results, overruns: this.overruns, gone: [...this.collapse.gone], tower });
    this.clock.setTimeout(() => this.disconnect(), 15_000);
  }
}
