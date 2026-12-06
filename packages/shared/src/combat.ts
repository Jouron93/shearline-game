import { PLAYER_HEIGHT, PLAYER_RADIUS } from "./constants.js";

export interface Weapon {
  id: "bolt" | "burst" | "lance";
  name: string;
  damage: number;
  /** Seconds between shots. */
  cooldown: number;
  range: number;
  /** Multiplier on head hits. */
  headshot: number;
  magazine: number;
  reload: number;
}

export const WEAPONS: Record<Weapon["id"], Weapon> = {
  bolt: { id: "bolt", name: "Bolt", damage: 32, cooldown: 0.3, range: 50, headshot: 1.6, magazine: 10, reload: 1.4 },
  burst: { id: "burst", name: "Burst", damage: 9, cooldown: 0.085, range: 30, headshot: 1.3, magazine: 32, reload: 1.9 },
  lance: { id: "lance", name: "Lance", damage: 82, cooldown: 1.15, range: 90, headshot: 1.5, magazine: 3, reload: 2.4 },
};

export interface Capsule {
  x: number;
  y: number; // feet
  z: number;
}

export interface Ray {
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number; // normalised
}

export interface Hit {
  distance: number;
  head: boolean;
}

/**
 * Ray against a vertical capsule approximated as a cylinder with hemispherical caps collapsed to a
 * vertical segment test: closest approach between the ray and the capsule's core segment.
 */
export function rayCapsule(ray: Ray, cap: Capsule, maxDistance: number): Hit | null {
  const r = PLAYER_RADIUS;
  const coreBottom = cap.y + r;
  const coreTop = cap.y + PLAYER_HEIGHT - r;
  // Solve for ray parameter s and segment parameter u minimising distance between
  // P(s) = O + sD and Q(u) = (cx, u, cz), u in [coreBottom, coreTop].
  const px = ray.ox - cap.x;
  const pz = ray.oz - cap.z;
  // Horizontal quadratic: |(px + s dx, pz + s dz)|^2 = r^2
  const a = ray.dx * ray.dx + ray.dz * ray.dz;
  const b = 2 * (px * ray.dx + pz * ray.dz);
  const c = px * px + pz * pz - r * r;
  let s: number;
  if (a < 1e-9) {
    if (c > 0) return null;
    s = 0;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    s = (-b - Math.sqrt(disc)) / (2 * a);
    if (s < 0) s = (-b + Math.sqrt(disc)) / (2 * a);
    if (s < 0) return null;
  }
  const yAt = ray.oy + s * ray.dy;
  if (yAt < cap.y || yAt > cap.y + PLAYER_HEIGHT) {
    // Check the caps: ray vs sphere at the nearer core end.
    const cy = yAt < cap.y ? coreBottom : coreTop;
    const sx = ray.ox - cap.x;
    const sy = ray.oy - cy;
    const sz = ray.oz - cap.z;
    const bb = 2 * (sx * ray.dx + sy * ray.dy + sz * ray.dz);
    const cc = sx * sx + sy * sy + sz * sz - r * r;
    const disc = bb * bb - 4 * cc;
    if (disc < 0) return null;
    s = (-bb - Math.sqrt(disc)) / 2;
    if (s < 0) return null;
  }
  if (s > maxDistance) return null;
  const hitY = ray.oy + s * ray.dy;
  return { distance: s, head: hitY >= cap.y + PLAYER_HEIGHT - 0.3 };
}

export function damageFor(weapon: Weapon, hit: Hit): number {
  return Math.round(weapon.damage * (hit.head ? weapon.headshot : 1));
}
