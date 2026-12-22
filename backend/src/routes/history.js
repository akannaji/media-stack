import { Router } from 'express';
import { getDb } from '../db.js';

export const historyRouter = Router();

historyRouter.get('/', (req, res) => {
  const db   = getDb();
  const rows = db.prepare('SELECT * FROM downloads ORDER BY added_at DESC LIMIT 20').all();
  res.json(rows.map(r => ({ ...r, metadata: r.metadata ? JSON.parse(r.metadata) : {} })));
});
