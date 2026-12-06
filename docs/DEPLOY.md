# Deploying SHEARLINE for free

Self-hosted Colyseus behind a Cloudflare Tunnel. Nothing here costs money: the tunnel connector and
its bandwidth are unmetered on the free plan and WebSockets are on by default; Colyseus is MIT and
runs on the same machine as the build (Colyseus Cloud has no free tier, so it is not used).

## One-time

1. Install `cloudflared` (winget: `Cloudflare.cloudflared`).
2. `cloudflared tunnel login` → pick the zone. `cloudflared tunnel create shearline`.
3. Route two hostnames to it: `cloudflared tunnel route dns shearline play.<zone>` and
   `… api.<zone>`.
4. Copy `deploy/cloudflared.config.example.yml` to `%USERPROFILE%\.cloudflared\config.yml`; fill in
   the tunnel id, credentials path and hostnames.
5. Create `packages/client/.env.production` with
   `VITE_SERVER_URL=wss://api.<zone>`.

## Every release

```
pwsh -File deploy/serve.ps1 -Build      # shared → client build → server on :2567, preview on :4173
cloudflared tunnel run shearline        # in a second shell; or install it as a service
```

Open `https://play.<zone>`. The browser dials `wss://api.<zone>`; Cloudflare terminates TLS and
forwards plain WebSocket frames to `127.0.0.1:2567`.

## Notes

- The origin sees Cloudflare's edge, not the player. Rate limits and logs must read
  `CF-Connecting-IP`, never the socket address.
- Cloudflare's scripted tunnel API changed on 2026-10-05; the CLI steps above are unaffected.
- Static hosting can move to Cloudflare Pages later (`npm run build -w packages/client`, upload
  `packages/client/dist`); the `api.` hostname and the tunnel stay as they are.
- `deploy/serve.ps1` is a foreground supervisor. For always-on, register it with Task Scheduler at
  logon; the tunnel runs as a service (`cloudflared service install`).

## CrazyGames submission checklist (Full Launch)

- [x] Initial download ≤ 50 MB, ≤ 1,500 files (1.15 MB JS + 37 kB models, 12 files)
- [x] Gameplay inside 20 s with no account (name → tower in ~5 s)
- [x] Chrome and Edge; touch layout for mobile; readable fonts (HUD scale setting)
- [x] PEGI 12: blocky figures, no gore, no gambling for money (Wrath is an in-match token)
- [x] Multiplayer over WSS behind the tunnel; invite link; rooms kept across rounds (duo code)
- [x] Runs with an ad blocker (no ads at all)
- [x] CrazyGames SDK: `gameplayStart` when the drop begins, `gameplayStop` at results, `loadingStart/Stop` around the tower build (`packages/client/src/portal.ts`, SDK injected only on a CrazyGames origin)
- [x] `DisableChat` preference honoured: forces the "Chat & duo voice" setting off (mic silenced, whispers hidden)
- [ ] Declare lobby size 12 on upload; show CrazyGames usernames when the User module is present
- [ ] Safari pass (WebGL2 path) before declaring iOS
