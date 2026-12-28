import Database from 'better-sqlite3';

let db;
let sweepTimer = null;

function ensureColumn(database, table, column, definition) {
  const cols = database.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some(c => c.name === column)) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function seedAllowedUsers(database) {
  const splitList = (val) =>
    (val || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

  const admins  = splitList(process.env.PLEX_ADMIN_USERS);
  const members = splitList(process.env.PLEX_ALLOWED_USERS);

  const upsert = database.prepare(`
    INSERT INTO allowed_users (identifier, role, active, added_by)
    VALUES (?, ?, 1, 'env-seed')
    ON CONFLICT(identifier) DO NOTHING
  `);

  for (const id of admins)  upsert.run(id, 'admin');
  for (const id of members) upsert.run(id, admins.includes(id) ? 'admin' : 'user');
}

export function initDb(dbPath = process.env.DB_PATH || '/data/mediabox.db') {
  db = new Database(dbPath);

  // Recommended WAL-mode PRAGMAs for safe, fast reads/writes
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('temp_store = MEMORY');
  db.pragma('busy_timeout = 5000');

  db.exec(`
    CREATE TABLE IF NOT EXISTS downloads (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      title       TEXT NOT NULL,
      type        TEXT NOT NULL,          -- movie | tv | book | audiobook
      tmdb_id     INTEGER,
      arr_id      INTEGER,                -- ID in Radarr/Sonarr
      status      TEXT DEFAULT 'queued',  -- queued | downloading | done | failed
      added_at    TEXT DEFAULT (datetime('now')),
      finished_at TEXT,
      metadata    TEXT                    -- JSON blob (poster, year, overview)
    );

    CREATE TABLE IF NOT EXISTS feature_requests (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      message    TEXT NOT NULL,
      added_at   TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS allowed_users (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      identifier   TEXT NOT NULL UNIQUE COLLATE NOCASE, -- Plex username, email, or numeric ID
      plex_id      TEXT,
      username     TEXT,
      email        TEXT,
      display_name TEXT,
      avatar       TEXT,
      role         TEXT NOT NULL DEFAULT 'user',        -- admin | user
      active       INTEGER NOT NULL DEFAULT 1,
      added_by     TEXT,
      added_at     TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token        TEXT PRIMARY KEY,
      plex_id      TEXT NOT NULL,
      username     TEXT,
      email        TEXT,
      display_name TEXT,
      avatar       TEXT,
      role         TEXT NOT NULL DEFAULT 'user',
      created_at   TEXT DEFAULT (datetime('now')),
      expires_at   TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhook_events (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      title      TEXT NOT NULL,
      year       INTEGER,
      media_type TEXT,
      quality    TEXT,
      arr_id     INTEGER,
      tmdb_id    INTEGER,
      dismissed  INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    TEXT,
      user_name  TEXT,
      endpoint   TEXT NOT NULL UNIQUE,
      p256dh     TEXT NOT NULL,
      auth       TEXT NOT NULL,
      user_agent TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS issue_reports (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      title            TEXT NOT NULL,
      media_type       TEXT NOT NULL DEFAULT 'movie',
      tmdb_id          INTEGER,
      year             TEXT,
      reason           TEXT NOT NULL,
      note             TEXT,
      status           TEXT NOT NULL DEFAULT 'open', -- open | resolved
      reported_by_id   TEXT,
      reported_by_name TEXT,
      created_at       TEXT DEFAULT (datetime('now')),
      resolved_at      TEXT
    );
  `);

  // Idempotent migrations for existing v1 databases
  ensureColumn(db, 'downloads', 'requested_by_user_id', 'TEXT');
  ensureColumn(db, 'downloads', 'requested_by_name',    'TEXT');
  ensureColumn(db, 'feature_requests', 'created_by_user_id', 'TEXT');
  ensureColumn(db, 'feature_requests', 'created_by_name',    'TEXT');

  // Indexes for all hot queries (eliminates full table scans)
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_downloads_added_at        ON downloads(added_at DESC);
    CREATE INDEX IF NOT EXISTS idx_downloads_tmdb_id         ON downloads(tmdb_id);
    CREATE INDEX IF NOT EXISTS idx_downloads_arr_id          ON downloads(arr_id);
    CREATE INDEX IF NOT EXISTS idx_downloads_title_nocase    ON downloads(title COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS idx_webhook_events_pending    ON webhook_events(dismissed, id DESC);
    CREATE INDEX IF NOT EXISTS idx_push_subs_user_id         ON push_subscriptions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at       ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_issue_reports_status      ON issue_reports(status, id DESC);
  `);

  seedAllowedUsers(db);

  // Purge expired sessions on boot + hourly background sweep
  const purgeExpired = () => {
    try {
      db.prepare(`DELETE FROM sessions WHERE expires_at <= datetime('now')`).run();
    } catch (err) {
      console.error(`[db] Session sweep failed: ${err.message}`);
    }
  };
  purgeExpired();

  if (sweepTimer) clearInterval(sweepTimer);
  sweepTimer = setInterval(purgeExpired, 60 * 60 * 1000);
  if (sweepTimer.unref) sweepTimer.unref();

  return db;
}

export function getDb() {
  return db;
}
