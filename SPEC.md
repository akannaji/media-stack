# SPEC.md — MediaBox / Media Stack Specification

Living specification for `C:\Users\Akama\projects\media-stack` (deployed to `/volume1/plex/automation/media-stack` on the NAS via `deploy.ps1`). Describes the current v1 baseline and the v2/v3 roadmap.

---

## 1. Current State (v1 Baseline — `tag: v1-baseline`)

### Hardware & Workflow
- Host: **UGREEN DXP4800 Plus** (`your-nas`, `192.168.1.100`), upgraded RAM, 2× SSD cache drives.
- Storage: ~14 TB currently free, 1 empty bay available for a future 16 TB RAID 5 drive.
- Persistent host root: `/volume1/plex/`
  - Configs: `/volume1/plex/media/config/<service>`
  - Downloads: `/volume1/plex/downloads`
  - Media libraries: `/volume1/plex/media/{movies,tv,audiobooks}`
- Dev / deploy workflow:
  - Local Git repo: `C:\Users\Akama\projects\media-stack` → private GitHub remote (`akannaji/media-stack`)
  - Live deploy: `powershell -ExecutionPolicy Bypass -File .\deploy.ps1` (`-DryRun`, `-Rebuild`) → `Z:\automation\media-stack` (never touches `.env`, `backup/`, `satisfactory/`, or runtime data).

### MediaBox Custom App
- **Frontend** (`media-frontend`, port `3000 → 80`): React 18 SPA built with Vite, served via nginx. Already uses relative `/api/...` paths (no hardcoded LAN IPs in `frontend/src`).
  - Components: `Discover`, `Library`, `SearchBar`, `StatusPanel`, `MagnetDrop`, `VpnBanner`, `FeatureRequest`.
- **Backend** (`media-backend`, port `3001 → 3001`): Express ESM API with SQLite (`/data/mediabox.db`, 276 rows in `downloads`, 3 rows in `feature_requests`).
  - Existing routes:
    - `GET /api/health`
    - `GET /api/search?q=&type=` (TMDB + OpenLibrary, 5m in-memory cache)
    - `GET /api/discover` (TMDB trending, 30m cache)
    - `GET /api/collection?tmdbId=` (TMDB movie collection lookup)
    - `GET /api/recommendations` (TMDB recommendations from recent `downloads`)
    - `POST /api/download` (VPN-gated; adds movie to Radarr or TV to Sonarr; logs to SQLite)
    - `POST /api/torrent/add` (sends magnet link to qBittorrent)
    - `GET /api/status` (active qBittorrent + SABnzbd + last 4 DB downloads)
    - `GET /api/history` (last 20 DB downloads)
    - `GET /api/vpn`, `POST /api/vpn/connect`, `POST /api/vpn/disconnect` (Gluetun control server)
    - `POST/GET /api/webhook`, `DELETE /api/webhook/:id` (in-memory event queue for Radarr/Sonarr)
    - `POST/GET /api/requests`, `DELETE /api/requests/:id` (SQLite `feature_requests`)

### Known v1 Gaps / Tech Debt
- **No authentication** on `media-backend` or `media-frontend` — currently safe only on LAN.
- `downloads.status` stays `'queued'` forever (never updated after insert).
- `gluetun:8000` control server runs with `HTTP_CONTROL_SERVER_AUTH_DEFAULT_ROLE={"auth":"none"}`.
- `.env.example` only lists `NORDVPN_PRIVATE_KEY` (missing the other 8 live vars used by `docker-compose.yml`).
- `download.js` contains an unused `addToReadarr` helper (`shelfarr` replaced Readarr).
- `webhook.js` stores events in memory only (lost on container restart).
- `docker-compose.yml` does not include Plex itself (runs separately on the NAS; data under `/volume1/plex/media/config/Library`).

---

## 2. Phase 2 / v2 Roadmap

### 2.1 External Access via Tailscale Funnel
- **Goal:** Reach MediaBox securely over HTTPS from outside the LAN with `$0/yr` cost and no custom domain or port forwarding.
- **Approach:** Tailscale `1.90.9` is already running on `your-nas` (`100.x.x.x`). Expose only `media-frontend`:
  - `sudo tailscale funnel --bg http://127.0.0.1:3000` → `https://your-nas.your-tailnet.ts.net`
- **Security rules:**
  - Do **not** enable Funnel until **2.2 (Plex Auth)** is implemented and verified on LAN.
  - **Never** expose `gluetun:8000`, `qbittorrent:8080`, `sabnzbd:8090`, `radarr:7878`, `sonarr:8989`, `prowlarr:9696`, `byparr:8191`, or `media-backend:3001`.
  - Forward `X-Forwarded-Proto`, `X-Forwarded-For`, and `Host` headers in `frontend/nginx.conf`.
  - Set `COOKIE_SECURE=true` once HTTPS Funnel is active.
- *(Future upgrade option: swap Funnel for a cheap domain + free Cloudflare Tunnel if a cleaner URL is ever wanted.)*

### 2.2 Plex Login & Easy Allowlist Management
- **Goal:** Gate MediaBox (frontend + all `/api/*` routes) so only explicitly allowlisted Plex accounts can access it, and make adding/removing users easy without editing `.env`.
- **Auth Flow (Plex OAuth PIN Flow):**
  1. User clicks **Sign in with Plex**.
  2. Backend creates a PIN via `POST https://plex.tv/api/v2/pins` (`strong=true`, `X-Plex-Product`, `X-Plex-Client-Identifier`).
  3. Frontend opens/redirects to `https://app.plex.tv/auth#?clientID=...&code=...&context[device][product]=MediaBox`.
  4. Backend polls `GET https://plex.tv/api/v2/pins/{id}` until `authToken` is returned.
  5. Backend fetches user profile from `GET https://plex.tv/api/v2/user`.
  6. **Allowlist check:** Verify user against SQLite `allowed_users` table (seeded on first boot from `PLEX_ALLOWED_USERS` / `PLEX_ADMIN_USERS` in `.env` so the owner can never get locked out).
  7. Issue **HttpOnly, SameSite=Lax, Secure (HTTPS)** session cookie backed by SQLite `sessions` table.
  8. Non-allowlisted accounts receive `403 Forbidden`.
- **Admin Allowlist UI:**
  - In-app **Users / Access** panel (admin only) to add, toggle, remove, and set role (`admin` / `user`) for Plex accounts by username or email.
  - Revoking a user immediately invalidates their active session(s).
- **Route protection:**
  - Public: `GET /api/health`, `/api/auth/*`.
  - Internal/secret-protected: `POST /api/webhook` (`WEBHOOK_SECRET`).
  - Authenticated (`requireAuth`): all other `/api/*` routes.
  - Admin-only (`requireAdmin`): VPN connect/disconnect, magnet drop, user allowlist management, deleting notes.
- **New env vars (document in `.env.example`):**
  - `SESSION_SECRET`, `PLEX_CLIENT_IDENTIFIER`, `PLEX_ALLOWED_USERS` (seed), `PLEX_ADMIN_USERS` (seed), `COOKIE_SECURE`, `WEBHOOK_SECRET`

### 2.3 "Already in Plex" Indicator
- **Goal:** Show clearly in Search / Discover / Recommendations when a movie or TV show already exists in Plex (or is already requested/downloading).
- **Data source:** Check Plex library API (by TMDB/TVDB GUID) and/or Radarr/Sonarr `hasFile` status with short caching.
- **UI states:** `Available on Plex` (with open-in-Plex link), `Downloading`, `Requested`, or `Request`.

### 2.4 Accurate Request Status & Request Attribution
- **Fix stuck `'queued'` status:** Persist Radarr/Sonarr/Plex webhook events and update `downloads.status` (`queued` → `downloading` → `done` / `failed`, plus `finished_at`).
- **Request attribution:** Add `requested_by_user_id` / `requested_by_name` columns to `downloads` (and `feature_requests`) once Plex login is active. Show requester name in status/history lists.

### 2.5 Push Alerts (with Open-in-Plex Deep Link)
- **Triggers:**
  1. Request received (title + who requested it).
  2. Media indexed/consumed by Plex — **includes a deep link that opens the item directly in the Plex mobile app** (e.g. `https://app.plex.tv/desktop/#!/server/<machineId>/details?key=%2Flibrary%2Fmetadata%2F<ratingKey>` or `plex://` / universal link).
  3. New note submitted in `feature_requests`.
- **Open decision:** Choose notification transport (`ntfy`, Discord webhook, Pushover, or email).

### 2.6 UI Revamp & Mobile-First Design
- Redesign layout for clean, fast browsing on both desktop and phone (responsive grid, bottom navigation bar on mobile, clearer status badges, cleaner dark theme).
- Keep the existing core workflows her wife already likes (Discover, Search, Status, Notes/Requests) without the clutter of Seerr.

### 2.7 Installable Phone App (PWA)
- Add `manifest.json`, proper app icons (`192x192`, `512x512`, Apple touch icon), theme color, and a lightweight service worker so MediaBox can be pinned to iOS/Android home screens and open standalone like a native app.

### 2.8 Free Disk Space Bar
- Read-only endpoint (e.g., `GET /api/system/storage` via `statfs` or Radarr/Sonarr `/api/v3/diskspace`) reporting total / used / free space on `/volume1/plex`.
- Simple visual bar in MediaBox UI (e.g., "14.0 TB free") so it's easy to see when to add the 4th 16 TB drive.

---

## 3. Phase 3 / v3 Roadmap (Future)

### 3.1 Automated Old-Content Cleanup (Maintainerr)
Deferred because current storage has ~14 TB free plus an empty bay for another 16 TB RAID 5 drive.

- **Preferred approach:** Add **Maintainerr** to `docker-compose.yml` (connects to Plex, Radarr, Sonarr, Seerr; optionally Tautulli).
- **Safety defaults when adopted:**
  - Dry-run / "add to collection only" mode ON first — never auto-delete immediately on install.
  - Protect favorites with a `keep` tag/label in Radarr/Sonarr or Plex.
  - Grace period with a **"Leaving Soon"** Plex collection so items can be rescued before deletion.
  - Delete via Radarr/Sonarr APIs (unmonitoring deleted items) rather than raw `rm` on `/volume1/plex/media`.

---

## 4. Suggested v2 Build Order
1. **Plex Auth + SQLite allowlist (admin UI)** — test on LAN (`COOKIE_SECURE=false`).
2. **Tailscale Funnel** — enable HTTPS, set `COOKIE_SECURE=true`, lock down ports.
3. **Status fix + Request attribution + Already-in-Plex badge + Free disk space bar**.
4. **Push alerts** (request received, ready in Plex w/ mobile link, notes).
5. **UI revamp (mobile-first) + PWA home screen install**.
