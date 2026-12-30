import { Router } from 'express';
import { getDb } from '../db.js';
import { singleFlight } from '../utils/cache.js';
import { getPlexItemLinks } from '../plex.js';

export const libraryRouter = Router();

const CACHE_TTL_MS = 60_000;
let cache = { movies: null, series: null, fetchedAt: 0 };

async function fetchArrLibraries() {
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
        status: m.hasFile ? 'plex' : 'requested',
        hasFile: !!m.hasFile,
      };
    }
  }

  const series = {};
  if (seriesRes.status === 'fulfilled' && Array.isArray(seriesRes.value)) {
    // Map Sonarr arr_id -> tmdb_id from our local DB so shows where Sonarr reports tmdbId: 0 still match
    const arrToTmdb = new Map();
    try {
      const rows = getDb()
        .prepare("SELECT arr_id, tmdb_id FROM downloads WHERE type = 'tv' AND arr_id IS NOT NULL AND tmdb_id IS NOT NULL")
        .all();
      for (const r of rows) arrToTmdb.set(Number(r.arr_id), Number(r.tmdb_id));
    } catch (_) {}

    for (const s of seriesRes.value) {
      // Exclude Season 0 (Specials / BTS / featurettes) so optional extras never keep a show stuck as partial
      const regularSeasons = Array.isArray(s.seasons)
        ? s.seasons.filter((x) => x.seasonNumber > 0 && (x.statistics?.totalEpisodeCount || 0) > 0)
        : [];
      let fileCount = 0;
      let totalEpisodes = 0;
      let completeSeasons = 0;
      for (const rs of regularSeasons) {
        const fc = rs.statistics?.episodeFileCount || 0;
        const tc = rs.statistics?.totalEpisodeCount || 0;
        fileCount += fc;
        totalEpisodes += tc;
        if (tc > 0 && fc >= tc) completeSeasons++;
      }
      if (regularSeasons.length === 0) {
        fileCount = s.statistics?.episodeFileCount || 0;
        totalEpisodes = s.statistics?.totalEpisodeCount || 0;
      }

      const hasFile = fileCount > 0;
      const isComplete = regularSeasons.length > 0
        ? completeSeasons >= regularSeasons.length
        : (totalEpisodes > 0 && fileCount >= totalEpisodes);

      const status = !hasFile ? 'requested' : isComplete ? 'plex' : 'partial';
      const entry = {
        status,
        hasFile,
        ...(status === 'partial'
          ? {
              episodesHave: fileCount,
              episodesTotal: totalEpisodes,
              seasonsHave: completeSeasons,
              seasonsTotal: regularSeasons.length,
            }
          : {}),
      };
      if (s.tvdbId) series[`tvdb:${s.tvdbId}`] = entry;
      const tmdbId = s.tmdbId || arrToTmdb.get(Number(s.id));
      if (tmdbId) series[`tmdb:${tmdbId}`] = entry;
    }
  }

  cache = { movies, series, fetchedAt: Date.now() };
  return cache;
}

export async function getLibraryStatus() {
  const now = Date.now();
  if (cache.movies && cache.series) {
    if (now - cache.fetchedAt < CACHE_TTL_MS) {
      return cache;
    }
    // Stale-while-revalidate: refresh in background so caller gets instant cached response
    singleFlight('library:status', fetchArrLibraries).catch(() => {});
    return cache;
  }
  return singleFlight('library:status', fetchArrLibraries);
}

// GET /api/library/status — compact map of movies (by tmdbId) & series (by tmdbId/tvdbId)
libraryRouter.get('/status', async (req, res) => {
  try {
    const data = await getLibraryStatus();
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
    const data = await getLibraryStatus();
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

// GET /api/library/plex-link?type=movie|tv&title=&year=&tmdbId=
libraryRouter.get('/plex-link', async (req, res) => {
  const { type, title, year, tmdbId } = req.query;
  try {
    const links = await getPlexItemLinks({
      type: type === 'tv' ? 'tv' : 'movie',
      title: title || '',
      year: year ? Number(year) : null,
      tmdbId: tmdbId ? Number(tmdbId) : null,
    });
    res.json(links);
  } catch (err) {
    res.status(500).json({ error: 'PLEX_LINK_FAILED', message: err.message });
  }
});

export function invalidateLibraryCache() {
  cache.fetchedAt = 0;
}
