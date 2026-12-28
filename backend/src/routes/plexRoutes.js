import { Router } from 'express';
import { getPlexMoviesForRoulette, getPlexRecentlyWatched, fetchPlexThumb } from '../plex.js';
import { getLibraryStatus } from './library.js';
import { singleFlight } from '../utils/cache.js';

export const plexRouter = Router();

const TMDB_BASE = 'https://api.themoviedb.org/3';
const FOR_YOU_TTL_MS = 15 * 60 * 1000;
let forYouCache = { data: null, ts: 0 };

// GET /api/plex/movies — cached movie list for Movie Night Roulette
plexRouter.get('/movies', async (req, res) => {
  try {
    const data = await getPlexMoviesForRoulette();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'ROULETTE_FAILED', message: err.message });
  }
});

// GET /api/plex/thumb/:ratingKey — proxies Plex poster without exposing PLEX_TOKEN
plexRouter.get('/thumb/:ratingKey', async (req, res) => {
  try {
    const thumb = await fetchPlexThumb(req.params.ratingKey);
    if (!thumb) return res.status(404).end();
    res.setHeader('Content-Type', thumb.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(thumb.buf);
  } catch {
    res.status(502).end();
  }
});

// GET /api/plex/for-you — "Because you watched..." recommendations (top 3 Plex seeds)
plexRouter.get('/for-you', async (req, res) => {
  const now = Date.now();
  if (forYouCache.data && now - forYouCache.ts < FOR_YOU_TTL_MS) {
    return res.json(forYouCache.data);
  }

  try {
    const out = await singleFlight('plex:for-you', async () => {
      const token = process.env.TMDB_READ_TOKEN;
      if (!token) return { seeds: [], items: [] };

      const [seeds, lib] = await Promise.all([
        getPlexRecentlyWatched(3),
        getLibraryStatus(),
      ]);

      if (!seeds.length) return { seeds: [], items: [] };

      const headers = { Authorization: `Bearer ${token}` };
      const seedIds = new Set(seeds.map((s) => `${s.type}-${s.tmdbId}`));
      const map = new Map();

      await Promise.allSettled(
        seeds.map(async (seed) => {
          const resp = await fetch(
            `${TMDB_BASE}/${seed.type}/${seed.tmdbId}/recommendations?language=en-US&page=1`,
            { headers, signal: AbortSignal.timeout(4500) }
          );
          if (!resp.ok) return;
          const data = await resp.json();
          for (const r of (data.results || []).slice(0, 10)) {
            const mediaType = r.media_type === 'tv' || (!r.title && r.name) ? 'tv' : 'movie';
            const key = `${mediaType}-${r.id}`;
            if (seedIds.has(key)) continue;
            // Skip items already on Plex or requested
            if (mediaType === 'movie' && lib.movies?.[r.id]) continue;
            if (mediaType === 'tv' && lib.series?.[`tmdb:${r.id}`]) continue;

            const existing = map.get(key);
            if (!existing || (r.popularity || 0) > (existing.popularity || 0)) {
              map.set(key, {
                id: `tmdb-${r.id}`,
                sourceId: r.id,
                source: 'tmdb',
                title: r.title || r.name,
                type: mediaType,
                year: (r.release_date || r.first_air_date || '').slice(0, 4),
                overview: r.overview || '',
                poster: r.poster_path ? `https://image.tmdb.org/t/p/w200${r.poster_path}` : null,
                backdrop: r.backdrop_path ? `https://image.tmdb.org/t/p/w500${r.backdrop_path}` : null,
                rating: r.vote_average ? r.vote_average.toFixed(1) : null,
                popularity: r.popularity || 0,
                basedOn: seed.title,
              });
            }
          }
        })
      );

      const items = [...map.values()]
        .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
        .slice(0, 14);

      const payload = { seeds: seeds.map((s) => s.title), items };
      forYouCache = { data: payload, ts: Date.now() };
      return payload;
    });

    res.json(out);
  } catch (err) {
    res.status(500).json({ error: 'FOR_YOU_FAILED', message: err.message });
  }
});
