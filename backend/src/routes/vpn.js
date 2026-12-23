import { Router } from 'express';
import fetch from 'node-fetch';
import { requireAdmin } from '../middleware/auth.js';
import { singleFlight } from '../utils/cache.js';

export const vpnRouter = Router();

const GLUETUN_URL  = process.env.GLUETUN_URL;
const CACHE_TTL_MS = 10_000;

let cache = { connected: false, server: null, checkedAt: 0 };

vpnRouter.post('/connect', requireAdmin, async (req, res) => {
  try {
    await fetch(`${GLUETUN_URL}/v1/vpn/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'running' }),
      signal: AbortSignal.timeout(4000),
    });
    cache.checkedAt = 0;
    res.json({ ok: true });
  } catch (err) {
    console.error(`[vpn] Connect failed: ${err.message}`);
    res.status(500).json({ ok: false, message: err.message });
  }
});

vpnRouter.post('/disconnect', requireAdmin, async (req, res) => {
  try {
    await fetch(`${GLUETUN_URL}/v1/vpn/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'stopped' }),
      signal: AbortSignal.timeout(4000),
    });
    cache.checkedAt = 0;
    res.json({ ok: true });
  } catch (err) {
    console.error(`[vpn] Disconnect failed: ${err.message}`);
    res.status(500).json({ ok: false, message: err.message });
  }
});

async function checkVpnStatus() {
  try {
    const [statusRes, ipRes] = await Promise.all([
      fetch(`${GLUETUN_URL}/v1/vpn/status`,   { signal: AbortSignal.timeout(4000) }),
      fetch(`${GLUETUN_URL}/v1/publicip/ip`,  { signal: AbortSignal.timeout(4000) }),
    ]);

    const statusData = await statusRes.json();
    const ipData     = ipRes.ok ? await ipRes.json() : {};

    const running    = statusData.status === 'running';
    const hasIp      = !!(ipData.public_ip);
    const connected  = running && hasIp;
    const connecting = running && !hasIp;
    const server     = ipData.city && ipData.country
      ? `${ipData.city}, ${ipData.country}`
      : null;

    return { connected, connecting, server, method: 'gluetun' };
  } catch (err) {
    console.error(`[vpn] Gluetun unreachable: ${err.message}`);
    return { connected: false, server: null, method: 'fallback' };
  }
}

export async function getVpnStatus() {
  const now = Date.now();
  if (now - cache.checkedAt < CACHE_TTL_MS) {
    return cache;
  }
  return singleFlight('gluetun:vpn', async () => {
    const status = await checkVpnStatus();
    cache = { ...status, checkedAt: Date.now() };
    return cache;
  });
}

vpnRouter.get('/', async (req, res) => {
  const status = await getVpnStatus();
  res.json(status);
});
