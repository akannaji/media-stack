import { Router } from 'express';
import fetch from 'node-fetch';
import { getDb } from '../db.js';

export const recommendationsRouter = Router();

const TMDB_BASE = 'https://api.themoviedb.org/3';
const CACHE_TTL = 15 * 60 * 1000;
let cache = { data: null, ts: 0 };

recommendationsRouter.get('/', async (req, res) => {
  if (cache.data && Date.now() - cache.ts < CACHE_TTL) {
    return res.json(cache.data);
  }

  const db      = getDb();
  const history = db.prepare(`SELECT * FROM downloads WHERE tmdb_id IS NOT NULL ORDER BY added_at DESC LIMIT 10`).all();

  if (!history.length) return res.json([]);

  const token   = process.env.TMDB_READ_TOKEN;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const seenIds = new Set(history.map(r => `tmdb-${r.tmdb_id}`));

  const fetches = history.map(r => {
    const mediaType = (r.type === 'tv') ? 'tv' : 'movie';
    const url = `${TMDB_BASE}/${mediaType}/${r.tmdb_id}/recommendations?language=en-US&page=1`;
    return fetch(url, { headers, signal: AbortSignal.timeout(4000) })
      .then(res => res.ok ? res.json() : { results: [] })
      .then(data => (data.results || []).map(item => ({
        id:         `tmdb-${item.id}`,
        sourceId:   item.id,
        source:     'tmdb',
        title:      item.title || item.name,
        type:       item.media_type === 'tv' || item.name ? 'tv' : 'movie',
        year:       (item.release_date || item.first_air_date || '').slice(0, 4),
        overview:   item.overview,
        poster:     item.poster_path ? `https://image.tmdb.org/t/p/w200${item.poster_path}` : null,
        backdrop:   item.backdrop_path ? `https://image.tmdb.org/t/p/w500${item.backdrop_path}` : null,
        rating:     item.vote_average?.toFixed(1),
        popularity: item.popularity,
        basedOn:    r.title,
      })))
      .catch(() => []);
  });

  const results = (await Promise.all(fetches))
    .flat()
    .filter(item => !seenIds.has(item.id));

  // Deduplicate by id, keep highest popularity
  const map = new Map();
  for (const item of results) {
    if (!map.has(item.id) || item.popularity > map.get(item.id).popularity) {
      map.set(item.id, item);
    }
  }

  const out = [...map.values()].sort((a, b) => (b.popularity || 0) - (a.popularity || 0)).slice(0, 30);
  cache = { data: out, ts: Date.now() };
  res.json(out);
});
