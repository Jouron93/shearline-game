import { Rng, hashSeed } from "./rng.js";
import { PLAYER_RADIUS, PLAYER_HEIGHT } from "./constants.js";
import { type Body, type MoveInput, type StepResult, LINE_PULL, LINE_MAX_SPEED, LINE_RELEASE_DISTANCE, LINE_COOLDOWN } from "./movement.js";
/** Air steering (m/s²): strong enough to pull back toward a ledge you overshot. */
export const ARENA_AIR_CONTROL = 14;

/**
 * SKYHOOK's arena: rooftops of a brutalist city, islands you can only cross by grapple. Pure
 * numbers, deterministic from a seed, shared by server and client (docs/SKYHOOK.md).
 */
export const ARENA_SIZE = 120;
export const ROOF_GRID = 4;
export const ROOF_COUNT = ROOF_GRID * ROOF_GRID;
export const ROUND_SECONDS = 300;
export const HOT_ROOF_SECONDS = 45;
export const HOT_WARNING_SECONDS = 10;
export const HOT_MIN_DISTANCE = 30;
export const SHIELD_MAX = 70;
export const HEALTH_MAX = 100;
export const SHIELD_DELAY = 5;
export const SHIELD_RATE = 35;
export const RESPAWN_SECONDS = 4;
export const SPAWN_PROTECT_SECONDS = 3;
export const WIN_SCORE = 150;
export const ARENA_MOVE_SPEED = 7.5;
/** Ground acceleration and braking (m/s²): full speed in ~0.15 s, a stop in ~0.1 s. */
export const GROUND_ACCEL = 50;
export const GROUND_BRAKE = 75;
export const ARENA_JUMP = 6.2;
export const ARENA_GRAVITY = -22;
export const GRAPPLE_RANGE = 48;
export const KILL_POINTS = 3;
export const HOT_KILL_POINTS = 5;
export const OVERSHIELD_STREAK = 3;
export const EYE_HEIGHT = 1.62;
/** Falling below this is the street: dead, respawn. */
export const STREET_Y = -4;
/** A ledge this far above the feet can be mantled while airborne and moving into it. */
export const MANTLE_REACH = 1.6;

export interface Roof {
  id: number;
  /** Centre and half extents (metres). */
  x: number;
  z: number;
  hw: number;
  hd: number;
  /** Top surface height. */
  h: number;
}

/**
 * Rooftop dressing with collision: water tanks, containers, cargo, dumpsters, solar panels,
 * turbines, lights. Each kind has a footprint and height in metres (KayKit props, 1 unit = 1 m);
 * `solid` ones block, stop bullets and take a hook; the rest are set dressing.
 */
export type PropKind = "watertower" | "containers_A" | "containers_B" | "cargo_A_stacked" | "cargodepot_A" | "dumpster" | "box_A" | "box_B" | "solarpanel" | "windturbine_low" | "lights" | "streetlight" | "bench" | "trash_A" | "rocks_A"
  | "hvac" | "ventstack" | "watertank" | "antenna" | "duct" | "pipes" | "skylight" | "acunit" | "lamppost";
/** Props built and baked in Blender (assets/blender/roofprops.py) live under /models/props2/<kind>.glb. */
export const BAKED_PROPS: ReadonlySet<string> = new Set(["hvac", "ventstack", "watertank", "antenna", "duct", "pipes", "skylight", "acunit"]);
export const PROP_SPECS: Record<PropKind, { hw: number; hd: number; h: number; solid: boolean; weight: number }> = {
  // The lamp pole on every roof: placed deterministically by generateArena (weight 0 keeps it
  // out of the random pick), solid so nobody walks through it, drawn by the client.
  lamppost: { hw: 0.12, hd: 0.12, h: 3.4, solid: true, weight: 0 },
  // Baked Blender props (footprints from roofprops.py), weighted to dominate the spawn mix.
  hvac: { hw: 1.25, hd: 0.85, h: 1.3, solid: true, weight: 6 },
  ventstack: { hw: 0.5, hd: 0.5, h: 2.2, solid: true, weight: 4 },
  watertank: { hw: 1.35, hd: 1.35, h: 3.4, solid: true, weight: 3 },
  antenna: { hw: 0.4, hd: 0.4, h: 4.0, solid: false, weight: 3 },
  duct: { hw: 1.55, hd: 0.45, h: 0.9, solid: true, weight: 5 },
  pipes: { hw: 1.0, hd: 0.3, h: 1.0, solid: true, weight: 4 },
  skylight: { hw: 1.1, hd: 0.8, h: 0.7, solid: true, weight: 4 },
  acunit: { hw: 0.55, hd: 0.25, h: 0.9, solid: true, weight: 5 },
  watertower: { hw: 1.6, hd: 1.6, h: 5.2, solid: true, weight: 1 },
  containers_A: { hw: 3.1, hd: 1.3, h: 2.6, solid: true, weight: 4 },
  containers_B: { hw: 3.1, hd: 1.3, h: 2.6, solid: true, weight: 3 },
  cargo_A_stacked: { hw: 1.1, hd: 1.1, h: 2.2, solid: true, weight: 4 },
  cargodepot_A: { hw: 2.6, hd: 2.6, h: 2.8, solid: true, weight: 2 },
  dumpster: { hw: 1.2, hd: 0.7, h: 1.5, solid: true, weight: 3 },
  box_A: { hw: 0.5, hd: 0.5, h: 1.0, solid: true, weight: 3 },
  box_B: { hw: 0.5, hd: 0.5, h: 0.6, solid: true, weight: 2 },
  solarpanel: { hw: 1.4, hd: 1.0, h: 0.9, solid: false, weight: 3 },
  windturbine_low: { hw: 0.4, hd: 0.4, h: 5.5, solid: false, weight: 2 },
  lights: { hw: 0.4, hd: 0.4, h: 3.5, solid: false, weight: 3 },
  streetlight: { hw: 0.3, hd: 0.3, h: 4.5, solid: false, weight: 2 },
  bench: { hw: 0.9, hd: 0.4, h: 0.9, solid: false, weight: 2 },
  trash_A: { hw: 0.4, hd: 0.4, h: 1.0, solid: false, weight: 2 },
  rocks_A: { hw: 1.0, hd: 1.0, h: 0.8, solid: false, weight: 1 },
};
export interface Prop {
  id: number;
  roof: number;
  kind: PropKind;
  x: number;
  z: number;
  /** Yaw in radians. */
  rot: number;
  /** Collision box: half extents and top height (absolute). */
  hw: number;
  hd: number;
  h: number;
  solid: boolean;
}

/** Roof surface styles: each roof draws one, so no two neighbours read the same. */
export type RoofStyle = "gravel" | "painted" | "panels" | "copper" | "brick";
export const ROOF_STYLES: RoofStyle[] = ["gravel", "painted", "panels", "copper", "brick"];

export interface Arena {
  seed: string;
  roofs: Roof[];
  props: Prop[];
  styles: RoofStyle[];
  /** Neon accent hue (0..1) per roof: the parapet strip, the roof number, the beacon tint. */
  hues: number[];
}

/** Neon hues: cyan, magenta, violet, blue, teal, pink. Nothing near the hot-roof orange (0.05). */
export const NEON_HUES = [0.52, 0.86, 0.75, 0.6, 0.47, 0.92] as const;

export function generateArena(seed: string): Arena {
  const rng = new Rng(hashSeed(seed));
  const cell = ARENA_SIZE / ROOF_GRID;
  const roofs: Roof[] = [];
  for (let r = 0; r < ROOF_GRID; r++) {
    for (let c = 0; c < ROOF_GRID; c++) {
      const id = r * ROOF_GRID + c;
      // Half-size 5–11 m leaves a 8–20 m gap to the neighbours in a 30 m cell; jitter the
      // centre so the grid does not read as one, and keep every roof inside the city.
      const hw = rng.range(5, 11);
      const hd = rng.range(5, 11);
      const jx = rng.range(-1, 1) * (cell / 2 - hw - 3);
      const jz = rng.range(-1, 1) * (cell / 2 - hd - 3);
      const x = -ARENA_SIZE / 2 + cell * (c + 0.5) + jx;
      const z = -ARENA_SIZE / 2 + cell * (r + 0.5) + jz;
      // Heights cluster: a tall core in the middle, lower edges, so sightlines and grapple
      // angles vary without any roof being unreachable (max 36 m rise across a 30 m cell is
      // too steep, so neighbours differ by at most 14 m).
      const centre = Math.hypot(c - 1.5, r - 1.5);
      const h = Math.round(14 + (2.1 - centre) * 8 + rng.range(-6, 6));
      roofs.push({ id, x, z, hw, hd, h: Math.max(10, Math.min(48, h)) });
    }
  }
  // Clamp neighbour height steps to 14 m so every roof is grappleable from a neighbour.
  for (let pass = 0; pass < 3; pass++) {
    for (const a of roofs) {
      for (const b of roofs) {
        if (a.id >= b.id) continue;
        if (Math.abs(a.x - b.x) > cell * 1.1 || Math.abs(a.z - b.z) > cell * 1.1) continue;
        const diff = a.h - b.h;
        if (diff > 14) a.h = b.h + 14;
        else if (diff < -14) b.h = a.h + 14;
      }
    }
  }
  // Dressing: three to six props per roof, inside the parapet, never on top of each other, and
  // never in the middle third so there is always a lane to fight across.
  const props: Prop[] = [];
  const kinds = (Object.keys(PROP_SPECS) as PropKind[]).filter((k) => PROP_SPECS[k].weight > 0);
  const totalWeight = kinds.reduce((a, k) => a + PROP_SPECS[k].weight, 0);
  const pick = (): PropKind => {
    let r = rng.range(0, totalWeight);
    for (const k of kinds) {
      r -= PROP_SPECS[k].weight;
      if (r <= 0) return k;
    }
    return kinds[0]!;
  };
  for (const r of roofs) {
    // The lamp pole first, in the south-west corner inside the parapet, so the random props
    // keep clear of it.
    const lamp = PROP_SPECS.lamppost;
    // 2.6 m in: hook points clamp to 1.5 m inside the edge, and nobody should land on the pole.
    props.push({ id: props.length, roof: r.id, kind: "lamppost", x: r.x - r.hw + 2.6, z: r.z + r.hd - 2.6, rot: 0, hw: lamp.hw, hd: lamp.hd, h: r.h + lamp.h, solid: true });
    const n = 3 + rng.int(4);
    for (let i = 0; i < n; i++) {
      const kind = pick();
      const spec = PROP_SPECS[kind];
      if (spec.hw * 2 > r.hw * 1.2 || spec.hd * 2 > r.hd * 1.2) continue;
      let placed = false;
      for (let attempt = 0; attempt < 8 && !placed; attempt++) {
        const rot = rng.int(4) * (Math.PI / 2);
        const swap = rot === Math.PI / 2 || rot === (3 * Math.PI) / 2;
        const hw = swap ? spec.hd : spec.hw;
        const hd = swap ? spec.hw : spec.hd;
        const x = r.x + rng.range(-(r.hw - hw - 0.8), r.hw - hw - 0.8);
        const z = r.z + rng.range(-(r.hd - hd - 0.8), r.hd - hd - 0.8);
        if (Math.abs(x - r.x) < r.hw * 0.3 && Math.abs(z - r.z) < r.hd * 0.3) continue;
        const clash = props.some((p) => p.roof === r.id && Math.abs(p.x - x) < p.hw + hw + 0.6 && Math.abs(p.z - z) < p.hd + hd + 0.6);
        if (clash) continue;
        props.push({ id: props.length, roof: r.id, kind, x, z, rot, hw, hd, h: r.h + spec.h, solid: spec.solid });
        placed = true;
      }
    }
  }
  const styles = roofs.map((r) => ROOF_STYLES[(r.id * 7 + rng.int(5)) % ROOF_STYLES.length]!);
  const hues = roofs.map(() => NEON_HUES[rng.int(6)]!);
  return { seed, roofs, props, styles, hues };
}

/** Solid props on a roof, as boxes standing on it. */
export function solidProps(arena: Arena, roofId: number): Prop[] {
  return arena.props.filter((p) => p.roof === roofId && p.solid);
}

/** The roof whose footprint (expanded by `pad`) contains (x, z), tallest first. */
export function roofAt(arena: Arena, x: number, z: number, pad = 0): Roof | null {
  let best: Roof | null = null;
  for (const r of arena.roofs) {
    if (Math.abs(x - r.x) <= r.hw + pad && Math.abs(z - r.z) <= r.hd + pad && (!best || r.h > best.h)) best = r;
  }
  return best;
}

/** The highest standable surface under (x, z) at or below `below`: a roof top or a solid prop top. */
export function groundAt(arena: Arena, x: number, z: number, below: number, pad = 0): { h: number; roof: number } | null {
  const r = roofAt(arena, x, z, pad);
  if (!r || r.h > below) return null;
  let h = r.h;
  for (const p of arena.props) {
    if (p.roof !== r.id || !p.solid || p.h > below) continue;
    if (Math.abs(x - p.x) <= p.hw + pad && Math.abs(z - p.z) <= p.hd + pad && p.h > h) h = p.h;
  }
  return { h, roof: r.id };
}

/**
 * Ray against the roof boxes: nearest entry distance, or null. Boxes run from the street up.
 * `skipPropsOfRoof` leaves that roof's props out of the cast (the hook ignores the furniture on
 * the roof you stand on); line-of-sight callers keep every box.
 */
export function rayRoof(arena: Arena, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, skipPropsOfRoof = -1): { roof: Roof; prop?: Prop; distance: number; x: number; y: number; z: number } | null {
  let best: { roof: Roof; prop?: Prop; distance: number; x: number; y: number; z: number } | null = null;
  const boxes: { roof: Roof; prop?: Prop; mins: number[]; maxs: number[] }[] = [];
  for (const r of arena.roofs) boxes.push({ roof: r, mins: [r.x - r.hw, STREET_Y - 20, r.z - r.hd], maxs: [r.x + r.hw, r.h, r.z + r.hd] });
  for (const p of arena.props) {
    if (!p.solid || p.roof === skipPropsOfRoof) continue;
    const r = arena.roofs[p.roof]!;
    boxes.push({ roof: r, prop: p, mins: [p.x - p.hw, r.h, p.z - p.hd], maxs: [p.x + p.hw, p.h, p.z + p.hd] });
  }
  for (const { roof: r, prop, mins, maxs } of boxes) {
    let tmin = 0;
    let tmax = max;
    const o = [ox, oy, oz];
    const d = [dx, dy, dz];
    let ok = true;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]!) < 1e-9) {
        if (o[i]! < mins[i]! || o[i]! > maxs[i]!) {
          ok = false;
          break;
        }
        continue;
      }
      let t1 = (mins[i]! - o[i]!) / d[i]!;
      let t2 = (maxs[i]! - o[i]!) / d[i]!;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) {
        ok = false;
        break;
      }
    }
    if (!ok || tmin > max) continue;
    if (!best || tmin < best.distance) best = prop ? { roof: r, prop, distance: tmin, x: ox + dx * tmin, y: oy + dy * tmin, z: oz + dz * tmin } : { roof: r, distance: tmin, x: ox + dx * tmin, y: oy + dy * tmin, z: oz + dz * tmin };
  }
  return best;
}

export function createArenaBody(x: number, y: number, z: number): Body {
  return { x, y, z, vx: 0, vy: 0, vz: 0, floor: 0, grounded: true, fallFrom: y, anchored: false, anchorX: 0, anchorY: 0, anchorZ: 0, lineCooldown: 0 };
}


/**
 * Where a grapple from the eyes along (yaw, pitch) would bite, within range. A hook on a wall
 * near the top snaps onto the roof, 1.5 m in from the edge and a little above it: the rope
 * then carries you over the ledge instead of leaving you hanging under it.
 */
export function grappleTarget(arena: Arena, body: Body, yaw: number, pitch: number): { x: number; y: number; z: number } | null {
  const cy = Math.cos(pitch);
  // The furniture on the roof you stand on never catches the hook: aiming at the next building
  // over a vent two metres ahead used to hook the vent, land you on it, and (for the bots,
  // which keep walking) drop you off the edge. Thirteen of sixty test climbs died that way.
  const hit = rayRoof(arena, body.x, body.y + EYE_HEIGHT, body.z, -Math.sin(yaw) * cy, Math.sin(pitch), Math.cos(yaw) * cy, GRAPPLE_RANGE, body.grounded ? body.floor : -1);
  if (!hit) return null;
  if (hit.prop && hit.prop.kind !== "lamppost") {
    // A hook on a water tower or a container climbs to its top. A lamp pole is too thin to stand on.
    const p = hit.prop;
    return { x: Math.max(p.x - p.hw + 0.4, Math.min(p.x + p.hw - 0.4, hit.x)), y: p.h + 0.6, z: Math.max(p.z - p.hd + 0.4, Math.min(p.z + p.hd - 0.4, hit.z)) };
  }
  const r = hit.roof;
  // Any hook on a building takes you to its roof: a hit on a wall climbs to the ledge above it.
  const ix = Math.max(r.x - r.hw + 1.5, Math.min(r.x + r.hw - 1.5, hit.x + (r.x - hit.x) * 0.15));
  const iz = Math.max(r.z - r.hd + 1.5, Math.min(r.z + r.hd - 1.5, hit.z + (r.z - hit.z) * 0.15));
  // Keep the landing clear of every solid prop: arriving inside a box got the body shoved, often
  // off the edge (most bot street deaths were this).
  const land = clearLanding(arena, r, ix, iz);
  return { x: land.x, y: r.h + 0.6, z: land.z };
}

/** Radius a hook landing keeps from a solid prop's box: the body radius plus a step. */
export const HOOK_CLEARANCE = 0.9;

/** Distance from (x, z) to the nearest solid prop box on the roof (Infinity with none). */
export function propClearance(arena: Arena, roofId: number, x: number, z: number): number {
  let c = Infinity;
  for (const p of arena.props) {
    if (p.roof !== roofId || !p.solid) continue;
    c = Math.min(c, Math.max(Math.abs(p.x - x) - p.hw, Math.abs(p.z - z) - p.hd));
  }
  return c;
}

/**
 * The hook landing nearest to (x, z) that keeps HOOK_CLEARANCE from every solid prop: the point
 * itself when it already does, else the nearest of the candidates just outside each prop's
 * clearance box (edges and corners) and the roof centre, clamped 1 m inside the parapet. If no
 * candidate is fully clear the most-clear one wins. Deterministic, so client and server agree.
 */
export function clearLanding(arena: Arena, r: Roof, x: number, z: number): { x: number; z: number } {
  if (propClearance(arena, r.id, x, z) >= HOOK_CLEARANCE) return { x, z };
  const cx = (v: number) => Math.max(r.x - r.hw + 1.0, Math.min(r.x + r.hw - 1.0, v));
  const cz = (v: number) => Math.max(r.z - r.hd + 1.0, Math.min(r.z + r.hd - 1.0, v));
  const cands: [number, number][] = [[r.x, r.z]];
  for (const p of arena.props) {
    if (p.roof !== r.id || !p.solid) continue;
    const ex = p.hw + HOOK_CLEARANCE + 0.05;
    const ez = p.hd + HOOK_CLEARANCE + 0.05;
    cands.push([p.x + ex, z], [p.x - ex, z], [x, p.z + ez], [x, p.z - ez], [p.x + ex, p.z + ez], [p.x - ex, p.z + ez], [p.x + ex, p.z - ez], [p.x - ex, p.z - ez]);
  }
  let best = { x, z, score: -Infinity };
  for (const [ax, az] of cands) {
    const px = cx(ax);
    const pz = cz(az);
    const c = propClearance(arena, r.id, px, pz);
    const score = c >= HOOK_CLEARANCE ? 1000 - Math.hypot(px - x, pz - z) : c;
    if (score > best.score) best = { x: px, z: pz, score };
  }
  return { x: best.x, z: best.z };
}

/**
 * World direction of a move input. Right-handed: forward is (-sin yaw, cos yaw), so right is
 * (-cos yaw, -sin yaw). The sim and everything that predicts where a move goes (the bots' edge
 * guard) share this one function; a second copy with its own signs is how bots strafed off roofs.
 */
export function moveDirection(yaw: number, mx: number, mz: number): { x: number; z: number } {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return { x: -mx * cos - mz * sin, z: -mx * sin + mz * cos };
}

/**
 * One fixed step on the rooftops. Roofs are solid boxes: walk on tops, slide along walls, mantle
 * a ledge within reach while airborne, grapple to any face within range. Below the street is
 * death; the city edge is a wall.
 */
export function stepArenaBody(arena: Arena, body: Body, input: MoveInput, dt: number): StepResult {
  const result: StepResult = { fallDamage: 0, died: false, attached: false };
  const pitch = input.pitch ?? 0;
  let mx = input.moveX;
  let mz = input.moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  const { x: wx, z: wz } = moveDirection(input.yaw, mx, mz);

  if (body.lineCooldown > 0) body.lineCooldown = Math.max(0, body.lineCooldown - dt);
  if (input.line) {
    if (!body.anchored && body.lineCooldown === 0) {
      const a = grappleTarget(arena, body, input.yaw, pitch);
      if (a) {
        body.anchored = true;
        body.anchorX = a.x;
        body.anchorY = a.y;
        body.anchorZ = a.z;
        result.attached = true;
        // A hook thrown from the ground hops you off it, so the pull is never cancelled by the
        // landing rule on the same roof you are leaving.
        if (body.grounded && a.y > body.y + 0.3) {
          body.vy = Math.max(body.vy, 4);
          body.grounded = false;
          body.fallFrom = body.y;
        }
      }
    }
  } else if (body.anchored) {
    body.anchored = false;
    body.lineCooldown = LINE_COOLDOWN;
  }

  if (body.anchored) {
    const dx = body.anchorX - body.x;
    const dy = body.anchorY + 0.5 - body.y;
    const dz = body.anchorZ - body.z;
    const dist = Math.hypot(dx, dy, dz);
    // Arrived: within a metre of the hook, or close and already over standing room at its height
    // and a full metre inside the parapet. The hook itself sits 1.5 m in, but the early release
    // could fire 2.6 m short of it with the body over the last 20 cm of roof; a touch of air
    // control or the residual swing then carried it off the edge during the half-second drop.
    const over = groundAt(arena, body.x, body.z, body.y + 0.6, 0);
    const overRoof = over ? arena.roofs[over.roof]! : null;
    const inside = overRoof !== null && Math.abs(body.x - overRoof.x) <= overRoof.hw - 1.0 && Math.abs(body.z - overRoof.z) <= overRoof.hd - 1.0;
    const arrived = dist <= 1.0 || (dist <= LINE_RELEASE_DISTANCE + 1.0 && over !== null && over.h >= body.anchorY - 1.2 && inside);
    if (arrived) {
      // Arrival: the hook reels you in and lets go gently, so you drop onto the roof instead of
      // sailing across it at rope speed and off the far edge.
      body.anchored = false;
      body.lineCooldown = LINE_COOLDOWN;
      body.vx *= 0.2;
      body.vz *= 0.2;
      body.vy = Math.min(body.vy, 1);
    } else {
      body.vx += (dx / dist) * LINE_PULL * dt;
      body.vy += (dy / dist) * LINE_PULL * dt;
      body.vz += (dz / dist) * LINE_PULL * dt;
      const s = Math.hypot(body.vx, body.vy, body.vz);
      // Brake over the last five metres so the landing reads as a landing.
      const cap = Math.max(5, Math.min(LINE_MAX_SPEED, dist * 3));
      if (s > cap) {
        body.vx *= cap / s;
        body.vy *= cap / s;
        body.vz *= cap / s;
      }
      body.grounded = false;
    }
  }

  if (body.grounded) {
    // Accelerate toward the wish velocity and brake toward rest: weight without mud.
    const tx = wx * ARENA_MOVE_SPEED;
    const tz = wz * ARENA_MOVE_SPEED;
    const wish = Math.hypot(tx, tz);
    const rate = (wish > 0.01 ? GROUND_ACCEL : GROUND_BRAKE) * dt;
    const dx = tx - body.vx;
    const dz = tz - body.vz;
    const d = Math.hypot(dx, dz);
    if (d <= rate) {
      body.vx = tx;
      body.vz = tz;
    } else {
      body.vx += (dx / d) * rate;
      body.vz += (dz / d) * rate;
    }
  } else if (!body.anchored) {
    body.vx += wx * ARENA_AIR_CONTROL * dt;
    body.vz += wz * ARENA_AIR_CONTROL * dt;
    const hs = Math.hypot(body.vx, body.vz);
    if (hs > LINE_MAX_SPEED) {
      body.vx *= LINE_MAX_SPEED / hs;
      body.vz *= LINE_MAX_SPEED / hs;
    }
  }
  const prevX = body.x;
  const prevZ = body.z;
  body.x += body.vx * dt;
  body.z += body.vz * dt;
  const edge = ARENA_SIZE / 2 + 6;
  body.x = Math.min(edge, Math.max(-edge, body.x));
  body.z = Math.min(edge, Math.max(-edge, body.z));

  // Vertical.
  const prevY = body.y;
  const wasGrounded = body.grounded;
  if (input.jump && body.grounded) {
    body.vy = ARENA_JUMP;
    body.grounded = false;
    body.fallFrom = body.y;
  }
  if (!body.anchored) body.vy += ARENA_GRAVITY * dt;
  body.y += body.vy * dt;
  if (body.y > body.fallFrom) body.fallFrom = body.y;

  // Walls: inside a roof's footprint below its top. Mantle if the ledge is within reach and we
  // are moving into it; otherwise push out through the nearest face, keeping the slide.
  const walls: { x: number; z: number; hw: number; hd: number; h: number; bottom: number }[] = [];
  for (const r of arena.roofs) walls.push({ x: r.x, z: r.z, hw: r.hw, hd: r.hd, h: r.h, bottom: r.h - 20 });
  for (const p of arena.props) if (p.solid) walls.push({ x: p.x, z: p.z, hw: p.hw, hd: p.hd, h: p.h, bottom: arena.roofs[p.roof]!.h });
  for (const r of walls) {
    const inX = Math.abs(body.x - r.x) < r.hw + PLAYER_RADIUS;
    const inZ = Math.abs(body.z - r.z) < r.hd + PLAYER_RADIUS;
    if (!inX || !inZ || body.y >= r.h - 0.3) continue;
    if (body.y + PLAYER_HEIGHT <= r.bottom) continue; // under the box entirely (a roof's box bottom is the street)
    // Came down through the top this tick: a landing, not a wall hit. The server steps at 30 Hz,
    // so any fall past 9 m/s crosses more than the 0.3 m wall threshold in one step; every hook
    // release two metres above a roof used to end with the body inside the building's box,
    // shoved out through its nearest face and into the street (the bots' main death). A body the
    // rope is still lifting keeps swinging through.
    if (prevY >= r.h - 0.01 && body.vy <= 0 && !(body.anchored && body.anchorY > body.y + 0.3)) {
      body.y = r.h;
      body.vy = 0;
      continue;
    }
    const wasOutside = Math.abs(prevX - r.x) >= r.hw + PLAYER_RADIUS || Math.abs(prevZ - r.z) >= r.hd + PLAYER_RADIUS;
    if (wasOutside && !wasGrounded && r.h - body.y <= MANTLE_REACH && r.h - body.y > -0.01) {
      body.y = r.h;
      body.vy = 0;
      break;
    }
    const px = r.hw + PLAYER_RADIUS - Math.abs(body.x - r.x);
    const pz = r.hd + PLAYER_RADIUS - Math.abs(body.z - r.z);
    if (px < pz) {
      body.x = r.x + Math.sign(body.x - r.x || 1) * (r.hw + PLAYER_RADIUS);
      body.vx = 0;
    } else {
      body.z = r.z + Math.sign(body.z - r.z || 1) * (r.hd + PLAYER_RADIUS);
      body.vz = 0;
    }
    // The rope survives wall contact: the hook sits above the ledge, so the pull carries the
    // body up the face and over it while the push-out keeps it from clipping through.
  }

  // Ground: the tallest roof or solid prop under the feet whose top is at or below where we were.
  const under = groundAt(arena, body.x, body.z, prevY + 0.05, PLAYER_RADIUS * 0.5);
  const top = under ? under.h : null;
  const snap = wasGrounded && body.vy <= 0 && top !== null && body.y > top && body.y - top <= 0.35;
  // An anchored body pulled toward a hook above it is never re-grounded mid-pull.
  const lifting = body.anchored && body.anchorY > body.y + 0.3;
  if (top !== null && body.vy <= 0 && (body.y <= top || snap) && !lifting) {
    body.y = top;
    body.vy = 0;
    body.grounded = true;
    body.floor = under!.roof;
    body.fallFrom = body.y;
  } else {
    if (wasGrounded) body.fallFrom = prevY;
    body.grounded = false;
    if (body.y < STREET_Y) result.died = true;
  }
  return result;
}
