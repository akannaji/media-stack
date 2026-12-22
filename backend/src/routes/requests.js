import { Router } from 'express';
import { getDb } from '../db.js';

export const requestsRouter = Router();

requestsRouter.post('/', (req, res) => {
  const { message } = req.body;
  if (!message || !message.trim()) {
    return res.status(400).json({ error: 'Message required' });
  }
  const db = getDb();
  const result = db.prepare('INSERT INTO feature_requests (message) VALUES (?)').run(message.trim());
  res.json({ ok: true, id: result.lastInsertRowid });
});

requestsRouter.get('/', (req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM feature_requests ORDER BY added_at DESC').all();
  res.json(rows);
});

requestsRouter.delete('/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM feature_requests WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});
