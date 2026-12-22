import Database from 'better-sqlite3';
import path from 'path';

let db;

export function initDb() {
  db = new Database('/data/mediabox.db');
  db.exec(`
    CREATE TABLE IF NOT EXISTS downloads (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      title       TEXT NOT NULL,
      type        TEXT NOT NULL,          -- movie | tv | book | audiobook
      tmdb_id     INTEGER,
      arr_id      INTEGER,                -- ID in Radarr/Sonarr/Readarr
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
  `);
  return db;
}

export function getDb() {
  return db;
}
