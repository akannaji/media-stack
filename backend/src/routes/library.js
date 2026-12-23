import { Router } from 'express';
import fetch from 'node-fetch';

export const libraryRouter = Router();

const CACHE_TTL_MS = 60_000;
let cache = { movies: null, series: null, fetchedAt: 0 };

async function loadArrLibraries() {
  const now = Date.now();
  if (cache.movies && cache.series && now - cache.fetchedAt < CACHE_TTL_MS) {
    return cache;
  }

  const [moviesRes, seriesRes] = await Promise.allSettled([
    process.env.RADARR_URL && process.env.RADARR_API_KEY
      ? fetch(`${process.env.RADARR_URL}/api/v3/movie`, {
          headers: { 'X-Api-Key': process.env.RADARR_API_KEY },
          signal: AbortSignal.timeout(5000),
        }).then(r => (r.ok ? r.json() : []))
      : Promise.resolve([]),
    process.env.SONARR_URL && process.env.SONARR_API_KEY
      ? fetch(`${process.env.SONARR_URL}/api/v3/series`, {
          headers: { 'X-Api-Key': process.env.SONARR_API_KEY },
          signal: AbortSignal.timeout(5000),
        }).then(r => (r.ok ? r.json() : []))
      : Promise.resolve([]),
  ]);

  const movies = {};
  if (moviesRes.status === 'fulfilled' && Array.isArray(moviesRes.value)) {
    for (const m of moviesRes.value) {
      if (!m.tmdbId) continue;
      movies[m.tmdbId] = {
        arrId: m.id,
        status: m.hasFile ? 'plex' : 'requested',
        hasFile: !!m.hasFile,
        monitored: !!m.monitored,
      };
    }
  }

  const series = {};
  if (seriesRes.status === 'fulfilled' && Array.isArray(seriesRes.value)) {
    for (const s of seriesRes.value) {
      const stats = s.statistics || {};
      const hasFile = (stats.episodeFileCount || 0) > 0;
      const entry = {
        arrId: s.id,
        status: hasFile ? 'plex' : 'requested',
        hasFile,
        episodeFileCount: stats.episodeFileCount || 0,
        episodeCount: stats.episodeCount || 0,
        monitored: !!s.monitored,
      };
      if (s.tvdbId) series[`tvdb:${s.tvdbId}`] = entry;
      if (s.tmdbId) series[`tmdb:${s.tmdbId}`] = entry;
    }
  }

  cache = { movies, series, fetchedAt: now };
  return cache;
}

// GET /api/library/status — bulk map of movies (by tmdbId) & series (by tmdbId/tvdbId)
libraryRouter.get('/status', async (req, res) => {
  try {
    const data = await loadArrLibraries();
    res.json({
      movies: data.movies,
      series: data.series,
      updatedAt: new Date(data.fetchedAt).toISOString(),
    });
  } catch (err) {
    res.status(500).json({ error: 'LIBRARY_STATUS_FAILED', message: err.message });
  }
});

// GET /api/library/check?type=movie|tv&tmdbId=&tvdbId=
libraryRouter.get('/check', async (req, res) => {
  const { type, tmdbId, tvdbId } = req.query;
  try {
    const data = await loadArrLibraries();
    let entry = null;
    if (type === 'movie' && tmdbId) {
      entry = data.movies[Number(tmdbId)] || null;
    } else if (type === 'tv') {
      if (tmdbId) entry = data.series[`tmdb:${Number(tmdbId)}`] || null;
      if (!entry && tvdbId) entry = data.series[`tvdb:${Number(tvdbId)}`] || null;
    }
    res.json({ found: !!entry, ...(entry || { status: 'none', hasFile: false }) });
  } catch (err) {
    res.status(500).json({ error: 'LIBRARY_CHECK_FAILED', message: err.message });
  }
});

export function invalidateLibraryCache() {
  cache.fetchedAt = 0;
}
