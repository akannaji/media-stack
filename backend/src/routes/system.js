import { Router } from 'express';
import fetch from 'node-fetch';
import { statfs } from 'fs/promises';
import { singleFlight } from '../utils/cache.js';

export const systemRouter = Router();

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
let cache = { data: null, ts: 0 };

async function fetchStorage() {
  const radarrUrl = process.env.RADARR_URL;
  const radarrKey = process.env.RADARR_API_KEY;

  if (radarrUrl && radarrKey) {
    try {
      const resp = await fetch(`${radarrUrl}/api/v3/diskspace`, {
        headers: { 'X-Api-Key': radarrKey },
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) {
        const disks = await resp.json();
        const mediaDisk =
          disks.find(d => d.path === '/data' || d.path === '/data/media') ||
          disks.find(d => d.path?.startsWith('/data')) ||
          disks[0];

        if (mediaDisk && mediaDisk.totalSpace > 0) {
          const totalBytes = mediaDisk.totalSpace;
          const freeBytes = mediaDisk.freeSpace;
          const usedBytes = Math.max(0, totalBytes - freeBytes);
          return {
            path: mediaDisk.path,
            totalBytes,
            freeBytes,
            usedBytes,
            usedPercent: Math.round((usedBytes / totalBytes) * 100),
            source: 'radarr',
          };
        }
      }
    } catch (err) {
      console.error(`[system] Radarr diskspace failed: ${err.message}`);
    }
  }

  // Fallback to statfs on /data (mounted on /volume1/plex/media/config/media-backend)
  const fsInfo = await statfs('/data');
  const totalBytes = fsInfo.blocks * fsInfo.bsize;
  const freeBytes = fsInfo.bavail * fsInfo.bsize;
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  return {
    path: '/data',
    totalBytes,
    freeBytes,
    usedBytes,
    usedPercent: totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0,
    source: 'statfs',
  };
}

export async function getStorageSummary() {
  const now = Date.now();
  if (cache.data && now - cache.ts < CACHE_TTL_MS) {
    return cache.data;
  }
  return singleFlight('system:storage', async () => {
    const data = await fetchStorage();
    cache = { data, ts: Date.now() };
    return data;
  });
}

// GET /api/system/storage — cached free/used/total space on NAS media volume
systemRouter.get('/storage', async (req, res) => {
  try {
    const data = await getStorageSummary();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'STORAGE_CHECK_FAILED', message: err.message });
  }
});
