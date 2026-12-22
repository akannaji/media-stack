import { Router } from 'express';
import fetch from 'node-fetch';

export const discoverRouter = Router();

const TMDB_BASE = 'https://api.themoviedb.org/3';
const CACHE_TTL = 30 * 60 * 1000; // 30 minutes
let cache = { data: null, ts: 0 };

discoverRouter.get('/', async (req, res) => {
  if (cache.data && Date.now() - cache.ts < CACHE_TTL) {
    return res.json(cache.data);
  }

  const token = process.env.TMDB_READ_TOKEN;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  try {
    const [moviesRes, tvRes] = await Promise.all([
      fetch(`${TMDB_BASE}/trending/movie/week?language=en-US`, { headers }),
      fetch(`${TMDB_BASE}/trending/tv/week?language=en-US`,    { headers }),
    ]);

    if (!moviesRes.ok) console.error(`[discover] TMDB movies failed: ${moviesRes.status}`);
    if (!tvRes.ok)     console.error(`[discover] TMDB tv failed: ${tvRes.status}`);

    const [movies, tv] = await Promise.all([moviesRes.json(), tvRes.json()]);

    const results = [
      ...(movies.results || []).slice(0, 10).map(r => ({
        id:         `tmdb-${r.id}`,
        sourceId:   r.id,
        source:     'tmdb',
        title:      r.title,
        type:       'movie',
        year:       (r.release_date || '').slice(0, 4),
        overview:   r.overview,
        poster:     r.poster_path ? `https://image.tmdb.org/t/p/w200${r.poster_path}` : null,
        backdrop:   r.backdrop_path ? `https://image.tmdb.org/t/p/w500${r.backdrop_path}` : null,
        rating:     r.vote_average?.toFixed(1),
        popularity: r.popularity,
      })),
      ...(tv.results || []).slice(0, 10).map(r => ({
        id:         `tmdb-${r.id}`,
        sourceId:   r.id,
        source:     'tmdb',
        title:      r.name,
        type:       'tv',
        year:       (r.first_air_date || '').slice(0, 4),
        overview:   r.overview,
        poster:     r.poster_path ? `https://image.tmdb.org/t/p/w200${r.poster_path}` : null,
        backdrop:   r.backdrop_path ? `https://image.tmdb.org/t/p/w500${r.backdrop_path}` : null,
        rating:     r.vote_average?.toFixed(1),
        popularity: r.popularity,
      })),
    ];

    results.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));

    cache = { data: results, ts: Date.now() };
    res.json(results);
  } catch (err) {
    console.error(`[discover] Error: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});
