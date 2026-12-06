# SHEARLINE / SKYHOOK

A browser multiplayer game prototype with a server-authoritative core. The repo holds two games that
share one engine: **SHEARLINE**, a 12-player extraction game in a tower that shears apart, and
**SKYHOOK**, a rooftop grapple arena that replaced it as the main direction after a playtest.
Both play from a link. There is no install and no account.

![SKYHOOK: first-person view on a rooftop at dusk](docs/research/playtest/skyhook_round12.png)

## The two games

**SHEARLINE** (`/`, server room `match`). Twelve players drop into a tower that shears apart on a
seeded clock, over six minutes. Loot deeper and it is richer and closer to death. There are four
extraction pods with four seats each round, and seats go to a sealed-bid auction paid in loot. Bots
fill rooms to twelve.

**SKYHOOK** (`/arena.html`, server room `arena`). A first-person arena shooter across the rooftops
of a city at dusk. The grapple is the only way between roofs, shields recharge Halo-style, and one
"Hot Roof" moves every 45 seconds so the lobby converges on it. Rules and build order are in
[`docs/SKYHOOK.md`](docs/SKYHOOK.md). It is the more developed of the two on this branch.

The design write-up is in [`docs/superpowers/specs/`](docs/superpowers/specs). The pivot from one
game to the other is recorded in `docs/SKYHOOK.md` and `docs/research/RESEARCH_LOG.md`.

## Stack

- `packages/shared`: deterministic simulation in plain TypeScript with no DOM. It covers the tower
  from a seed, the collapse schedule, movement and grapple, loot, the auction, hitscan combat and
  the rooftop map generator. It is unit-tested.
- `packages/server`: a Colyseus 0.18 authoritative server stepping at 30 Hz with buffered inputs,
  rewind lag compensation, bots, and SQLite persistence for SHEARLINE.
- `packages/client`: Vite and Three.js. It uses the WebGPU renderer with TSL shaders and falls back to
  WebGL 2 (`?renderer=webgl2|webgpu` forces one). It does client-side prediction on the Colyseus SDK,
  Web Audio synthesized sound, gamepad support with aim assist, instanced and LOD'd rooftop props,
  and meshopt and KTX2 compressed assets.
- `assets/blender`: Blender scripts and a headless glTF export pipeline (with LOD generation) for the
  original models. `tools/assets`: texture and LOD post-processing.
- `tools/load`: headless bot clients for full-round load tests. `tools/e2e`: Playwright
  two-browser tests and render probes.

## Run it

Requires Node 22 or newer.

```bash
npm install
npm run dev:server   # Colyseus on 127.0.0.1:2567
npm run dev:client   # Vite on 127.0.0.1:5173
```

Then open `http://127.0.0.1:5173/` for SHEARLINE or `http://127.0.0.1:5173/arena.html` for SKYHOOK.
`npm install` builds `better-sqlite3`, a native module, so a C++ toolchain may be needed.
Deployment notes for a free self-hosted setup (Colyseus behind a Cloudflare Tunnel) are in
[`docs/DEPLOY.md`](docs/DEPLOY.md). No hosted demo is running.

## Status and checks

This is a prototype built over about two weeks (2026-10-07 to 2026-10-19), not a finished game.
On this snapshot:

- `npm ci --ignore-scripts && npm test` passes: 13 test files, 96 tests (shared simulation, server
  store, client LOD, instancing and skinned-mesh merging).
- `npm run typecheck`, `npm run lint` and `npm run build` pass.
- Not re-run for this snapshot: the Playwright end-to-end tests, the load test and the GPU render
  probes. They need a browser, and for the probes a real GPU.
- Performance numbers in `docs/perf/` were measured on the author's machine (RTX 5080) and, for the
  rest, on a software-rendered box. They are one-machine measurements.

```bash
npm test
npm run typecheck
npm run lint
npm run load -- --rooms 2 --players 12
npm run e2e
```

## How it was built

The code was written with AI coding agents under human direction. What the repo itself shows:

- 107 of the original commits carry `Co-Authored-By: Claude Opus 4.7`. The agent skills used in
  that work are checked in under [`.claude/skills`](.claude/skills) (three.js, netcode, LOD,
  game feel, audio, Blender pipeline, GPU particles).
- 12 of the later commits (performance and asset work, 2026-10-13 to 2026-10-19) are committed under
  the identity `Foundry`, an automated agent identity. The commits do not record which model was
  behind it.
- `docs/research/RESEARCH_LOG.md` is the running log: design research, measurements and the
  decisions that came out of them. It mentions agent design and code reviews by Claude models and a
  Gemini model, and a look-review loop that scored real WebGPU frames with a Gemini model.
- The design spec and the pivot to SKYHOOK came from a human playtest; the
  first-person feel, bot behavior and netcode were then iterated against measured traces and tests.

This snapshot was exported without git history. A few internal working files (agent review dumps
and notes) were left out.

## Assets and licenses

Code is MIT (see [`LICENSE`](LICENSE)). Third-party assets keep their own licenses; see
[`assets/cc0/LICENSES.md`](assets/cc0/LICENSES.md). The models in `packages/client/public/models/`
and the audio in `packages/client/public/audio/` mix original work and third-party CC0 packs. That
file lists each asset, its source, and which license texts are or are not vendored here.
