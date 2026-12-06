---
name: game-audio
description: Web Audio for SHEARLINE — the Pulse beat scheduler, synthesised one-shots, the master limiter and hand sidechain, positional sound (PannerNode, listener on the camera, the flat footstep law), voice ducking, recording the mix into clips, autoplay rules, and the budget for how many panners and HRTF voices a frame can afford. Use for any sound, music, mix or audio-performance change.
---

# Game audio (Web Audio, all synthesised)

Everything in `packages/client/src/audio/pulse.ts` is oscillators, a one-second noise buffer and
gain envelopes. Nothing is downloaded, nothing needs a licence. Keep it that way unless a source
and licence are recorded in `docs/research/PRIOR_GAMES.md`.

## Graph

`one-shots → fx gain ┐`
`beat (kick, hat) → beat gain ┴→ master gain → DynamicsCompressor (−12 dB, 8:1, 3 ms) → destination`
plus a `MediaStreamDestination` tap for clip recording (`captureStream()`).

- **Autoplay**: the context exists at load but `master` is 0 until the first gesture; `sync()`
  ramps it over 0.4 s when the match goes live. Never `resume()` from a timer.
- **Scheduler**: a 25 ms `setInterval` looks ahead and schedules hits against
  `ctx.currentTime` from the shared beat grid, so main-thread hitches never move the beat.
- **Sidechain by hand**: `duck(depth)` drops the beat gain and ramps back in 300 ms under a
  shot, a shear or a hurt. Voice chat ducks the whole master.

## Positional sound

- `pulse.listen(x, y, z, fx, fy, fz)` every frame from the camera (AudioParam targets, 20 ms).
- A one-shot with a position gets its own `PannerNode` (`equalpower`, inverse distance) feeding
  a lowpass that closes with distance (`9000 − 180·d` Hz, floor 1.2 kHz): level says something
  happened, timbre says how far. Beyond 90 m (36 m for steps) the one-shot is skipped entirely.
- **Two distance laws.** Shots and shears are spectacle: ref 4 m, rolloff 1. Footsteps are
  information ("someone is on my floor"): ref 8 m, rolloff 0.3, so a step 20 m away is 3 dB down
  instead of 13 (Banana Shipment measured the 1/r law burying steps under the ambience).
- HRTF is a convolution per voice and is reserved for a handful of critical sources on desktop;
  SHEARLINE uses `equalpower` everywhere and spends the budget on more voices.
- Budget: ≤ 16 positional voices alive at once; a step is 110 ms, a shear 1 s. Mobile tier can
  halve the step rate (every 1.6 m) before anything else.

## Recipes (from `pulse.ts`)

| event | recipe |
| --- | --- |
| kick | sine 150 → 40 Hz over 120 ms, gain by `intensity` |
| hat | bandpassed noise 6.5 kHz, 50 ms |
| shot | noise burst 1.8 kHz 80 ms + triangle 180 → 60 Hz, pitch ±10 %, duck 0.7 |
| whip (Line) | sawtooth 300 → 1400 Hz 140 ms + noise 4 kHz |
| crack | square 900 → 1500 Hz 80 ms, positional |
| shear | sine 60 → 28 Hz 600 ms, 1 s tail, duck 0.35, positional |
| step | sine 72 → 48 Hz 60 ms + noise 620 Hz 50 ms, pitch ±10 % |
| land | sine 80 → 36 Hz 160 ms + noise 500 Hz; heavier when the drop was > 6 m |

Pitch variance of ±10 % on anything that repeats, or it fatigues within a minute.

## Proof

`node tools/e2e/probe.mjs` must show no `AudioContext` errors beyond the autoplay warning;
`node tools/e2e/probe-clip.mjs` must still produce a clip with sound; the match e2e keeps
passing. Listen with headphones once: left/right and near/far must read without looking.
