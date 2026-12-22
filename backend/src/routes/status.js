import { Router } from 'express';
import fetch from 'node-fetch';
import { getDb } from '../db.js';

export const statusRouter = Router();

let qbitCookie = null;

// GET /api/status - active torrents + usenet + recent history
statusRouter.get('/', async (req, res) => {
  try {
    const [torrents, usenet, history] = await Promise.allSettled([
      getActiveTorrents(),
      getActiveUsenet(),
      getHistory(),
    ]);

    const active = [
      ...(torrents.status === 'fulfilled' ? torrents.value : []),
      ...(usenet.status  === 'fulfilled' ? usenet.value  : []),
    ];

    res.json({
      active,
      history: history.status === 'fulfilled' ? history.value : [],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── SABnzbd active queue ──────────────────────────────────────────────────────
async function getActiveUsenet() {
  const url     = process.env.SABNZBD_URL;
  const apiKey  = process.env.SABNZBD_API_KEY;
  if (!url || !apiKey) return [];

  const resp = await fetch(`${url}/api?mode=queue&apikey=${apiKey}&output=json`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!resp.ok) { console.error(`[status] SABnzbd queue fetch failed: ${resp.status}`); return []; }

  const data  = await resp.json();
  const slots = data?.queue?.slots || [];

  return slots.map(s => ({
    hash:     s.nzo_id,
    name:     s.filename,
    progress: Math.round(parseFloat(s.percentage) || 0),
    state:    mapSabState(s.status),
    size:     s.size,
    dlSpeed:  data.queue.kbpersec ? (parseFloat(data.queue.kbpersec) / 1024).toFixed(1) + ' MB/s' : '0 B/s',
    eta:      s.timeleft || '—',
    source:   'usenet',
  }));
}

function mapSabState(status) {
  const map = {
    Downloading: 'downloading',
    Queued:      'queued',
    Paused:      'paused',
    Verifying:   'checking',
    Repairing:   'checking',
    Extracting:  'moving',
    Failed:      'error',
    Completed:   'complete',
  };
  return map[status] || status.toLowerCase();
}

// ── qBittorrent active torrents ──────────────────────────────────────────────
async function getActiveTorrents() {
  await ensureQbitLogin();

  const resp = await fetch(`${process.env.QBIT_URL}/api/v2/torrents/info?filter=active`, {
    headers: { Cookie: qbitCookie },
  });
  if (!resp.ok) {
    console.error(`[status] qBit torrents fetch failed: ${resp.status}`);
    qbitCookie = null;
    return [];
  }

  const torrents = await resp.json();
  return torrents.map(t => ({
    hash:        t.hash,
    name:        t.name,
    progress:    Math.round(t.progress * 100),
    state:       mapState(t.state),
    size:        formatBytes(t.size),
    dlSpeed:     formatBytes(t.dlspeed) + '/s',
    eta:         t.eta < 8640000 ? formatEta(t.eta) : '—',
    savePath:    t.save_path,
    source:      'torrent',
  }));
}

// ── SQLite history ────────────────────────────────────────────────────────────
function getHistory() {
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM downloads ORDER BY added_at DESC LIMIT 4
  `).all();
  return rows.map(r => ({
    ...r,
    metadata: r.metadata ? JSON.parse(r.metadata) : {},
  }));
}

// ── qBit helpers ──────────────────────────────────────────────────────────────
async function ensureQbitLogin() {
  if (qbitCookie) return;
  const params = new URLSearchParams({
    username: process.env.QBIT_USER,
    password: process.env.QBIT_PASS,
  });
  const resp = await fetch(`${process.env.QBIT_URL}/api/v2/auth/login`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body:    params.toString(),
  });
  const authText = await resp.text();
  // Empty = auth bypassed via subnet whitelist
  if (authText.trim() !== 'Ok.' && authText.trim() !== '') {
    console.error(`[status] qBit auth failed: ${authText.trim()}`);
  }
  qbitCookie = resp.headers.get('set-cookie') || 'bypass';
}

function mapState(state) {
  const map = {
    downloading:       'downloading',
    stalledDL:         'stalled',
    uploading:         'seeding',
    stalledUP:         'seeding',
    checkingUP:        'checking',
    checkingDL:        'checking',
    pausedDL:          'paused',
    pausedUP:          'complete',
    queuedDL:          'queued',
    queuedUP:          'queued',
    error:             'error',
    missingFiles:      'error',
    moving:            'moving',
  };
  return map[state] || state;
}

function formatBytes(bytes) {
  if (bytes < 1024)        return bytes + ' B';
  if (bytes < 1024 ** 2)   return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 ** 3)   return (bytes / 1024 ** 2).toFixed(1) + ' MB';
  return (bytes / 1024 ** 3).toFixed(2) + ' GB';
}

function formatEta(seconds) {
  if (seconds < 60)   return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}
