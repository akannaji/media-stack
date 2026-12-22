# DESIGN.md — Gemini Cinema (MediaBox v2 Design System)

Locked visual tokens, layout rules, and component specs for **Gemini Cinema** (MediaBox v2).
Reference mockup: [mockup/screening-room.html](mockup/screening-room.html).

---

## 1. Identity & Voice

- **Product name:** **Gemini Cinema** (monogram badge: `G`)
- **Audience:** Private household media request app (desktop + phone) for Aka, Holly, and invite-only Plex accounts.
- **Mood:** Warm, calm home theater ("Screening Room") — poster art does the talking, zero neon SaaS clutter.
- **Copy rules:**
  - Sentence case everywhere (no ALL-CAPS buttons or tracked-out eyebrow labels).
  - Plain user-facing verbs (`Request movie`, `Request show`, `Open in Plex`, `Send note`, `Disconnect`).
  - Show requester names plainly (`Requested by Holly`).
  - Never leak internal jargon (`webhook`, `API`, `container`, `endpoint`).

---

## 2. Color Tokens

```css
:root {
  /* Surfaces (warm charcoal cinema) */
  --bg:           #121010;  /* page background */
  --surface:      #1B1817;  /* cards, search bar, row groups */
  --surface-2:    #24201E;  /* elevated panels, modal/sheet, dropdown */
  --surface-3:    #2E2926;  /* avatars, progress tracks */

  /* Hairlines */
  --line:         rgba(242, 237, 228, 0.085);
  --line-strong:  rgba(242, 237, 228, 0.16);

  /* Text */
  --text:         #F2EDE4;  /* warm off-white primary */
  --muted:        #A39A8F;  /* secondary metadata */
  --muted-2:      #7A7269;  /* placeholders, inactive mobile nav */

  /* Accents & semantic states */
  --gold:         #E5A93C;  /* marquee gold: primary CTAs, brand mark, active mobile nav, storage bar */
  --gold-hover:   #EDB857;
  --gold-ink:     #17120A;  /* dark ink on gold fill */
  --plex:         #3FA876;  /* Ready / On Plex / VPN connected */
  --plex-bg:      rgba(63, 168, 118, 0.18);
  --info:         #6CA6E8;  /* Downloading / progress fill */
  --info-bg:      rgba(108, 166, 232, 0.16);
  --warn-bg:      rgba(229, 169, 60, 0.16); /* Requested / queued */
  --danger:       #D95C4C;  /* VPN disconnected / destructive */
  --danger-bg:    rgba(217, 92, 76, 0.16);
}
```

**Rules:**
- One bold accent (`--gold`) for primary actions and active state.
- Reserve `--plex` green strictly for Plex availability (`On Plex`, `Open in Plex`) and healthy VPN dot.
- No neon purple gradients or decorative drop-shadow glows on cards.

---

## 3. Typography

- **Single family:** `Plus Jakarta Sans` (weights `400`, `500`, `600`, `700`, `800`).
  - No serif pairing (`Fraunces` intentionally skipped — tight geometric sans keeps mobile sheets and compact Queue rows crisp and cohesive).
- **Scale & tracking:**
  - Wordmark (`Gemini Cinema`): `17px` / `700` / `-0.03em` (single line on 375px mobile).
  - Hero title: `28px` mobile → `38px` desktop / `800` / `1.08` line-height / `-0.03em`.
  - Section heading: `19px` / `700` / `-0.02em`.
  - Detail modal title: `22px` / `800` / `-0.025em`.
  - Body / synopsis: `14px` / `400` / `1.48–1.55`.
  - Card title: `14px` / `600` (single-line ellipsis).
  - Metadata / subtitle: `12–13px` / `500`, `--muted`.
  - Badges / chips: `11–12px` / `600–700`, pill radius.

---

## 4. Layout & Navigation

- **Container:** `max-width: 1280px`, centered (`padding: 16px` mobile, `24px 28px` desktop).
- **Top bar (sticky, blurred warm charcoal, 1px `--line` bottom border):**
  - **Mobile (`< 960px`):** Brand left (`G Gemini Cinema`) · VPN status dot + User avatar right. Single line, zero horizontal overflow at `375px`.
  - **Desktop (`>= 960px`):** 3-column CSS grid (`grid-template-columns: 1fr auto 1fr`) — Brand left · **centered** nav tabs (`Discover`, `Queue`, `Notes`, `More`) · VPN dot + Avatar right.
- **Mobile bottom nav (`< 960px`):** Fixed 4-tab bar (`Discover`, `Queue`, `Notes`, `More`), `64px` height + `env(safe-area-inset-bottom)`. Active tab in `--gold`.
- **Prominent Search Bar (Discover primary entry point):**
  - Sits full-width **above the featured hero** on both mobile (`54px` tall, `16px` radius) and desktop (`60px` tall, `18px` radius).
  - Gold magnifying glass icon, live autocomplete dropdown showing poster thumbnail, title, type/year/rating, and live status chip (`On Plex` / `Downloading` / `Requested` / `Request`).
  - Live app connects to `GET /api/search?q=&type=` with debounced TMDB lookup.

---

## 5. Views & Components

### Discover
- **Featured Hero:** Full-width rounded card (`18px` radius), sharp `w1280` backdrop, left+bottom warm scrim, metadata row, title, 2-line synopsis, `Request movie`/`show` (gold) + `Details` (secondary).
- **Poster Grid (`2:3` aspect ratio):**
  - Mobile (`< 768px`): `2 columns`
  - Tablet (`768–959px`): `4 columns`
  - Desktop (`>= 960px`): `6 columns`
  - Filter pills in sentence case (`All`, `Movies`, `TV`).
  - Status badge pinned top-right of poster art: `On Plex` (green), `Downloading` (blue), `Requested` (gold), or compact `+` icon button when unrequested.

### Queue & Recent (Compact Horizontal Rows)
- Grouped inside `--surface` rounded container with `1px` `--line` row dividers.
- `40×60` mini poster thumbnail, title, single-line metadata (`Holly · 18.4 MB/s · 4m left` for active; `Requested by Holly · Nov 14` for history).
- Slim `4px` blue progress bar for active downloads; pill chip right-aligned (`64%`, `On Plex`, `Requested`).

### Notes
- Clean composer card (`textarea` + `Send note` gold button).
- Chronological list with note text, author, and date.

### More
- **VPN panel:** Full status dot + label (`Secured · Dallas, United States`) + `Disconnect` / `Connect` toggle button.
- **Storage panel:** Disk free-space bar (`--gold` fill on `--surface-3` track) with `14.0 TB free` and `18.0 TB used of 32.0 TB`.
- **Plex access allowlist (admin only):** User list with role (`Owner` / `Member`), `Remove` action, and inline add form.
- **Apps on NAS:** 2-column quick-link grid for LAN use (`Radarr`, `Sonarr`, `Prowlarr`, `qBittorrent`, `SABnzbd`, `Audiobookshelf`).

### Detail View (Modal / Sheet)
- **Mobile (`< 768px`):** Slide-up **bottom sheet** (`22px` top radius, grab handle, safe-area bottom padding).
- **Desktop (`>= 768px`):** Centered **modal** (`max-width: 600px`, `20px` radius, blurred backdrop scrim).
- Backdrop header fading into `--surface-2`, overlapping `2:3` poster, title, metadata, full synopsis, status/requester note block.
- **Primary action:**
  - `Open in Plex` (green `--plex`) when item is already on Plex.
  - `Request movie` / `Request show` (gold `--gold`) when unrequested.
  - `View in Queue` / `Already requested` (secondary) when in flight.
- Closes on `Esc`, backdrop click, or `×` button.

---

## 6. Accessibility & Motion Floor

- Visible `2px solid var(--gold)` focus ring on keyboard focus (`:focus-visible`).
- Respect `prefers-reduced-motion: reduce`.
- No horizontal scroll at `375px` viewport width.
- Minimum `40px` touch targets on primary buttons and search input.
- Keep `manifest.json` + icons + standalone theme color (`#121010`) aligned with these tokens for PWA home-screen install.
