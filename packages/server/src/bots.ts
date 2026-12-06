import {
  type Tower,
  type Body,
  type MoveInput,
  type CollapseState,
  segmentAt,
  segmentCenter,
  dirVector,
  crackingSegments,
  activeFloors,
  SEGMENT_SIZE,
  FLOOR_HEIGHT,
  PLAYER_HEIGHT,
  LINE_RANGE,
  AUCTION_CLOSE_SECONDS,
  ROOF,
  RING,
  Rng,
} from "@shearline/shared";

/**
 * Lobby-fill bots. They read human because they have human flaws: they wander, they pick a
 * target depth and commit to it, they flee cracks late, and they climb when the clock says so.
 */
export interface BotBrain {
  rng: Rng;
  targetFloor: number;
  goal: { x: number; z: number } | null;
  nextThink: number;
  climbing: boolean;
  /** Where the Line is being thrown (a slab point on the floor above) and when to give up. */
  lineGoal: { x: number; y: number; z: number } | null;
  lineUntil: number;
  /** Hunters pick fights; the others only shoot back. */
  hunter: boolean;
}

export function createBrain(seed: number): BotBrain {
  const rng = new Rng(seed);
  // A quarter of bots camp the roof for scraps and a cheap seat; the rest hunt floors 5–8.
  const targetFloor = rng.next() < 0.25 ? ROOF : 4 + rng.int(4);
  const hunter = rng.next() < 0.25;
  return { rng, targetFloor, goal: null, nextThink: 0, climbing: false, lineGoal: null, lineUntil: 0, hunter };
}

/**
 * The nearest standing flat slab on the floor above within Line range: where a cut-off bot throws
 * its Line. Null on the roof or when nothing above is standing in range.
 */
function lineTarget(tower: Tower, body: Body, gone: ReadonlySet<number>): { x: number; y: number; z: number } | null {
  if (body.floor >= ROOF) return null;
  let best: { x: number; y: number; z: number } | null = null;
  let bestD = LINE_RANGE * 0.9;
  const here = ringIndexAt(body.x, body.z);
  const n = RING.length;
  for (const s of tower.segments) {
    if (s.floor !== body.floor + 1 || s.kind === "void" || s.kind === "ramp" || s.pregone || gone.has(s.id)) continue;
    // Same side of the tower only: a Line across the shaft that breaks at 90° drops you in it.
    const ring = s.id % n;
    const apart = Math.min((ring - here + n) % n, (here - ring + n) % n);
    if (apart > 2) continue;
    const c = segmentCenter(s);
    const d = Math.hypot(c.x - body.x, FLOOR_HEIGHT, c.z - body.z);
    if (d < bestD && d > 4) {
      bestD = d;
      best = { x: c.x, y: (body.floor + 1) * FLOOR_HEIGHT, z: c.z };
    }
  }
  return best;
}

/** Hold the Line on its target: aim from the eye, press, keep pressing until it lets go. */
function throwLine(brain: BotBrain, body: Body, t: number): MoveInput | null {
  const g = brain.lineGoal;
  if (!g) return null;
  const released = !body.anchored && body.lineCooldown > 0;
  if (released || t > brain.lineUntil) {
    brain.lineGoal = null;
    brain.goal = null;
    return null;
  }
  const dx = g.x - body.x;
  const dz = g.z - body.z;
  const dy = g.y - (body.y + PLAYER_HEIGHT * 0.8);
  const yaw = Math.atan2(-dx, dz);
  const pitch = Math.atan2(dy, Math.hypot(dx, dz));
  return { moveX: 0, moveZ: body.anchored ? 1 : 0, jump: false, yaw, pitch, line: true };
}

function randomPointOnFloor(rng: Rng, tower: Tower, floor: number, gone: ReadonlySet<number>, avoid: ReadonlySet<number>, from?: { x: number; z: number }): { x: number; z: number } | null {
  // Only slabs you can walk to along the ring: a goal on the far side of two holes would send the
  // bot through a hole (and off the roof) rather than round.
  const candidates = tower.segments.filter((s) => {
    if (s.floor !== floor || s.kind === "void" || gone.has(s.id) || avoid.has(s.id)) return false;
    if (!from) return true;
    const c = segmentCenter(s);
    return ringWaypoint(from.x, from.z, c, tower, floor, gone) !== null;
  });
  if (candidates.length === 0) return null;
  const seg = rng.pick(candidates);
  const c = segmentCenter(seg);
  return { x: c.x + rng.range(-3, 3), z: c.z + rng.range(-3, 3) };
}

/** Point just past the top of the nearest safe ramp on `floor`, for climbing to floor + 1. */
function rampTop(tower: Tower, floor: number, gone: ReadonlySet<number>, cracking: ReadonlySet<number>, from: { x: number; z: number }): { x: number; z: number; foot: { x: number; z: number } } | null {
  const ramps = tower.segments
    .filter((s) => s.floor === floor && s.kind === "ramp" && !gone.has(s.id) && !cracking.has(s.id))
    .filter((s) => {
      const c = segmentCenter(s);
      const [dx, dz] = dirVector(s.rampDir!);
      const foot = { x: c.x - dx * (SEGMENT_SIZE / 2 - 1), z: c.z - dz * (SEGMENT_SIZE / 2 - 1) };
      return ringWaypoint(from.x, from.z, foot, tower, floor, gone) !== null;
    })
    .sort((a, b) => {
      const ca = segmentCenter(a);
      const cb = segmentCenter(b);
      return Math.hypot(ca.x - from.x, ca.z - from.z) - Math.hypot(cb.x - from.x, cb.z - from.z);
    });
  const ramp = ramps[0];
  if (!ramp || !ramp.rampDir) return null;
  const c = segmentCenter(ramp);
  const [dx, dz] = dirVector(ramp.rampDir);
  return {
    x: c.x + dx * (SEGMENT_SIZE / 2 + 2),
    z: c.z + dz * (SEGMENT_SIZE / 2 + 2),
    foot: { x: c.x - dx * (SEGMENT_SIZE / 2 - 1), z: c.z - dz * (SEGMENT_SIZE / 2 - 1) },
  };
}

export interface BotLoot {
  x: number;
  z: number;
}

export function thinkBot(brain: BotBrain, body: Body, tower: Tower, collapse: CollapseState, t: number, loot: readonly BotLoot[] = []): MoveInput {
  const gone = collapse.gone;
  const cracking = new Set(crackingSegments(collapse, t));
  const here = segmentAt(tower, body.x, body.z, body.floor);

  const lining = throwLine(brain, body, t);
  if (lining) return lining;

  // Flee a cracking segment immediately (a little late, like a person). On a cracking ramp the
  // only sane move is to finish the climb: turning back is how two bots died in round 12.
  if (here && cracking.has(here.id)) {
    if (here.kind === "ramp" && here.rampDir) {
      const c = segmentCenter(here);
      const [dx, dz] = dirVector(here.rampDir);
      brain.goal = { x: c.x + dx * (SEGMENT_SIZE / 2 + 2), z: c.z + dz * (SEGMENT_SIZE / 2 + 2) };
      brain.nextThink = t + 2.5;
      return steer(brain, body, tower, gone, t);
    }
    if (brain.rng.next() < 0.6) {
      const safe = randomPointOnFloor(brain.rng, tower, body.floor, gone, cracking, body);
      if (safe) brain.goal = safe;
    }
  }

  if (t >= brain.nextThink || !brain.goal) {
    brain.nextThink = t + brain.rng.range(1.5, 4);
    // Climb when the front is at the floor below, when the clock says so, or when above target.
    const front = Math.max(-1, ...activeFloors(tower, t));
    const wantUp = t >= AUCTION_CLOSE_SECONDS - 90 || body.floor < brain.targetFloor || body.floor <= front + 2;
    const wantDown = !wantUp && body.floor > brain.targetFloor;
    // Loot on this floor beats wandering, most of the time.
    if (!wantUp && !wantDown && loot.length > 0 && brain.rng.next() < 0.7) {
      let best: BotLoot | undefined;
      let bestD = Infinity;
      for (const c of loot) {
        const d = Math.hypot(c.x - body.x, c.z - body.z);
        // Loot behind a hole is not on this floor as far as a walker is concerned.
        if (d < bestD && ringWaypoint(body.x, body.z, c, tower, body.floor, gone) !== null) {
          bestD = d;
          best = c;
        }
      }
      if (best) {
        brain.goal = { x: best.x, z: best.z };
        return steer(brain, body, tower, gone, t);
      }
    }
    if (wantUp && body.floor < ROOF) {
      brain.climbing = true;
      const top = rampTop(tower, body.floor, gone, cracking, { x: body.x, z: body.z });
      if (top) {
        const atFoot = Math.hypot(body.x - top.foot.x, body.z - top.foot.z) < 2.5;
        brain.goal = atFoot ? { x: top.x, z: top.z } : top.foot;
      } else {
        // No ramp left on this arc: throw the Line at the floor above, the way a person would.
        const up = lineTarget(tower, body, gone);
        if (up && body.lineCooldown === 0) {
          brain.lineGoal = up;
          brain.lineUntil = t + 4;
          const lining = throwLine(brain, body, t);
          if (lining) return lining;
        }
        brain.goal = randomPointOnFloor(brain.rng, tower, body.floor, gone, cracking, body);
      }
    } else if (wantDown) {
      // Find a void above a ramp on the floor below: walking into it drops onto the ramp.
      const holes = tower.segments.filter((s) => s.floor === body.floor && s.kind === "void");
      const hole = holes[brain.rng.int(holes.length)];
      brain.goal = hole ? segmentCenter(hole) : randomPointOnFloor(brain.rng, tower, body.floor, gone, cracking, body);
    } else {
      brain.goal = randomPointOnFloor(brain.rng, tower, body.floor, gone, cracking, body);
    }
  }

  return steer(brain, body, tower, gone, t);
}

function steer(brain: BotBrain, body: Body, tower: Tower, gone: ReadonlySet<number>, t: number): MoveInput {
  const goal = brain.goal ?? { x: body.x, z: body.z };
  if (Math.hypot(goal.x - body.x, goal.z - body.z) < 0.8) {
    brain.goal = null;
    return { moveX: 0, moveZ: 0, jump: false, yaw: 0 };
  }
  // Walk the ring, never the shaft, and never into a hole: voids (ramp shafts) and gone
  // segments block the ring, so go round the other way or give the goal up.
  let target = ringWaypoint(body.x, body.z, goal, tower, body.floor, gone);
  if (!target) {
    // Boxed in between two holes: drop through the nearer void onto the ramp beneath and climb
    // back up on the far side. Walking into the hole is the whole plan.
    const from = ringIndexAt(body.x, body.z);
    const n = RING.length;
    for (const dir of [1, -1] as const) {
      const i = (from + dir + n) % n;
      const seg = tower.segments[body.floor * n + i];
      if (seg && seg.kind === "void") {
        const [col, row] = RING[i]!;
        brain.goal = { x: (col - 1) * SEGMENT_SIZE, z: (row - 1) * SEGMENT_SIZE };
        target = brain.goal;
        break;
      }
    }
    if (!target) {
      // No hole to drop through either: the Line is the only way off this slab.
      const up = lineTarget(tower, body, gone);
      if (up && body.lineCooldown === 0 && !brain.lineGoal) {
        brain.lineGoal = up;
        brain.lineUntil = t + 4;
      }
      brain.goal = null;
      return { moveX: 0, moveZ: 0, jump: false, yaw: 0 };
    }
  }
  const dx = target.x - body.x;
  const dz = target.z - body.z;
  const yaw = Math.atan2(-dx, dz);
  return { moveX: 0, moveZ: 1, jump: false, yaw };
}

function blocked(tower: Tower, floor: number, ring: number, gone: ReadonlySet<number>): boolean {
  const seg = tower.segments[floor * RING.length + ring];
  return !seg || seg.kind === "void" || seg.pregone || gone.has(seg.id);
}

function ringIndexAt(x: number, z: number): number {
  const col = Math.max(0, Math.min(2, Math.floor((x + SEGMENT_SIZE * 1.5) / SEGMENT_SIZE)));
  const row = Math.max(0, Math.min(2, Math.floor((z + SEGMENT_SIZE * 1.5) / SEGMENT_SIZE)));
  const i = RING.findIndex(([c, r]) => c === col && r === row);
  return i < 0 ? 0 : i;
}

/**
 * Next point to walk toward along the ring. Returns the goal itself when it is in this slot or
 * the next one, the next slot centre in whichever direction is open all the way, or null when
 * both directions are blocked by a void or a gone segment. The goal's own slot may be a void
 * only when the bot wants to drop (it is then the final step, not a transit).
 */
function ringWaypoint(x: number, z: number, goal: { x: number; z: number }, tower: Tower, floor: number, gone: ReadonlySet<number>): { x: number; z: number } | null {
  const from = ringIndexAt(x, z);
  const to = ringIndexAt(goal.x, goal.z);
  const n = RING.length;
  if (from === to) return goal;
  const open = (dir: 1 | -1): boolean => {
    let i = from;
    for (let k = 0; k < n; k++) {
      i = (i + dir + n) % n;
      if (i === to) return true;
      if (blocked(tower, floor, i, gone)) return false;
    }
    return false;
  };
  const forward = (to - from + n) % n;
  const backward = (from - to + n) % n;
  const fwdOpen = open(1);
  const backOpen = open(-1);
  let dir: 1 | -1;
  if (fwdOpen && backOpen) dir = forward <= backward ? 1 : -1;
  else if (fwdOpen) dir = 1;
  else if (backOpen) dir = -1;
  else return null;
  const next = (from + dir + n) % n;
  if (next === to) return goal;
  const [col, row] = RING[next]!;
  return { x: (col - 1) * SEGMENT_SIZE, z: (row - 1) * SEGMENT_SIZE };
}

/** Spawn points on the roof, spread over the standing ring segments (never a ramp shaft). */
export function roofSpawn(tower: Tower, index: number): { x: number; z: number } {
  const standing = tower.segments.filter((s) => s.floor === ROOF && s.kind !== "void" && !s.pregone);
  const seg = standing[index % standing.length] ?? tower.segments[ROOF * RING.length]!;
  const c = segmentCenter(seg);
  const jitter = ((index * 7919) % 5) - 2;
  return { x: c.x + jitter, z: c.z - jitter };
}
