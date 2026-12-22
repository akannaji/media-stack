# SPEC.md — MediaBox / Media Stack Specification

Living specification for `Z:\automation\media-stack\`. Describes the current architecture and the planned feature set so any contributor or AI agent can implement changes consistently.

---

## 1. Current State (Baseline)

### Hardware & Host Layout
- Host: **UGREEN DXP4800 Plus** (upgraded RAM, 2× SSD cache drives)
- Persistent host root: `/volume1/plex/`
  - Configs: `/volume1/plex/media/config/<service>`
  - Downloads: `/volume1/plex/downloads`
  - Media libraries: `/volume1/plex/media/{movies,tv,audiobooks}`
- Stack orchestration: single `docker-compose.yml` + helper scripts (`stack-*.sh`, `qbit-*.sh`).

### MediaBox Custom App
- **Frontend** (`media-frontend`, port `3000 → 80`): React 18 SPA built with Vite, served via nginx. Components: `Discover`, `Library`, `SearchBar`, `StatusPanel`, `MagnetDrop`, `VpnBanner`, `FeatureRequest`.
- **Backend** (`media-backend`, port `3001 → 3001`): Express ESM API with SQLite (`/data/mediabox.db`).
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

### Known Gaps / Tech Debt
- **No authentication** on `media-backend` or `media-frontend` — currently safe only on LAN.
- `gluetun:8000` control server runs with `HTTP_CONTROL_SERVER_AUTH_DEFAULT_ROLE={"auth":"none"}`.
- `download.js` still contains an unused `addToReadarr` helper (`shelfarr` replaced Readarr).
- `webhook.js` stores events in memory only (lost on container restart).
- `docker-compose.yml` does not include Plex itself (presumably running natively on the NAS or in another stack).

---

## 2. Planned Features

### Feature A: Custom Domain & Internet Access

**Goal:** Reach MediaBox (and optionally Seerr / Audiobookshelf) securely from outside the LAN via a custom domain (e.g., `media.<yourdomain>.com`) over HTTPS.

**Recommended Approach:**
- **Option 1 (Preferred — Zero open ports):** `cloudflared` (Cloudflare Tunnel) container inside `docker-compose.yml`.
  - No router port forwarding, no DDNS needed, automatic TLS, hides home IP.
  - Routes `media.<domain>` → `http://media-frontend:80`.
- **Option 2 (Self-hosted reverse proxy):** `caddy` or Nginx Proxy Manager on ports `80/443` with automatic Let's Encrypt TLS + DDNS.

**Requirements:**
- Only expose `media-frontend` (and optionally `seerr` / `audiobookshelf` on separate subdomains if desired).
- **Never** expose `gluetun:8000`, `qbittorrent:8080`, `sabnzbd:8090`, `radarr:7878`, `sonarr:8989`, `prowlarr:9696`, `byparr:8191`, or `media-backend:3001` directly.
- Set proper proxy headers (`X-Forwarded-Proto`, `X-Forwarded-For`, `Host`) in `frontend/nginx.conf` so cookies and rate limits work behind the proxy.
- Remove reliance on hardcoded LAN IP (`VITE_NAS_HOST`) for any public-facing links or API calls; use relative `/api/...` paths.
- Keep `media-backend` reachable on the internal Docker network only once public access is enabled (or bind host port `3001` to `127.0.0.1` / LAN only).
- **Blocking prerequisite:** Do not publish MediaBox to the internet until **Feature B (Plex Auth)** is implemented and verified.

**Open Decisions:**
- [ ] Domain name and DNS provider (Cloudflare?)
- [ ] Tunnel (`cloudflared`) vs. port-forwarded reverse proxy (Caddy/NPM)
- [ ] Which other services (if any) need public subdomains (`seerr`, `audiobookshelf`)

---

### Feature B: Access Control via Specific Plex Accounts

**Goal:** Gate access to MediaBox (both frontend UI and backend API) so only explicitly allowlisted Plex accounts can sign in and use it.

**Authentication Flow (Plex OAuth PIN Flow):**
1. User clicks **Sign in with Plex** in the frontend.
2. Backend creates a PIN via `POST https://plex.tv/api/v2/pins` (`strong=true`, `X-Plex-Product`, `X-Plex-Client-Identifier`).
3. Frontend redirects/opens `https://app.plex.tv/auth#?clientID=...&code=...&context[device][product]=MediaBox`.
4. Backend polls `GET https://plex.tv/api/v2/pins/{id}` until `authToken` is returned.
5. Backend fetches the Plex user profile via `GET https://plex.tv/api/v2/user` using `X-Plex-Token`.
6. **Allowlist check:** Verify `user.id`, `user.uuid`, `user.email`, or `user.username` matches `PLEX_ALLOWED_USERS` (comma-separated list in `.env`) — optionally also checking that the user has access to the owner's Plex server (`PLEX_SERVER_MACHINE_ID`).
7. If allowed, backend issues an **HttpOnly, Secure (in HTTPS), SameSite=Lax** signed session cookie (or server-side session stored in SQLite `sessions` table) and records the user in a `users` table.
8. If not allowed, return `403 Forbidden` and do not issue a session.

**Authorization & Roles:**
- `admin` (e.g., owner Plex account from `PLEX_ADMIN_USERS`): full access including VPN toggle (`POST /api/vpn/*`), magnet drop (`POST /api/torrent/add`), feature request deletion, and future cleanup settings/trigger.
- `user` (allowlisted non-admin Plex accounts): browse/discover/search, view own/shared status, queue movie/TV requests (optional configurable permission), submit feature requests.
- Public (unauthenticated) routes: `GET /api/health` and `/api/auth/*` only.
- Webhook route (`POST /api/webhook`): keep unauthenticated to browsers **only** on the internal Docker network or protect with a shared secret header/query token (`WEBHOOK_SECRET`).
- All other `/api/*` routes must require a valid session middleware (`requireAuth`).

**New Environment Variables (add to `.env.example`):**
- `SESSION_SECRET=` (random 32+ byte hex string)
- `PLEX_CLIENT_IDENTIFIER=` (stable UUID for MediaBox)
- `PLEX_ALLOWED_USERS=` (comma-separated Plex usernames, emails, or numeric IDs)
- `PLEX_ADMIN_USERS=` (comma-separated subset with admin rights)
- `WEBHOOK_SECRET=` (optional shared secret for Radarr/Sonarr webhooks)
- `COOKIE_SECURE=true` (allow `false` for local HTTP testing only)

**Acceptance Criteria:**
- Unauthenticated requests to `/api/download`, `/api/vpn/*`, `/api/torrent/add`, `/api/status`, `/api/requests`, etc. return `401`.
- Valid Plex login from a **non-allowlisted** account returns `403`.
- Valid Plex login from an **allowlisted** account grants access and persists across page reloads.
- Logout clears the server-side session and cookie.
- Session revocation works immediately if a user is removed from `PLEX_ALLOWED_USERS` (re-check allowlist on session load or restart).

**Open Decisions:**
- [ ] Should non-admin allowlisted users be able to trigger downloads directly or just see/request?
- [ ] Should `user` vs `admin` role split apply from day 1 (recommended: yes — hide VPN killswitch/magnet drop from non-admins)?

---

### Feature C: Automated Cleanup of Old Content

**Goal:** Automatically reclaim disk space on `/volume1/plex` by identifying and removing stale/watched movies and TV shows according to configurable rules.

**Recommended Approach (compare before building):**
- **Option 1 (Turnkey tool):** Add **Maintainerr** to `docker-compose.yml`. Connects directly to Plex, Tautulli (optional), Radarr, Sonarr, and Seerr; supports rule builders, grace periods, collections ("Leaving Soon"), and dry-run.
- **Option 2 (Custom in MediaBox):** Add a cleanup module + scheduled job inside `media-backend` (or a small companion script) using Radarr/Sonarr APIs + Plex watch history.

**Required Safety Rules (either approach):**
- **Dry-run mode ON by default** — log/preview what *would* be deleted for at least one cycle before enabling real deletes.
- **Allowlist / protection tags** — e.g., Radarr/Sonarr tag `keep` (or Plex label) exempts favorites permanently.
- **Grace period** — e.g., mark/notify X days before deleting (optional Plex "Leaving Soon" collection).
- **Clear criteria** — e.g., movies older than N days AND unwatched (or watched > N days ago by everyone); TV shows/seasons only when ended/unmonitored or all episodes watched > N days ago.
- **Delete via Radarr/Sonarr APIs**, not raw `rm` on `/volume1/plex/media`, so arr databases and monitoring stay consistent (and unmonitor deleted items so they aren't immediately re-downloaded).
- **Audit log** — persist every candidate/deletion decision (SQLite `cleanup_log` table if custom, or Maintainerr logs).

**Open Decisions:**
- [ ] Prefer **Maintainerr** container vs. custom logic inside `media-backend`?
- [ ] Retention policy (e.g., watched > 60 days, unwatched > 180 days, disk-space threshold trigger)?
- [ ] Want a "Leaving Soon" Plex collection or MediaBox warning banner before deletion?

---

## 3. Recommended Implementation Order

1. **Feature B (Plex Auth)** — implement and test on LAN first (`COOKIE_SECURE=false`).
2. **Feature A (Custom Domain / HTTPS)** — add `cloudflared` (or reverse proxy), enable `COOKIE_SECURE=true`, tighten exposed ports.
3. **Feature C (Auto-Delete)** — deploy in dry-run mode first, verify candidate list, then enable scheduled cleanup.
