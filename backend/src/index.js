import express from 'express';
import cors from 'cors';
import { authRouter }            from './routes/auth.js';
import { searchRouter }          from './routes/search.js';
import { downloadRouter }        from './routes/download.js';
import { statusRouter }          from './routes/status.js';
import { vpnRouter }             from './routes/vpn.js';
import { requestsRouter }        from './routes/requests.js';
import { discoverRouter }        from './routes/discover.js';
import { historyRouter }         from './routes/history.js';
import { collectionRouter }      from './routes/collection.js';
import { webhookRouter }         from './routes/webhook.js';
import { torrentRouter }         from './routes/torrent.js';
import { systemRouter }          from './routes/system.js';
import { libraryRouter }         from './routes/library.js';
import { pushRouter }            from './routes/push.js';
import { issuesRouter }          from './routes/issues.js';
import { plexRouter }            from './routes/plexRoutes.js';
import { tvRouter }              from './routes/tv.js';
import { batchRouter }           from './routes/batch.js';
import { requireAuth }           from './middleware/auth.js';
import { createRateLimiter }     from './middleware/rateLimit.js';
import { initDb }                from './db.js';

const app = express();
const PORT = process.env.PORT || 3001;

app.set('trust proxy', 1);
app.use(cors({ origin: true, credentials: true }));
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

const searchLimiter = createRateLimiter({ windowMs: 60_000, max: 30, name: 'search' });

// Public routes
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth', authRouter);

// Arr webhooks (POST blocked externally by nginx + optional WEBHOOK_SECRET; GET/DELETE require auth)
app.use('/api/webhook', webhookRouter);

// Authenticated batched routes (bootstrap + live poll; requireAuth applied per-route inside batchRouter)
app.use('/api', batchRouter);

// Authenticated routes
app.use('/api/search',          requireAuth, searchLimiter, searchRouter);
app.use('/api/download',        requireAuth, downloadRouter);
app.use('/api/status',          requireAuth, statusRouter);
app.use('/api/vpn',             requireAuth, vpnRouter);
app.use('/api/requests',        requireAuth, requestsRouter);
app.use('/api/discover',        requireAuth, discoverRouter);
app.use('/api/history',         requireAuth, historyRouter);
app.use('/api/collection',      requireAuth, collectionRouter);
app.use('/api/torrent',         requireAuth, torrentRouter);
app.use('/api/system',          requireAuth, systemRouter);
app.use('/api/library',         requireAuth, libraryRouter);
app.use('/api/push',            requireAuth, pushRouter);
app.use('/api/issues',          requireAuth, issuesRouter);
app.use('/api/plex',            requireAuth, plexRouter);
app.use('/api/tv',              requireAuth, tvRouter);

app.listen(PORT, () => {
  console.log(`Gemini Cinema backend running on port ${PORT}`);
});
