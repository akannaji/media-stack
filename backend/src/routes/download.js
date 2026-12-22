import { Router } from 'express';
import fetch from 'node-fetch';
import { getDb } from '../db.js';
import { invalidateLibraryCache } from './library.js';
import { sendPushToAll } from '../push.js';

export const downloadRouter = Router();

const GLUETUN_URL = process.env.GLUETUN_URL;

async function isVpnConnected() {
  try {
    const [statusRes, ipRes] = await Promise.all([
      fetch(`${GLUETUN_URL}/v1/vpn/status`, { signal: AbortSignal.timeout(3000) }),
      fetch(`${GLUETUN_URL}/v1/publicip/ip`,  { signal: AbortSignal.timeout(3000) }),
    ]);
    const statusData = await statusRes.json();
    const ipData     = ipRes.ok ? await ipRes.json() : {};
    return statusData.status === 'running' && !!(ipData.public_ip);
  } catch (err) {
    console.error(`[download] VPN check failed: ${err.message}`);
    return false;
  }
}

// POST /api/download
downloadRouter.post('/', async (req, res) => {
  const { item, monitorCollection } = req.body;
  if (item) item.monitorCollection = !!monitorCollection;

  if (!await isVpnConnected()) {
    return res.status(403).json({ error: 'VPN_REQUIRED', message: 'NordVPN must be active before downloading.' });
  }

  if (!item || !item.type || !item.title) {
    return res.status(400).json({ error: 'INVALID_ITEM' });
  }

  try {
    let arrId = null;

    switch (item.type) {
      case 'movie':
        arrId = await addToRadarr(item);
        break;
      case 'tv':
        arrId = await addToSonarr(item);
        break;
      // audiobook: case 'audiobook': arrId = await addToReadarr(item); break;
      default:
        return res.status(400).json({ error: 'UNKNOWN_TYPE' });
    }

    // Log to our DB with requester attribution
    const db = getDb();
    const stmt = db.prepare(`
      INSERT INTO downloads (title, type, tmdb_id, arr_id, status, metadata, requested_by_user_id, requested_by_name)
      VALUES (?, ?, ?, ?, 'queued', ?, ?, ?)
    `);
    const info = stmt.run(
      item.title,
      item.type,
      item.sourceId || null,
      arrId,
      JSON.stringify({ poster: item.poster, year: item.year, overview: item.overview }),
      req.user?.id || null,
      req.user?.displayName || req.user?.username || null
    );
    invalidateLibraryCache();

    const who = req.user?.displayName || req.user?.username || 'Someone';
    sendPushToAll({
      title: 'Request received',
      body: `${who} requested ${item.title}${item.year ? ` (${item.year})` : ''}`,
      url: '/',
      tag: `req-${info.lastInsertRowid}`,
    }).catch(() => {});

    res.json({ ok: true, downloadId: info.lastInsertRowid, arrId });
  } catch (err) {
    console.error('Download error:', err);
    res.status(500).json({ error: 'DOWNLOAD_FAILED', message: err.message });
  }
});

// ── Radarr ───────────────────────────────────────────────────────────────────
async function addToRadarr(item) {
  const url  = `${process.env.RADARR_URL}/api/v3/movie`;
  const body = {
    title:            item.title,
    tmdbId:           item.sourceId,
    qualityProfileId: 1,
    rootFolderPath:   '/data/media/movies',
    monitored:        true,
    addOptions: {
      searchForMovie: true,
      monitor:        item.monitorCollection ? 'movieAndCollection' : 'movieOnly',
    },
  };
  const resp = await arrPost(url, process.env.RADARR_API_KEY, body);
  return resp.id;
}

// ── Sonarr ───────────────────────────────────────────────────────────────────
async function addToSonarr(item) {
  // Sonarr requires a TVDB ID — look it up via TMDB external IDs
  let tvdbId = item.tvdbId || 0;
  if (!tvdbId && item.sourceId) {
    try {
      const token   = process.env.TMDB_READ_TOKEN;
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const extRes  = await fetch(
        `https://api.themoviedb.org/3/tv/${item.sourceId}/external_ids`,
        { headers, signal: AbortSignal.timeout(4000) }
      );
      if (extRes.ok) {
        const extData = await extRes.json();
        tvdbId = extData.tvdb_id || 0;
      }
    } catch (_) {}
  }

  if (!tvdbId) throw new Error('Could not find TVDB ID for this show. Try searching for it directly in Sonarr.');

  const url  = `${process.env.SONARR_URL}/api/v3/series`;
  const body = {
    title:            item.title,
    tvdbId,
    qualityProfileId: 1,
    rootFolderPath:   '/data/media/tv',
    monitored:        true,
    seasonFolder:     true,
    addOptions: { searchForMissingEpisodes: true },
  };
  const resp = await arrPost(url, process.env.SONARR_API_KEY, body);
  return resp.id;
}

// ── Readarr ──────────────────────────────────────────────────────────────────
async function addToReadarr(item) {
  // Readarr searches by title; it handles books and audiobooks based on your
  // quality profile config inside Readarr itself
  const url = `${process.env.READARR_URL}/api/v1/book/lookup?term=${encodeURIComponent(item.title)}`;
  const lookupResp = await fetch(url, {
    headers: { 'X-Api-Key': process.env.READARR_API_KEY },
  });
  const candidates = await lookupResp.json();
  if (!candidates?.length) throw new Error('Book not found in Readarr lookup');

  const book = candidates[0];
  const addUrl = `${process.env.READARR_URL}/api/v1/book`;
  const body = {
    ...book,
    rootFolderPath: '/data/media/audiobooks',
    monitored:      true,
    addOptions: { searchForNewBook: true },
  };
  const resp = await arrPost(addUrl, process.env.READARR_API_KEY, body);
  return resp.id;
}

// ── Shared arr POST helper ────────────────────────────────────────────────────
async function arrPost(url, apiKey, body) {
  const resp = await fetch(url, {
    method:  'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key':    apiKey,
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const text = await resp.text();
    // 400 with "already exists" is fine — item was previously added
    if (resp.status === 400 && text.toLowerCase().includes('already')) {
      return { id: null };
    }
    console.error(`[download] Arr API error ${resp.status} at ${url}: ${text.slice(0, 200)}`);
    throw new Error(`Arr API error ${resp.status}: ${text.slice(0, 200)}`);
  }

  return resp.json();
}
