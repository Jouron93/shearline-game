import { type Tower, segmentAt, groundHeight, floorBounds, overShaft } from "./tower.js";
import {
  FLOOR_HEIGHT,
  FLOORS,
  GRAVITY,
  JUMP_SPEED,
  MOVE_SPEED,
  PLAYER_RADIUS,
  PLAYER_HEIGHT,
  SAFE_FALL_FLOORS,
  FALL_DAMAGE_PER_FLOOR,
} from "./constants.js";

export interface MoveInput {
  moveX: number; // -1..1, camera-relative strafe
  moveZ: number; // -1..1, camera-relative forward (+ = forward)
  jump: boolean;
  yaw: number; // radians, camera yaw; movement is relative to it
  /** Camera pitch, radians. Only the Line reads it. */
  pitch?: number;
  /** Hold to fire and keep the anchor Line. */
  line?: boolean;
}

export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  floor: number;
  grounded: boolean;
  /** Highest y reached since last grounded; used for fall damage. */
  fallFrom: number;
  /** Anchor Line state. */
  anchored: boolean;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  /** Seconds until the Line may fire again. */
  lineCooldown: number;
}

export interface StepResult {
  /** Fall damage to apply this step (0 if none). */
  fallDamage: number;
  /** Fell into the shaft or below the tower. */
  died: boolean;
  /** The Line attached this step. */
  attached: boolean;
}

export const LINE_RANGE = 28;
export const LINE_PULL = 34; // m/s² toward the anchor
export const LINE_MAX_SPEED = 15;
export const LINE_RELEASE_DISTANCE = 1.6;
/** The rope breaks once the body has swung past 90° (Apex's rule: that break is the swing). */
export const LINE_BREAK_DOT = 0;
/** Seconds the Line cannot be fired again after a release. */
export const LINE_COOLDOWN = 2.5;
export const AIR_CONTROL = 6; // m/s² of steering while airborne

export function createBody(x: number, z: number, floor: number): Body {
  const y = floor * FLOOR_HEIGHT;
  return { x, y, z, vx: 0, vy: 0, vz: 0, floor, grounded: true, fallFrom: y, anchored: false, anchorX: 0, anchorY: 0, anchorZ: 0, lineCooldown: 0 };
}

/**
 * Ground under a point: searches from `floor` downward for the first segment with ground at or
 * below y. Returns null over the shaft or when nothing is below.
 */
export function groundBelow(tower: Tower, x: number, z: number, y: number, floor: number, gone: ReadonlySet<number>): { height: number; floor: number } | null {
  if (overShaft(x, z)) return null;
  for (let f = Math.min(floor, FLOORS - 1); f >= 0; f--) {
    const seg = segmentAt(tower, x, z, f);
    if (!seg) return null;
    let h = groundHeight(seg, x, z, gone);
    // A ramp is a slope laid over its slot: its slab is still there underneath. Walking into
    // the high end from the side puts you on the slab, not through the floor (round 16: three
    // bots died in the shaft on the vault floor doing exactly that).
    if (h !== null && h > y + 0.05 && seg.kind === "ramp") h = seg.floor * FLOOR_HEIGHT;
    if (h !== null && h <= y + 0.05) return { height: h, floor: f };
  }
  return null;
}

/** Aim direction from yaw/pitch (camera convention: yaw 0 looks toward +z). */
export function aimVector(yaw: number, pitch: number): { x: number; y: number; z: number } {
  const c = Math.cos(pitch);
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: Math.cos(yaw) * c };
}

/**
 * Where the Line lands: the first standing slab the aim ray crosses within LINE_RANGE, found by
 * intersecting the ray with every floor plane and checking the hit lies on standing ground.
 * Deterministic, so the client predicts it with the same call.
 */
export function resolveAnchor(tower: Tower, body: Body, yaw: number, pitch: number, gone: ReadonlySet<number>): { x: number; y: number; z: number } | null {
  const dir = aimVector(yaw, pitch);
  const ox = body.x;
  const oy = body.y + PLAYER_HEIGHT * 0.8;
  const oz = body.z;
  let best: { x: number; y: number; z: number; d: number } | null = null;
  for (let f = 0; f < FLOORS; f++) {
    const planeY = f * FLOOR_HEIGHT;
    if (Math.abs(dir.y) < 1e-4) continue;
    const t = (planeY - oy) / dir.y;
    if (t <= 0.5 || t > LINE_RANGE) continue;
    const hx = ox + dir.x * t;
    const hz = oz + dir.z * t;
    const seg = segmentAt(tower, hx, hz, f);
    if (!seg) continue;
    const h = groundHeight(seg, hx, hz, gone);
    if (h === null || Math.abs(h - planeY) > 0.6) continue;
    if (!best || t < best.d) best = { x: hx, y: h, z: hz, d: t };
  }
  // Aiming level: also try the outer wall ring at this floor's height (hooking the far side).
  if (!best && Math.abs(dir.y) < 0.35) {
    const { min, max } = floorBounds();
    for (let t = 2; t <= LINE_RANGE; t += 0.5) {
      const hx = ox + dir.x * t;
      const hz = oz + dir.z * t;
      if (hx < min || hx > max || hz < min || hz > max) break;
      const seg = segmentAt(tower, hx, hz, body.floor);
      if (!seg || overShaft(hx, hz)) continue;
      const h = groundHeight(seg, hx, hz, gone);
      if (h === null) continue;
      if (t > 6) {
        best = { x: hx, y: h, z: hz, d: t };
        break;
      }
    }
  }
  return best ? { x: best.x, y: best.y, z: best.z } : null;
}

/** One fixed step of the kinematic controller. Deterministic given identical inputs. */
export function stepBody(tower: Tower, body: Body, input: MoveInput, dt: number, gone: ReadonlySet<number>): StepResult {
  const result: StepResult = { fallDamage: 0, died: false, attached: false };
  const pitch = input.pitch ?? 0;

  // Camera-relative wish direction, normalised so diagonals are not faster.
  let mx = input.moveX;
  let mz = input.moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  // Right-handed: forward is (-sin yaw, cos yaw), so right is (-cos yaw, -sin yaw).
  const wx = -mx * cos - mz * sin;
  const wz = -mx * sin + mz * cos;

  // Line: attach on press (off cooldown), keep while held, break past 90°, release otherwise.
  if (body.lineCooldown > 0) body.lineCooldown = Math.max(0, body.lineCooldown - dt);
  if (input.line) {
    if (!body.anchored && body.lineCooldown === 0) {
      const a = resolveAnchor(tower, body, input.yaw, pitch, gone);
      if (a) {
        body.anchored = true;
        body.anchorX = a.x;
        body.anchorY = a.y;
        body.anchorZ = a.z;
        result.attached = true;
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
    const speed = Math.hypot(body.vx, body.vy, body.vz);
    const toward = speed > 1 ? (body.vx * dx + body.vy * dy + body.vz * dz) / (speed * dist) : 1;
    if (dist <= LINE_RELEASE_DISTANCE || toward < LINE_BREAK_DOT) {
      body.anchored = false;
      body.lineCooldown = LINE_COOLDOWN;
    } else {
      body.vx += (dx / dist) * LINE_PULL * dt;
      body.vy += (dy / dist) * LINE_PULL * dt;
      body.vz += (dz / dist) * LINE_PULL * dt;
      const speed = Math.hypot(body.vx, body.vy, body.vz);
      if (speed > LINE_MAX_SPEED) {
        body.vx *= LINE_MAX_SPEED / speed;
        body.vy *= LINE_MAX_SPEED / speed;
        body.vz *= LINE_MAX_SPEED / speed;
      }
      body.grounded = false;
    }
  }

  if (body.grounded) {
    body.vx = wx * MOVE_SPEED;
    body.vz = wz * MOVE_SPEED;
  } else if (!body.anchored) {
    body.vx += wx * AIR_CONTROL * dt;
    body.vz += wz * AIR_CONTROL * dt;
    const hs = Math.hypot(body.vx, body.vz);
    if (hs > LINE_MAX_SPEED) {
      body.vx *= LINE_MAX_SPEED / hs;
      body.vz *= LINE_MAX_SPEED / hs;
    }
  }
  body.x += body.vx * dt;
  body.z += body.vz * dt;

  // Outer walls.
  const { min, max } = floorBounds();
  body.x = Math.min(max - PLAYER_RADIUS, Math.max(min + PLAYER_RADIUS, body.x));
  body.z = Math.min(max - PLAYER_RADIUS, Math.max(min + PLAYER_RADIUS, body.z));

  // Vertical.
  const prevY = body.y;
  const wasGrounded = body.grounded;
  if (input.jump && body.grounded) {
    body.vy = JUMP_SPEED;
    body.grounded = false;
    body.fallFrom = body.y;
  }
  if (!body.anchored) body.vy += GRAVITY * dt;
  body.y += body.vy * dt;
  if (body.y > body.fallFrom) body.fallFrom = body.y;

  // Highest ground at or below where we were (plus a step allowance when walking, so ramps
  // that rise under our feet still count). Landing happens when we are at or below it.
  const probe = wasGrounded ? prevY + 0.6 : prevY + 0.05;
  const startFloor = Math.max(0, Math.min(FLOORS - 1, Math.floor(probe / FLOOR_HEIGHT)));
  const ground = groundBelow(tower, body.x, body.z, probe, startFloor, gone);
  const snap = wasGrounded && body.vy <= 0 && ground !== null && body.y > ground.height && body.y - ground.height <= 0.35;
  if (ground && body.vy <= 0 && (body.y <= ground.height || snap)) {
    if (!wasGrounded) {
      const floorsFallen = (body.fallFrom - ground.height) / FLOOR_HEIGHT;
      const extra = floorsFallen - SAFE_FALL_FLOORS;
      if (extra > 0) result.fallDamage = Math.round(extra * FALL_DAMAGE_PER_FLOOR);
    }
    body.y = ground.height;
    body.vy = 0;
    body.grounded = true;
    if (body.anchored) body.lineCooldown = LINE_COOLDOWN;
    body.anchored = false;
    body.floor = ground.floor;
    body.fallFrom = body.y;
  } else {
    if (wasGrounded) body.fallFrom = prevY;
    body.grounded = false;
    body.floor = Math.max(0, Math.min(FLOORS - 1, Math.floor(body.y / FLOOR_HEIGHT + 1e-6)));
    if (body.y < -FLOOR_HEIGHT) result.died = true;
  }

  return result;
}
