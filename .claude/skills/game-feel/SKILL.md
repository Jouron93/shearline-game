---
name: game-feel
description: Game feel and juice for SHEARLINE — trauma screen shake, hitstop, damage flash, camera lead and FOV, squash and stretch, feedback layering (one primary and one support channel), haptics on a gamepad, the numbers to start from, and the accessibility switch that turns motion off. Use when a moment feels flat, when adding any new verb or hit, or when tuning the camera.
---

# Game feel

Feel is timing. The engine already has the primitives in `packages/client/src/feel.ts`
(`Feel`: trauma shake, `flash()`, `hitstop(ms)`, `offset(dt, now)`), `gamepad.ts` (`jolt`), the
Pulse (`duck`), and the camera in `main.ts` (over-the-shoulder, ceiling clamp, FOV 70 → 82 on
the Line, lerp 18/s, death cam 3.5 s).

## Numbers to start from (then tune by eye, not by argument)

| effect | start | where |
| --- | --- | --- |
| hitstop on your kill | 80 ms | `feel.hitstop(80)` |
| damage flash | 1 frame white, then fade | `feel.flash()` |
| shake | trauma², decays 1.4/s; hit adds `dmg/40` capped 0.6; shear adds `0.7·(1 − d/30)` | `feel.add` |
| haptics | jolt 90–220 ms, strength = trauma; never per frame (`playEffect` pre-empts) | `jolt` |
| camera lead | lerp 18/s toward the target; never hard-parented | `camBase.lerp` |
| FOV | +12° while the Line pulls, ease back in ~150 ms | `wantFov` |
| squash/stretch | 10–20 % on land, anchored at the feet (the origin is the floor, not the centre) | `PlayerView` |
| pitch variance | ±10 % on every repeating sound | `pulse.ts` |

## Layering rule

One primary channel and one support channel per event, never all at max. A kill: hitstop
(primary) + a short shake and a pad jolt (support). A shear: the sub drop (primary) + shake by
distance. A step: sound only. If three systems fire on one event, cut one.

## Anticipation, action, follow-through

Every new verb needs all three. Saw: the wind-up tick before the bite, the bite, the column
dust and the slab tilt after. Line: the whip, the pull with the FOV widening, the snap back on
release. Missing anticipation reads as lag; missing follow-through reads as weightless.

## Accessibility

`prefers-reduced-motion` and the settings `shake` toggle set `feel.reduced`, which zeroes shake
and the FOV kick but keeps hitstop and flash (they carry information, not motion). Haptics
follow the same switch. Never gate information behind a motion effect.

## Proof

Record a clip (`tools/e2e/probe-clip.mjs`) of the moment and watch it at half speed; the
primary channel must be visible in a single frame grab. The full e2e (`full.e2e.ts`) must still
pass with `reduced` on and off.
