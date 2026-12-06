# SHEARLINE — plan (2026-10-07)

## Context

Operator asked for an original, multiplayer, maximally addictive game using every free resource on this box (Blender, GPU, web research) and told me to decide. Literal AAA (hundreds of people, years) is not on the table; what is on the table is a **polished, original, server-authoritative multiplayer game whose loop is engineered from the retention research**, shipped as a link anyone can open. Prior art: an earlier Three.js Halo-style prototype (Sep 4, 91/91 checks verified) proves the browser-3D route works.

**Decisions (made, not open):**
- **Concept: SHEARLINE** — 12-player extraction inside a vertical tower that collapses on a seeded timeline during a 6-minute round. Loot deeper = richer = closer to death. Four extraction pods, 4 seats each round, won by **sealed-bid auction paid in loot** at T-60s. Originality checked: no shipped multiplayer game combines a collapsing tower, extraction, and auctioned seats (nearest: single-player jam game Tower Off; Dark and Darker's floor descent; Arena Breakout's gear-value gate).
- **Platform: browser.** Three.js 0.186 (WebGPURenderer, WebGL 2 fallback, TSL shaders) + Colyseus 0.18.9 authoritative Node server + CC0 kits (Kenney Modular Space Kit, Quaternius rigged characters) + Blender 4.5.10 headless glTF for custom pieces. Hosted on this PC behind a free Cloudflare Tunnel (`cloudflared`, `wrangler`, `gh` already installed and logged in). Operator pays nothing.
- **Repo**: its own git repo (this one).

## Why this loop is addictive (research → mechanic)

| Research finding | Mechanic in SHEARLINE |
| --- | --- |
| FTUE research: core play inside 60 s, "this is fun" by 90 s, defer accounts | Link → name → dropped into a match in <15 s, no account. First loot roll within 30 s of drop. Account prompt only after first extraction. |
| Vampire Survivors / Balatro: first meaningful choice fast; pageantry on reward | Vault opens with a Balatro-style ticking value reveal and escalating sound. |
| Arc Raiders: risk/reward + hard timer is the genre engine; soft failure keeps casuals | 9 floors, loot value scales with depth, floors die on a seeded clock; **safe pocket** keeps 1 item on death. |
| Near-miss and anticipation beat the reward itself | Floors crack 1.5 s before shearing; the collapse front is visible one floor below you. |
| Auction design: real opportunity cost, variable item value, information balance; "winning at the right price" is the skill | Seats cost loot you would otherwise keep; a seat is worth more to a loaded player; a public "pressure" gauge shows bid heat without amounts. Winning bid is burned. Losers get a ladder to a worse, later exit. |
| Friendslop (Peak, R.E.P.O., Meccha Chameleon): 20–30 min sessions, physics chaos, clip-able failure | Squads of 2–3 share one pod (all-or-none); death cam of the floor vanishing; one-click clip link. |
| Social ties are the strongest Day-30 predictor | Squad streaks and "your squad is queued" notifications. |
| Designed first failure beats avoided failure | First match guarantees one near-miss collapse and one successful safe-pocket extraction. |
| Arc Raiders Expedition: voluntary prestige beats forced wipes | "Descent" optional reset with permanent cosmetics after Depth Rating cap. |
| Ranked ladders drive session frequency; rank decay adds loss aversion | Depth Rating with seasonal soft reset and slow decay. |

## Architecture

```
collapse/
  package.json            npm workspaces; scripts: dev / test / e2e / assets / load
  packages/shared/        deterministic TypeScript sim, no DOM: kinematic movement, tower seed →
                          floor layout + collapse schedule, loot tables, auction resolve, damage
  packages/server/        colyseus 0.18.9, @colyseus/schema 5.0.36, better-sqlite3
                          LobbyRoom (queue, squads) · MatchRoom: schema()/t.* input types,
                          defineInput(MoveInput,{bufferMaxSize:64}), setFixedTimestep(step, 30),
                          allowRewindState({maxRewindMs:500}) + rewind.attachAll for hitscan,
                          bots fill the room to 12
  packages/client/        Vite 8 + three 0.186 + @colyseus/sdk 0.18.5: Predict.get(room) →
                          predict.reconciler (own body), predict.attachAll (remotes),
                          predict.spawns (projectiles), predict.tick(now) per frame;
                          WebGPURenderer, InstancedMesh per tile type, TSL for crack/collapse
                          shaders, Web Audio procedural SFX (reuse the halo project's synth),
                          HUD, auction panel, results, stash
  assets/cc0/             Kenney Modular Space Kit (floor kit), Quaternius Universal Base
                          Characters + animations, Poly Haven textures — licenses recorded
  assets/blend/           Blender sources for pods, vaults, debris (cell fracture), emblems
  tools/blender/export_glb.py   blender -b <file> -P export_glb.py -- --out <dir>
                          bpy.ops.export_scene.gltf(filepath=..., export_format='GLB',
                          export_apply=True, export_draco_mesh_compression_enable=True,
                          collection=..., export_animations=True, export_yup=True)
  tools/load/             headless @colyseus/sdk bots, 12 clients × N rooms, tick-overrun count
  tools/e2e/              Playwright 1.63: two Chromium contexts join, see, shoot, bid, extract
  deploy/                 cloudflared config (websocket on), Windows scheduled task, Pages deploy
```

- **Collapse is scheduled, not simulated.** The seed produces every floor segment's `collapseAt`; the server flips segments to "gone" and kills whoever stands on them. Client-side Rapier (`@dimforge/rapier3d-compat` 0.21) drives cosmetic debris only. Cheap, deterministic, replayable.
- **Server authoritative for everything that matters**: position, damage, loot, bids. Clients send inputs only. Other players' bag values never leave the server.
- **Persistence**: SQLite — anonymous device token + display name, stash, Depth Rating, squads, prestige. No passwords in v1.
- **Hosting**: server on a local RTX machine as a scheduled task; `cloudflared tunnel` exposes it (WebSockets pass through). Client static on Cloudflare Pages, falling back to the Node server serving `dist/`. Known risk: the tunnel adds 5–50 ms; lag compensation covers hitscan; RTT is measured at M8 and a direct port with Cloudflare DNS-only is the fallback if median RTT > 60 ms. Durable Objects rejected: the free plan's 100k requests/day dies under a 30 Hz input stream.
- **Optional AI asset lane** (not on the critical path): Hunyuan3D 2.0 fits the 5080's 16 GB for textured props; UniRig (MIT) for auto-rig. Kept behind a flag in `tools/`.

## Milestones (each ends with the listed verification; exit codes go in the report)

- **M0 scaffold** — workspaces, TypeScript, vitest, ESLint, `.gitignore`, README with licenses, GitHub repo. Verify: `npm test` green, `git push` ok.
- **M1 shared sim** — tower generator from seed (9 floors × 8 segments, ramps, vaults), collapse schedule, kinematic movement, loot tables with rarity, auction resolver. Verify: vitest proves same seed → same tower, schedule monotonic, auction ties and burn correct.
- **M2 server match** — MatchRoom with fixed timestep, buffered inputs, collapse ticks, bots (wander, loot, flee the front), round lifecycle (drop → play → auction at T-60 → extract → results). Verify: `tools/load` runs 12 headless clients for a full round, tick overruns 0, CPU per room recorded.
- **M3 client playable** — CC0 kit tower render, third-person controller with prediction, remote smoothing, crack and collapse VFX, HUD (depth, bag value, timer, pressure gauge), auction panel, results screen. Verify: Playwright, two browsers join and see each other move; a collapse kills a bot deterministically.
- **M4 combat and loot** — hitscan with rewind lag compensation, 3 weapons, death with bag drop, safe pocket, vault ticking reveal. Verify: Playwright kill test; vitest damage math; bots fight under load.
- **M5 custom assets** — Blender pods, vault, debris chunks, emblems; headless export; draco GLB loading; character animation set from Quaternius wired to states. Verify: `blender -b ... -P export_glb.py` exit 0; every GLB loads headless with no console errors.
- **M6 meta and social** — accounts, stash and crafting (3 recipes), Depth Rating, squads with shared-pod rule and queue notifications, Descent prestige, designed first-match script. Verify: vitest rating math; e2e all-or-none squad extraction.
- **M7 juice** — procedural SFX, stingers, screen shake, death cam, clip link (server replays last 15 s of inputs). Verify: e2e death cam renders; audio graph builds without exceptions.
- **M8 deploy and playtest** — scheduled task, tunnel, Pages deploy, public URL, 1-hour-retention and time-to-first-loot instrumented. Verify: external HTTPS GET returns the client; two real clients on different networks finish a round; RTT median recorded.

## Delegation (orchestration bootstrap items 2–8)

Non-proprietary slices (Blender export script, TSL shaders, bot heuristics, Playwright scaffolding) may be delegated to other agents. A Gemini model grades diffs. Netcode, auction, and integration stay in the main session. Zero subagent spawns by default, at most 2 concurrent, only for M5/M7 pieces.

## Verification (end to end)

1. `npm test` (vitest, shared + server) → all passed.
2. `npm run load -- --rooms 2 --players 12 --rounds 1` → completes, tick overruns 0.
3. `npm run e2e` (Playwright, 2 Chromium contexts) → join, see, shoot, collapse, bid, extract.
4. `npm run assets` (headless Blender) → exit 0, GLB sizes listed.
5. Public URL loads; a full 12-slot round with bots completes from a phone and a desktop.
6. Every claim in the report carries its command and exit code.

## Out of scope for v1

Password accounts, payments, anti-cheat beyond server authority, native Steam build, voice chat, photoreal rendering.
