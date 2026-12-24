import { Router } from 'express';
import { getDb } from '../db.js';
import { invalidateLibraryCache } from './library.js';
import { requireAuth } from '../middleware/auth.js';
import { sendPushToAdmins, sendPushToUser, getPlexOpenUrl } from '../push.js';
import { getPlexItemLinks } from '../plex.js';

export const webhookRouter = Router();

const MAX_EVENTS = 50;

function checkWebhookSecret(req, res, next) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret) return next();
  const provided = req.headers['x-webhook-secret'] || req.query.secret;
  if (provided !== secret) {
    return res.status(401).json({ error: 'INVALID_WEBHOOK_SECRET' });
  }
  next();
}

function updateDownloadStatus(db, { eventType, arrId, tmdbId, title }) {
  let newStatus = null;
  if (eventType === 'Grab') newStatus = 'downloading';
  if (eventType === 'Download' || eventType === 'MovieFileImport') newStatus = 'done';
  if (!newStatus) return;

  const setFinished = newStatus === 'done' ? ", finished_at = datetime('now')" : '';

  if (tmdbId) {
    const info = db
      .prepare(`UPDATE downloads SET status = ?${setFinished} WHERE tmdb_id = ?`)
      .run(newStatus, tmdbId);
    if (info.changes > 0) return;
  }
  if (arrId) {
    const info = db
      .prepare(`UPDATE downloads SET status = ?${setFinished} WHERE arr_id = ?`)
      .run(newStatus, arrId);
    if (info.changes > 0) return;
  }
  if (title && title !== 'Unknown') {
    db.prepare(
      `UPDATE downloads SET status = ?${setFinished} WHERE id = (
         SELECT id FROM downloads WHERE title = ? COLLATE NOCASE ORDER BY id DESC LIMIT 1
       )`
    ).run(newStatus, title);
  }
}

function findRequesterUserId(db, { arrId, tmdbId, title }) {
  if (tmdbId) {
    const row = db
      .prepare('SELECT requested_by_user_id FROM downloads WHERE tmdb_id = ? AND requested_by_user_id IS NOT NULL ORDER BY id DESC LIMIT 1')
      .get(tmdbId);
    if (row?.requested_by_user_id) return row.requested_by_user_id;
  }
  if (arrId) {
    const row = db
      .prepare('SELECT requested_by_user_id FROM downloads WHERE arr_id = ? AND requested_by_user_id IS NOT NULL ORDER BY id DESC LIMIT 1')
      .get(arrId);
    if (row?.requested_by_user_id) return row.requested_by_user_id;
  }
  if (title && title !== 'Unknown') {
    const row = db
      .prepare('SELECT requested_by_user_id FROM downloads WHERE title = ? COLLATE NOCASE AND requested_by_user_id IS NOT NULL ORDER BY id DESC LIMIT 1')
      .get(title);
    if (row?.requested_by_user_id) return row.requested_by_user_id;
  }
  return null;
}

webhookRouter.post('/', checkWebhookSecret, (req, res) => {
  const body = req.body || {};
  const eventType = body.eventType;
  const handled = ['Download', 'MovieFileImport', 'Grab'];

  if (handled.includes(eventType)) {
    const title = body.movie?.title || body.series?.title || 'Unknown';
    const year = body.movie?.year || body.series?.year || null;
    const mediaType = body.movie ? 'movie' : 'tv';
    const arrId = body.movie?.id || body.series?.id || null;
    const tmdbId = body.movie?.tmdbId || null;
    const quality =
      body.release?.quality?.quality?.name ||
      body.movieFile?.quality?.quality?.name ||
      body.episodeFile?.quality?.quality?.name ||
      null;

    const db = getDb();
    db.prepare(`
      INSERT INTO webhook_events (event_type, title, year, media_type, quality, arr_id, tmdb_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(eventType, title, year, mediaType, quality, arrId, tmdbId);

    // Keep table trimmed
    db.prepare(`
      DELETE FROM webhook_events
      WHERE id NOT IN (SELECT id FROM webhook_events ORDER BY id DESC LIMIT ?)
    `).run(MAX_EVENTS);

    // Fix stuck 'queued' status in downloads table
    updateDownloadStatus(db, { eventType, arrId, tmdbId, title });
    invalidateLibraryCache();

    if (eventType === 'Download' || eventType === 'MovieFileImport') {
      const requesterId = findRequesterUserId(db, { arrId, tmdbId, title });
      // Async deep-link lookup + per-user push (never blocks Arr webhook response)
      (async () => {
        const links = await getPlexItemLinks({ type: mediaType, title, year, tmdbId });
        const payload = {
          title: 'Ready on Plex',
          body: `${title}${year ? ` (${year})` : ''} is ready to watch.`,
          url: links.webUrl || getPlexOpenUrl(),
          tag: `ready-${tmdbId || arrId || title}`,
        };
        if (requesterId) {
          await sendPushToUser(requesterId, payload);
        } else {
          await sendPushToAdmins(payload);
        }
      })().catch(() => {});
    }
  }

  res.json({ ok: true });
});

export function getPendingWebhooks() {
  return getDb().prepare(`
    SELECT id, event_type AS eventType, title, year, media_type AS type, quality, created_at AS timestamp
    FROM webhook_events
    WHERE dismissed = 0
    ORDER BY id DESC
    LIMIT 20
  `).all();
}

// Pending notifications (persisted across container restarts)
webhookRouter.get('/', requireAuth, (req, res) => {
  res.json(getPendingWebhooks());
});

webhookRouter.delete('/:id', requireAuth, (req, res) => {
  getDb().prepare('UPDATE webhook_events SET dismissed = 1 WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});
