import { Router } from 'express';
import fetch from 'node-fetch';
import { singleFlight } from '../utils/cache.js';

export const searchRouter = Router();

const TMDB_BASE  = 'https://api.themoviedb.org/3';
const OL_BASE    = 'https://openlibrary.org';
const CACHE_TTL  = 5 * 60 * 1000; // 5 minutes
const cache      = new Map();

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL) { cache.delete(key); return null; }
  return entry.data;
}

function setCached(key, data) {
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  cache.set(key, { data, ts: Date.now() });
}

// ── Multi-type autocomplete ───────────────────────────────────────────────────
searchRouter.get('/', async (req, res) => {
  const { q, type } = req.query;
  if (!q || q.length < 2) return res.json([]);

  const cacheKey = `${q.toLowerCase()}|${type || 'all'}`;
  const cached   = getCached(cacheKey);
  if (cached) return res.json(cached);

  const wantBooks = type === 'book' || type === 'audiobook';

  try {
    const out = await singleFlight(`search:${cacheKey}`, async () => {
      const promises = [searchTmdb(q)];
      if (wantBooks) promises.push(searchOpenLibrary(q));

      const settled = await Promise.allSettled(promises);
      const results = settled.flatMap(r => r.status === 'fulfilled' ? r.value : []);

      const ql = q.toLowerCase();
      results.sort((a, b) => {
        const aExact = a.title.toLowerCase() === ql ? 1 : 0;
        const bExact = b.title.toLowerCase() === ql ? 1 : 0;
        if (bExact !== aExact) return bExact - aExact;
        return (b.popularity || 0) - (a.popularity || 0);
      });

      const sliced = results.slice(0, 15);
      setCached(cacheKey, sliced);
      return sliced;
    });

    res.json(out);
  } catch (err) {
    console.error('Search error:', err);
    res.status(500).json({ error: 'Search failed' });
  }
});

// ── TMDB: movies + TV ────────────────────────────────────────────────────────
async function searchTmdb(query) {
  const token = process.env.TMDB_READ_TOKEN;
  const headers = token
    ? { Authorization: `Bearer ${token}` }
    : {};

  const url = `${TMDB_BASE}/search/multi?query=${encodeURIComponent(query)}&include_adult=false&language=en-US&page=1`;
  const resp = await fetch(url, { headers });
  if (!resp.ok) { console.error(`[search] TMDB failed: ${resp.status} ${url}`); return []; }
  const data = await resp.json();

  return (data.results || [])
    .filter(r => r.media_type === 'movie' || r.media_type === 'tv')
    .map(r => ({
      id:          `tmdb-${r.id}`,
      sourceId:    r.id,
      source:      'tmdb',
      title:       r.title || r.name,
      type:        r.media_type === 'movie' ? 'movie' : 'tv',
      year:        (r.release_date || r.first_air_date || '').slice(0, 4),
      overview:    r.overview,
      poster:      r.poster_path ? `https://image.tmdb.org/t/p/w200${r.poster_path}` : null,
      popularity:  r.popularity,
    }));
}

// ── Open Library: books + audiobooks ────────────────────────────────────────
async function searchOpenLibrary(query) {
  const url = `${OL_BASE}/search.json?q=${encodeURIComponent(query)}&fields=key,title,author_name,first_publish_year,cover_i&limit=8`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(3000) });
  if (!resp.ok) { console.error(`[search] OpenLibrary failed: ${resp.status}`); return []; }
  const data = await resp.json();

  return (data.docs || []).slice(0, 8).flatMap(r => {
    const base = {
      sourceId:   r.key,
      source:     'openlibrary',
      title:      r.title,
      year:       r.first_publish_year?.toString() || '',
      author:     (r.author_name || []).slice(0, 2).join(', '),
      overview:   r.author_name ? `By ${r.author_name.join(', ')}` : '',
      poster:     r.cover_i ? `https://covers.openlibrary.org/b/id/${r.cover_i}-M.jpg` : null,
      popularity: 1,
    };
    // Return both book and audiobook variants so user can pick
    return [
      { ...base, id: `ol-book-${r.key}`,      type: 'book' },
      { ...base, id: `ol-audio-${r.key}`,     type: 'audiobook' },
    ];
  });
}
