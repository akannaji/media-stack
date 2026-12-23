# NOTES.md — Build Log & Gotchas (v1 → v2)

Lessons learned and bugs hit while moving **Gemini Cinema** (MediaBox) to v2 and deploying on a **UGREEN DXP4800 Plus** (UGOS). Kept generic (no secrets or personal credentials) so it's safe to share.

---

## 1. Workflow & Dev Environment (Windows + UGOS)

- **Don't put Git on the NAS SMB share.** Keep a local Git repo on your PC and sync code to the NAS with a deploy script (`deploy.ps1` using `robocopy /E` — never `/MIR` or `/PURGE`, so `.env`, backups, and runtime data are never deleted).
- **PowerShell execution policy blocks `.ps1` and `npm.ps1`.** Run scripts with:
  - `powershell -ExecutionPolicy Bypass -File .\deploy.ps1`
  - `npm.cmd install` / `npm.cmd run build` instead of `npm`
- **Classic Windows PowerShell (`conhost.exe`) breaks multi-line paste & `Shift+Enter` in CLI tools.** Use **Windows Terminal** instead (supports bracketed paste properly).
- **UGOS SSH quirks:**
  - `/home/<user>` is blocked/read-only even with `sudo` until **Personal Folder** is enabled in **UGOS → Control Panel → User Management → Advanced**.
  - UGOS can auto-disable SSH after a timer (e.g., 6h). Re-enable in **Control Panel → Terminal** if SSH starts returning `Connection refused`.
  - `docker` requires `sudo` unless the SSH user is added to the `docker` group.

## 2. Docker & Storage Paths

- **SABnzbd `PermissionError: '/downloads'`.**
  - `docker-compose.yml` mounts `/volume1/plex:/data` in `sabnzbd` (matching Radarr and Sonarr for atomic moves/hardlinks).
  - If `sabnzbd.ini` still points to `/downloads/sabnzbd/{incomplete,complete}`, SABnzbd tries to `mkdir /downloads` inside the container and fails.
  - **Fix:** In SABnzbd **Config → Folders** (with an empty queue), set:
    - Temporary: `/data/downloads/sabnzbd/incomplete`
    - Completed: `/data/downloads/sabnzbd/complete`
- **Old LAN IP left in multiple files.** Always check `docker-compose.yml`, `frontend/Dockerfile` (`VITE_NAS_HOST`), `docs/openapi.yaml`, and `.env` when changing NAS IPs. Better yet, use relative `/api/...` paths in frontend code.

## 3. Auth & External Access (Plex OAuth + Tailscale Funnel)

- **Gate `/api/*` before exposing to the internet.** v1 had no auth layer on `media-backend`, and `gluetun:8000` runs with `auth: none`. Only expose `media-frontend` (`:3000`) through Tailscale Funnel — never expose arr/downloader/VPN ports.
- **Tailscale Funnel first-run gotchas:**
  - Requires enabling both **HTTPS Certificates** and the **Funnel access control policy** in the Tailscale Admin Console (running `tailscale funnel --bg` prints the exact approval link).
  - The first Let's Encrypt cert provision takes ~15–30 seconds after enabling Funnel (requests will time out briefly until it completes).
  - Your real HTTPS URL is `https://<machine-name>.<your-tailnet>.ts.net`.
- **Cookie `Secure` flag:** Use `COOKIE_SECURE=false` while testing on plain HTTP LAN, then switch to `COOKIE_SECURE=true` once HTTPS Funnel is active (after changing, sign in via the HTTPS URL — Secure cookies won't stick on HTTP).
- **Seed the allowlist from `.env` + manage in SQLite.** On first boot, `PLEX_ADMIN_USERS` and `PLEX_ALLOWED_USERS` seed the `allowed_users` table so you can't lock yourself out; after that, add/remove users straight from **More → Plex access allowlist**.
- **Express sub-router path trap:** Don't mount the same router with `app.post('/api/webhook', router)` and `app.use('/api/webhook', requireAuth, router)` — exact-path `app.post` doesn't strip the prefix so `router.post('/')` never matches. Mount once with `app.use('/api/webhook', router)` and attach `requireAuth` per route (`GET`, `DELETE`) inside the router.

## 4. UI / Design & Mobile Polishing

- **Font glyphs (`+`, `×`) look off-center inside small circles.** `Plus Jakarta Sans` shifts `+` and `&times;` slightly due to subpixel baseline snapping. Replace with exact geometric inline **SVGs** + `display: flex; align-items: center; justify-content: center; line-height: 0;`.
- **Queue showed stale `Requested` tags for all old rows.** v1 never updated SQLite `downloads.status` from `'queued'`, and `QueueView.jsx` was reading raw `row.status`. Fix: pass `getItemStatus()` into `QueueView` so it reads live Radarr/Sonarr `hasFile` status from `GET /api/library/status`.
- **Centered desktop header tabs:** Once the prominent search bar moved below the header, `grid-template-columns: 1fr auto 1fr` on the desktop top bar gives true visual centering (unlike flex spacers, which drift with unequal left/right widths).
- **Headless Edge screenshot tip (Windows):** `--window-size=375,812` floors Chromium's desktop window width at ~500px and crops the PNG. To preview true `375px` mobile, render the page inside a `375×812` `<iframe>`.

## 5. PWA & Android Web Push

- **PWA install failed ("this app cannot be installed"):**
  - Files created on Windows and copied over SMB into Docker build context landed without world-read permissions, so `nginx:alpine` returned **`403 Forbidden`** on `/manifest.json`, `/sw.js`, and `/icon-*.png`.
  - **Fix:** Add `RUN chmod -R a+rX /usr/share/nginx/html` in `frontend/Dockerfile` after copying `dist/`.
- **Boxy/ugly Pixel home screen icon:**
  - Android applies a **circle mask** to `maskable` icons. Using a rounded square on a dark background clips the corners inside the circle.
  - **Fix:** Ship separate `"purpose": "any"` icons and **full-bleed** solid-color `"purpose": "maskable"` icons (`icon-maskable-192.png`, `icon-maskable-512.png`). Also shorten `short_name` (`Gemini`) so Android doesn't truncate it.
- **Push test said `"No active subscriptions for this account"`:**
  - The browser still held a cached local `PushSubscription` while the backend `push_subscriptions` table was empty.
  - **Fix:** Tap **Turn off → Enable → Test** in **More → Notifications**.
- **Notification status-bar icon was a solid white box:**
  - Android converts the `badge` image to a **monochrome alpha silhouette** — an opaque square icon becomes a white square.
  - **Fix:** Provide a transparent-background white `G` PNG (`badge-96.png`, RGBA with alpha=0 background) for `badge`, and keep the colored full-bleed `icon-maskable-192.png` for `icon`.
- **Buzz with no top heads-up banner on Android:**
  - Pull down the shade to read the text, and enable **Settings → Apps → Gemini → Notifications → Pop on screen** on the phone.
- **VAPID keys with zero `.env` hassle:** Auto-generate once on first use and persist in SQLite `app_settings` (optional `.env` override still supported).

## 6. v2.1 Performance & Hardening Switchover Checklist (Manual UI Steps on NAS)

After deploying `v2.1` and recreating containers, apply these 3 quick UI toggles in the Arr/qBit web interfaces:

1. **Sonarr (`:8989` → Settings → Connect → Import Hook):** Enable **On File Import / Download** (`OnDownload`) so TV shows update status to `On Plex` and trigger Web Push alerts.
2. **Radarr (`:7878` → Settings → Connect → Webhook):** Enable **On Grab** so movies flip to `Downloading` immediately when grabbed.
3. **Hardlink finish-up (zero-downtime transition):**
   - `qbittorrent` now has `/volume1/plex:/data` mounted (alongside `/downloads` temporarily so existing seeding torrents don't break).
   - In **qBittorrent (`:8080` → Settings → Downloads)**, set **Default Save Path** to `/data/downloads/`.
   - In **Radarr & Sonarr → Settings → Download Clients → Remote Path Mappings**, remove the legacy `gluetun: /downloads/ -> /data/downloads/` mapping once old torrents finish seeding, then drop the temporary `/downloads` line from `qbittorrent` in `docker-compose.yml`.

## 7. Deferred to v3

- **Auto-deletion (Maintainerr):** Deferred while storage still has plenty of headroom + an empty RAID 5 bay. Replaced for now with a read-only **Storage** free-space bar in **More**.
