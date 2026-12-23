# AUDIT-CRITERIA.md — Full-Stack Performance Audit Specification

Read-only performance audit criteria for **Gemini Cinema / Media Stack** (`C:\Users\Akama\projects\media-stack`, deployed on **UGREEN DXP4800 Plus** with upgraded RAM, 2× NVMe SSD cache, Docker Compose, and Tailscale Funnel HTTPS).

> **Execution rule:** The audit pass MUST be **100% read-only**. Do not edit source files, restart containers, call mutating endpoints (`POST`/`PUT`/`PATCH`/`DELETE`), or touch live NAS/SQLite state during the scan. Deliver a single prioritized report (`AUDIT-REPORT.md`) before implementing any fix.

---

## 1. Audit Scope & Hardware Context

- **Host:** UGREEN DXP4800 Plus (upgraded RAM, dual SSD cache, RAID 5 HDD media pool at `/volume1/plex`).
- **Network paths:**
  - LAN: `http://192.168.1.100:3000`
  - External: `https://your-nas.your-tailnet.ts.net` (Tailscale Funnel → `media-frontend:80` → `media-backend:3001`)
- **Layers audited:**
  1. Frontend & PWA (React 18, Vite bundle, assets/icons, splash animation, polling, perceived speed, mobile `375px` & desktop `1440px`)
  2. Nginx & Network Edge (`frontend/nginx.conf`, compression, caching, ETag/304 passthrough, keep-alive, Funnel hop)
  3. Backend API (Node runtime, Express routes, upstream fan-out, deduplication/batching, caching, auth/session overhead, push delivery, exposure)
  4. SQLite Database (`/volume1/plex/media/config/media-backend/mediabox.db`, indexes, WAL, query plans, growth)
  5. Docker Compose & NAS Host (`docker-compose.yml`, Dockerfiles, image sizes/libc parity, memory/CPU footprint, volumes/hardlinks/remote path mappings, logging, healthchecks)

---

## 2. Layer-by-Layer Audit Criteria

### Layer 1 — Frontend, PWA & Perceived Speed (`frontend/`)
Check code, production `dist/` output, and real rendered timings (desktop `1440×900` + mobile `375×812`):

- **Bundle & asset budgets:**
  - JS gzip size (target `< 75 KB`), CSS gzip size (target `< 10 KB`).
  - Unused legacy v1 files still in repo (`Discover.jsx`, `FeatureRequest.jsx`, `Library.jsx`, `MagnetDrop.jsx`, `StatusPanel.jsx`, `useVpnStatus.js`) — verify tree-shaken out of bundle and flag for cleanup.
  - Image/icon weight: check `icon-512.png` / `icon-maskable-512.png` (~250 KB each), TMDB poster sizing (`w500` vs `w342` on mobile 2-col grid; `w1280` hero on mobile), `loading="lazy"`, `decoding="async"`, `fetchpriority="high"` on LCP hero image.
  - Font loading: Google Fonts (`Plus Jakarta Sans` + `Permanent Marker`) render-blocking vs `font-display: swap`, unused weights loaded, self-host vs CDN latency over mobile LTE.
- **Perceived speed & UX responsiveness:**
  - **Eliminate boot waterfall:** `App.jsx` currently fires **7 separate HTTP requests** on login (`discover`, `library`, `status`, `history`, `requests`, `vpn`, `system/storage`). Evaluate collapsing into a single batched `/api/bootstrap` (or lazy-loading non-Discover tabs like `notes` and `storage` only when visited).
  - **Optimistic UI updates:** Request button, Send note, VPN toggle, Allowlist add/remove — update UI immediately and reconcile on response instead of blocking behind full re-fetches (`loadHistory` + `loadLibrary` + `loadStatus`).
  - **Skeleton / instant-paint states:** Replace bare `"Loading..."` text with matched aspect-ratio poster/row skeletons (zero CLS).
  - **Client-side stale-while-revalidate:** Cache `discover` / `library` in memory or `sessionStorage` so switching tabs or reopening the PWA renders immediately while refreshing in the background.
- **Runtime & rendering:**
  - Splash screen impact on TTI/LCP, mobile FPS, `sessionStorage` gating, `requestAnimationFrame` cleanup.
  - React re-render hygiene in `App.jsx`: 10s polling (`loadStatus`, `loadVpn`, `pollWebhooks`) causing full-tree re-renders even when tab is hidden (`document.visibilityState === 'hidden'`) or payload unchanged. Evaluate combining into one lightweight batched poll endpoint and pausing when hidden.
  - Search debounce (`260ms`), stale response race conditions (`AbortController` missing on `GET /api/search`), and avoiding duplicate fetches for identical queries.
  - Service worker (`sw.js`) caching strategy: network-first vs cache-first/SWR for immutable Vite-hashed `/assets/*` (never cache `/api/*`).
  - Mobile responsiveness & layout shift (CLS) on `375px` viewport.

### Layer 2 — Nginx & Network Edge (`frontend/nginx.conf`, Tailscale Funnel)
- **Static caching headers:** Immutable `Cache-Control: public, max-age=31536000, immutable` for Vite-hashed `/assets/*`, vs `no-cache` for `index.html`, `sw.js`, `manifest.json`.
- **Compression:** `gzip` coverage — include `image/svg+xml` and `application/manifest+json`, **do NOT gzip `font/woff2`** (already Brotli-compressed; re-compressing wastes CPU for zero gain). Check `gzip_min_length`, `gzip_comp_level`, `gzip_vary on`.
- **ETag / `304 Not Modified` passthrough:** Verify `nginx.conf` and Tailscale Funnel preserve `ETag` and `If-None-Match` headers end-to-end rather than stripping them.
- **Upstream proxy tuning:** HTTP/1.1 keep-alive to `media-backend:3001`, proxy timeouts (`proxy_read_timeout`, `proxy_connect_timeout`), buffering behavior, `X-Forwarded-*` headers.
- **Funnel exposure check:** Verify `nginx.conf` only proxies `/api/` and serves static `dist/` — no accidental exposure of internal/debug routes to `your-nas.your-tailnet.ts.net`.

### Layer 3 — Backend API, Batching & Efficiency (`backend/src/`)
Measure latency strictly on **read-only `GET` endpoints** (no mutating requests during audit) using light sequential probes (**1 cold + 5 warm `GET`s per route**, no load generators) and code inspection:

- **Runtime EOL & security-perf:**
  - **Flag Node.js 20 EOL:** `media-backend` (and `media-frontend` builder) run on `node:20-alpine`, which reached end-of-life on **April 30, 2026** and no longer receives upstream security or performance patches. Flag upgrading to **Node 24 LTS** (Maintenance LTS through April 2028) or **Node 26 Active LTS**.
- **Eliminate wasted calls, duplicate fetches, and N+1 patterns:**
  - **In-flight request deduplication (single-flight):** Prevent concurrent callers (e.g., two devices or rapid reloads) from triggering duplicate upstream fetches on cache miss for `/api/discover`, `/api/library/status`, `/api/recommendations`, `/api/vpn`, `/api/system/storage`.
  - **Batching opportunities:** Evaluate a batched `GET /api/bootstrap` (initial load) and/or `GET /api/poll` (live status + VPN + pending webhooks in 1 round-trip instead of 3 every 10s).
  - `/api/status`: hits qBittorrent + SABnzbd + SQLite on every 10s poll; audit qBit cookie reuse/re-login overhead, timeout bounds, and duplicate history query (`status` fetches last 4 downloads while `App.jsx` also fetches `GET /api/history`!).
  - `/api/library/status`: pulls **entire** Radarr movie list + **entire** Sonarr series list every 60s; measure payload size (KB/MB), serialization cost, `ETag`/`304` support, and whether compact payloads or targeted batch checks reduce wire/JSON cost.
  - `/api/recommendations`: fires up to **10 parallel TMDB requests** on cache miss (`15m` TTL) — check whether it's even called by v2 frontend (dead route / wasted code if unused, or needs batching/throttling if used).
  - `/api/system/storage`: hits Radarr `/api/v3/diskspace` uncached on every page load — add short TTL cache (e.g., 5 min).
  - `/api/discover`, `/api/search`, `/api/vpn`: cache hit rates, bounded `Map` size, stale-while-revalidate refresh in background so users never block on upstream misses.
- **Auth & session overhead (`middleware/auth.js`):**
  - Every authenticated request runs 2 synchronous SQLite queries (`sessions` lookup + `allowed_users` `LOWER()` scan). Measure cost and evaluate a short-lived in-memory session/allowlist cache (invalidated immediately on `POST`/`PATCH`/`DELETE /api/auth/users` or `/logout`).
  - Expired session cleanup only runs on server boot — evaluate periodic lightweight sweep.
- **Push delivery (`push.js`):**
  - Confirm `sendPushToAll` is strictly fire-and-forget (never blocks HTTP response), bounded concurrency, and per-request timeout on slow push endpoints.
- **Connection & process hygiene:**
  - `node-fetch` HTTP keep-alive agent vs new TCP socket per upstream call (or native Node 24 `fetch` / `undici` connection pooling).
  - External Funnel route exposure & rate limiting: verify no unauthenticated internal/debug routes exist, and flag rate limiting on `/api/auth/plex/pin` and `/api/search` to prevent Funnel abuse / TMDB quota burn.

### Layer 4 — SQLite Database (`mediabox.db`)
> **Read-only snapshot rule:** Do **NOT** query the live WAL-mode database directly from a host process (even `?mode=ro` can touch `-shm` or contend with the running container). Copy `mediabox.db`, `mediabox.db-wal`, and `mediabox.db-shm` into a temporary local scratch folder first, then run `sqlite3 -readonly` / `?mode=ro` `PRAGMA`, `EXPLAIN QUERY PLAN`, and `SELECT` checks against the snapshot copy only.

- **Schema & indexes:**
  - Inspect `EXPLAIN QUERY PLAN` for every hot query; flag missing indexes on `downloads(added_at)`, `downloads(tmdb_id)`, `downloads(arr_id)`, `allowed_users(plex_id / username / email)`, `sessions(expires_at)`, `webhook_events(dismissed, id)`, `push_subscriptions(user_id)`.
- **PRAGMA & WAL tuning:**
  - Check `journal_mode`, `synchronous`, `busy_timeout`, `cache_size`, `temp_store`.
  - Check WAL file size & checkpointing behavior (note: ~140 KB is completely normal baseline — SQLite's default auto-checkpoint threshold is 1,000 pages ≈ 4 MB).
- **Table & row growth:**
  - Row counts, `metadata` JSON blob bloat, `sessions` / `downloads` / `webhook_events` retention.

### Layer 5 — Docker Compose & NAS Host (`docker-compose.yml`, `*/Dockerfile`, NAS runtime)
Inspect Compose config, Dockerfiles, and read-only NAS runtime telemetry (when SSH is enabled):

- **Live resource telemetry (read-only on NAS):**
  - `docker stats --no-stream` (CPU %, MEM usage/limit, NET I/O, BLOCK I/O for all 12 containers).
  - `docker images` (check image bloat on `media-backend` and `media-frontend`).
- **Volume, hardlink & Remote Path Mapping efficiency (crucial for HDD + SSD cache):**
  - Audit mount consistency across `radarr`, `sonarr`, `sabnzbd`, `qbittorrent`, `shelfarr`, `audiobookshelf`:
    - `qbittorrent` currently mounts `/downloads`, `/movies`, `/tv`, `/audiobooks` separately while `radarr`/`sonarr`/`sabnzbd` mount `/volume1/plex:/data` — verify whether torrent imports are forced to copy instead of atomic hardlink (HDD I/O & SSD cache thrash).
  - **Check `radarr` and `sonarr` for legacy Remote Path Mappings** left over from split mounts (read-only via API/config inspection).
  - Check container `/config` DB placement vs NVMe cache behavior.
- **Container configuration, Node LTS & libc parity:**
  - **Node 20 EOL upgrade path:** Flag upgrading `backend/Dockerfile` and `frontend/Dockerfile` builder to `node:24-alpine` (or `node:26-alpine`). If recommending multi-stage builds for `media-backend`, ensure **builder and runtime stages share the exact same libc** (e.g., both `node:24-alpine` musl) so native `better-sqlite3` binaries load cleanly.
  - `npm install --production` vs `npm ci --omit=dev` + lockfile (`backend/package-lock.json`).
  - Missing `logging` rotation (`json-file` `max-size`/`max-file`) — unbounded Docker log growth on NAS disk.
  - Missing `mem_limit` / resource caps (especially `byparr` headless browser, `shelfarr`, `seerr`, `qbittorrent`).
  - Missing `healthcheck`s and `depends_on: condition: service_healthy` (`qbittorrent` → `gluetun`, `media-backend` → `gluetun`/`radarr`/`sonarr`).
  - Host port exposure hygiene: verify whether `media-backend:3001` or `gluetun:8000` need `0.0.0.0` host bindings vs internal Docker network / `127.0.0.1` only.

---

## 3. Target Thresholds (Pass / Warn / Fail)

| Metric | Pass | Warn | Fail |
| :--- | :--- | :--- | :--- |
| Frontend JS gzip | `< 75 KB` | `75–150 KB` | `> 150 KB` |
| Frontend CSS gzip | `< 10 KB` | `10–20 KB` | `> 20 KB` |
| Cold load over Funnel (LCP — Desktop unthrottled / Mobile Slow 4G + 4× CPU, empty cache, SW unregistered) | `< 2.0 s` / `< 3.0 s` | `2.0–3.5 s` / `3.0–4.5 s` | `> 3.5 s` / `> 4.5 s` |
| Initial boot requests (after auth) | `<= 3` | `4–5` | `>= 6` |
| ETag / `304` passthrough (nginx + Funnel) | Preserved end-to-end | — | Stripped |
| API `/api/status`, `/api/vpn` | `< 150 ms` | `150–400 ms` | `> 400 ms` |
| API `/api/library/status` (cached) | `< 30 ms` | `30–100 ms` | `> 100 ms` |
| API `/api/search` (cached / miss) | `< 20 ms / < 600 ms` | `20–80 ms / 0.6–1.2 s` | `> 80 ms / > 1.2 s` |
| API `/api/system/storage` (cached / miss) | `< 20 ms / < 300 ms` | `20–80 ms / 300–800 ms` | `> 80 ms / > 800 ms` |
| API `/api/recommendations` (cached / miss) | `< 30 ms / < 1.2 s` | `30–100 ms / 1.2–2.5 s` | `> 100 ms / > 2.5 s` |
| SQLite query plans | Index scan | Full scan `< 500` rows | Full scan on growing table |
| SQLite WAL size | `< 4 MB` | `4–32 MB` | `> 32 MB` |
| Background tab polling | Paused | `>= 30 s` | Active `<= 10 s` when hidden |
| Node.js runtime | Supported LTS (`24`/`26`) | — | EOL (`20`) |
| Docker log rotation | Configured | — | Unbounded default |
| Arr/qBit hardlink mount alignment | Single `/data` root | — | Split mounts forcing full copies |

---

## 4. Required Audit Report Format (`AUDIT-REPORT.md`)

When the audit runs, output a structured report with:
1. **Executive Summary** — overall grade per layer + top 5 highest-leverage wins (including perceived speed & wasted-cycle eliminations).
2. **Measured Baselines** — actual numbers (bundle/CSS/asset sizes, read-only `GET` route timings, ETag/304 check, SQLite snapshot `EXPLAIN QUERY PLAN` + WAL size + row counts, `docker stats` if NAS SSH is available).
3. **Prioritized Findings Table** — sorted `P0` (critical/waste/EOL/security-perf) → `P1` (high impact) → `P2` (nice-to-have), each with:
   - `ID`, `Layer`, `File/Service`, `Evidence (exact metric or line)`, `Impact`, `Effort (S/M/L)`, `Proposed Fix`.
4. **Recommended Execution Batches** — grouped into safe, testable commits (e.g., Batch 1: Quick Wins & Perceived Speed, Batch 2: Backend Batching/Caching/SQLite Indexes, Batch 3: Node 24 LTS + Docker Hardlinks/Logging/Caps) so fixes can be approved and verified one batch at a time.
