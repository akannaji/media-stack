import { Router } from 'express';
import { getDb } from '../db.js';
import { invalidateLibraryCache } from './library.js';
import { sendPushToAdmins } from '../push.js';
import { lookupTvdbId } from './tv.js';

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
  const { item, monitorCollection, seasons, monitorFuture } = req.body;
  if (item) {
    item.monitorCollection = !!monitorCollection;
    if (Array.isArray(seasons)) {
      item.seasons = seasons.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    }
    item.monitorFuture = monitorFuture === undefined ? true : !!monitorFuture;
  }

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

    const seasonLabel =
      item.type === 'tv' && item.seasons?.length > 0
        ? ` (${item.seasons.length <= 2 ? item.seasons.map((n) => `S${n}`).join(', ') : `${item.seasons.length} seasons`})`
        : '';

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
      JSON.stringify({
        poster: item.poster,
        year: item.year,
        overview: item.overview,
        ...(item.seasons?.length ? { seasons: item.seasons } : {}),
      }),
      req.user?.id || null,
      req.user?.displayName || req.user?.username || null
    );
    invalidateLibraryCache();

    const who = req.user?.displayName || req.user?.username || 'Someone';
    sendPushToAdmins({
      title: 'Request received',
      body: `${who} requested ${item.title}${item.year ? ` (${item.year})` : ''}${seasonLabel}`,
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
  const sonarrUrl = process.env.SONARR_URL;
  const apiKey = process.env.SONARR_API_KEY;
  const headers = { 'X-Api-Key': apiKey };

  // Sonarr requires a TVDB ID — look it up via TMDB external IDs
  let tvdbId = item.tvdbId || 0;
  if (!tvdbId && item.sourceId) {
    try {
      tvdbId = await lookupTvdbId(item.sourceId);
    } catch (_) {}
  }

  if (!tvdbId) throw new Error('Could not find TVDB ID for this show. Try searching for it directly in Sonarr.');

  const selectedSeasons = Array.isArray(item.seasons) && item.seasons.length > 0
    ? new Set(item.seasons.map(Number).filter((n) => Number.isInteger(n) && n > 0))
    : null;

  // Check if series already exists in Sonarr (v2: add missing seasons to existing show)
  let existing = null;
  try {
    const existRes = await fetch(`${sonarrUrl}/api/v3/series?tvdbId=${tvdbId}`, {
      headers,
      signal: AbortSignal.timeout(5000),
    });
    if (existRes.ok) {
      const list = await existRes.json();
      if (Array.isArray(list) && list.length > 0) existing = list[0];
    }
  } catch (_) {}

  if (existing) {
    return monitorAndSearchSeasons(sonarrUrl, apiKey, existing, selectedSeasons);
  }

  // New series — Sonarr's addOptions.monitor='none' overrides seasons[].monitored=true on POST,
  // so create unmonitored first, then PUT explicit per-season monitoring + trigger SeasonSearch.
  let seasonsPayload;
  if (selectedSeasons) {
    let knownNumbers = [];
    try {
      const lookupRes = await fetch(`${sonarrUrl}/api/v3/series/lookup?term=tvdb:${tvdbId}`, {
        headers,
        signal: AbortSignal.timeout(6000),
      });
      if (lookupRes.ok) {
        const results = await lookupRes.json();
        const match = Array.isArray(results) ? (results.find((r) => r.tvdbId === tvdbId) || results[0]) : null;
        if (match?.seasons) {
          knownNumbers = match.seasons.map((s) => s.seasonNumber);
        }
      }
    } catch (_) {}

    const allNums = new Set([...knownNumbers, ...selectedSeasons]);
    seasonsPayload = [...allNums]
      .sort((a, b) => a - b)
      .map((seasonNumber) => ({
        seasonNumber,
        monitored: seasonNumber > 0 && selectedSeasons.has(seasonNumber),
      }));
  }

  const body = {
    title:            item.title,
    tvdbId,
    qualityProfileId: 1,
    rootFolderPath:   '/data/media/tv',
    monitored:        true,
    seasonFolder:     true,
    monitorNewItems:  item.monitorFuture ? 'all' : 'none',
    ...(seasonsPayload ? { seasons: seasonsPayload } : {}),
    addOptions: {
      monitor:                  selectedSeasons ? 'none' : (item.monitorFuture ? 'all' : 'existing'),
      searchForMissingEpisodes: !selectedSeasons,
    },
  };
  const created = await arrPost(`${sonarrUrl}/api/v3/series`, apiKey, body);
  if (selectedSeasons) {
    return monitorAndSearchSeasons(sonarrUrl, apiKey, created, selectedSeasons);
  }
  return created.id;
}

async function monitorAndSearchSeasons(sonarrUrl, apiKey, series, selectedSeasons) {
  const updatedSeasons = (series.seasons || []).map((s) => {
    if (selectedSeasons && selectedSeasons.has(s.seasonNumber)) {
      return { ...s, monitored: true };
    }
    if (!selectedSeasons && s.seasonNumber > 0) {
      return { ...s, monitored: true };
    }
    return s;
  });

  const putResp = await fetch(`${sonarrUrl}/api/v3/series/${series.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
    body: JSON.stringify({ ...series, monitored: true, seasons: updatedSeasons }),
  });
  if (!putResp.ok) {
    const text = await putResp.text();
    throw new Error(`Sonarr update failed (${putResp.status}): ${text.slice(0, 200)}`);
  }

  const seasonsToSearch = selectedSeasons
    ? [...selectedSeasons]
    : updatedSeasons.filter((s) => s.seasonNumber > 0).map((s) => s.seasonNumber);

  for (const seasonNumber of seasonsToSearch) {
    await arrPost(`${sonarrUrl}/api/v3/command`, apiKey, {
      name: 'SeasonSearch',
      seriesId: series.id,
      seasonNumber,
    });
  }
  return series.id;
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
