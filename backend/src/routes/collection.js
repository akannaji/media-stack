import { Router } from 'express';
import fetch from 'node-fetch';

export const collectionRouter = Router();

const TMDB_BASE = 'https://api.themoviedb.org/3';

collectionRouter.get('/', async (req, res) => {
  const { tmdbId } = req.query;
  if (!tmdbId) return res.json({ collection: null });

  const token   = process.env.TMDB_READ_TOKEN;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  try {
    const movieRes = await fetch(`${TMDB_BASE}/movie/${tmdbId}`, { headers, signal: AbortSignal.timeout(4000) });
    if (!movieRes.ok) { console.error(`[collection] TMDB movie fetch failed: ${movieRes.status} tmdbId=${tmdbId}`); return res.json({ collection: null }); }

    const movie = await movieRes.json();
    if (!movie.belongs_to_collection) return res.json({ collection: null });

    const col    = movie.belongs_to_collection;
    const colRes = await fetch(`${TMDB_BASE}/collection/${col.id}`, { headers, signal: AbortSignal.timeout(4000) });
    if (!colRes.ok) { console.error(`[collection] TMDB collection fetch failed: ${colRes.status} colId=${col.id}`); return res.json({ collection: null }); }

    const colData = await colRes.json();

    return res.json({
      collection: {
        id:        col.id,
        name:      col.name,
        poster:    col.poster_path ? `https://image.tmdb.org/t/p/w200${col.poster_path}` : null,
        movieCount: colData.parts?.length || 0,
        movies:    (colData.parts || []).map(p => ({
          tmdbId: p.id,
          title:  p.title,
          year:   (p.release_date || '').slice(0, 4),
          poster: p.poster_path ? `https://image.tmdb.org/t/p/w92${p.poster_path}` : null,
        })).sort((a, b) => (a.year || '9999').localeCompare(b.year || '9999')),
      }
    });
  } catch (err) {
    console.error(`[collection] Error: ${err.message}`);
    return res.json({ collection: null });
  }
});
