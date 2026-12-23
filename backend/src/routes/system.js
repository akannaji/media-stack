import { Router } from 'express';
import fetch from 'node-fetch';
import { statfs } from 'fs/promises';

export const systemRouter = Router();

// GET /api/system/storage — free/used/total space on NAS media volume
systemRouter.get('/storage', async (req, res) => {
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
          return res.json({
            path: mediaDisk.path,
            totalBytes,
            freeBytes,
            usedBytes,
            usedPercent: Math.round((usedBytes / totalBytes) * 100),
            source: 'radarr',
          });
        }
      }
    } catch (err) {
      console.error(`[system] Radarr diskspace failed: ${err.message}`);
    }
  }

  // Fallback to statfs on /data (mounted on /volume1/plex/media/config/media-backend)
  try {
    const fsInfo = await statfs('/data');
    const totalBytes = fsInfo.blocks * fsInfo.bsize;
    const freeBytes = fsInfo.bavail * fsInfo.bsize;
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    return res.json({
      path: '/data',
      totalBytes,
      freeBytes,
      usedBytes,
      usedPercent: totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0,
      source: 'statfs',
    });
  } catch (err) {
    return res.status(500).json({ error: 'STORAGE_CHECK_FAILED', message: err.message });
  }
});
