import { Router } from 'express';
import { getDb } from '../db.js';
import { getVapidPublicKey, sendPushToUser } from '../push.js';

export const pushRouter = Router();

// GET /api/push/public-key
pushRouter.get('/public-key', (req, res) => {
  try {
    const publicKey = getVapidPublicKey();
    const count = getDb()
      .prepare('SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE user_id = ?')
      .get(String(req.user?.id || ''))?.cnt || 0;
    res.json({ publicKey, subscriptionCount: count });
  } catch (err) {
    res.status(500).json({ error: 'VAPID_ERROR', message: err.message });
  }
});

// POST /api/push/subscribe
pushRouter.post('/subscribe', (req, res) => {
  const sub = req.body?.subscription;
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
    return res.status(400).json({ error: 'INVALID_SUBSCRIPTION' });
  }

  getDb().prepare(`
    INSERT INTO push_subscriptions (user_id, user_name, endpoint, p256dh, auth, user_agent)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET
      user_id = excluded.user_id,
      user_name = excluded.user_name,
      p256dh = excluded.p256dh,
      auth = excluded.auth,
      user_agent = excluded.user_agent
  `).run(
    String(req.user?.id || ''),
    req.user?.displayName || req.user?.username || null,
    sub.endpoint,
    sub.keys.p256dh,
    sub.keys.auth,
    (req.headers['user-agent'] || '').slice(0, 200)
  );

  res.json({ ok: true });
});

// POST /api/push/unsubscribe
pushRouter.post('/unsubscribe', (req, res) => {
  const endpoint = req.body?.endpoint;
  if (!endpoint) return res.status(400).json({ error: 'ENDPOINT_REQUIRED' });
  getDb().prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
  res.json({ ok: true });
});

// POST /api/push/test
pushRouter.post('/test', async (req, res) => {
  const result = await sendPushToUser(req.user?.id || '', {
    title: 'Gemini Cinema',
    body: 'Notifications are working on this device.',
    url: '/',
    tag: 'test-push',
  });
  res.json({ ok: true, ...result });
});
