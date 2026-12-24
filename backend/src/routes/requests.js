import { Router } from 'express';
import { getDb } from '../db.js';
import { requireAdmin } from '../middleware/auth.js';
import { sendPushToAdmins } from '../push.js';

export const requestsRouter = Router();

requestsRouter.post('/', (req, res) => {
  const { message } = req.body;
  if (!message || !message.trim()) {
    return res.status(400).json({ error: 'Message required' });
  }
  const db = getDb();
  const result = db.prepare(
    'INSERT INTO feature_requests (message, created_by_user_id, created_by_name) VALUES (?, ?, ?)'
  ).run(
    message.trim(),
    req.user?.id || null,
    req.user?.displayName || req.user?.username || null
  );
  const who = req.user?.displayName || req.user?.username || 'Someone';
  sendPushToAdmins({
    title: `Note from ${who}`,
    body: message.trim().slice(0, 140),
    url: '/',
    tag: `note-${result.lastInsertRowid}`,
  }).catch(() => {});

  res.json({ ok: true, id: result.lastInsertRowid });
});

requestsRouter.get('/', (req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM feature_requests ORDER BY added_at DESC').all();
  res.json(rows);
});

requestsRouter.delete('/:id', requireAdmin, (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM feature_requests WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});
