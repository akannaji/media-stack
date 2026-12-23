import { Router } from 'express';
import { getDb } from '../db.js';
import { getDiscoverItems } from './discover.js';
import { getLibraryStatus } from './library.js';
import { getActiveDownloads } from './status.js';
import { getVpnStatus } from './vpn.js';
import { getPendingWebhooks } from './webhook.js';
import { requireAuth } from '../middleware/auth.js';

export const batchRouter = Router();

function getRecentHistory() {
  const rows = getDb()
    .prepare('SELECT * FROM downloads ORDER BY added_at DESC LIMIT 20')
    .all();
  return rows.map((r) => ({
    ...r,
    metadata: r.metadata ? JSON.parse(r.metadata) : {},
  }));
}

// GET /api/bootstrap — single initial-load payload (replaces 5-7 parallel boot calls)
batchRouter.get('/bootstrap', requireAuth, async (req, res) => {
  try {
    const [discoverRes, libraryRes, activeRes, vpnRes] = await Promise.allSettled([
      getDiscoverItems(),
      getLibraryStatus(),
      getActiveDownloads(),
      getVpnStatus(),
    ]);

    const lib = libraryRes.status === 'fulfilled' ? libraryRes.value : { movies: {}, series: {} };

    res.json({
      discover: discoverRes.status === 'fulfilled' ? discoverRes.value : [],
      library: {
        movies: lib.movies || {},
        series: lib.series || {},
        updatedAt: lib.fetchedAt ? new Date(lib.fetchedAt).toISOString() : null,
      },
      active: activeRes.status === 'fulfilled' ? activeRes.value : [],
      history: getRecentHistory(),
      vpn: vpnRes.status === 'fulfilled' ? vpnRes.value : { connected: false, server: null },
      webhooks: getPendingWebhooks(),
    });
  } catch (err) {
    res.status(500).json({ error: 'BOOTSTRAP_FAILED', message: err.message });
  }
});

// GET /api/poll — single lightweight live poll (replaces 3 separate calls every 10s)
batchRouter.get('/poll', requireAuth, async (req, res) => {
  try {
    const [activeRes, vpnRes] = await Promise.allSettled([
      getActiveDownloads(),
      getVpnStatus(),
    ]);

    res.json({
      active: activeRes.status === 'fulfilled' ? activeRes.value : [],
      vpn: vpnRes.status === 'fulfilled' ? vpnRes.value : { connected: false, server: null },
      webhooks: getPendingWebhooks(),
    });
  } catch (err) {
    res.status(500).json({ error: 'POLL_FAILED', message: err.message });
  }
});
