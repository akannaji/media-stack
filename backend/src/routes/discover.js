import { Router } from 'express';
import fetch from 'node-fetch';
import { singleFlight } from '../utils/cache.js';

export const discoverRouter = Router();

const TMDB_BASE = 'https://api.themoviedb.org/3';
const CACHE_TTL = 30 * 60 * 1000; // 30 minutes
let cache = { data: null, ts: 0 };

async function fetchDiscover() {
  const token = process.env.TMDB_READ_TOKEN;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  const [moviesRes, tvRes] = await Promise.all([
    fetch(`${TMDB_BASE}/trending/movie/week?language=en-US`, { headers, signal: AbortSignal.timeout(5000) }),
    fetch(`${TMDB_BASE}/trending/tv/week?language=en-US`,    { headers, signal: AbortSignal.timeout(5000) }),
  ]);

  if (!moviesRes.ok) console.error(`[discover] TMDB movies failed: ${moviesRes.status}`);
  if (!tvRes.ok)     console.error(`[discover] TMDB tv failed: ${tvRes.status}`);

  const [movies, tv] = await Promise.all([
    moviesRes.ok ? moviesRes.json() : { results: [] },
    tvRes.ok ? tvRes.json() : { results: [] },
  ]);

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
  return results;
}

export async function getDiscoverItems() {
  if (cache.data) {
    if (Date.now() - cache.ts < CACHE_TTL) {
      return cache.data;
    }
    // Stale-while-revalidate
    singleFlight('tmdb:discover', fetchDiscover).catch(() => {});
    return cache.data;
  }
  return singleFlight('tmdb:discover', fetchDiscover);
}

discoverRouter.get('/', async (req, res) => {
  try {
    const results = await getDiscoverItems();
    res.json(results);
  } catch (err) {
    console.error(`[discover] Error: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});
