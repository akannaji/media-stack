import crypto from 'crypto';
import { getDb } from '../db.js';

export const SESSION_COOKIE_NAME = 'gc_session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days
const AUTH_CACHE_TTL_MS = 60_000;

// In-memory cache for active sessions & allowlist (invalidated immediately on CRUD / logout)
let allowlistCache = { rows: null, ts: 0 };
const sessionCache = new Map();

export function invalidateAuthCache(token = null) {
  allowlistCache = { rows: null, ts: 0 };
  if (token) sessionCache.delete(token);
  else sessionCache.clear();
}

export function isAuthEnabled() {
  return process.env.AUTH_ENABLED !== 'false';
}

export function isCookieSecure() {
  return process.env.COOKIE_SECURE !== 'false';
}

export function parseCookies(req) {
  const header = req.headers.cookie;
  if (!header) return {};
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

export function setSessionCookie(res, token) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (isCookieSecure()) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isCookieSecure()) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function getActiveAllowlist() {
  const now = Date.now();
  if (allowlistCache.rows && now - allowlistCache.ts < AUTH_CACHE_TTL_MS) {
    return allowlistCache.rows;
  }
  const rows = getDb().prepare('SELECT * FROM allowed_users WHERE active = 1').all();
  allowlistCache = { rows, ts: now };
  return rows;
}

export function findAllowedUser(plexUser) {
  const candidates = [
    plexUser?.id != null ? String(plexUser.id).toLowerCase() : null,
    plexUser?.username ? plexUser.username.toLowerCase() : null,
    plexUser?.email ? plexUser.email.toLowerCase() : null,
  ].filter(Boolean);

  if (!candidates.length) return null;

  const rows = getActiveAllowlist();
  for (const row of rows) {
    const rowVals = [
      row.identifier?.toLowerCase(),
      row.username?.toLowerCase(),
      row.email?.toLowerCase(),
      row.plex_id ? String(row.plex_id).toLowerCase() : null,
    ].filter(Boolean);

    if (candidates.some((c) => rowVals.includes(c))) {
      return row;
    }
  }
  return null;
}

export function createSession(plexUser, role) {
  const db = getDb();
  const token = crypto.randomBytes(32).toString('hex');
  const expiresMs = Date.now() + SESSION_MAX_AGE_SECONDS * 1000;
  const expiresAt = new Date(expiresMs)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);

  const displayName = plexUser.title || plexUser.username || plexUser.email || `Plex #${plexUser.id}`;

  db.prepare(`
    INSERT INTO sessions (token, plex_id, username, email, display_name, avatar, role, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    token,
    String(plexUser.id),
    plexUser.username || null,
    plexUser.email || null,
    displayName,
    plexUser.thumb || null,
    role,
    expiresAt
  );

  const user = {
    id: String(plexUser.id),
    username: plexUser.username || null,
    email: plexUser.email || null,
    displayName,
    avatar: plexUser.thumb || null,
    role,
  };

  sessionCache.set(token, { user, expiresMs, ts: Date.now() });
  return { token, user };
}

export function getActiveSession(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const now = Date.now();
  const cached = sessionCache.get(token);
  if (cached && now - cached.ts < AUTH_CACHE_TTL_MS && cached.expiresMs > now) {
    return { token, user: cached.user };
  }

  const db = getDb();
  const session = db.prepare(`
    SELECT * FROM sessions
    WHERE token = ? AND expires_at > datetime('now')
  `).get(token);

  if (!session) {
    sessionCache.delete(token);
    return null;
  }

  // Re-check allowlist so revoking a user takes effect immediately
  const allowed = findAllowedUser({
    id: session.plex_id,
    username: session.username,
    email: session.email,
  });

  if (!allowed) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    sessionCache.delete(token);
    return { revoked: true };
  }

  const user = {
    id: session.plex_id,
    username: session.username,
    email: session.email,
    displayName: session.display_name || allowed.display_name || session.username,
    avatar: session.avatar || allowed.avatar || null,
    role: allowed.role || session.role,
  };

  const expiresMs = Date.parse(session.expires_at.replace(' ', 'T') + 'Z') || (now + 3600_000);
  if (sessionCache.size > 500) sessionCache.delete(sessionCache.keys().next().value);
  sessionCache.set(token, { user, expiresMs, ts: now });

  return { token, user };
}

export function requireAuth(req, res, next) {
  if (!isAuthEnabled()) {
    req.user = {
      id: 'local-dev',
      username: 'local',
      displayName: 'Local (Auth Off)',
      role: 'admin',
    };
    return next();
  }

  const active = getActiveSession(req);
  if (!active) {
    return res.status(401).json({ error: 'AUTH_REQUIRED', message: 'Sign in with Plex required.' });
  }
  if (active.revoked) {
    clearSessionCookie(res);
    return res.status(403).json({ error: 'ACCESS_REVOKED', message: 'Your Plex account is no longer on the allowlist.' });
  }

  req.user = active.user;
  req.sessionToken = active.token;
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'ADMIN_REQUIRED', message: 'Admin access required.' });
  }
  next();
}
