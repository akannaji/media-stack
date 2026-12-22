import express from 'express';
import cors from 'cors';
import { searchRouter } from './routes/search.js';
import { downloadRouter } from './routes/download.js';
import { statusRouter } from './routes/status.js';
import { vpnRouter } from './routes/vpn.js';
import { requestsRouter } from './routes/requests.js';
import { discoverRouter } from './routes/discover.js';
import { historyRouter }         from './routes/history.js';
import { recommendationsRouter } from './routes/recommendations.js';
import { collectionRouter }      from './routes/collection.js';
import { webhookRouter }         from './routes/webhook.js';
import { torrentRouter }         from './routes/torrent.js';
import { initDb } from './db.js';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// Request logger
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - start;
    const level = res.statusCode >= 500 ? 'ERROR' : res.statusCode >= 400 ? 'WARN' : 'INFO';
    console.log(`[${level}] ${req.method} ${req.path} ${res.statusCode} (${ms}ms)`);
  });
  next();
});

// Initialize SQLite
initDb();

// Routes
app.use('/api/search', searchRouter);
app.use('/api/download', downloadRouter);
app.use('/api/status', statusRouter);
app.use('/api/vpn', vpnRouter);
app.use('/api/requests', requestsRouter);
app.use('/api/discover', discoverRouter);
app.use('/api/history',         historyRouter);
app.use('/api/recommendations', recommendationsRouter);
app.use('/api/collection',      collectionRouter);
app.use('/api/webhook',         webhookRouter);
app.use('/api/torrent',         torrentRouter);

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`MediaBox backend running on port ${PORT}`);
});
