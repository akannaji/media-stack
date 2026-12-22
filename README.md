# Gemini Cinema — Self-Hosted Media Stack

A self-hosted Docker Compose media stack with **Gemini Cinema**, a custom mobile-first React/Express/SQLite web app (installable PWA) for searching, requesting, and tracking movies and TV shows — gated by **Plex OAuth login**, an **in-app allowlist**, **Tailscale Funnel HTTPS**, and **native Web Push notifications**.

---

## Architecture

| Service | Host Port → Container | Purpose |
| :--- | :--- | :--- |
| `media-frontend` | `3000 → 80` | Gemini Cinema React 18 + Vite PWA served by nginx (proxies `/api/` to backend) |
| `media-backend` | `3001 → 3001` | Node 20 / Express API + SQLite (`better-sqlite3`), Plex OAuth, Web Push |
| `gluetun` | `8080`, `6881` (tcp/udp), `8000` | WireGuard VPN gateway (NordVPN) |
| `qbittorrent` | via `service:gluetun` (`8080`) | Torrent client routed strictly through `gluetun` |
| `sabnzbd` | `8090 → 8080` | Usenet downloader |
| `prowlarr` | `9696 → 9696` | Indexer manager (`depends_on: byparr`) |
| `byparr` | `8191 → 8191` | FlareSolverr-compatible proxy for Prowlarr |
| `radarr` | `7878 → 7878` | Movie automation |
| `sonarr` | `8989 → 8989` | TV automation |
| `shelfarr` | `5056 → 80` | Audiobook/book automation |
| `audiobookshelf` | `13378 → 80` | Audiobook server |
| `seerr` | `5055 → 5055` | Optional Seerr UI |

> **Security note:** Only expose `media-frontend` (`:3000`) to the internet. Never expose `gluetun:8000`, `qbittorrent`, `sabnzbd`, `radarr`, `sonarr`, `prowlarr`, `byparr`, or `media-backend:3001`.

---

## Prerequisites

- A NAS/Linux server running Docker + Docker Compose (tested on **UGREEN DXP4800 Plus / UGOS**).
- Existing **Plex Media Server** (runs separately from this Compose file).
- **NordVPN** WireGuard private key (or adjust `gluetun` env for your VPN provider).
- **TMDB** API key + Read Access Token (free at [themoviedb.org](https://www.themoviedb.org/settings/api)).
- **Tailscale** installed on the NAS (for free `$0/yr` HTTPS external access via Funnel).
- On **Windows** dev PC: Git, Node 20+, and (optional) SSH alias `nas` with key auth.

---

## Quick Start

### 1. Clone the repo (on your dev PC)
```bash
git clone https://github.com/akannaji/media-stack.git
cd media-stack
```

### 2. Configure `.env` (on the NAS, never commit it)
Copy `.env.example` to `.env` in your NAS stack directory (e.g. `/volume1/plex/automation/media-stack/.env`) and fill in every value:

```ini
# VPN
NORDVPN_PRIVATE_KEY=<your_nordvpn_wireguard_private_key>

# TMDB
TMDB_API_KEY=<your_tmdb_api_key>
TMDB_READ_TOKEN=<your_tmdb_read_token>

# Arr / Downloaders (grab API keys from each app's Settings → General)
RADARR_API_KEY=<your_radarr_api_key>
SONARR_API_KEY=<your_sonarr_api_key>
SABNZBD_API_KEY=<your_sabnzbd_api_key>
QBIT_USER=admin
QBIT_PASS=<your_qbit_password>

# Host IP on your LAN
VITE_NAS_HOST=192.168.1.100

# Auth (Plex OAuth + SQLite allowlist)
AUTH_ENABLED=true
COOKIE_SECURE=false   # set true AFTER enabling Tailscale Funnel HTTPS
SESSION_SECRET=<random-32-byte-hex>
PLEX_CLIENT_IDENTIFIER=<random-uuid>
PLEX_ADMIN_USERS=<your_plex_username_or_email>
PLEX_ALLOWED_USERS=<your_plex_username>,<friend_plex_username>
WEBHOOK_SECRET=       # optional shared secret for Arr webhooks
```

> Generate `SESSION_SECRET` with: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

### 3. Update volume paths (if not using `/volume1/plex`)
Search and replace `/volume1/plex` in `docker-compose.yml` with your host media/config root.

### 4. Build and start the stack
```bash
docker compose up -d --build
```
Check backend health:
```bash
curl http://localhost:3001/api/health
```

### 5. First-time downloader & Arr setup
- **SABnzbd (`:8090` → Config → Folders):**
  - Temporary Download Folder: **`/data/downloads/sabnzbd/incomplete`**
  - Completed Download Folder: **`/data/downloads/sabnzbd/complete`**
  - *(Uses `/data/downloads`, NOT `/downloads`, to match the `/volume1/plex:/data` volume mount and keep atomic moves with Radarr/Sonarr.)*
- **Radarr (`:7878`) & Sonarr (`:8989`) → Settings → Connect → Webhook:**
  - URL: `http://media-backend:3001/api/webhook` *(add `?secret=<WEBHOOK_SECRET>` if you set one)*
  - Enable triggers: **On Grab**, **On Import / Download**, **On Upgrade**.
  - This keeps `downloads.status` accurate and sends **Ready on Plex** Web Push alerts.
- **Prowlarr (`:9696`):** Connect indexers + sync to Radarr/Sonarr.

---

## Enable External Access (Tailscale Funnel — $0/yr)

1. On the NAS, run:
   ```bash
   sudo tailscale funnel --bg http://127.0.0.1:3000
   ```
   *(If prompted, click the Tailscale Admin Console link to enable **HTTPS Certificates** and **Funnel access control policy**, then re-run.)*
2. Check your public HTTPS URL:
   ```bash
   tailscale funnel status
   ```
   Example: `https://<your-nas>.<your-tailnet>.ts.net`
3. In `.env` on the NAS, switch:
   ```ini
   COOKIE_SECURE=true
   ```
4. Recreate `media-backend`:
   ```bash
   sudo docker compose up -d media-backend
   ```
5. Open your HTTPS URL, click **Sign in with Plex**, and add friends under **More → Plex access allowlist**.

> Only `:3000` (`media-frontend`) is exposed. All backend/Arr/VPN services stay internal.

---

## Install as Phone App (PWA) & Web Push

- **Android (Chrome):** Open your `https://...ts.net` URL → `⋮` → **Add to Home screen → Install**.
  - For banner alerts, enable **Settings → Apps → Gemini → Notifications → Pop on screen**.
- **iOS (Safari, iOS 16.4+):** Open your `https://...ts.net` URL → Share → **Add to Home Screen**.
- **Enable Notifications:** Inside the installed app, go to **More → Notifications → Enable** → tap **Test**.
  - VAPID keys auto-generate once and persist in SQLite (`app_settings`). No extra `.env` keys required.
  - Triggers: **Request received**, **Ready on Plex** (opens Plex), and **New note**.

---

## Local Dev → NAS Deploy Workflow (Windows)

Update `$Target` (`Z:\automation\media-stack`) and `$NasPath` in `deploy.ps1` to match your NAS share/path, then:

```powershell
# Preview what would change (never touches .env, backup/, or runtime data)
powershell -ExecutionPolicy Bypass -File .\deploy.ps1 -DryRun

# Sync changes to NAS
powershell -ExecutionPolicy Bypass -File .\deploy.ps1

# Rebuild containers on NAS
ssh -t nas "cd /volume1/plex/automation/media-stack && sudo docker compose build media-backend media-frontend && sudo docker compose up -d media-backend media-frontend"
```

---

## Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| `PermissionError: '/downloads'` in SABnzbd | Set SABnzbd Folders to `/data/downloads/sabnzbd/{incomplete,complete}` (with queue empty). |
| Android says *"this app cannot be installed"* | Verify `/manifest.json`, `/sw.js`, and `/icon-*.png` return `200` (not `403`). `frontend/Dockerfile` runs `chmod -R a+rX /usr/share/nginx/html`. |
| White square notification icon on Android | Clear cached SW/reinstall app so `/badge-96.png` (transparent white `G`) loads. |
| Push test says *"No active subscriptions"* | Tap **Turn off → Enable → Test** in **More → Notifications** to re-sync your browser subscription to SQLite. |
| SSH `mkdir: Operation not permitted` on UGOS | Enable **Personal Folder** in **UGOS → Control Panel → User Management → Advanced**. |
| `Connection refused` on SSH (UGOS) | Re-enable SSH in **UGOS → Control Panel → Terminal** (auto-off timer). |
| Login cookie won't stick on LAN HTTP | `COOKIE_SECURE=true` only works over HTTPS — use your `https://...ts.net` URL, or set `false` for local HTTP testing. |

---

## Docs

- [DESIGN.md](DESIGN.md) — Gemini Cinema color tokens, typography, layout, and component rules
- [SPEC.md](SPEC.md) — v1 baseline, v2 feature spec, and v3 roadmap (Maintainerr)
- [NOTES.md](NOTES.md) — Real-world build log and gotchas encountered during v2
- [AGENTS.md](AGENTS.md) — Guardrails and conventions for AI coding agents
- [docs/openapi.yaml](docs/openapi.yaml) — Backend API reference
