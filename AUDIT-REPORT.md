# AUDIT-REPORT.md — Full-Stack Performance Audit Report

100% read-only performance audit of **Gemini Cinema / Media Stack** (`C:\Users\Akama\projects\media-stack`), executed strictly against [AUDIT-CRITERIA.md](AUDIT-CRITERIA.md).

> **Read-only confirmation:** Zero source files, Dockerfiles, compose files, or live configs were edited. No containers were restarted. No mutating endpoints (`POST`/`PUT`/`PATCH`/`DELETE`) were called. SQLite inspections ran strictly against temporary local snapshot copies (`mediabox.db` + `-wal` + `-shm`, `radarr.db`, `sonarr.db`) opened with `?mode=ro`. Zero secrets, API keys, `.env` values, or session tokens appear in this report.

---

## 1. Executive Summary

### Layer Grades

| Layer | Grade | Key Basis |
| :--- | :--- | :--- |
| **1. Frontend & PWA** | **B** | JS (`54.94 KB` gz -9) and CSS (`5.34 KB` gz -9) easily **PASS** budgets, but 7-request boot waterfall, 10s background polling, missing optimistic UI/skeletons, `250 KB` 512px PNG icons, and network-first `sw.js` hurt perceived speed over Funnel. |
| **2. Nginx & Network Edge** | **C** | ETag/`304` passthrough **PASS**, and unauthenticated Funnel exposure blocks all 13 protected GET routes with `401`. However, `Cache-Control` is `None` on every static route (**FAIL**), `gzip_comp_level` defaults to `1`, `gzip_types` lacks SVG/manifest, upstream keep-alive is missing (`+13 ms` LAN overhead), and `POST /api/webhook` is exposed externally without `WEBHOOK_SECRET`. |
| **3. Backend API** | **C-** | Running on **Node.js 20 (EOL Apr 30, 2026)** (**FAIL**). Missing single-flight dedup, uncached `/api/system/storage`, full Radarr/Sonarr serialization on `/api/library/status`, duplicate `getHistory()` on `/api/status`, no Funnel rate limiting, and per-request uncached allowlist scan. |
| **4. SQLite Database** | **C** | WAL mode enabled and WAL size is `418 KB` (**PASS `< 4 MB`**), **but 9 of 11 hot queries perform full table `SCAN`** (`3` also hit `USE TEMP B-TREE FOR ORDER BY`). Only `sessions.token` uses an index. `synchronous = FULL` and `temp_store = FILE`. |
| **5. Docker Compose & NAS** | **D** | `node:20-alpine` EOL (**FAIL**), zero `logging` rotation across all 12 services (**FAIL**), zero `mem_limit` caps, missing healthchecks (`qbittorrent` → `gluetun`), split `qbittorrent`/`shelfarr` mounts relying on legacy `RemotePathMappings` (**FAIL**), `Sonarr` `OnDownload=0` (TV never flips to Ready/pushes!), `Radarr` `OnGrab=0`, and all 10 third-party images on `:latest`. Live `docker stats` unmeasured (SSH auto-off timer expired). |

### Top 5 Highest-Leverage Wins

1. **Close external `POST /api/webhook` exposure + set `WEBHOOK_SECRET` (`P0-1`, effort S):** Prevents unauthenticated Funnel callers from forging `webhook_events`, corrupting `downloads.status`, busting library cache, and spamming Web Push alerts.
2. **Fix Nginx `Cache-Control`, gzip level/types & upstream keep-alive + SW cache-first for `/assets/*` (`P1-1` + `P2-2`, effort S):** Eliminates redundant `300+ ms` Funnel `304` revalidations on immutable Vite-hashed JS/CSS on every reload and cuts `+13 ms` proxy overhead on LAN.
3. **Collapse 7-request boot waterfall & pause 10s background polling (`P1-2` + `P1-3`, effort M):** Single `/api/bootstrap` + `/api/poll` cuts initial Funnel RTTs and stops 18 req/min when the phone screen is off; optimistic UI + skeletons + SWR make taps feel instant.
4. **Add SQLite indexes, `synchronous = NORMAL`, single-flight dedup & in-memory auth cache (`P1-4` + `P1-5`, effort S):** Turns 9/11 full table scans into index lookups, eliminates duplicate upstream calls, and caches `/api/system/storage` (5m TTL).
5. **Harden Docker & Arr stack + upgrade Node 20 → Node 24 LTS (`P0-2`, `P0-3`, `P0-4`, `P0-5`, effort M):** Eliminates EOL runtime, prevents unbounded Docker log growth and OOMs (`byparr`), aligns `/data` hardlink mounts across `qbittorrent`/`shelfarr`, and fixes `Sonarr` `OnDownload=0` so TV shows actually trigger "Ready on Plex" push alerts.

---

## 2. Measured Baselines

### 2.1 Frontend Bundle & Asset Sizes (`frontend/dist/`)

| Asset | Raw | Gzip (-9 local) | Live Nginx Gzip (Funnel) | Threshold / Status |
| :--- | :--- | :--- | :--- | :--- |
| `assets/index-BPYQpnwk.js` | `174.92 KB` (`179,116 B`) | `54.94 KB` (`56,254 B`) | `64.43 KB` (`65,974 B`, `gzip_comp_level` default `1`) | **PASS** (`< 75 KB`) |
| `assets/index-CEWCS_0i.css` | `22.75 KB` (`23,297 B`) | `5.34 KB` (`5,466 B`) | `6.64 KB` (`6,802 B`) | **PASS** (`< 10 KB`) |
| `index.html` | `1.14 KB` (`1,164 B`) | `0.53 KB` (`539 B`) | `559 B` (`gzip`) | PASS |
| `manifest.json` | `0.78 KB` (`800 B`) | `0.29 KB` (`301 B`) | `309 B` (`gzip`) | PASS |
| `sw.js` | `1.73 KB` (`1,770 B`) | `0.76 KB` (`780 B`) | `826 B` (`gzip`) | PASS |
| `icon-192.png` | `29.66 KB` (`30,371 B`) | (PNG) | `30,371 B` (`None`) | OK |
| `icon-maskable-192.png` | `29.14 KB` (`29,841 B`) | (PNG) | — | OK |
| `icon-512.png` | `249.37 KB` (`255,350 B`) | (PNG) | `255,350 B` (`None`) | **WARN** (~490 KB combined with maskable slows WebAPK install over Funnel) |
| `icon-maskable-512.png` | `240.90 KB` (`246,685 B`) | (PNG) | — | **WARN** |
| `icon.svg` | `0.38 KB` (`390 B`) | `0.27 KB` (`280 B`) | — | OK |
| `icon-maskable.svg` | `0.31 KB` (`313 B`) | `0.26 KB` (`262 B`) | — | OK |
| `badge-96.png` | `1.18 KB` (`1,211 B`) | (PNG) | `1,211 B` (`None`) | PASS |

**Unused legacy v1 files present in `frontend/src/`** (tree-shaken out of `dist/`, zero runtime bundle impact):
- `components/Discover.jsx` (still referenced only if imported by unused file), `components/FeatureRequest.jsx`, `components/Library.jsx`, `components/MagnetDrop.jsx`, `components/StatusPanel.jsx`, `components/VpnBanner.jsx`, `hooks/useVpnStatus.js` (7 files).

### 2.2 Nginx, Tailscale Funnel, Headers & Latency Probes (1 cold + 5 warm sequential GETs)

**Sequential Latency Probes:**

| Endpoint & Path | Status | Cold (ms) | Warm p50 (ms) | Warm max (ms) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Direct `:3001 /api/health` | `200` | `13.8` | **`2.2`** | `13.5` | Baseline Express latency |
| LAN `:3000 /api/health` (nginx) | `200` | `23.5` | **`15.3`** | `15.5` | `+13.1 ms` overhead (no upstream `keepalive`) |
| LAN `:3000 /api/auth/me` (nginx) | `200` | `15.6` | **`15.3`** | `16.3` | Consistent `+13 ms` proxy tax |
| Funnel `/api/health` | `200` | `325.2` | **`342.0`** | `663.0` | Tailscale Funnel relay RTT floor (~300–350 ms) |
| Funnel `/api/auth/me` | `200` | `301.0` | **`360.3`** | `685.5` | Same Funnel RTT profile |
| Authenticated routes (`/api/status`, `/api/vpn`, `/api/library/status`, `/api/search`, `/api/system/storage`, `/api/recommendations`) | — | *unmeasured* | *unmeasured* | *unmeasured* | Read-only audit stayed unauthenticated (no auth bypass); code-audited instead |

**Static Response Headers & Cold Funnel Timings:**

| Route (Funnel) | Status | Time (ms) | Bytes | `Content-Encoding` | `Cache-Control` | `ETag` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/` | `200` | `350.6–473.7` | `559` | `gzip` | **`None`** | `W/"6b2af67f-48c"` |
| `/manifest.json` | `200` | `297.7–297.9` | `309` | `gzip` | **`None`** | `W/"6b2af67f-320"` |
| `/sw.js` | `200` | `290.2–335.7` | `826` | `gzip` | **`None`** | `W/"6b2af67f-6ea"` |
| `/icon-192.png` | `200` | `375.4` | `30,371` | `None` | **`None`** | `"6b2af67f-76a3"` |
| `/icon-512.png` | `200` | `459.5–469.8` | `255,350` | `None` | **`None`** | `"6b2af67f-3e576"` |
| `/badge-96.png` | `200` | `367.7` | `1,211` | `None` | **`None`** | `"6b2af67f-4bb"` |
| `/assets/index-BPYQpnwk.js` | `200` | `432.9` | `65,974` | `gzip` | **`None`** | `W/"6b2af67f-2bbac"` |
| `/assets/index-CEWCS_0i.css` | `200` | `298.9` | `6,802` | `gzip` | **`None`** | `W/"6b2af67f-5b01"` |

- **ETag / `304 Not Modified` passthrough:** **PASS**
  - `/assets/index-BPYQpnwk.js`: Funnel `304` (`306.4 ms`, `0 B`) | LAN `304`
  - `/assets/index-CEWCS_0i.css`: Funnel `304` (`336.1 ms`, `0 B`) | LAN `304`
- **Funnel unauthenticated exposure check:** All 13 protected `GET` routes (`/api/status`, `/api/vpn`, `/api/discover`, `/api/library/status`, `/api/history`, `/api/requests`, `/api/system/storage`, `/api/recommendations`, `/api/search?q=dune`, `/api/auth/users`, `/api/push/public-key`, `/api/webhook`, `/api/collection?tmdbId=1`) returned **`401`** (`295.0–424.1 ms`). *(`POST /api/webhook` was NOT probed because mutating requests are prohibited during read-only audit; exposure verified via code inspection — see `P0-1`.)*
- **LCP (Desktop unthrottled / Mobile Slow 4G + 4× CPU, empty cache, SW unregistered):** Full authenticated Discover LCP *unmeasured* (auth gate + headless Edge async timing; headless Edge unauthenticated `--dump-dom` returned immediately in `5.7 ms` before render). Based on measured Funnel RTTs, unauthenticated cold load waterfall (`HTML` ~400 ms + `JS/CSS` ~430 ms + `/api/auth/me` ~300 ms + external Google Fonts) estimates `~1.2–1.6 s` desktop unthrottled to Login/Splash (note: the 2.6–3.7s splash overlay delays interactive content on first session load unless tapped to skip).

### 2.3 SQLite Snapshot (`mediabox.db` + `-wal` + `-shm`, copied to scratch, opened `?mode=ro`)

- **File sizes:**
  - `mediabox.db`: `143,360 B` (`140 KB`)
  - `mediabox.db-wal`: `428,512 B` (`418 KB`) — **PASS** (`< 4 MB`)
  - `mediabox.db-shm`: `32,768 B` (`32 KB`)
- **PRAGMAs:**
  - `journal_mode = wal`
  - `synchronous = 2` (`FULL`)
  - `busy_timeout = 5000`
  - `cache_size = -2000` (`~2 MB`)
  - `temp_store = 0` (`FILE`)
  - `page_size = 4096`, `page_count = 45`, `freelist_count = 0`, `wal_autocheckpoint = 1000` (`~4 MB`)
- **Tables, Row Counts & Existing Indexes:**
  - `downloads`: `280` rows (`276` `'queued'`, `4` `'done'`; `metadata` JSON avg `363.3 B`, max `786 B`, total `101,737 B`) — indexes: `[]` (**0**)
  - `allowed_users`: `4` rows — indexes: `['sqlite_autoindex_allowed_users_1']` (`identifier`)
  - `sessions`: `4` rows (`4` active, `0` expired) — indexes: `['sqlite_autoindex_sessions_1']` (`token`)
  - `webhook_events`: `4` rows — indexes: `[]` (**0**)
  - `feature_requests`: `3` rows — indexes: `[]` (**0**)
  - `push_subscriptions`: `2` rows — indexes: `['sqlite_autoindex_push_subscriptions_1']` (`endpoint`)
  - `app_settings`: `2` rows — PK index
- **`EXPLAIN QUERY PLAN` on Hot Queries (9 of 11 do full table `SCAN`):**

| Query | Plan | Status |
| :--- | :--- | :--- |
| `status` recent 4 | `SCAN downloads ; USE TEMP B-TREE FOR ORDER BY` | **WARN** (grows unbounded) |
| `history` recent 20 | `SCAN downloads ; USE TEMP B-TREE FOR ORDER BY` | **WARN** (grows unbounded) |
| `recs` recent 10 | `SCAN downloads ; USE TEMP B-TREE FOR ORDER BY` | **WARN** (grows unbounded) |
| `webhook` update `tmdb_id` | `SCAN downloads` | **WARN** |
| `webhook` update `arr_id` | `SCAN downloads` | **WARN** |
| `webhook` update `title` | `SCAN downloads` | **WARN** |
| `auth` session lookup | `SEARCH sessions USING INDEX sqlite_autoindex_sessions_1 (token=?)` | **PASS** |
| `auth` allowlist lookup | `SCAN allowed_users` | **WARN** (runs on every auth'd request) |
| `webhook` poll undismissed | `SCAN webhook_events` | **WARN** |
| `push` subs by user | `SCAN push_subscriptions` | **WARN** |
| `session` expire sweep | `SCAN sessions` | **WARN** |

### 2.4 Docker Compose, Arr DB Snapshots & NAS Runtime

- **Live NAS `docker stats` / `docker images` / `free -h` / `df -h`:** *Unmeasured* — non-interactive `ssh -o BatchMode=yes -o ConnectTimeout=5 nas` returned `Connection refused` (UGOS 6h SSH auto-off timer expired; `docker` also requires interactive `sudo`).
- **Radarr snapshot (`radarr.db`, opened `?mode=ro`):**
  - Movies: `368` total (`356` with files)
  - `RootFolders`: `/data/media/movies/`
  - `RemotePathMappings`: `[('gluetun', '/downloads/', '/data/downloads/')]` (legacy split-mount workaround)
  - `DownloadClients`: `qBittorrent` (enabled), `SABnzbd` (enabled)
  - `Notifications`: `Plex Media Server` (`OnGrab=0, OnDownload=1, OnUpgrade=1`), `Webhook` (`OnGrab=0, OnDownload=1, OnUpgrade=0` — **`OnGrab` disabled**)
- **Sonarr snapshot (`sonarr.db`, opened `?mode=ro`):**
  - Series: `116` total (`7,752` episodes, `6,026` episode files)
  - `RootFolders`: `/data/media/tv/`
  - `RemotePathMappings`: `[('gluetun', '/downloads/', '/data/downloads/')]` (legacy split-mount workaround)
  - `DownloadClients`: `qBittorrent` (enabled), `SABnzbd` (enabled)
  - `Notifications`: `Plex Media Server` (`OnGrab=0, OnDownload=1, OnUpgrade=1`), `Import Hook` (`OnGrab=1, OnDownload=0, OnUpgrade=1` — **`OnDownload` disabled**)
- **qBittorrent config (`qBittorrent.conf`):**
  - `Session\DefaultSavePath=/downloads/`, `Downloads\SavePath=/downloads/`
  - `MaxActiveDownloads=20`, `MaxActiveTorrents=20`
  - `WebUI\AuthSubnetWhitelist=172.16.0.0/12` (`Enabled=true`)
- **Dockerfiles:**
  - `backend/Dockerfile`: `FROM node:20-alpine` (single-stage, `npm install --production`, no lockfile)
  - `frontend/Dockerfile`: `FROM node:20-alpine AS builder` → `FROM nginx:alpine`

### 2.5 Target Threshold Scorecard

| Metric | Measured Baseline | Target (Pass) | Status |
| :--- | :--- | :--- | :--- |
| Frontend JS gzip | `54.94 KB` (-9) / `64.43 KB` (nginx) | `< 75 KB` | **PASS** |
| Frontend CSS gzip | `5.34 KB` (-9) / `6.64 KB` (nginx) | `< 10 KB` | **PASS** |
| Cold load over Funnel (LCP) | Unmeasured auth'd (est. `~1.2–1.6 s` desktop to Login) | `< 2.0 s` / `< 3.0 s` | *UNMEASURED* |
| Initial boot requests (after auth) | **`7`** (`discover`, `library`, `status`, `history`, `requests`, `vpn`, `storage`) | `<= 3` | **FAIL** |
| ETag / `304` passthrough (nginx + Funnel) | `304` preserved end-to-end | Preserved | **PASS** |
| API `/api/status`, `/api/vpn` | Unmeasured auth'd (Funnel floor `~342 ms`) | `< 150 ms` | *UNMEASURED* |
| API `/api/library/status` (cached) | Unmeasured auth'd | `< 30 ms` | *UNMEASURED* |
| API `/api/search` (cached / miss) | Unmeasured auth'd | `< 20 ms / < 600 ms` | *UNMEASURED* |
| API `/api/system/storage` (cached / miss) | Uncached in code | `< 20 ms / < 300 ms` | **WARN** (no cache) |
| API `/api/recommendations` (cached / miss) | Unmeasured auth'd (unused by v2 UI) | `< 30 ms / < 1.2 s` | *UNMEASURED* |
| SQLite query plans | `9 / 11` full table `SCAN` | Index scan | **WARN/FAIL** |
| SQLite WAL size | `418 KB` (`428,512 B`) | `< 4 MB` | **PASS** |
| Background tab polling | Active every `10 s` (3 calls = `18 req/min`) | Paused | **FAIL** |
| Node.js runtime | `node:20-alpine` (EOL Apr 30, 2026) | Supported LTS (`24`/`26`) | **FAIL** |
| Docker log rotation | None on 12/12 services | Configured | **FAIL** |
| Arr/qBit hardlink mount alignment | Split mounts + legacy `RemotePathMappings` | Single `/data` root | **FAIL** |

---

## 3. Prioritized Findings Table

| ID | Priority | Layer | File / Service | Evidence (Exact Metric or Line) | Impact | Effort | Proposed Fix |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **P0-1** | **P0** | 2 / 3 | `frontend/nginx.conf`, `backend/src/routes/webhook.js` | `WEBHOOK_SECRET` unset; `checkWebhookSecret` passes when unset; `/api/` proxies `POST /api/webhook` publicly via Funnel. | External attackers can spam `webhook_events`, corrupt `downloads.status`, bust library cache, and send spoofed Web Push alerts to phones. | S | Block `POST /api/webhook` in `frontend/nginx.conf` (Arr apps call `http://media-backend:3001/api/webhook` internally), **and** set `WEBHOOK_SECRET` in `.env` + Arr webhook headers. |
| **P0-2** | **P0** | 3 / 5 | `backend/Dockerfile`, `frontend/Dockerfile` | Both use `FROM node:20-alpine`; Node 20 reached EOL Apr 30, 2026. `backend/Dockerfile` runs `npm install --production` with no lockfile. | Missing upstream security & V8/undici performance patches on an internet-exposed backend; non-reproducible installs. | M | Upgrade both to `node:24-alpine` (or `node:26-alpine`). Keep identical `alpine`/musl libc across stages for native `better-sqlite3`. Add `backend/package-lock.json` + `npm ci --omit=dev`; migrate from `node-fetch` to built-in `fetch` (`undici` keep-alive pooling). |
| **P0-3** | **P0** | 5 | `docker-compose.yml` (all 12 services) | Zero `logging:` configuration; default `json-file` driver has no size/file cap. | Unbounded Docker log growth can consume NAS disk space over time and degrade disk I/O. | S | Add shared YAML anchor `x-logging: &default-logging { driver: json-file, options: { max-size: "10m", max-file: "3" } }` and attach to all services. |
| **P0-4** | **P0** | 5 | `docker-compose.yml` | Zero `mem_limit` caps across 12 services (incl. headless Chromium `byparr`, `shelfarr`, `seerr`, `qbittorrent`). Only `shelfarr` defines a `healthcheck`. | Runaway browser/app memory can OOM host or thrash swap; `qbittorrent` can start before `gluetun` tunnel is ready. | S | Add sane `mem_limit` caps per service and add `healthcheck`s on `gluetun` and `media-backend`, using `depends_on: condition: service_healthy`. |
| **P0-5** | **P0** | 5 | `docker-compose.yml` (`qbittorrent`, `shelfarr`), `radarr.db`, `sonarr.db` | `qbittorrent` mounts `/downloads`, `/movies`, `/tv`, `/audiobooks` separately (`SavePath=/downloads/`); `shelfarr` mounts `/audiobooks` & `/downloads` separately. Radarr & Sonarr both retain legacy `RemotePathMappings` (`gluetun: /downloads/ -> /data/downloads/`). **Sonarr** `Import Hook` has `OnDownload=0`; **Radarr** `Webhook` has `OnGrab=0`. | Cross-mount torrent imports force full byte copies instead of atomic hardlinks (HDD I/O + SSD cache thrash). TV imports never update DB status or trigger "Ready on Plex" push; movie grabs never mark `downloading`. | M | Unify `qbittorrent` and `shelfarr` onto `/volume1/plex:/data`, update qBit save path to `/data/downloads/`, remove legacy Remote Path Mappings in Radarr & Sonarr, enable `OnDownload` in Sonarr and `OnGrab` in Radarr. |
| **P1-1** | **P1** | 2 | `frontend/nginx.conf` | `Cache-Control` is `None` on all routes; `gzip_comp_level` defaults to `1` (`64.4 KB` vs `54.9 KB` JS); `gzip_types` omits `image/svg+xml` and `application/manifest+json`; no upstream `keepalive` (`+13.1 ms` LAN proxy overhead). | Forces `300+ ms` Funnel `304` checks on immutable hashed JS/CSS every reload and wastes TCP handshakes per proxied API call. | S | Add `Cache-Control: public, max-age=31536000, immutable` for `/assets/*` and `no-cache` for `index.html`/`sw.js`/`manifest.json`; set `gzip_comp_level 5`, `gzip_vary on`, `gzip_min_length 256`, add `image/svg+xml` & `application/manifest+json` (keep `font/woff2` excluded); add `upstream media_backend { server media-backend:3001; keepalive 16; }` + `Connection ""` + timeouts. |
| **P1-2** | **P1** | 1 / 3 | `frontend/src/App.jsx`, `backend/src/routes/status.js` | `7` parallel fetches on auth boot (incl. hidden `notes` & `storage`); 10s `setInterval` fires `3` calls (`18 req/min`) even when tab is hidden; `/api/status` calls `getHistory()` which `App.jsx` discards. | Inflates Funnel RTT waterfall on open, burns NAS/VPN/Arr/Funnel cycles while phone screen is off, and duplicates SQLite `downloads` scans. | M | Add batched `GET /api/bootstrap` (Discover + Library + Status + VPN) and `GET /api/poll` (Status + VPN + Webhooks); lazy-load `notes` & `storage` on tab visit; pause polling on `document.visibilityState === 'hidden'`; drop unused `getHistory()` from `/api/status`. |
| **P1-3** | **P1** | 1 | `frontend/src/App.jsx`, `frontend/src/components/SearchBar.jsx`, `DiscoverView.jsx` | `handleRequest` waits for `POST` + 3 refetches before updating UI; plain `"Loading..."` text causes CLS; `SearchBar.jsx` has no `AbortController` or query cache. | Slow perceived responsiveness over ~340 ms Funnel RTT; race conditions possible on fast typing; layout jump on initial load. | M | Add optimistic UI updates (with rollback on error), matched `2:3` poster/row skeletons, `sessionStorage` SWR cache for `discover`/`library`, and `AbortController` + in-memory cache in `SearchBar.jsx`. |
| **P1-4** | **P1** | 3 | `backend/src/routes/system.js`, `library.js`, `discover.js`, `search.js`, `vpn.js` | `/api/system/storage` uncached; `/api/library/status` fetches full `368`-movie + `116`-series Arr payloads every 60s without single-flight dedup; other cached routes also lack single-flight dedup & background SWR. | Thundering-herd upstream bursts on cache expiry; unnecessary JSON payload/serialization cost; repeated diskspace calls on every page load. | S | Add 5-minute TTL cache on `/api/system/storage`, a shared `singleFlight(key, fn)` helper across cached routes, and trim `/api/library/status` response to minimal ID→status maps. |
| **P1-5** | **P1** | 3 / 4 | `backend/src/db.js`, `backend/src/middleware/auth.js` | `9 / 11` hot queries do full `SCAN` (`downloads`, `allowed_users`, `webhook_events`, `push_subscriptions`); `synchronous = FULL (2)`, `temp_store = FILE (0)`; every auth'd call runs 2 sync SQLite queries; expired sessions purged only on boot. | Unnecessary disk sync overhead and growing table scans; wasted cycles re-checking `allowed_users` on every single API request. | S | Add indexes on `downloads(added_at DESC)`, `downloads(tmdb_id)`, `downloads(arr_id)`, `webhook_events(dismissed, id DESC)`, `push_subscriptions(user_id)`, `sessions(expires_at)`; set `PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY;`; add in-memory session/allowlist cache invalidated on user CRUD/logout; add hourly expired-session sweep. |
| **P1-6** | **P1** | 3 | `backend/src/index.js`, `docker-compose.yml` | No rate limiting on `/api/auth/plex/pin` or `/api/search`. `media-backend:3001` and `gluetun:8000` (`HTTP_CONTROL_SERVER_AUTH_DEFAULT_ROLE={"auth":"none"}`) bind to `0.0.0.0`. | External Funnel abuse can burn TMDB quota or spam Plex PIN creation; LAN hosts have unauthenticated access to Gluetun VPN control & direct backend port. | S | Add lightweight in-memory rate limiter (`/api/auth/*`: ~10/min/IP, `/api/search`: ~30/min/IP). Remove `0.0.0.0` host port bindings on `gluetun:8000` and `media-backend:3001` (or bind to `127.0.0.1` only). |
| **P2-1** | **P2** | 1 | `frontend/public/icon-*512.png`, `DiscoverView.jsx` | `icon-512.png` (`249.37 KB`) + `icon-maskable-512.png` (`240.90 KB`) total ~490 KB; hero backdrop lacks `fetchpriority="high"`; posters lack `decoding="async"` and mobile `w342` sizing. | Slows Android WebAPK packaging/install over Funnel and downloads larger-than-needed TMDB artwork on `375px` mobile screens. | S | Quantize/optimize 512px PNGs to `< 60 KB` each; add `decoding="async"` on posters, `fetchpriority="high"` on hero backdrop, and responsive TMDB sizes (`w342` posters / `w780` hero on mobile). |
| **P2-2** | **P2** | 1 | `frontend/public/sw.js` | Network-first for all GET requests including immutable Vite-hashed `/assets/*`. | Pays `~300–430 ms` Funnel RTT on every PWA cold open instead of serving hashed JS/CSS straight from local cache. | S | Use cache-first for `/assets/*` (keep network-first for HTML/`manifest.json`/`sw.js`; never cache `/api/*`). |
| **P2-3** | **P2** | 1 | `frontend/index.html` | Loads 5 weights of `Plus Jakarta Sans` + `Permanent Marker` from external Google Fonts CDN. | Extra DNS/TLS round-trip on cold mobile loads and potential FOUT on the neon splash screen. | S | Trim unused font weights (keep `400;600;700;800`) or self-host minimal WOFF2 subsets under `frontend/public/fonts/`. |
| **P2-4** | **P2** | 1 / 3 | `frontend/src/`, `backend/src/routes/recommendations.js`, `download.js` | 7 unused v1 frontend files (`Discover.jsx`, `FeatureRequest.jsx`, `Library.jsx`, `MagnetDrop.jsx`, `StatusPanel.jsx`, `VpnBanner.jsx`, `hooks/useVpnStatus.js`); unused `recommendations.js` (10 parallel TMDB calls) and unused `addToReadarr` helper in `download.js`. | Dead maintenance surface and misleading code paths; if `recommendations.js` is ever mounted blindly, cache misses fire 10 concurrent TMDB requests. | S | Delete unused v1 frontend files and remove/archive unused `recommendations.js` and `addToReadarr` (or add throttling/batching if keeping). |
| **P2-5** | **P2** | 5 | `docker-compose.yml` | All 10 third-party container images use `:latest`. | Unpredictable breaking upgrades on `docker compose pull` (especially Arr/Gluetun/Byparr). | S | Pin image tags to specific minor/release versions and update deliberately. |

---

## 4. Recommended Execution Batches

Execute one batch per commit/deploy and verify before starting the next:

### Batch 1 — Security & Quick Network Wins *(Effort: S)*
- **`P0-1`:** Block `POST /api/webhook` in `frontend/nginx.conf`; configure `WEBHOOK_SECRET` in `.env` + Radarr/Sonarr webhook headers.
- **`P1-1`:** Add `Cache-Control` headers, `gzip_comp_level 5`, `gzip_vary on`, `image/svg+xml` + `application/manifest+json` (keep `font/woff2` excluded), upstream `keepalive`, and proxy timeouts in `frontend/nginx.conf`.
- **`P1-6`:** Add lightweight rate limiting on `/api/auth/*` and `/api/search`; tighten `gluetun:8000` and `media-backend:3001` host port exposure.
- **`P2-2`:** Switch `sw.js` to cache-first for Vite-hashed `/assets/*`.
- **Verify:** Confirm `POST /api/webhook` returns `403/404` over Funnel, `/assets/*` returns `Cache-Control: immutable`, LAN `/api/health` drops closer to `~2–4 ms`, and auth gate stays `401`.

### Batch 2 — Backend Efficiency & SQLite Tuning *(Effort: S–M)*
- **`P1-5`:** Add all 6 missing SQLite indexes, `PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY;`, in-memory auth/allowlist cache (invalidated on CRUD/logout), and hourly expired-session sweep.
- **`P1-4`:** Add 5m cache on `/api/system/storage`, shared `singleFlight(key, fn)` helper, and compact `/api/library/status` payload.
- **`P1-2` (backend):** Add `GET /api/bootstrap` and `GET /api/poll`; drop unused `getHistory()` from `/api/status`.
- **Verify:** Re-run read-only SQLite snapshot `EXPLAIN QUERY PLAN` (zero unintended full scans), verify `/api/bootstrap` + `/api/poll` return expected payloads.

### Batch 3 — Frontend Perceived Speed & Asset Cleanup *(Effort: S–M)*
- **`P1-2` (frontend):** Switch `App.jsx` to `/api/bootstrap` + `/api/poll`, lazy-load `notes` & `storage`, and pause polling when `document.visibilityState === 'hidden'`.
- **`P1-3`:** Add optimistic UI updates (with rollback), matched `2:3` skeletons, `sessionStorage` SWR cache, and `AbortController` + cache in `SearchBar.jsx`.
- **`P2-1`:** Compress `icon-512.png` + `icon-maskable-512.png` (`< 60 KB` each); add `decoding="async"`, `fetchpriority="high"`, and mobile `srcSet`.
- **`P2-3`:** Trim unused font weights / self-host WOFF2.
- **`P2-4`:** Remove 7 unused v1 frontend files + dead `addToReadarr` / unused `recommendations.js`.
- **Verify:** Check `dist/` gzip budgets, inspect `375px` mobile & `1440px` desktop screenshots, confirm tab-hidden stops polling.

### Batch 4 — Node LTS & Docker/NAS Hardening *(Effort: M)*
- **`P0-2`:** Upgrade `backend/Dockerfile` + `frontend/Dockerfile` builder to `node:24-alpine` (matching musl libc for `better-sqlite3`), commit `backend/package-lock.json`, switch to `npm ci --omit=dev`, migrate `node-fetch` → native `fetch`.
- **`P0-3`:** Add `x-logging` rotation (`10m` × `3`) to all 12 services.
- **`P0-4`:** Add `mem_limit` caps + `healthcheck`s (`gluetun`, `media-backend`) + `condition: service_healthy`.
- **`P0-5`:** Unify `qbittorrent` & `shelfarr` onto `/volume1/plex:/data`, update qBit save path to `/data/downloads/`, remove legacy `RemotePathMappings`, enable `OnDownload` in Sonarr and `OnGrab` in Radarr.
- **`P2-5`:** Pin container image tags.
- **Verify:** Re-enable UGOS SSH briefly to collect baseline `docker stats --no-stream` + `docker images`, apply Batch 4, confirm hardlinks work on a test import, and verify both Movie & TV webhooks flip DB status and send Web Push alerts.
