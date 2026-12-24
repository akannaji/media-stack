import webpush from 'web-push';
import { getDb } from './db.js';

let configured = false;
let publicKeyCache = null;

function ensureVapidKeys() {
  if (configured) return publicKeyCache;

  const db = getDb();
  let publicKey = process.env.VAPID_PUBLIC_KEY || '';
  let privateKey = process.env.VAPID_PRIVATE_KEY || '';

  if (!publicKey || !privateKey) {
    const pubRow = db.prepare(`SELECT value FROM app_settings WHERE key = 'vapid_public_key'`).get();
    const privRow = db.prepare(`SELECT value FROM app_settings WHERE key = 'vapid_private_key'`).get();

    if (pubRow && privRow) {
      publicKey = pubRow.value;
      privateKey = privRow.value;
    } else {
      const keys = webpush.generateVAPIDKeys();
      publicKey = keys.publicKey;
      privateKey = keys.privateKey;
      const upsert = db.prepare(`
        INSERT INTO app_settings (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `);
      upsert.run('vapid_public_key', publicKey);
      upsert.run('vapid_private_key', privateKey);
      console.log('[push] Generated and persisted new VAPID keypair in SQLite.');
    }
  }

  const subject = process.env.VAPID_SUBJECT || 'mailto:gemini-cinema@localhost';
  webpush.setVapidDetails(subject, publicKey, privateKey);
  configured = true;
  publicKeyCache = publicKey;
  return publicKey;
}

export function getVapidPublicKey() {
  return ensureVapidKeys();
}

export function getPlexOpenUrl() {
  if (process.env.PLEX_WEB_URL) return process.env.PLEX_WEB_URL;
  return 'https://app.plex.tv/desktop';
}

async function deliverToSubscriptions(subs, payload) {
  if (!subs.length) return { sent: 0, failed: 0 };
  ensureVapidKeys();
  const db = getDb();

  const body = JSON.stringify({
    title: payload.title || 'Gemini Cinema',
    body: payload.body || '',
    url: payload.url || '/',
    tag: payload.tag || undefined,
  });

  let sent = 0;
  let failed = 0;

  await Promise.allSettled(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          body
        );
        sent++;
      } catch (err) {
        failed++;
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(s.id);
        } else {
          console.error(`[push] Send failed (${err?.statusCode || err?.message})`);
        }
      }
    })
  );

  return { sent, failed };
}

// Only active allowlisted users ever receive push notifications
export async function sendPushToAll(payload) {
  try {
    const subs = getDb().prepare(`
      SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth
      FROM push_subscriptions ps
      INNER JOIN allowed_users au ON au.plex_id = ps.user_id AND au.active = 1
    `).all();
    return await deliverToSubscriptions(subs, payload);
  } catch (err) {
    console.error(`[push] sendPushToAll error: ${err.message}`);
    return { sent: 0, failed: 0 };
  }
}

export async function sendPushToAdmins(payload) {
  try {
    const subs = getDb().prepare(`
      SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth
      FROM push_subscriptions ps
      INNER JOIN allowed_users au ON au.plex_id = ps.user_id AND au.active = 1 AND au.role = 'admin'
    `).all();
    return await deliverToSubscriptions(subs, payload);
  } catch (err) {
    console.error(`[push] sendPushToAdmins error: ${err.message}`);
    return { sent: 0, failed: 0 };
  }
}

export async function sendPushToUser(userId, payload) {
  try {
    if (!userId) return { sent: 0, failed: 0 };
    const subs = getDb().prepare(`
      SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth
      FROM push_subscriptions ps
      INNER JOIN allowed_users au ON au.plex_id = ps.user_id AND au.active = 1
      WHERE ps.user_id = ?
    `).all(String(userId));
    return await deliverToSubscriptions(subs, payload);
  } catch (err) {
    console.error(`[push] sendPushToUser error: ${err.message}`);
    return { sent: 0, failed: 0 };
  }
}
