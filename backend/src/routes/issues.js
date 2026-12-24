import { Router } from 'express';
import { getDb } from '../db.js';
import { requireAdmin } from '../middleware/auth.js';
import { sendPushToAdmins } from '../push.js';

export const issuesRouter = Router();

const VALID_REASONS = new Set([
  'Bad audio',
  'Wrong file',
  'Missing subtitles',
  "Won't play",
  'Other',
]);

// POST /api/issues — any signed-in user reports an issue with a Plex item
issuesRouter.post('/', (req, res) => {
  const title = String(req.body?.title || '').trim();
  const mediaType = req.body?.type === 'tv' ? 'tv' : 'movie';
  const tmdbId = req.body?.tmdbId ? Number(req.body.tmdbId) : null;
  const year = req.body?.year ? String(req.body.year).slice(0, 8) : null;
  const reason = String(req.body?.reason || '').trim();
  const note = String(req.body?.note || '').trim().slice(0, 300) || null;

  if (!title) return res.status(400).json({ error: 'TITLE_REQUIRED' });
  if (!VALID_REASONS.has(reason)) {
    return res.status(400).json({ error: 'INVALID_REASON' });
  }

  const db = getDb();
  const who = req.user?.displayName || req.user?.username || 'Someone';
  const info = db.prepare(`
    INSERT INTO issue_reports (title, media_type, tmdb_id, year, reason, note, reported_by_id, reported_by_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(title, mediaType, tmdbId, year, reason, note, req.user?.id || null, who);

  const row = db.prepare('SELECT * FROM issue_reports WHERE id = ?').get(info.lastInsertRowid);

  sendPushToAdmins({
    title: `Issue: ${title}`,
    body: `${who} · ${reason}${note ? ` — ${note}` : ''}`.slice(0, 140),
    url: '/',
    tag: `issue-${row.id}`,
  }).catch(() => {});

  res.status(201).json(row);
});

// GET /api/issues — admin list of reported issues
issuesRouter.get('/', requireAdmin, (req, res) => {
  const rows = getDb().prepare(`
    SELECT * FROM issue_reports
    ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, id DESC
    LIMIT 50
  `).all();
  res.json(rows);
});

// PATCH /api/issues/:id/resolve — admin marks issue resolved/reopened
issuesRouter.patch('/:id/resolve', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM issue_reports WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'NOT_FOUND' });

  const resolved = req.body?.resolved !== false;
  if (resolved) {
    db.prepare(`UPDATE issue_reports SET status = 'resolved', resolved_at = datetime('now') WHERE id = ?`).run(id);
  } else {
    db.prepare(`UPDATE issue_reports SET status = 'open', resolved_at = NULL WHERE id = ?`).run(id);
  }
  res.json(db.prepare('SELECT * FROM issue_reports WHERE id = ?').get(id));
});

// DELETE /api/issues/:id — admin deletes an issue report
issuesRouter.delete('/:id', requireAdmin, (req, res) => {
  getDb().prepare('DELETE FROM issue_reports WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});
