import { Router } from 'express';

export const tvRouter = Router();

const TMDB_BASE = 'https://api.themoviedb.org/3';

export async function lookupTvdbId(tmdbId) {
  if (!tmdbId) return 0;
  const token = process.env.TMDB_READ_TOKEN;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const extRes = await fetch(`${TMDB_BASE}/tv/${tmdbId}/external_ids`, {
    headers,
    signal: AbortSignal.timeout(4000),
  });
  if (!extRes.ok) return 0;
  const extData = await extRes.json();
  return extData.tvdb_id || 0;
}

// GET /api/tv/seasons?tmdbId=<id>
// Returns Sonarr/TVDB-aligned seasons so picked season numbers always match Sonarr.
tvRouter.get('/seasons', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const tmdbId = Number(req.query.tmdbId);
  if (!tmdbId) return res.status(400).json({ error: 'INVALID_TMDB_ID' });

  const sonarrUrl = process.env.SONARR_URL;
  const apiKey = process.env.SONARR_API_KEY;
  if (!sonarrUrl || !apiKey) {
    return res.json({ tvdbId: 0, inSonarr: false, arrId: null, seasons: [] });
  }

  const headers = { 'X-Api-Key': apiKey };

  try {
    const tvdbId = await lookupTvdbId(tmdbId);
    if (!tvdbId) {
      return res.json({ tvdbId: 0, inSonarr: false, arrId: null, seasons: [] });
    }

    // Check if already in Sonarr first
    let existing = null;
    const existRes = await fetch(`${sonarrUrl}/api/v3/series?tvdbId=${tvdbId}`, {
      headers,
      signal: AbortSignal.timeout(5000),
    });
    if (existRes.ok) {
      const list = await existRes.json();
      if (Array.isArray(list) && list.length > 0) existing = list[0];
    }

    let series = existing;
    const downloadingSeasons = new Set();

    if (existing) {
      // Check active Sonarr queue to tag downloading seasons accurately
      try {
        const qRes = await fetch(`${sonarrUrl}/api/v3/queue?pageSize=100`, {
          headers,
          signal: AbortSignal.timeout(4000),
        });
        if (qRes.ok) {
          const qData = await qRes.json();
          for (const rec of qData.records || []) {
            if (rec.seriesId === existing.id && rec.seasonNumber > 0) {
              downloadingSeasons.add(rec.seasonNumber);
            }
          }
        }
      } catch (_) {}
    } else {
      const lookupRes = await fetch(
        `${sonarrUrl}/api/v3/series/lookup?term=tvdb:${tvdbId}`,
        { headers, signal: AbortSignal.timeout(6000) }
      );
      if (lookupRes.ok) {
        const results = await lookupRes.json();
        if (Array.isArray(results) && results.length > 0) {
          series = results.find((r) => r.tvdbId === tvdbId) || results[0];
        }
      }
    }

    if (!series || !Array.isArray(series.seasons)) {
      return res.json({ tvdbId, inSonarr: false, arrId: null, seasons: [] });
    }

    const seasons = series.seasons
      .filter((s) => s.seasonNumber > 0) // skip Specials (S0)
      .map((s) => {
        const stats = s.statistics || {};
        const episodeCount = stats.totalEpisodeCount || stats.episodeCount || 0;
        const episodeFileCount = stats.episodeFileCount || 0;
        let state = 'missing';
        if (existing) {
          if (episodeCount > 0 && episodeFileCount >= episodeCount) {
            state = 'plex';
          } else if (downloadingSeasons.has(s.seasonNumber)) {
            state = 'downloading';
          } else if (episodeFileCount > 0) {
            state = 'partial';
          } else if (s.monitored) {
            state = 'downloading';
          }
        }
        return {
          number: s.seasonNumber,
          episodeCount,
          episodeFileCount,
          monitored: !!s.monitored,
          state,
        };
      })
      .sort((a, b) => a.number - b.number);

    return res.json({
      tvdbId,
      inSonarr: !!existing,
      arrId: existing?.id || null,
      seasons,
    });
  } catch (err) {
    console.error(`[tv/seasons] Error for tmdbId=${tmdbId}: ${err.message}`);
    return res.json({ tvdbId: 0, inSonarr: false, arrId: null, seasons: [] });
  }
});
