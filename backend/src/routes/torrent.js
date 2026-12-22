import { Router } from 'express';
import fetch from 'node-fetch';
import { requireAdmin } from '../middleware/auth.js';

export const torrentRouter = Router();

const QBIT_URL  = process.env.QBIT_URL;
const QBIT_USER = process.env.QBIT_USER;
const QBIT_PASS = process.env.QBIT_PASS;

if (!QBIT_URL || !QBIT_USER || !QBIT_PASS) {
  throw new Error('torrent.js: QBIT_URL, QBIT_USER, and QBIT_PASS env vars are required');
}

let sessionCookie = null;

async function getSession() {
  const body = new URLSearchParams({ username: QBIT_USER, password: QBIT_PASS });
  const res  = await fetch(`${QBIT_URL}/api/v2/auth/login`, {
    method:  'POST',
    body,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    signal:  AbortSignal.timeout(5000),
  });
  const text = await res.text();
  // Empty response = auth bypassed via subnet whitelist, treat as success
  if (text.trim() !== 'Ok.' && text.trim() !== '') {
    console.error(`[torrent] qBit auth failed: ${text.trim()}`);
    throw new Error('qBittorrent auth failed');
  }
  const cookie = res.headers.get('set-cookie');
  return cookie?.split(';')[0] || null;
}

async function ensureSession() {
  if (sessionCookie) {
    try {
      const res = await fetch(`${QBIT_URL}/api/v2/app/version`, {
        headers: { Cookie: sessionCookie },
        signal:  AbortSignal.timeout(3000),
      });
      if (res.ok) return sessionCookie;
    } catch (_) {}
  }
  sessionCookie = await getSession();
  return sessionCookie;
}

// POST /api/torrent/add
torrentRouter.post('/add', requireAdmin, async (req, res) => {
  const { magnet } = req.body;
  if (!magnet || !magnet.startsWith('magnet:')) {
    return res.status(400).json({ error: 'INVALID_MAGNET', message: 'Must be a valid magnet link.' });
  }
  try {
    const cookie = await ensureSession();
    const body   = new URLSearchParams({ urls: magnet, savepath: '/downloads', category: '' });
    const addRes = await fetch(`${QBIT_URL}/api/v2/torrents/add`, {
      method:  'POST',
      body,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
      signal:  AbortSignal.timeout(5000),
    });
    const text = await addRes.text();
    const isOk = text.trim() === 'Ok.' || text.includes('added_torrent_ids') || text.includes('success_count');
    if (isOk) {
      res.json({ ok: true });
    } else {
      console.error(`[torrent] qBit add failed: ${text.trim()}`);
      res.status(500).json({ error: 'QBIT_ERROR', message: text });
    }
  } catch (err) {
    console.error(`[torrent] Error: ${err.message}`);
    sessionCookie = null;
    res.status(500).json({ error: 'FAILED', message: err.message });
  }
});
