# AGENTS.md — Media Stack / MediaBox

Instructions for AI coding agents working in `Z:\automation\media-stack\`.

## Project Overview

Self-hosted Docker Compose media stack running on a **UGREEN DXP4800 Plus** (upgraded RAM, 2× SSD cache drives). All persistent container configs and media live under `/volume1/plex/...` on the NAS.

### Active Services (`docker-compose.yml`)

| Service | Host Port → Container | Purpose |
| :--- | :--- | :--- |
| `media-frontend` | `3000 → 80` | Custom React 18 + Vite UI ("MediaBox") served by nginx; proxies `/api/` to `media-backend:3001` |
| `media-backend` | `3001 → 3001` | Custom Node 20 / Express API + SQLite (`better-sqlite3` at `/data/mediabox.db`) |
| `gluetun` | `8080`, `6881` (tcp/udp), `8000` | NordVPN WireGuard gateway (US / Dallas) |
| `qbittorrent` | via `service:gluetun` (`8080`) | Torrent client routed strictly through `gluetun` |
| `sabnzbd` | `8090 → 8080` | Usenet downloader |
| `prowlarr` | `9696 → 9696` | Indexer manager (`depends_on: byparr`) |
| `byparr` | `8191 → 8191` | FlareSolverr-compatible proxy for Prowlarr |
| `radarr` | `7878 → 7878` | Movie automation (`/volume1/plex` → `/data`) |
| `sonarr` | `8989 → 8989` | TV automation (`/volume1/plex` → `/data`) |
| `shelfarr` | `5056 → 80` | Audiobook/book automation |
| `audiobookshelf` | `13378 → 80` | Audiobook server |
| `seerr` | `5055 → 5055` | Request UI (`depends_on: radarr, sonarr`) |

### Shell Helpers (NAS root)

- `stack-up.sh` / `stack-down.sh` — `docker compose up -d` / `down`
- `qbit-up.sh` / `qbit-down.sh` / `qbit-restart.sh` — manage `gluetun` + `qbittorrent` together (always keep `qbittorrent` attached to `gluetun`)

### Other Directories

- `docs/openapi.yaml` — OpenAPI spec for the MediaBox backend (update when adding/changing routes)
- `backup/` and `frontend/src.backup/` — legacy snapshots; **do not edit**
- `satisfactory/` — game server files/data; unrelated to MediaBox, **do not modify**

## Codebase Conventions

### Backend (`backend/`)
- ES modules (`"type": "module"`), Node 20 Alpine.
- Entry point: `backend/src/index.js`.
- Database: `backend/src/db.js` (`better-sqlite3`, tables: `downloads`, `feature_requests`). Keep schema migrations idempotent (`CREATE TABLE IF NOT EXISTS`, guarded `ALTER TABLE`).
- Routes live in `backend/src/routes/*.js`, mounted under `/api/<name>`:
  - `search`, `download`, `status`, `vpn`, `requests`, `discover`, `history`, `recommendations`, `collection`, `webhook`, `torrent`, plus `GET /api/health`.
- Existing external integrations:
  - TMDB via `TMDB_READ_TOKEN` (Bearer auth)
  - Radarr (`RADARR_URL`, `RADARR_API_KEY`) & Sonarr (`SONARR_URL`, `SONARR_API_KEY`)
  - qBittorrent (`QBIT_URL=http://gluetun:8080`, `QBIT_USER`, `QBIT_PASS`)
  - Gluetun control server (`GLUETUN_URL=http://gluetun:8000`)
  - SABnzbd (`SABNZBD_URL`, `SABNZBD_API_KEY`)
- Note: `download.js` checks `isVpnConnected()` before queuing downloads and has a stubbed `addToReadarr` helper (unused — `shelfarr` is in Compose instead).

### Frontend (`frontend/`)
- React 18 + Vite 5, built into static assets and served by `nginx:alpine`.
- `frontend/nginx.conf` proxies `/api/` to `http://media-backend:3001` and uses SPA fallback (`try_files $uri $uri/ /index.html`).
- `VITE_NAS_HOST` defaults to `192.168.1.100` in both `docker-compose.yml` and `frontend/Dockerfile`.
- Prefer relative `/api/...` paths so the app works identically on LAN and behind a custom domain.

## Security & Operational Guardrails

1. **Never commit or print secrets** from `.env` (`NORDVPN_PRIVATE_KEY`, `TMDB_API_KEY`, `TMDB_READ_TOKEN`, `RADARR_API_KEY`, `SONARR_API_KEY`, `SABNZBD_API_KEY`, `QBIT_PASS`). Document new env vars in `.env.example` only.
2. **Do not expose internal services to the internet.** Specifically:
   - `gluetun:8000` has `HTTP_CONTROL_SERVER_AUTH_DEFAULT_ROLE={"auth":"none"}`.
   - `qbittorrent:8080`, `sabnzbd:8090`, `radarr:7878`, `sonarr:8989`, `prowlarr:9696`, `byparr:8191`, and `media-backend:3001` have no public auth layer or aren't hardened for direct exposure.
   - Only route the public domain through a reverse proxy / tunnel (e.g., Cloudflare Tunnel or Caddy/Nginx Proxy Manager) to the authenticated frontend/auth gate.
3. **Never bypass the VPN check** in `backend/src/routes/download.js` or break `network_mode: "service:gluetun"` on `qbittorrent`.
4. **Always make destructive automation opt-in / dry-run first** (especially auto-deletion of media files). Never delete files under `/volume1/plex/media` without explicit configuration, logging, and a dry-run mode.
5. **Do not run destructive Docker commands** (`down -v`, pruning volumes) or touch `/volume1/plex` data paths directly.

## Validation & Making Changes

- Rebuild affected containers after changes (run on the NAS):
  - `docker compose build media-backend media-frontend`
  - `docker compose up -d media-backend media-frontend`
- Check backend health: `curl http://localhost:3001/api/health`
- Update `SPEC.md` and `docs/openapi.yaml` whenever new routes, env vars, or services are added.
- Note for Windows editing: keep LF line endings on `*.sh` scripts (`stack-*.sh`, `qbit-*.sh`) and `Dockerfile`s.
