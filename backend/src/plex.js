import { singleFlight } from './utils/cache.js';

const IDENTITY_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const LINK_TTL_MS = 10 * 60 * 1000;         // 10 minutes
const MISS_TTL_MS = 60 * 1000;              // 1 minute

let identityCache = { machineId: null, ts: 0 };
let sectionsCache = { sections: null, ts: 0 };
const linkCache = new Map();

function getPlexConfig() {
  const url = (process.env.PLEX_URL || 'http://192.168.1.100:32400').replace(/\/+$/, '');
  const token = process.env.PLEX_TOKEN || '';
  return { url, token };
}

function plexHeaders(token) {
  return {
    Accept: 'application/json',
    'X-Plex-Token': token,
  };
}

export function isPlexConfigured() {
  return !!process.env.PLEX_TOKEN;
}

export function buildPlexLinks(machineId, ratingKey) {
  if (!machineId || !ratingKey) {
    return {
      found: false,
      webUrl: process.env.PLEX_WEB_URL || 'https://app.plex.tv/desktop',
      appUrl: 'plex://',
    };
  }
  const encodedKey = encodeURIComponent(`/library/metadata/${ratingKey}`);
  return {
    found: true,
    machineId,
    ratingKey: String(ratingKey),
    webUrl: `https://app.plex.tv/desktop/#!/server/${machineId}/details?key=${encodedKey}`,
    appUrl: `plex://libraries/${machineId}/unmatched/${encodedKey}`,
  };
}

export async function getPlexMachineId() {
  const now = Date.now();
  if (identityCache.machineId && now - identityCache.ts < IDENTITY_TTL_MS) {
    return identityCache.machineId;
  }
  const { url, token } = getPlexConfig();
  if (!token) return null;

  return singleFlight('plex:identity', async () => {
    try {
      const resp = await fetch(`${url}/identity`, {
        headers: plexHeaders(token),
        signal: AbortSignal.timeout(4000),
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      const machineId = data?.MediaContainer?.machineIdentifier || null;
      if (machineId) identityCache = { machineId, ts: Date.now() };
      return machineId;
    } catch (err) {
      console.error(`[plex] identity lookup failed: ${err.message}`);
      return null;
    }
  });
}

async function getPlexSections() {
  const now = Date.now();
  if (sectionsCache.sections && now - sectionsCache.ts < IDENTITY_TTL_MS) {
    return sectionsCache.sections;
  }
  const { url, token } = getPlexConfig();
  if (!token) return [];

  return singleFlight('plex:sections', async () => {
    try {
      const resp = await fetch(`${url}/library/sections`, {
        headers: plexHeaders(token),
        signal: AbortSignal.timeout(4000),
      });
      if (!resp.ok) return [];
      const data = await resp.json();
      const sections = (data?.MediaContainer?.Directory || []).map((d) => ({
        key: d.key,
        type: d.type, // 'movie' | 'show'
        title: d.title,
      }));
      sectionsCache = { sections, ts: Date.now() };
      return sections;
    } catch (err) {
      console.error(`[plex] sections lookup failed: ${err.message}`);
      return [];
    }
  });
}

function normalizeTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function pickBestMatch(items, { title, year, tmdbId }) {
  if (!Array.isArray(items) || !items.length) return null;

  // 1. Prefer exact TMDB GUID match if Plex returns Guid[]
  if (tmdbId) {
    const tmdbStr = `tmdb://${tmdbId}`;
    const byGuid = items.find((it) =>
      Array.isArray(it.Guid) && it.Guid.some((g) => g.id === tmdbStr)
    );
    if (byGuid) return byGuid;
  }

  // 2. Exact normalized title + year
  const wantTitle = normalizeTitle(title);
  const wantYear = year ? Number(year) : null;
  if (wantTitle && wantYear) {
    const exactBoth = items.find(
      (it) => normalizeTitle(it.title) === wantTitle && Number(it.year) === wantYear
    );
    if (exactBoth) return exactBoth;
  }

  // 3. Exact normalized title
  if (wantTitle) {
    const exactTitle = items.find((it) => normalizeTitle(it.title) === wantTitle);
    if (exactTitle) return exactTitle;
  }

  return null;
}

export async function getPlexItemLinks({ type, title, year, tmdbId }) {
  const { url, token } = getPlexConfig();
  if (!token) return buildPlexLinks(null, null);

  const cacheKey = `${type || 'movie'}|${tmdbId || ''}|${normalizeTitle(title)}|${year || ''}`;
  const now = Date.now();
  const cached = linkCache.get(cacheKey);
  if (cached && now - cached.ts < (cached.data.found ? LINK_TTL_MS : MISS_TTL_MS)) {
    return cached.data;
  }

  return singleFlight(`plex:link:${cacheKey}`, async () => {
    try {
      const [machineId, sections] = await Promise.all([
        getPlexMachineId(),
        getPlexSections(),
      ]);
      if (!machineId) return buildPlexLinks(null, null);

      const plexType = type === 'tv' ? 'show' : 'movie';
      const targetSections = sections.filter((s) => s.type === plexType);
      const searchTitle = title || '';

      let match = null;
      for (const sec of targetSections) {
        const params = new URLSearchParams({
          title: searchTitle,
          includeGuids: '1',
        });
        const resp = await fetch(`${url}/library/sections/${sec.key}/all?${params.toString()}`, {
          headers: plexHeaders(token),
          signal: AbortSignal.timeout(4000),
        });
        if (!resp.ok) continue;
        const data = await resp.json();
        const items = data?.MediaContainer?.Metadata || [];
        match = pickBestMatch(items, { title, year, tmdbId });
        if (match) break;
      }

      const result = buildPlexLinks(machineId, match?.ratingKey || null);
      if (linkCache.size > 500) linkCache.delete(linkCache.keys().next().value);
      linkCache.set(cacheKey, { data: result, ts: Date.now() });
      return result;
    } catch (err) {
      console.error(`[plex] item link lookup failed: ${err.message}`);
      return buildPlexLinks(null, null);
    }
  });
}
